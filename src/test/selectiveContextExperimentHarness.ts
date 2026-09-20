import { AIMessage, AIProvider } from "../providers/aiProvider";
import {
  AgentStep,
  AgentTool,
  AgentToolContext,
  AgentToolResult,
} from "../core/agent/agentTypes";

export type SelectiveContextVariant = "A" | "B" | "C";

export const CONTEXT_GAP_TOOL_NAME = "context.requestExpansion";

export const CONTEXT_GAP_POLICY_INSTRUCTION = [
  "Experimental context policy C is active.",
  `When a concrete decision lacks evidence, call ${CONTEXT_GAP_TOOL_NAME} with type=context_gap, a specific question, neededFor, and bounded hints.`,
  "Use ordinary workspace and NavBrain tools normally. Do not declare a gap when the evidence is already present or merely to explore broadly.",
  "A rejected declaration is evidence; revise only if the rejection identifies a genuinely different missing fact.",
].join(" ");

export interface ExperimentalContextSelection {
  initialContext: string;
  policyInstruction?: string;
}

export function selectExperimentalContext(options: {
  variant: SelectiveContextVariant;
  wideContext: string;
  focusedContext: string;
}): ExperimentalContextSelection {
  return options.variant === "A"
    ? { initialContext: options.wideContext }
    : {
        initialContext: options.focusedContext,
        policyInstruction: options.variant === "C"
          ? CONTEXT_GAP_POLICY_INSTRUCTION
          : undefined,
      };
}

export function createExperimentalPolicyProvider(
  provider: AIProvider,
  variant: SelectiveContextVariant,
): AIProvider {
  if (variant !== "C") {
    return provider;
  }

  return {
    supportsNativeTools: provider.supportsNativeTools,
    capabilities: provider.capabilities,
    chat: (request) => provider.chat({
      ...request,
      messages: prependPolicyInstruction(request.messages),
    }),
  };
}

function prependPolicyInstruction(messages: AIMessage[]): AIMessage[] {
  const first = messages[0];
  if (first?.role === "system") {
    return [{ ...first, content: `${CONTEXT_GAP_POLICY_INSTRUCTION}\n\n${first.content}` }, ...messages.slice(1)];
  }
  return [{ role: "system", content: CONTEXT_GAP_POLICY_INSTRUCTION }, ...messages];
}

export interface ContextGapDeclaration {
  type: "context_gap";
  question: string;
  neededFor: string;
  hints: string[];
}

export interface ContextExpansionCandidate {
  path: string;
  sha256: string;
  content: string;
  startLine?: number;
  endLine?: number;
}

export interface ContextGapRetrievalHost {
  retrieve(
    declaration: ContextGapDeclaration,
    context: AgentToolContext,
  ): Promise<{
    query: string;
    candidates: ContextExpansionCandidate[];
    operations?: Array<{
      tool: "navbrain.search" | "workspace.searchText" | "workspace.readFile";
      query?: string;
      path?: string;
      isError: boolean;
    }>;
  }>;
}

export type ContextGapRejectionCategory =
  | "evidence_present"
  | "vague_request"
  | "unrelated_to_task"
  | "duplicate_without_new_evidence"
  | "outside_read_scope"
  | "budget_exhausted";

export interface ContextGapRecord {
  id: string;
  sequence: number;
  declaration: ContextGapDeclaration;
  validation: "accepted" | "rejected";
  rejectionCategory?: ContextGapRejectionCategory;
  query?: string;
  sources: Array<{
    path: string;
    sha256: string;
    chars: number;
    startLine?: number;
    endLine?: number;
  }>;
  retrievalCalls: Array<{
    tool: "navbrain.search" | "workspace.searchText" | "workspace.readFile";
    query?: string;
    path?: string;
    isError: boolean;
  }>;
  expandedChars: number;
  outcome: "pending" | "resolved" | "repeated" | "abandoned";
}

export interface ContextGapControllerOptions {
  goal: string;
  initialContext: string;
  host: ContextGapRetrievalHost;
  maxDeclarations?: number;
  maxExpansionChars?: number;
  maxSourcesPerExpansion?: number;
}

