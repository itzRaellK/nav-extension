import { createHash } from "crypto";
import {
  AIMessage,
  AIProvider,
  AIToolCall,
} from "../providers/aiProvider";
import { getSnippet } from "../core/navBrain/navBrainText";
import {
  NavBrainDiscoveryFixtureDefinition,
  prepareNavBrainDiscoveryCase,
} from "./navBrainDiscoveryEvaluation";

export type NavBrainEvidenceVariant = "full-snippets" | "locators";

export const NAVBRAIN_EVIDENCE_TOOL_NAME = "evidence.readCandidates";

export interface NavBrainEvidenceCandidate {
  rank: number;
  relativePath: string;
  startLine: number;
  endLine: number;
  sourceVersion: string;
  matchedTerms: string[];
  content: string;
}

export interface PreparedNavBrainEvidenceCase {
  schemaVersion: 1;
  caseId: string;
  query: string;
  question: string;
  variant: NavBrainEvidenceVariant;
  sourceSetFingerprint: string;
  initialContext: string;
  candidates: NavBrainEvidenceCandidate[];
  requiredPaths: string[];
  answerAssertions: Array<{
    id: string;
    patterns: string[];
  }>;
}

export interface NavBrainEvidenceAnswer {
  answer: string;
  evidence: Array<{
    path: string;
    sourceVersion: string;
    supports: string;
  }>;
  uncertainties: string[];
}

export interface NavBrainEvidenceReadRecord {
  call: number;
  requestedRanks: number[];
  deliveredRanks: number[];
  invalidRanks: number[];
  repeatedRanks: number[];
  observationChars: number;
}

export interface NavBrainEvidenceRunResult {
  status: "completed" | "call_budget_exhausted" | "invalid_answer";
  answer?: NavBrainEvidenceAnswer;
  parseError?: string;
  metrics: {
    initialContextChars: number;
    providerCalls: number;
    candidateReadCalls: number;
    requestedCandidateReads: number;
    deliveredCandidateReads: number;
    uniqueCandidatesRead: number;
    repeatedCandidateReads: number;
    invalidCandidateReads: number;
    readObservationChars: number;
    callsToFirstEvidence: number;
    timeToFirstEvidenceMs: number;
    elapsedMs: number;
  };
  reads: NavBrainEvidenceReadRecord[];
}

export interface NavBrainEvidenceEvaluation {
  passed: boolean;
  answerParsed: boolean;
  assertionResults: Array<{
    id: string;
    passed: boolean;
    missingPatterns: string[];
  }>;
  requiredSourceCitationRecall: number;
  requiredSourceAcquisitionRecall: number;
  readPrecision: number | "unavailable";
  unsupportedCitations: string[];
  staleCitations: string[];
  unacquiredCitations: string[];
}

export function prepareNavBrainEvidenceCase(
  definition: NavBrainDiscoveryFixtureDefinition,
  files: Record<string, string>,
  caseId: string,
  variant: NavBrainEvidenceVariant,
): PreparedNavBrainEvidenceCase {
  const prepared = prepareNavBrainDiscoveryCase(definition, files, caseId);
  const sourceByUri = new Map(
    prepared.manifest.sources.map((source) => [source.uri, source]),
  );
  const candidates = prepared.packet.locators.flatMap((locator) => {
    const result = prepared.results.find((candidate) =>
      candidate.chunk.relativePath === locator.relativePath &&
      candidate.chunk.startLine === locator.startLine &&
      candidate.chunk.endLine === locator.endLine
    );
    const source = result ? sourceByUri.get(result.chunk.uri) : undefined;

    if (!source || !result) {
      return [];
    }

    return [{
      rank: locator.rank,
      relativePath: locator.relativePath,
      startLine: locator.startLine,
      endLine: locator.endLine,
      sourceVersion: locator.sourceVersion,
      matchedTerms: [...locator.matchedTerms],
      content: getSnippet(result.chunk.text, definition.maxCharsPerSnippet),
    }];
  });

  return {
    schemaVersion: 1,
    caseId: prepared.definition.id,
    query: prepared.definition.query,
    question: prepared.definition.question,
    variant,
    sourceSetFingerprint: prepared.manifest.sourceSetFingerprint,
    initialContext: formatNavBrainEvidenceContext({
      variant,
      query: prepared.definition.query,
      sourceSetFingerprint: prepared.manifest.sourceSetFingerprint,
      candidates,
    }),
    candidates,
    requiredPaths: [...prepared.definition.requiredPaths],
    answerAssertions: prepared.definition.answerAssertions.map((assertion) => ({
      id: assertion.id,
      patterns: [...assertion.patterns],
    })),
  };
}

