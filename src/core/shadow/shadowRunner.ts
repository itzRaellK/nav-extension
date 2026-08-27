import { AIMessage, AIProvider } from "../../providers/aiProvider";
import { getCurrentDatePrompt } from "../agent/agentPromptTime";
import { stripModeHints } from "../conversationModeHints";
import { getResponseLanguageInstruction } from "../responseLanguage";

const MAX_SHADOW_FILES = 1;
const MAX_SHADOW_FILE_CHARS = 120_000;
const MAX_CONTRACT_ITEMS = 8;
const MAX_SHADOW_REPAIR_CHARS = 80_000;

export interface ShadowCodeFile {
  path: string;
  language?: string;
  content: string;
}

export interface ShadowCodeDraft {
  summary: string;
  guidance: string[];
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
  const contract = createShadowRequestContract(request);
  const messages = buildShadowCodeMessages(request, contract);
  const response = await provider.chat({
    messages,
    latencyPreference: "fast",
    signal: request.signal,
  });

  try {
    return parseShadowCodeDraft(response.content);
  } catch (error) {
    const repaired = await provider.chat({
      messages: buildShadowRepairMessages(
        request,
        contract,
        response.content,
        error,
      ),
      latencyPreference: "fast",
      signal: request.signal,
    });

    try {
      return parseShadowCodeDraft(repaired.content);
    } catch (repairError) {
      throw new Error(
        `Shadow response was invalid and automatic repair failed: ${
          getErrorMessage(repairError)
        }`,
      );
    }
  }
}