export interface ContextGapController {
  tool: AgentTool;
  observeToolResult(
    toolName: string,
    input: unknown,
    result: AgentToolResult,
  ): void;
  finalize(steps: AgentStep[]): void;
  snapshot(): {
    declarations: number;
    accepted: number;
    rejected: number;
    expandedChars: number;
    managedRetrievalCalls: number;
    records: ContextGapRecord[];
  };
}

export interface ContextEvidenceTraceEvent {
  index: number;
  tool: string;
  query?: string;
  path?: string;
  paths?: string[];
  sha256?: string;
  contextGapId?: string;
  contextGapAccepted?: boolean;
  question?: string;
  neededFor?: string;
  hints?: string[];
  isError: boolean;
}

export function summarizeContextEvidenceTrace(
  steps: AgentStep[],
): ContextEvidenceTraceEvent[] {
  return steps.flatMap((step) => {
    if (step.decision.type !== "tool") {return [];}
    const input = getObject(step.decision.input);
    const metadata = step.observation?.metadata ?? {};
    const query = getString(input?.query) ?? getString(metadata.query);
    const filePath = getString(metadata.path) ?? getString(input?.path);
    const sha256 = getString(metadata.sha256);
    const paths = getStringArray(metadata.paths);
    return [{
      index: step.index,
      tool: step.decision.name,
      query,
      path: filePath,
      paths: paths.length ? paths : mutationPaths(step.decision.name, input),
      sha256,
      contextGapId: getString(metadata.contextGapId),
      contextGapAccepted: typeof metadata.accepted === "boolean"
        ? metadata.accepted
        : undefined,
      question: getString(input?.question),
      neededFor: getString(input?.neededFor),
      hints: getStringArray(input?.hints),
      isError: step.observation?.isError === true,
    }];
  });
}