export function formatNavBrainEvidenceContext(options: {
  variant: NavBrainEvidenceVariant;
  query: string;
  sourceSetFingerprint: string;
  candidates: NavBrainEvidenceCandidate[];
}): string {
  const lines = [
    "NavBrain evidence-acquisition packet v1 (lexical ranking):",
    `Query: ${options.query}`,
    `Source set: ${options.sourceSetFingerprint}`,
    "",
  ];

  for (const candidate of options.candidates) {
    lines.push(
      `${candidate.rank}. ${candidate.relativePath}:${candidate.startLine}-${candidate.endLine}`,
      `   sourceVersion: ${candidate.sourceVersion}`,
      candidate.matchedTerms.length
        ? `   query signals: ${candidate.matchedTerms.join(", ")}`
        : "   query signals: semantic similarity only",
    );

    if (options.variant === "full-snippets") {
      lines.push("   current source:", indent(candidate.content, "      "));
    }
  }

  lines.push(
    "",
    `Entries containing current source text are available evidence. Entries without source text are locators only; load them with ${NAVBRAIN_EVIDENCE_TOOL_NAME} before relying on their contents.`,
  );

  return lines.join("\n");
}

export async function runNavBrainEvidenceSession(options: {
  provider: AIProvider;
  prepared: PreparedNavBrainEvidenceCase;
  maxProviderCalls?: number;
  maxCandidateReads?: number;
  requireInitialRead?: boolean;
  signal?: AbortSignal;
  /** Ephemeral native history; may contain provider reasoning and must never be persisted. */
  captureTransientContinuation?: (messages: readonly AIMessage[]) => void;
}): Promise<NavBrainEvidenceRunResult> {
  const maxProviderCalls = options.maxProviderCalls ?? 5;
  const maxCandidateReads = options.maxCandidateReads ?? 5;
  const startedAt = Date.now();
  const messages: AIMessage[] = [
    { role: "system", content: buildSystemInstruction() },
    {
      role: "user",
      content: [
        `Question: ${options.prepared.question}`,
        "",
        options.prepared.initialContext,
      ].join("\n"),
    },
  ];
  const candidates = new Map(
    options.prepared.candidates.map((candidate) => [candidate.rank, candidate]),
  );
  const delivered = new Set<number>();
  const reads: NavBrainEvidenceReadRecord[] = [];
  let providerCalls = 0;
  let firstEvidenceAt: number | undefined = options.prepared.variant ===
      "full-snippets"
    ? startedAt
    : undefined;
  let callsToFirstEvidence = options.prepared.variant === "full-snippets"
    ? 0
    : -1;

  while (providerCalls < maxProviderCalls) {
    providerCalls += 1;
    const response = await options.provider.chat({
      messages,
      signal: options.signal,
      tools: [EVIDENCE_READ_TOOL],
      toolChoice: options.requireInitialRead && delivered.size === 0
        ? "required"
        : "auto",
      parallelToolCalls: true,
      allowEmptyResponse: false,
      latencyPreference: "balanced",
    });

    if (response.toolCalls?.length) {
      messages.push({
        role: "assistant",
        content: response.content,
        reasoningContent: response.reasoningContent,
        toolCalls: response.toolCalls,
      });

      for (const call of response.toolCalls) {
        const record = buildReadObservation({
          call,
          callNumber: reads.length + 1,
          candidates,
          delivered,
          maxCandidateReads,
        });
        reads.push(record.summary);
        if (record.summary.deliveredRanks.length && firstEvidenceAt === undefined) {
          firstEvidenceAt = Date.now();
          callsToFirstEvidence = providerCalls;
        }
        messages.push({
          role: "tool",
          name: call.name,
          toolCallId: call.id,
          content: record.content,
        });
      }
      continue;
    }

    const elapsedMs = Math.max(0, Date.now() - startedAt);
    let answer: NavBrainEvidenceAnswer;
    try {
      answer = parseNavBrainEvidenceAnswer(response.content);
    } catch (error) {
      return buildRunResult({
        status: "invalid_answer",
        parseError: error instanceof Error ? error.message : String(error),
        prepared: options.prepared,
        providerCalls,
        firstEvidenceAt,
        callsToFirstEvidence,
        elapsedMs,
        startedAt,
        reads,
      });
    }
    const result = buildRunResult({
      status: "completed",
      answer,
      prepared: options.prepared,
      providerCalls,
      firstEvidenceAt,
      callsToFirstEvidence,
      elapsedMs,
      startedAt,
      reads,
    });
    if (options.captureTransientContinuation) {
      messages.push({
        role: "assistant",
        content: response.content,
        reasoningContent: response.reasoningContent,
      });
      options.captureTransientContinuation(cloneMessages(messages));
    }
    return result;
  }

  return buildRunResult({
    status: "call_budget_exhausted",
    prepared: options.prepared,
    providerCalls,
    firstEvidenceAt,
    callsToFirstEvidence,
    elapsedMs: Math.max(0, Date.now() - startedAt),
    startedAt,
    reads,
  });
}

