import { AIMessage, AIProvider, isAIProviderError } from "../../providers/aiProvider";
import { getCurrentDatePrompt } from "../agent/agentPromptTime";
import { stripModeHints } from "../conversationModeHints";
import { getResponseLanguageInstruction } from "../responseLanguage";

import {
  assessShadowCodeDraft,
  resolveShadowTeachingDepth,
  type ShadowDraftAssessment,
  type ShadowTeachingDepth,
} from "./shadowTutor";

const MAX_SHADOW_FILES = 8;
const MAX_SHADOW_TOTAL_CHARS = 360_000;
const MAX_SHADOW_NOTE_CHARS = 80_000;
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
  pending?: string[];
  assessment?: ShadowDraftAssessment;
}

export interface ShadowCodeRequest {
  goal: string;
  modelContext?: string;
  recentMessages: AIMessage[];
  signal?: AbortSignal;
  teachingDepth?: ShadowTeachingDepth;
  onProgress?(stage: "generating" | "repairing"): void | Promise<void>;
}

export interface ShadowRequestContract {
  implementationGoal: string;
  constraints: string[];
  nonGoals: string[];
  deliveryModeNote: string;
  teachingDepth?: ShadowTeachingDepth;
}

export async function createShadowCodeDraft(
  provider: AIProvider,
  request: ShadowCodeRequest,
): Promise<ShadowCodeDraft> {
  const contract = createShadowRequestContract(request);
  const messages = buildShadowCodeMessages(request, contract);
  request.signal?.throwIfAborted();
  await request.onProgress?.("generating");
  request.signal?.throwIfAborted();
  const response = await provider.chat({
    messages,
    latencyPreference: "fast",
    signal: request.signal,
  });
  request.signal?.throwIfAborted();

  let originalDraft: ShadowCodeDraft | undefined;
  let failure: unknown;
  try {
    originalDraft = parseShadowCodeDraft(response.content);
    originalDraft.assessment = assessShadowCodeDraft(originalDraft, request.goal);
    if (originalDraft.assessment.status === "study_draft") {
      return originalDraft;
    }
    failure = new Error(originalDraft.assessment.issues.map((issue) => issue.message).join("\n"));
  } catch (error) {
    failure = error;
  }

  // One correction covers malformed delivery and explicitly incomplete code.
  try {
    request.signal?.throwIfAborted();
    await request.onProgress?.("repairing");
    request.signal?.throwIfAborted();
    const repaired = await provider.chat({
      messages: buildShadowRepairMessages(request, contract, response.content, failure),
      latencyPreference: "fast",
      signal: request.signal,
    });
    request.signal?.throwIfAborted();
    const draft = parseShadowCodeDraft(repaired.content);
    draft.assessment = assessShadowCodeDraft(draft, request.goal);
    if (originalDraft?.files.some((file) => !draft.files.some((replacement) => replacement.path === file.path))) {
      throw new ShadowRepairArtifactLossError();
    }
    return draft;
  } catch (error) {
    request.signal?.throwIfAborted();
    if (originalDraft) {
      originalDraft.assessment!.issues.push({
        code: "repair_unavailable",
        message: formatShadowRepairFailure(error),
      });
      return originalDraft;
    }
    throw new Error(`Shadow response was invalid and automatic repair failed: ${getErrorMessage(error)}`);
  }
}

class ShadowRepairArtifactLossError extends Error {}

