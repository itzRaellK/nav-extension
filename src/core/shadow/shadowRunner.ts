import { AIMessage, AIProvider } from "../../providers/aiProvider";
import { getCurrentDatePrompt } from "../agent/agentPromptTime";
import { getResponseLanguageInstruction } from "../responseLanguage";

const MAX_SHADOW_FILES = 8;
const MAX_SHADOW_FILE_CHARS = 120_000;
const MAX_CONTRACT_ITEMS = 8;

export interface ShadowCodeFile {
  path: string;
  language?: string;
  content: string;
}

export interface ShadowCodeDraft {
  summary: string;
  files: ShadowCodeFile[];
}

export interface ShadowCodeRequest {
  goal: string;
  modelContext?: string;
  recentMessages: AIMessage[];
  signal?: AbortSignal;
}

export interface ShadowRequestContract {
  implementationGoal: string;
  constraints: string[];
  nonGoals: string[];
  deliveryModeNote: string;
}

export async function createShadowCodeDraft(
  provider: AIProvider,
  request: ShadowCodeRequest,
): Promise<ShadowCodeDraft> {
  const contract = await createShadowRequestContract(provider, request);
  const messages = buildShadowCodeMessages(request, contract);
  const response = await provider.chat({
    messages,
    signal: request.signal,
  });

  return parseShadowCodeDraft(response.content);
}

export async function createShadowRequestContract(
  provider: AIProvider,
  request: ShadowCodeRequest,
): Promise<ShadowRequestContract> {
  const response = await provider.chat({
    messages: buildShadowContractMessages(request),
    signal: request.signal,
  });

  return parseShadowRequestContract(response.content, request.goal);
}

export function buildShadowCodeMessages(
  request: ShadowCodeRequest,
  contract: ShadowRequestContract = createFallbackShadowRequestContract(request),
): AIMessage[] {
  const context = request.modelContext?.trim();
  const recentMessages = request.recentMessages
    .filter((message) => message.role === "user" || message.role === "assistant")
    .slice(-6);

  return [
    {
      role: "system",
      content: [
        "You are Nav Shadow Mode inside VS Code.",
        getCurrentDatePrompt(),
        getResponseLanguageInstruction(request.goal),
        "Generate a read-only learning draft. Never claim files were edited, created, saved, applied, patched, or changed in the workspace.",
        "You will receive a structured Request Contract extracted by a separate intent step. Follow that contract instead of reinterpreting delivery-mode words from the raw conversation.",
        "Shadow Mode is this extension's read-only draft mode. Do not interpret shadow mode, modo shadow, or aba shadow as browser Shadow DOM unless the Request Contract explicitly asks for browser Shadow DOM.",
        "The user must copy code manually to learn. Do not include apply instructions, patch instructions, or automation steps.",
        "Return strict JSON only, without Markdown or code fences.",
        'Schema: {"summary":"short summary","files":[{"path":"relative/file.ext","language":"language id","content":"complete code"}]}.',
        "Each file content must be complete enough to study or copy manually.",
        "The current Goal is authoritative. Do not reuse older assistant assumptions that conflict with the latest user request.",
        "Generate only the smallest coherent set of artifacts needed to satisfy the user's request.",
        "Do not add companion files, framework structure, assets, configs, tests, styles, scripts, or extra modules just because they are common practice.",
        "Add extra files only when the user asks for them, the existing context requires them, or the requested code would be misleading or incomplete without them.",
        "Treat every item in constraints as a hard requirement. Treat every item in nonGoals as out of scope.",
        "Prefer the least surprising canonical form for the requested artifact. Do not include demo behavior, sample styling, inline scripts, inline styles, placeholder tutorial sections, or framework examples unless the Request Contract asks for them.",
        "Add concise educational comments inside the code only where they clarify intent. Keep comments direct and objective.",
        `Return at most ${MAX_SHADOW_FILES} files.`,
      ].join("\n\n"),
    },
    {
      role: "user",
      content: [
        `Request Contract:\n${JSON.stringify(contract, null, 2)}`,
        context ? `Context:\n${context}` : undefined,
        recentMessages.length
          ? `Recent conversation for background only, not for overriding the Request Contract:\n${formatRecentMessages(recentMessages)}`
          : undefined,
      ].filter(Boolean).join("\n\n"),
    },
  ];
}