export function evaluateNavBrainEvidenceRun(
  prepared: PreparedNavBrainEvidenceCase,
  run: NavBrainEvidenceRunResult,
): NavBrainEvidenceEvaluation {
  const answerText = run.answer?.answer ?? "";
  const assertionResults = prepared.answerAssertions.map((assertion) => {
    const missingPatterns = assertion.patterns.filter((pattern) =>
      !new RegExp(pattern, "i").test(answerText)
    );
    return {
      id: assertion.id,
      passed: missingPatterns.length === 0,
      missingPatterns,
    };
  });
  const candidateByPath = new Map(
    prepared.candidates.map((candidate) => [
      normalizePath(candidate.relativePath),
      candidate,
    ]),
  );
  const citedPaths = new Set<string>();
  const unsupportedCitations: string[] = [];
  const staleCitations: string[] = [];
  const unacquiredCitations: string[] = [];
  const deliveredRanks = new Set(
    run.reads.flatMap((record) => record.deliveredRanks),
  );

  for (const citation of run.answer?.evidence ?? []) {
    const normalizedPath = normalizePath(citation.path);
    const candidate = candidateByPath.get(normalizedPath);
    if (!candidate) {
      unsupportedCitations.push(citation.path);
      continue;
    }
    citedPaths.add(normalizedPath);
    if (citation.sourceVersion !== candidate.sourceVersion) {
      staleCitations.push(citation.path);
    }
    if (
      prepared.variant === "locators" &&
      !deliveredRanks.has(candidate.rank)
    ) {
      unacquiredCitations.push(citation.path);
    }
  }

  const required = prepared.requiredPaths.map(normalizePath);
  const requiredCitations = required.filter((path) => citedPaths.has(path));
  const acquiredPaths = prepared.variant === "full-snippets"
    ? new Set(prepared.candidates.map((candidate) => normalizePath(candidate.relativePath)))
    : new Set(
        prepared.candidates
          .filter((candidate) => deliveredRanks.has(candidate.rank))
          .map((candidate) => normalizePath(candidate.relativePath)),
      );
  const requiredAcquisitions = required.filter((path) => acquiredPaths.has(path));
  const uniqueReadRanks = new Set(
    run.reads.flatMap((record) => record.deliveredRanks),
  );
  const usefulReadRanks = new Set(
    prepared.candidates
      .filter((candidate) =>
        uniqueReadRanks.has(candidate.rank) &&
        required.includes(normalizePath(candidate.relativePath))
      )
      .map((candidate) => candidate.rank),
  );
  const readPrecision = uniqueReadRanks.size
    ? usefulReadRanks.size / uniqueReadRanks.size
    : "unavailable";
  const requiredSourceCitationRecall = requiredCitations.length / required.length;
  const requiredSourceAcquisitionRecall = requiredAcquisitions.length /
    required.length;
  const passed = run.status === "completed" &&
    assertionResults.every((assertion) => assertion.passed) &&
    requiredSourceCitationRecall === 1 &&
    requiredSourceAcquisitionRecall === 1 &&
    unsupportedCitations.length === 0 &&
    staleCitations.length === 0 &&
    unacquiredCitations.length === 0;

  return {
    passed,
    answerParsed: Boolean(run.answer),
    assertionResults,
    requiredSourceCitationRecall,
    requiredSourceAcquisitionRecall,
    readPrecision,
    unsupportedCitations,
    staleCitations,
    unacquiredCitations,
  };
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

const EVIDENCE_READ_TOOL = {
  name: NAVBRAIN_EVIDENCE_TOOL_NAME,
  description: "Load current source text for one or more ranked candidates when the supplied packet contains only locators or lacks a material fact. Prefer current implementation or contract sources over adjacent tests, docs, or helpers; choose the smallest sufficient set and do not reread a candidate already returned.",
  inputSchema: {
    type: "object",
    required: ["ranks"],
    properties: {
      ranks: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        uniqueItems: true,
        items: { type: "integer", minimum: 1 },
      },
    },
    additionalProperties: false,
  },
};