export function createShadowRequestContract(
  request: ShadowCodeRequest,
): ShadowRequestContract {
  const goal = request.goal.trim();
  const implementationGoal = stripShadowDeliveryWords(goal) || goal;
  const constraints = extractLocalShadowConstraints(goal);
  const nonGoals = explicitlyRequestsBrowserShadowDom(goal)
    ? []
    : ["Browser Shadow DOM, attachShadow, and shadowRoot implementations."];

  return {
    implementationGoal: implementationGoal.slice(0, 1_000),
    constraints,
    nonGoals,
    deliveryModeNote: "Shadow Mode is read-only delivery; no workspace files are applied.",
  };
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
        "Act as a senior developer and evidence-grounded study companion.",
        getCurrentDatePrompt(),
        getResponseLanguageInstruction(request.goal),
        "Generate one focused read-only study draft. Never claim files were edited, created, saved, applied, patched, or changed in the workspace.",
        "Always write the requested code. Do not answer only with concepts, plans, or advice.",
        "Use explanatory comments for study, not decorative tutorial narration: explain why non-obvious lines, hooks, component types, props, or patterns exist.",
        "Avoid comments that merely restate obvious code, such as naming imports, assigning props, or saying that a component returns JSX.",
        "When repository context is present, mirror the existing stack, naming, imports, file boundaries, and code style.",
        "If essential context is missing, state the assumption in Guidance and still provide the best usable draft.",
        "Tutor rule: every Guidance claim about framework, library, runtime, or API behavior must be grounded in the provided context or clearly labeled as an assumption.",
        "When external documentation context is present, cite the source URLs in Guidance and separate documented behavior from implementation choices.",
        "Do not present external library behavior as fact when it is not evidenced by the request, repository context, or fetched documentation context. Prefer 'Assumo...' over confident claims.",
        "Keep Guidance audit-friendly: at most 3 bullets, focused on assumptions, integration points, and specific lines or choices in the draft.",
        "Write production-grade code for the detected stack, not tutorial-only code. Preserve native platform affordances, pass-through props/options, accessibility, error handling, loading/disabled states, cancellation/cleanup, and composition points when they apply.",
        "For reusable artifacts, expose the natural extension points a senior developer would expect: children/content slots, native attributes/options, className/style hooks, callbacks/events, dependency injection, or configuration objects as appropriate for the language/framework.",
        "Avoid brittle shortcuts: no placeholder-only output, no fake variants, no unused classes, no inline styles or hardcoded behavior unless requested or idiomatic for the stack, no narrow callback types when a native/event type exists, and no demo-only scaffolding unless the user asks for a demo.",
        "For UI components specifically, implement requested variants, sizes, states, and accessibility as real behavior. For hooks/services/utilities specifically, handle lifecycle, cleanup, errors, and typing/generics where relevant.",
        "You will receive a structured Request Contract extracted by a separate intent step. Follow that contract instead of reinterpreting delivery-mode words from the raw conversation.",
        "Shadow Mode is this extension's read-only draft mode. Do not interpret shadow mode, modo shadow, or aba shadow as browser Shadow DOM unless the Request Contract explicitly asks for browser Shadow DOM.",
        "The user must copy code manually to learn. Do not include apply instructions, patch instructions, or automation steps.",
        "Return Markdown only. Do not wrap the whole answer in JSON.",
        "Use this exact delivery shape:",
        "## Summary\nShort summary.\n\n## Guidance\n- Short study note.\n\n## Files\n```tsx file=relative/file.ext\ncomplete code with useful explanatory comments\n```",
        "Every code block that represents a file must include file=relative/path.ext in the opening fence.",
        "Do not escape code as a JSON string. Write normal fenced code blocks.",
        "Each file content must be complete enough to study or copy manually.",
        "Use the Guidance section for assumptions, where the code fits, and what the user should inspect next. Avoid broad teaching notes unless grounded in context.",
        "The current Goal is authoritative. Do not reuse older assistant assumptions that conflict with the latest user request.",
        "Generate only the smallest coherent artifact needed to satisfy the user's request.",
        "Focus on one file per Shadow run. If several files could be useful, choose the single most important file and mention the omitted companion files in Guidance only when necessary.",
        "Do not add companion files, framework structure, assets, configs, tests, styles, scripts, or extra modules just because they are common practice.",
        "Add extra files only when the user asks for them, the existing context requires them, or the requested code would be misleading or incomplete without them.",
        "Treat every item in constraints as a hard requirement. Treat every item in nonGoals as out of scope.",
        "Prefer the least surprising canonical form for the requested artifact. Do not include demo behavior, sample styling, inline scripts, inline styles, placeholder tutorial sections, or framework examples unless the Request Contract asks for them.",
        "Add concise explanatory comments inside the code only where they clarify intent, tradeoffs, or study-worthy details. Keep comments direct and objective.",
        `Return at most ${MAX_SHADOW_FILES} file(s).`,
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

export function buildShadowRepairMessages(
  request: ShadowCodeRequest,
  contract: ShadowRequestContract,
  invalidContent: string,
  parseError: unknown,
): AIMessage[] {
  const clippedContent = invalidContent.length > MAX_SHADOW_REPAIR_CHARS
    ? `${invalidContent.slice(0, MAX_SHADOW_REPAIR_CHARS)}\n[truncated]`
    : invalidContent;

  return [
    {
      role: "system",
      content: [
        "You are Nav Shadow Mode's Markdown repair step.",
        getCurrentDatePrompt(),
        getResponseLanguageInstruction(request.goal),
        "The previous Shadow draft was useful but could not be parsed.",
        "Return Markdown only. Do not wrap the whole answer in JSON.",
        "Required shape: ## Summary, ## Guidance bullet list, then ## Files with fenced code blocks.",
        "Every file code block must include file=relative/path.ext in the opening fence, for example ```tsx file=components/Button.tsx.",
        "Fix only the envelope and file fences unless the code cannot be recovered.",
        "Do not claim files were applied or changed in the workspace.",
      ].join("\n\n"),
    },
    {
      role: "user",
      content: [
        `Request Contract:\n${JSON.stringify(contract, null, 2)}`,
        `Parse error:\n${getErrorMessage(parseError)}`,
        `Unparseable Shadow output to repair:\n${clippedContent}`,
      ].join("\n\n"),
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
  const markdownDraft = tryParseShadowMarkdownDraft(content);

  if (markdownDraft) {
    return markdownDraft;
  }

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
    guidance: sanitizeGuidanceList(parsed.guidance),
    files,
  };
}

function tryParseShadowMarkdownDraft(content: string): ShadowCodeDraft | undefined {
  const files = extractMarkdownShadowFiles(content);

  if (!files.length) {
    return undefined;
  }

  const prose = stripMarkdownCodeBlocks(content);
  const summary = extractMarkdownSummary(prose);
  const guidance = extractMarkdownGuidance(prose);

  return {
    summary,
    guidance,
    files,
  };
}

function extractMarkdownShadowFiles(content: string): ShadowCodeFile[] {
  const files: ShadowCodeFile[] = [];
  const fencePattern = /```([^\n`]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;

  while ((match = fencePattern.exec(content)) && files.length < MAX_SHADOW_FILES) {
    const metadata = match[1]?.trim() ?? "";
    const filePath = extractFenceFilePath(metadata);

    if (!filePath) {
      continue;
    }

    const language = extractFenceLanguage(metadata);
    files.push(parseShadowFile({
      path: filePath,
      language,
      content: match[2] ?? "",
    }));
  }

  return files;
}

function extractFenceFilePath(metadata: string): string | undefined {
  const quoted = metadata.match(/\b(?:file|path|filename)=["']([^"']+)["']/i);
  const unquoted = metadata.match(/\b(?:file|path|filename)=([^\s]+)/i);
  const colon = metadata.match(/\b(?:file|path|filename):\s*([^\s]+)/i);

  return quoted?.[1] ?? unquoted?.[1] ?? colon?.[1];
}

function extractFenceLanguage(metadata: string): string | undefined {
  const firstToken = metadata.split(/\s+/).find(Boolean);

  if (!firstToken || /^(?:file|path|filename)[=:]/i.test(firstToken)) {
    return undefined;
  }

  return firstToken.slice(0, 60);
}

function stripMarkdownCodeBlocks(content: string): string {
  return content.replace(/```[^\n`]*\n[\s\S]*?```/g, "\n");
}

function extractMarkdownSummary(prose: string): string {
  const lines = prose
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const summaryIndex = lines.findIndex((line) => /^#{1,6}\s+summary\b/i.test(line));
  const summaryLine = summaryIndex >= 0
    ? lines.slice(summaryIndex + 1).find((line) =>
        !/^#{1,6}\s+/.test(line) && !/^[-*]\s+/.test(line)
      )
    : lines.find((line) => !/^#{1,6}\s+/.test(line) && !/^[-*]\s+/.test(line));

  return summaryLine?.slice(0, 400) ?? "Shadow draft generated.";
}

function extractMarkdownGuidance(prose: string): string[] {
  return sanitizeGuidanceList(
    prose
      .split(/\r?\n/)
      .map((line) => line.trim().match(/^[-*]\s+(.+)$/)?.[1])
      .filter((line): line is string => Boolean(line)),
  );
}

function createFallbackShadowRequestContract(
  request: ShadowCodeRequest,
): ShadowRequestContract {
  return createShadowRequestContract(request);
}

function stripShadowDeliveryWords(goal: string): string {
  return stripModeHints(goal);
}

function extractLocalShadowConstraints(goal: string): string[] {
  const constraints = [
    "Use the latest user message as the authoritative implementation scope.",
  ];

  if (/\b(?:apenas|somente|só|so|only|just)\b/i.test(goal)) {
    constraints.push(
      "Preserve the user's narrow scope; do not add unrequested companion files or demos.",
    );
  }

  return constraints.slice(0, MAX_CONTRACT_ITEMS);
}

function explicitlyRequestsBrowserShadowDom(goal: string): boolean {
  return /\b(?:shadow\s+dom|attachShadow|shadowRoot)\b/i.test(goal);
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

function sanitizeGuidanceList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((item) => item.slice(0, 240));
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

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatRecentMessages(messages: AIMessage[]): string {
  return messages
    .map((message, index) =>
      `Message ${index + 1} (${message.role}):\n${message.content}`
    )
    .join("\n\n");
}