export function formatShadowRepairFailure(error: unknown): string {
  const reason = error instanceof ShadowRepairArtifactLossError
    ? "a resposta corrigida omitiu ou renomeou um arquivo da primeira entrega"
    : isAIProviderError(error)
      ? ({ timeout: "tempo limite do provedor", rate_limit: "limite de chamadas do provedor", network: "falha de conexão com o provedor", empty_response: "resposta vazia do provedor" } as Record<string, string>)[error.category] ?? "falha do provedor"
      : error instanceof SyntaxError || (error instanceof Error && /Shadow|shadow/.test(error.message))
        ? "formato inválido ou incompleto da resposta corrigida"
        : "falha não classificada na correção";
  return `Correção automática não concluída: ${reason}. O rascunho parcial foi preservado para estudo.`;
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
    implementationGoal: checkedText(implementationGoal, 16_000, "Shadow goal"),
    constraints,
    nonGoals,
    teachingDepth: request.teachingDepth ?? resolveShadowTeachingDepth(goal),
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
        "Generate coherent read-only code drafts for study. Never claim files were edited, created, saved, applied, patched, or changed in the workspace.",
        "Always write the requested code, complete enough to study and copy manually. Do not answer only with advice or declarations when behavior was requested.",
        "Act as a tutor for ANY language, framework, API or database. Teach the mental model and how the pieces connect, not just syntax. Use explanatory comments for study: explain purpose, inputs, outputs, decisions, lifecycle and important failure modes.",
        "Explain unfamiliar concepts at first use; avoid comments that merely restate obvious code or repeat the same glossary at every line. Keep code technically sound and idiomatic; useful learning comments may be longer than production comments.",
        "The code itself is the teaching material. Place explanations next to the relevant modules, types, functions and important statements, using the language's valid comment/docstring syntax. Explain what each responsibility solves, what inputs it receives (types, meaning and units when relevant), what it returns or changes, why the approach is used and how it connects to the other pieces. Explain important parameters and non-obvious constructs at first use. Never break a format that does not support comments, such as strict JSON; put its necessary explanation in brief chat notes instead.",
        "Do not generate a separate study guide, tutorial Markdown file, glossary, exercises, quizzes or coverage worksheet unless the user explicitly requests that artifact. Do not move explanations out of the code into a separate lesson. Markdown requested as the actual task output remains valid.",
        "When repository context is relevant to the requested subject, mirror the existing stack, naming, imports, file boundaries, and code style. Explicitly requested language, technology and version take precedence over unrelated workspace code. The current Goal is authoritative over older conversation assumptions.",
        "Tutor rule: every claim about framework, library, runtime, API behavior or version compatibility must be grounded in supplied context or clearly labeled as an assumption. Cite only source URLs actually supplied as fetched evidence. Search snippets and unavailable sources do not verify API behavior.",
        "Separate documented behavior, implementation choices and assumptions. Never claim compilation, execution, compatibility or successful tests that did not happen. Describe validation as steps the learner can perform and expected results, not observed results.",
        "Follow the structured Request Contract. Shadow Mode/modo shadow is read-only delivery, not browser Shadow DOM unless explicitly requested. The user copies code manually; do not include apply instructions, patches, workspace write tools or automatic execution.",
        "Generate only the smallest coherent artifact set that satisfies the request. A single artifact stays single when sufficient or explicitly requested. Add necessary companion files when behavior would otherwise be incomplete; do not add unrelated scaffolding, demos or dependencies.",
        "Cover ALL requested behaviors, including states, dependencies and editor/runtime configuration. State consequential assumptions (for example hold versus toggle) explicitly in relevant comments or brief integration notes. Report missing requested code under an optional Pending heading instead of promising a complete system. Manual external setup is an integration note, not missing code.",
        "Write production-grade code for the detected stack. Preserve native platform affordances, pass-through props/options, accessibility, lifecycle/cleanup, error handling and composition points when relevant. Avoid placeholder-only output, fake variants, unused classes, invented APIs, inline styles or demo-only scaffolding unless requested or idiomatic.",
        `Teaching depth: ${contract.teachingDepth ?? "guided"}. essential: key comments; guided: comments explaining responsibilities, inputs/outputs, data/control flow and decisions; deep: expand those same inline explanations with first-use concepts, tradeoffs and failure cases. Depth changes the detail of the comments, not the number of tutorial artifacts. Respect explicit requests for code only or fewer comments. Never omit necessary implementation to make room for prose.`,
        "Return Markdown only, not escaped JSON. Use ## Summary for a short factual summary, optional ## Guidance for brief necessary integration/configuration notes or consequential assumptions, optional ## Pending only for genuinely missing requested code, and ## Files for the actual artifacts. Contents must use the user's language. No other pedagogical sections are required. Do not repeat the code explanations in Guidance.",
        "Before returning, cross-check comments and integration notes against the exact delivered code: do not promise log messages or validation behavior that the code lacks; do not invert axes both in configuration and in code; do not claim a camera, lifecycle hook, guard or state is implemented when only an include or declaration exists. Remove empty demonstration methods and unrelated includes. Without fetched version-specific documentation, label integration choices as assumptions rather than inventing editor menu paths, defaults or native guarantees.",
        "Each code block representing a file must use file=relative/path.ext in its opening fence, for example ```cpp file=src/Character.cpp. Include complete code with explanations in comments. Put ALL file blocks under ## Files at the end. A small integration snippet in Guidance must not have file metadata.",
        "If a dependency/config file already exists but its full content is unavailable, show a clearly scoped integration snippet in Guidance instead of inventing a replacement file. Do not promise omitted companion files exist in the output.",
        "If the response budget cannot fit the requested code, deliver coherent files and identify missing code in Pending. Never silently truncate a file or call a partial draft complete.",
        "Treat constraints as hard requirements and nonGoals as out of scope.",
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
  checkedText(invalidContent, MAX_SHADOW_REPAIR_CHARS, "Shadow repair input");
  const generationInstructions = buildShadowCodeMessages(request, contract)[0]!.content;

  return [
    {
      role: "system",
      content: [
        "You are Nav Shadow Mode's Markdown repair step.",
        getCurrentDatePrompt(),
        getResponseLanguageInstruction(request.goal),
        generationInstructions,
        "The previous draft was malformed or structurally incomplete. Repair the listed problems in ONE complete replacement response.",
        "Return Markdown only. Do not wrap the whole answer in JSON.",
        "Preserve all useful code and inline explanations. Supply every required companion file without adding a separate study guide. Mark unresolved requested code explicitly in Pending.",
        "Every file code block must include file=relative/path.ext in the opening fence, for example ```tsx file=components/Button.tsx.",
        "For parse-only problems, fix only the envelope and file fences unless content cannot be recovered. For completeness problems, fill the missing code without expanding the requested scope.",
        "Do not claim files were applied or changed in the workspace.",
      ].join("\n\n"),
    },
    {
      role: "user",
      content: [
        `Request Contract:\n${JSON.stringify(contract, null, 2)}`,
        `Parse error:\n${getErrorMessage(parseError)}`,
        `Unparseable Shadow output to repair:\n${invalidContent}`,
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
        "Preserve necessary companion files and teaching scope without adding unrelated scaffolding or demos.",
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
    ? checkedText(parsed.implementationGoal.trim(), 16_000, "Shadow goal")
    : fallbackGoal.trim();

  return {
    implementationGoal,
    ...(parsed.teachingDepth === "essential" || parsed.teachingDepth === "guided" || parsed.teachingDepth === "deep" ? { teachingDepth: parsed.teachingDepth } : {}),
    constraints: sanitizeContractList(parsed.constraints),
    nonGoals: sanitizeContractList(parsed.nonGoals),
    deliveryModeNote: typeof parsed.deliveryModeNote === "string" &&
        parsed.deliveryModeNote.trim()
      ? checkedText(parsed.deliveryModeNote.trim(), 4_000, "Shadow delivery note")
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
    ? checkedText(parsed.summary.trim(), 4_000, "Shadow summary")
    : "Shadow draft generated.";

  if (!Array.isArray(parsed.files) || !parsed.files.length) {
    throw new Error("Shadow response did not include any files.");
  }

  const files = validateShadowFiles(parsed.files.map(parseShadowFile));

  return {
    summary,
    guidance: sanitizeGuidanceList(parsed.guidance),
    files,
    pending: sanitizeGuidanceList(parsed.pending),
  };
}

function tryParseShadowMarkdownDraft(content: string): ShadowCodeDraft | undefined {
  const files = extractMarkdownShadowFiles(content);

  if (!files.length) {
    return undefined;
  }

  const prose = stripMarkdownCodeBlocks(content);
  const summary = extractMarkdownSummary(prose);
  // Keep small configuration snippets in chat, without turning them into artifacts.
  const guidance = extractMarkdownNotes(content, "Guidance");

  return {
    summary,
    guidance,
    files,
    pending: extractMarkdownNotes(prose, "Pending"),
  };
}

interface ShadowFence {
  metadata: string;
  content: string;
  start: number;
  end: number;
}

function readShadowFences(content: string): ShadowFence[] {
  const fences: ShadowFence[] = [];
  const lines = content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let offset = 0;
  let open: { marker: string; metadata: string; start: number; bodyStart: number } | undefined;
  for (const line of lines) {
    const match = line.replace(/\r?\n$/, "").match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
    if (!open && match) {
      open = { marker: match[1]!, metadata: match[2]!.trim(), start: offset, bodyStart: offset + line.length };
    } else if (open && match && match[1]![0] === open.marker[0] && match[1]!.length >= open.marker.length && !match[2]!.trim()) {
      fences.push({ metadata: open.metadata, content: content.slice(open.bodyStart, offset), start: open.start, end: offset + line.length });
      open = undefined;
    }
    offset += line.length;
  }
  if (open) {
    throw new Error("Shadow response contains an unfinished code fence; output may be incomplete.");
  }
  return fences;
}

function extractMarkdownShadowFiles(content: string): ShadowCodeFile[] {
  return validateShadowFiles(readShadowFences(content)
    .filter((fence) => extractFenceFilePath(fence.metadata))
    .map((fence) => parseShadowFile({
      path: extractFenceFilePath(fence.metadata),
      language: extractFenceLanguage(fence.metadata),
      content: fence.content,
    })), false);
}

function validateShadowFiles(files: ShadowCodeFile[], requireFiles = true): ShadowCodeFile[] {
  if (files.length > MAX_SHADOW_FILES) {
    throw new Error(`Shadow supports at most ${MAX_SHADOW_FILES} files; split the study into coherent units.`);
  }
  if (requireFiles && !files.length) {
    throw new Error("Shadow response did not include any files.");
  }
  const paths = new Set<string>();
  for (const file of files) {
    const key = file.path.toLowerCase();
    if (paths.has(key)) {
      throw new Error(`Duplicate Shadow path: ${file.path}`);
    }
    paths.add(key);
  }
  if (files.reduce((total, file) => total + file.content.length, 0) > MAX_SHADOW_TOTAL_CHARS) {
    throw new Error("Shadow study exceeds the total code size limit; split it into smaller units.");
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
  let prose = content;
  for (const fence of readShadowFences(content).reverse()) {
    prose = prose.slice(0, fence.start) + "\n" + prose.slice(fence.end);
  }
  return prose;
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

  return checkedText(summaryLine ?? "Shadow draft generated.", 4_000, "Shadow summary");
}

function extractMarkdownNotes(content: string, heading: "Guidance" | "Pending"): string[] {
  // Fence contents may themselves contain Markdown headings or list markers.
  const fences = readShadowFences(content);
  const masked = content.split("");
  for (const fence of fences) {
    for (let i = fence.start; i < fence.end; i++) {
      if (masked[i] !== "\n" && masked[i] !== "\r") { masked[i] = " "; }
    }
  }
  const match = new RegExp(`^[ \\t]*## ${heading}[^\\S\\r\\n]*\\r?\\n([\\s\\S]*?)(?=^[ \\t]*## |$(?![\\s\\S]))`, "mi").exec(masked.join(""));
  if (!match) { return []; }
  const start = match.index + match[0].length - match[1]!.length;
  const section = content.slice(start, start + match[1]!.length);
  const boundaries = [0];
  for (const boundary of match[1]!.matchAll(/\n(?=[ \t]*[-*] )/g)) {
    boundaries.push(boundary.index! + 1);
  }
  boundaries.push(section.length);
  return sanitizeGuidanceList(boundaries.slice(0, -1).map((offset, index) =>
    section.slice(offset, boundaries[index + 1]).trim().replace(/^[-*]\s+/, "")
  ));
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
    .map((item) => checkedText(item, 4_000, "Shadow constraint"));
}

function sanitizeGuidanceList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => checkedText(item, MAX_SHADOW_NOTE_CHARS, "Shadow guidance"));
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
    content: checkedText(content, MAX_SHADOW_FILE_CHARS, "Shadow file"),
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

  return normalized.length > 240 || /[<>:"|?*\u0000-\u001f]/.test(normalized) ? "" : normalized;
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

function checkedText(value: string, limit: number, label: string): string {
  if (value.length > limit) {
    throw new Error(`${label} exceeds ${limit} characters; split the study into smaller units.`);
  }
  return value;
}