function buildSystemInstruction(): string {
  return [
    "Answer the repository question using only current evidence in the packet or returned by the evidence tool.",
    "Candidate metadata and query signals are orientation, not proof of source contents.",
    "When the question asks about a component calling a named service or function, do not treat the consumer alone as sufficient if a current implementation or contract candidate for that service/function is available.",
    "Acquire only the smallest set of candidates needed, stop when the answer is sufficiently supported, and never invent a path or source version.",
    "Return only JSON with this exact shape:",
    '{"answer":"concise grounded answer","evidence":[{"path":"relative/path","sourceVersion":"sha256","supports":"fact supported by this source"}],"uncertainties":[]}',
    "Cite every source needed for the material claims. Preserve sourceVersion exactly as supplied.",
  ].join(" ");
}

function buildReadObservation(options: {
  call: AIToolCall;
  callNumber: number;
  candidates: Map<number, NavBrainEvidenceCandidate>;
  delivered: Set<number>;
  maxCandidateReads: number;
}): { content: string; summary: NavBrainEvidenceReadRecord } {
  const requestedRanks = getRequestedRanks(options.call);
  const invalidRanks: number[] = [];
  const repeatedRanks: number[] = [];
  const deliveredRanks: number[] = [];
  const sections: string[] = [];

  if (options.call.name !== NAVBRAIN_EVIDENCE_TOOL_NAME) {
    const content = JSON.stringify({
      error: "unsupported_tool",
      expected: NAVBRAIN_EVIDENCE_TOOL_NAME,
    });
    return {
      content,
      summary: {
        call: options.callNumber,
        requestedRanks,
        deliveredRanks,
        invalidRanks: requestedRanks,
        repeatedRanks,
        observationChars: content.length,
      },
    };
  }

  for (const rank of requestedRanks) {
    const candidate = options.candidates.get(rank);
    if (!candidate) {
      invalidRanks.push(rank);
      continue;
    }
    if (options.delivered.has(rank)) {
      repeatedRanks.push(rank);
    }
    if (
      !options.delivered.has(rank) &&
      options.delivered.size >= options.maxCandidateReads
    ) {
      invalidRanks.push(rank);
      continue;
    }

    options.delivered.add(rank);
    deliveredRanks.push(rank);
    sections.push([
      `Candidate ${candidate.rank}: ${candidate.relativePath}:${candidate.startLine}-${candidate.endLine}`,
      `sourceVersion: ${candidate.sourceVersion}`,
      "current source:",
      candidate.content,
    ].join("\n"));
  }

  const content = sections.length
    ? [
        "EvidenceRead v1:",
        ...sections,
        ...(invalidRanks.length
          ? [`Rejected ranks: ${invalidRanks.join(", ")}`]
          : []),
      ].join("\n\n")
    : JSON.stringify({
        error: requestedRanks.length ? "no_candidate_delivered" : "invalid_input",
        invalidRanks,
        repeatedRanks,
      });

  return {
    content,
    summary: {
      call: options.callNumber,
      requestedRanks,
      deliveredRanks,
      invalidRanks,
      repeatedRanks,
      observationChars: content.length,
    },
  };
}