export function createContextGapController(
  options: ContextGapControllerOptions,
): ContextGapController {
  const maxDeclarations = options.maxDeclarations ?? 3;
  const maxExpansionChars = options.maxExpansionChars ?? 12_000;
  const maxSources = options.maxSourcesPerExpansion ?? 3;
  const records: ContextGapRecord[] = [];
  const observedFiles = new Map<string, string>();
  const acceptedSignatures = new Set<string>();
  let expandedChars = 0;

  const reject = (
    declaration: ContextGapDeclaration,
    category: ContextGapRejectionCategory,
  ): AgentToolResult => {
    const record: ContextGapRecord = {
      id: `gap-${records.length + 1}`,
      sequence: records.length + 1,
      declaration,
      validation: "rejected",
      rejectionCategory: category,
      sources: [],
      retrievalCalls: [],
      expandedChars: 0,
      outcome: category === "duplicate_without_new_evidence" ? "repeated" : "abandoned",
    };
    records.push(record);
    return {
      content: JSON.stringify({
        type: "ContextGapRejected",
        id: record.id,
        category,
      }),
      metadata: {
        contextGap: true,
        contextGapId: record.id,
        accepted: false,
        rejectionCategory: category,
      },
    };
  };

  const tool: AgentTool = {
    name: CONTEXT_GAP_TOOL_NAME,
    description: "Declare one specific missing fact needed for the current task. The experimental runtime validates it and may inject a bounded ContextExpansion using ordinary lexical search and file reads.",
    risk: "read",
    effects: { files: "read" },
    approvalPolicy: "auto",
    idempotent: false,
    concurrency: "exclusive",
    observationKind: "file-snapshot",
    inputSchema: {
      type: "object",
      required: ["type", "question", "neededFor", "hints"],
      properties: {
        type: { type: "string", enum: ["context_gap"] },
        question: { type: "string", minLength: 12 },
        neededFor: { type: "string", minLength: 8 },
        hints: {
          type: "array",
          minItems: 1,
          maxItems: 5,
          items: { type: "string", minLength: 1 },
        },
      },
      additionalProperties: false,
    },
    getActivity: () => ({
      kind: "retrieval",
      label: "Validando lacuna de contexto…",
    }),
    execute: async (input, context) => {
      const declaration = parseDeclaration(input);
      const rejection = validateDeclaration({
        declaration,
        goal: options.goal,
        initialContext: options.initialContext,
        records,
        observedFiles,
        expandedChars,
        maxDeclarations,
        maxExpansionChars,
        acceptedSignatures,
      });
      if (rejection) {
        return reject(declaration, rejection);
      }

      const signature = declarationSignature(declaration);
      acceptedSignatures.add(signature);
      const retrieved = await options.host.retrieve(declaration, context);
      let remaining = maxExpansionChars - expandedChars;
      const selected: Array<ContextExpansionCandidate & { selectedContent: string }> = [];
      for (const candidate of uniqueCandidates(retrieved.candidates).slice(0, maxSources)) {
        if (remaining <= 0) {break;}
        const selectedContent = candidate.content.slice(0, remaining);
        if (!selectedContent) {continue;}
        selected.push({ ...candidate, selectedContent });
        remaining -= selectedContent.length;
      }
      const record: ContextGapRecord = {
        id: `gap-${records.length + 1}`,
        sequence: records.length + 1,
        declaration,
        validation: "accepted",
        query: retrieved.query,
        sources: selected.map((candidate) => ({
          path: candidate.path,
          sha256: candidate.sha256,
          chars: candidate.selectedContent.length,
          startLine: candidate.startLine,
          endLine: candidate.endLine,
        })),
        retrievalCalls: retrieved.operations?.map((operation) => ({ ...operation })) ?? [],
        expandedChars: selected.reduce((sum, candidate) => sum + candidate.selectedContent.length, 0),
        outcome: "pending",
      };
      expandedChars += record.expandedChars;
      records.push(record);
      for (const source of record.sources) {observedFiles.set(normalizePath(source.path), source.sha256);}
      return {
        content: [
          JSON.stringify({
            type: "ContextExpansion",
            id: record.id,
            question: declaration.question,
            query: retrieved.query,
            sources: record.sources,
          }),
          ...selected.map((candidate) => [
            `SOURCE ${candidate.path} sha256=${candidate.sha256}`,
            candidate.selectedContent,
          ].join("\n")),
        ].join("\n\n"),
        metadata: {
          contextGap: true,
          contextGapId: record.id,
          accepted: true,
          query: retrieved.query,
          paths: record.sources.map((source) => source.path),
          shas: record.sources.map((source) => source.sha256),
          expandedChars: record.expandedChars,
        },
      };
    },
  };

  return {
    tool,
    observeToolResult: (toolName, input, result) => {
      if (toolName !== "workspace.readFile" && toolName !== "workspace.readRange") {return;}
      const metadata = result.metadata ?? {};
      const parsedInput = getObject(input);
      const filePath = getString(metadata.path) ?? getString(parsedInput?.path);
      const sha256 = getString(metadata.sha256);
      if (filePath && sha256 && !result.isError) {observedFiles.set(normalizePath(filePath), sha256);}
    },
    finalize: (steps) => {
      for (const record of records) {
        if (record.validation !== "accepted" || record.outcome !== "pending") {continue;}
        const gapStep = steps.find((step) => step.observation?.metadata?.contextGapId === record.id);
        const usedBeforeMutation = gapStep && steps.some((step) =>
          step.index > gapStep.index &&
          step.decision.type === "tool" &&
          isMutationTool(step.decision.name) &&
          !step.observation?.isError
        );
        record.outcome = usedBeforeMutation ? "resolved" : "abandoned";
      }
    },
    snapshot: () => ({
      declarations: records.length,
      accepted: records.filter((record) => record.validation === "accepted").length,
      rejected: records.filter((record) => record.validation === "rejected").length,
      expandedChars,
      managedRetrievalCalls: records.reduce((sum, record) => sum + record.retrievalCalls.length, 0),
      records: records.map((record) => ({
        ...record,
        declaration: { ...record.declaration, hints: [...record.declaration.hints] },
        sources: record.sources.map((source) => ({ ...source })),
        retrievalCalls: record.retrievalCalls.map((operation) => ({ ...operation })),
      })),
    }),
  };
}

export function wrapToolsForContextObservation(
  tools: AgentTool[],
  controller: ContextGapController,
): AgentTool[] {
  return tools.map((tool) => ({
    ...tool,
    execute: async (input, context) => {
      const result = await tool.execute(input, context);
      controller.observeToolResult(tool.name, input, result);
      return result;
    },
  }));
}