export function buildShadowContractMessages(
  request: ShadowCodeRequest,
): AIMessage[] {
  const recentMessages = request.recentMessages
    .filter((message) => message.role === "user" || message.role === "assistant")
    .slice(-4);

  return [
    {
      role: "system",
      content: [
        "You are Nav's request contract extractor for Shadow Mode.",
        getCurrentDatePrompt(),
        getResponseLanguageInstruction(request.goal),
        "Do not answer the user and do not generate code.",
        "Extract the latest user intent into a compact JSON contract for a later code generator.",
        "Shadow Mode, modo shadow, and aba shadow are UI delivery controls for read-only drafts. They are not implementation topics and must not become browser Shadow DOM unless the user explicitly asks for Shadow DOM, attachShadow, or shadowRoot.",
        "Preserve the user's exact scope. If the user says only/apenas/somente/só/just/only, record that as a constraint in natural language.",
        "Do not infer companion files, styles, scripts, frameworks, demos, or explanations unless the user requested them.",
        "Return strict JSON only with this schema:",
        '{"implementationGoal":"clean implementation request","constraints":["hard user constraints"],"nonGoals":["things explicitly or implicitly out of scope"],"deliveryModeNote":"short note about Shadow Mode delivery"}',
      ].join("\n\n"),
    },
    {
      role: "user",
      content: [
        `Latest user message:\n${request.goal}`,
        recentMessages.length
          ? `Recent conversation:\n${formatRecentMessages(recentMessages)}`
          : undefined,
      ].filter(Boolean).join("\n\n"),
    },
  ];
}

export function parseShadowRequestContract(
  content: string,
  fallbackGoal: string,
): ShadowRequestContract {
  const parsed = JSON.parse(extractJsonObject(content)) as Partial<
    Record<keyof ShadowRequestContract, unknown>
  >;
  const implementationGoal = typeof parsed.implementationGoal === "string" &&
      parsed.implementationGoal.trim()
    ? parsed.implementationGoal.trim().slice(0, 1_000)
    : fallbackGoal.trim();

  return {
    implementationGoal,
    constraints: sanitizeContractList(parsed.constraints),
    nonGoals: sanitizeContractList(parsed.nonGoals),
    deliveryModeNote: typeof parsed.deliveryModeNote === "string" &&
        parsed.deliveryModeNote.trim()
      ? parsed.deliveryModeNote.trim().slice(0, 400)
      : "Shadow Mode is read-only delivery; no workspace files are applied.",
  };
}

export function parseShadowCodeDraft(content: string): ShadowCodeDraft {
  const parsed = JSON.parse(extractJsonObject(content)) as Partial<ShadowCodeDraft>;
  const summary = typeof parsed.summary === "string" && parsed.summary.trim()
    ? parsed.summary.trim().slice(0, 400)
    : "Shadow draft generated.";

  if (!Array.isArray(parsed.files) || !parsed.files.length) {
    throw new Error("Shadow response did not include any files.");
  }

  const files = parsed.files.slice(0, MAX_SHADOW_FILES).map(parseShadowFile);

  return {
    summary,
    files,
  };
}

function createFallbackShadowRequestContract(
  request: ShadowCodeRequest,
): ShadowRequestContract {
  return {
    implementationGoal: request.goal.trim(),
    constraints: [],
    nonGoals: [],
    deliveryModeNote: "Shadow Mode is read-only delivery; no workspace files are applied.",
  };
}

function sanitizeContractList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, MAX_CONTRACT_ITEMS)
    .map((item) => item.slice(0, 300));
}

function parseShadowFile(value: unknown): ShadowCodeFile {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Each shadow file must be an object.");
  }

  const record = value as Record<string, unknown>;
  const path = typeof record.path === "string"
    ? sanitizeShadowPath(record.path)
    : "";
  const content = typeof record.content === "string"
    ? record.content
    : "";
  const language = typeof record.language === "string" && record.language.trim()
    ? record.language.trim().slice(0, 60)
    : undefined;

  if (!path) {
    throw new Error("Each shadow file requires a safe relative path.");
  }

  if (!content.trim()) {
    throw new Error(`Shadow file ${path} has empty content.`);
  }

  if (content.includes("\u0000")) {
    throw new Error(`Shadow file ${path} contains binary content.`);
  }

  return {
    path,
    language,
    content: content.length > MAX_SHADOW_FILE_CHARS
      ? `${content.slice(0, MAX_SHADOW_FILE_CHARS)}\n/* Shadow draft truncated. */\n`
      : content,
  };
}

function sanitizeShadowPath(value: string): string {
  const normalized = value.trim().replace(/\\/g, "/");

  if (
    !normalized ||
    normalized.startsWith("/") ||
    /^[a-zA-Z]:\//.test(normalized) ||
    normalized.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    return "";
  }

  return normalized.slice(0, 240);
}

function extractJsonObject(content: string): string {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? content;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");

  if (start === -1 || end <= start) {
    throw new Error("Shadow response did not contain a JSON object.");
  }

  return candidate.slice(start, end + 1);
}

function formatRecentMessages(messages: AIMessage[]): string {
  return messages
    .map((message, index) =>
      `Message ${index + 1} (${message.role}):\n${message.content}`
    )
    .join("\n\n");
}