function getRequestedRanks(call: AIToolCall): number[] {
  const value = call.input.ranks;
  if (!Array.isArray(value)) {
    return [];
  }

  return [...new Set(value.filter((rank): rank is number =>
    typeof rank === "number" && Number.isInteger(rank)
  ))].slice(0, 3);
}

export function parseNavBrainEvidenceAnswer(
  content: string,
): NavBrainEvidenceAnswer {
  const trimmed = content.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const start = withoutFence.indexOf("{");
  const end = withoutFence.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Final response does not contain a JSON object.");
  }

  const value = JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Final response must be a JSON object.");
  }

  const record = value as Record<string, unknown>;
  if (typeof record.answer !== "string" || !record.answer.trim()) {
    throw new Error("Final response is missing a non-empty answer.");
  }
  if (!Array.isArray(record.evidence) || !Array.isArray(record.uncertainties)) {
    throw new Error("Final response must contain evidence and uncertainties arrays.");
  }

  const evidence = record.evidence.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Each evidence entry must be an object.");
    }
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.path !== "string" ||
      !entry.path.trim() ||
      typeof entry.sourceVersion !== "string" ||
      !entry.sourceVersion.trim() ||
      typeof entry.supports !== "string" ||
      !entry.supports.trim()
    ) {
      throw new Error("Each evidence entry must contain path, sourceVersion and supports strings.");
    }
    return {
      path: entry.path,
      sourceVersion: entry.sourceVersion,
      supports: entry.supports,
    };
  });
  const uncertainties = record.uncertainties.map((item) => {
    if (typeof item !== "string") {
      throw new Error("Each uncertainty must be a string.");
    }
    return item;
  });

  return {
    answer: record.answer,
    evidence,
    uncertainties,
  };
}

function cloneMessages(messages: readonly AIMessage[]): AIMessage[] {
  return messages.map((message) => ({
    ...message,
    toolCalls: message.toolCalls?.map((toolCall) => ({
      ...toolCall,
      input: { ...toolCall.input },
    })),
  }));
}

function buildRunResult(options: {
  status: NavBrainEvidenceRunResult["status"];
  answer?: NavBrainEvidenceAnswer;
  parseError?: string;
  prepared: PreparedNavBrainEvidenceCase;
  providerCalls: number;
  firstEvidenceAt?: number;
  callsToFirstEvidence: number;
  elapsedMs: number;
  startedAt: number;
  reads: NavBrainEvidenceReadRecord[];
}): NavBrainEvidenceRunResult {
  const delivered = options.reads.flatMap((record) => record.deliveredRanks);
  const uniqueDelivered = new Set(delivered);
  return {
    status: options.status,
    answer: options.answer,
    parseError: options.parseError,
    metrics: {
      initialContextChars: options.prepared.initialContext.length,
      providerCalls: options.providerCalls,
      candidateReadCalls: options.reads.length,
      requestedCandidateReads: options.reads.reduce(
        (total, record) => total + record.requestedRanks.length,
        0,
      ),
      deliveredCandidateReads: delivered.length,
      uniqueCandidatesRead: uniqueDelivered.size,
      repeatedCandidateReads: options.reads.reduce(
        (total, record) => total + record.repeatedRanks.length,
        0,
      ),
      invalidCandidateReads: options.reads.reduce(
        (total, record) => total + record.invalidRanks.length,
        0,
      ),
      readObservationChars: options.reads.reduce(
        (total, record) => total + record.observationChars,
        0,
      ),
      callsToFirstEvidence: options.callsToFirstEvidence,
      timeToFirstEvidenceMs: options.firstEvidenceAt === undefined
        ? -1
        : Math.max(0, options.firstEvidenceAt - options.startedAt),
      elapsedMs: options.elapsedMs,
    },
    reads: options.reads.map((record) => ({
      ...record,
      requestedRanks: [...record.requestedRanks],
      deliveredRanks: [...record.deliveredRanks],
      invalidRanks: [...record.invalidRanks],
      repeatedRanks: [...record.repeatedRanks],
    })),
  };
}

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, "/").toLocaleLowerCase("en-US");
}

function indent(value: string, prefix: string): string {
  return value.split(/\r?\n/).map((line) => `${prefix}${line}`).join("\n");
}