function parseDeclaration(input: unknown): ContextGapDeclaration {
  const parsed = getObject(input);
  if (!parsed) {throw new Error("context_gap input must be an object.");}
  const type = getString(parsed.type);
  const question = getString(parsed.question);
  const neededFor = getString(parsed.neededFor);
  const hints = Array.isArray(parsed.hints)
    ? parsed.hints.map(getString).filter((value): value is string => Boolean(value))
    : [];
  if (type !== "context_gap" || !question || !neededFor || !hints.length) {
    throw new Error("context_gap requires type=context_gap, question, neededFor, and at least one hint.");
  }
  return { type, question, neededFor, hints: hints.slice(0, 5) };
}

function validateDeclaration(options: {
  declaration: ContextGapDeclaration;
  goal: string;
  initialContext: string;
  records: ContextGapRecord[];
  observedFiles: Map<string, string>;
  expandedChars: number;
  maxDeclarations: number;
  maxExpansionChars: number;
  acceptedSignatures: Set<string>;
}): ContextGapRejectionCategory | undefined {
  const { declaration } = options;
  if (options.records.length >= options.maxDeclarations || options.expandedChars >= options.maxExpansionChars) {
    return "budget_exhausted";
  }
  if (declaration.question.length < 12 || declaration.neededFor.length < 8 || !declaration.hints.length) {
    return "vague_request";
  }
  if (declaration.hints.some(isOutsideReadScopeHint)) {
    return "outside_read_scope";
  }
  const signature = declarationSignature(declaration);
  if (options.acceptedSignatures.has(signature)) {
    return "duplicate_without_new_evidence";
  }
  if (declaration.hints.some((hint) => {
    const hintedPath = getHintedPath(hint);
    return hintedPath ? options.observedFiles.has(normalizePath(hintedPath)) : false;
  })) {
    return "evidence_present";
  }
  const relevantText = `${options.goal}\n${options.initialContext}`;
  if (!hasRelevantOverlap(declaration, relevantText)) {
    return "unrelated_to_task";
  }
  return undefined;
}

function declarationSignature(declaration: ContextGapDeclaration): string {
  return normalizeText([
    declaration.question,
    declaration.neededFor,
    ...declaration.hints.slice().sort(),
  ].join(" "));
}

function hasRelevantOverlap(
  declaration: ContextGapDeclaration,
  relevantText: string,
): boolean {
  const relevant = new Set(tokens(relevantText));
  return tokens(`${declaration.question} ${declaration.neededFor} ${declaration.hints.join(" ")}`)
    .some((token) => relevant.has(token));
}

function tokens(value: string): string[] {
  const stop = new Set(["about", "antes", "como", "context", "contexto", "current", "editar", "file", "para", "qual", "sobre", "the", "this", "usar", "what"]);
  return normalizeText(value).split(/[^a-z0-9_.-]+/)
    .filter((token) => token.length >= 4 && !stop.has(token));
}

function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function getHintedPath(hint: string): string | undefined {
  const candidate = hint.split("#", 1)[0]?.trim().replace(/\\/g, "/");
  return candidate && /(?:^|\/)\.?[a-z0-9_-]+\.[a-z0-9]+$/i.test(candidate)
    ? candidate
    : undefined;
}

function isOutsideReadScopeHint(hint: string): boolean {
  const candidate = hint.trim().replace(/\\/g, "/");
  return candidate.startsWith("/") || /^[a-z]:\//i.test(candidate) || candidate.split("/").includes("..");
}

function uniqueCandidates(candidates: ContextExpansionCandidate[]): ContextExpansionCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${normalizePath(candidate.path)}@${candidate.sha256}`;
    if (seen.has(key)) {return false;}
    seen.add(key);
    return true;
  });
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").toLowerCase();
}

function isMutationTool(name: string): boolean {
  return name === "workspace.applyPatch" ||
    name === "workspace.createFile" ||
    name === "workspace.renameFile" ||
    name === "workspace.deleteFile";
}

function mutationPaths(
  toolName: string,
  input: Record<string, unknown> | undefined,
): string[] | undefined {
  if (!input || !isMutationTool(toolName)) {return undefined;}
  const candidates = toolName === "workspace.applyPatch"
    ? input.changes
    : input.files;
  if (!Array.isArray(candidates)) {return undefined;}
  const paths = candidates.flatMap((candidate) => {
    const parsed = getObject(candidate);
    return [getString(parsed?.path), getString(parsed?.from), getString(parsed?.to)]
      .filter((value): value is string => Boolean(value));
  });
  return paths.length ? paths : undefined;
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(getString).filter((item): item is string => Boolean(item))
    : [];
}
