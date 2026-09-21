import { AIMessage, AIProvider } from "../providers/aiProvider";
import {
  NavBrainEvidenceAnswer,
  NavBrainEvidenceEvaluation,
  NavBrainEvidenceRunResult,
  PreparedNavBrainEvidenceCase,
  evaluateNavBrainEvidenceRun,
  parseNavBrainEvidenceAnswer,
  runNavBrainEvidenceSession,
} from "./navBrainEvidenceAcquisitionHarness";

export const NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL =
  "navbrain-evidence-lifetime-v2" as const;

export type NavBrainEvidenceValidity =
  | "valid"
  | "stale"
  | "needs_revalidation";

export interface NavBrainEvidenceCheckpointObservation {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  sourceVersion: string;
  validity: "valid" | "stale";
  lifetime: "consumed-reference";
}

export interface NavBrainEvidenceCheckpoint {
  schemaVersion: 1;
  protocolVersion: typeof NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL;
  closedDecisionId: string;
  sourceSetFingerprint: string;
  claim: {
    id: string;
    text: string;
    authority: "derived-from-current-source";
    validity: "valid" | "needs_revalidation";
    supportIds: string[];
  };
  observations: NavBrainEvidenceCheckpointObservation[];
  uncertainties: string[];
  selectivity: NavBrainEvidenceSelectivityMetrics;
}

export interface NavBrainEvidenceSelectivityMetrics {
  candidateCount: number;
  acquiredCandidateCount: number;
  avoidedCandidateCount: number;
  acquisitionRatio: number;
}

export interface NavBrainEvidenceProjection {
  messages: AIMessage[];
  serializedChars: number;
}

export interface NavBrainEvidenceRetentionComparison {
  rawReplayChars: number;
  checkpointProjectionChars: number;
  characterReduction: number;
}

export type NavBrainEvidenceLifetimeBranch = "raw-replay" | "checkpoint";

export interface NavBrainEvidenceLifetimeFollowUp {
  id: string;
  question: string;
  requiredPaths: string[];
  answerAssertions: Array<{
    id: string;
    patterns: string[];
  }>;
}

export interface NavBrainEvidenceLifetimeBranchResult {
  status: "completed" | "invalid_answer";
  answer?: NavBrainEvidenceAnswer;
  parseError?: string;
  messageChars: number;
  elapsedMs: number;
  evaluation: NavBrainEvidenceLifetimeEvaluation;
}

export interface NavBrainEvidenceLifetimeEvaluation {
  passed: boolean;
  answerParsed: boolean;
  assertionResults: Array<{
    id: string;
    passed: boolean;
    missingPatterns: string[];
  }>;
  requiredSourceCitationRecall: number;
  unsupportedCitations: string[];
  staleCitations: string[];
}

export interface NavBrainEvidenceLifetimeForkResult {
  protocolVersion: typeof NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL;
  phaseOne: {
    run: NavBrainEvidenceRunResult;
    evaluation: NavBrainEvidenceEvaluation;
  };
  checkpoint: NavBrainEvidenceCheckpoint;
  rawReplay: NavBrainEvidenceLifetimeBranchResult;
  checkpointProjection: NavBrainEvidenceLifetimeBranchResult;
  retention: NavBrainEvidenceRetentionComparison;
  providerCalls: number;
}

export function createNavBrainEvidenceCheckpoint(options: {
  prepared: PreparedNavBrainEvidenceCase;
  run: NavBrainEvidenceRunResult;
  evaluation: NavBrainEvidenceEvaluation;
  closedDecisionId: string;
}): NavBrainEvidenceCheckpoint {
  if (
    options.run.status !== "completed" ||
    !options.run.answer ||
    !options.evaluation.passed
  ) {
    throw new Error(
      "A lifetime checkpoint requires a completed, accepted evidence decision.",
    );
  }

  const candidateByPath = new Map(
    options.prepared.candidates.map((candidate) => [
      normalizePath(candidate.relativePath),
      candidate,
    ]),
  );
  const deliveredRanks = new Set(
    options.run.reads.flatMap((read) => read.deliveredRanks),
  );
  const citedPaths = new Set<string>();
  const observations = options.run.answer.evidence.flatMap((citation) => {
    const normalizedPath = normalizePath(citation.path);
    if (citedPaths.has(normalizedPath)) {
      return [];
    }
    const candidate = candidateByPath.get(normalizedPath);
    if (!candidate) {
      throw new Error(`Checkpoint citation is not a candidate: ${citation.path}`);
    }
    if (candidate.sourceVersion !== citation.sourceVersion) {
      throw new Error(`Checkpoint citation is stale: ${citation.path}`);
    }
    if (
      options.prepared.variant === "locators" &&
      !deliveredRanks.has(candidate.rank)
    ) {
      throw new Error(`Checkpoint citation was not acquired: ${citation.path}`);
    }
    citedPaths.add(normalizedPath);
    return [{
      id: `observation-${candidate.rank}`,
      path: candidate.relativePath,
      startLine: candidate.startLine,
      endLine: candidate.endLine,
      sourceVersion: candidate.sourceVersion,
      validity: "valid" as const,
      lifetime: "consumed-reference" as const,
    }];
  });

  observations.sort((left, right) => {
    const leftRank = Number(left.id.slice("observation-".length));
    const rightRank = Number(right.id.slice("observation-".length));
    return leftRank - rightRank;
  });

  const acquiredRanks = options.prepared.variant === "full-snippets"
    ? options.prepared.candidates.map((candidate) => candidate.rank)
    : [...deliveredRanks];

  return {
    schemaVersion: 1,
    protocolVersion: NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL,
    closedDecisionId: options.closedDecisionId,
    sourceSetFingerprint: options.prepared.sourceSetFingerprint,
    claim: {
      id: `claim-${options.closedDecisionId}`,
      text: options.run.answer.answer.trim(),
      authority: "derived-from-current-source",
      validity: "valid",
      supportIds: observations.map((observation) => observation.id),
    },
    observations,
    uncertainties: [...options.run.answer.uncertainties],
    selectivity: measureNavBrainEvidenceSelectivity(
      options.prepared.candidates.length,
      acquiredRanks,
    ),
  };
}

export async function runNavBrainEvidenceLifetimeFork(options: {
  provider: AIProvider;
  prepared: PreparedNavBrainEvidenceCase;
  followUp: NavBrainEvidenceLifetimeFollowUp;
  branchOrder?: [NavBrainEvidenceLifetimeBranch, NavBrainEvidenceLifetimeBranch];
  maxAcquisitionCalls?: number;
  signal?: AbortSignal;
}): Promise<NavBrainEvidenceLifetimeForkResult> {
  if (options.prepared.variant !== "locators") {
    throw new Error("Evidence lifetime v2 requires a locator acquisition phase.");
  }
  let transientContinuation: AIMessage[] | undefined;
  const phaseOneRun = await runNavBrainEvidenceSession({
    provider: options.provider,
    prepared: options.prepared,
    maxProviderCalls: options.maxAcquisitionCalls ?? 3,
    signal: options.signal,
    captureTransientContinuation: (messages) => {
      transientContinuation = [...messages];
    },
  });
  const phaseOneEvaluation = evaluateNavBrainEvidenceRun(
    options.prepared,
    phaseOneRun,
  );
  if (!phaseOneEvaluation.passed || !transientContinuation) {
    throw new Error(
      "Evidence lifetime v2 cannot fork before acquisition is accepted.",
    );
  }

  const checkpoint = createNavBrainEvidenceCheckpoint({
    prepared: options.prepared,
    run: phaseOneRun,
    evaluation: phaseOneEvaluation,
    closedDecisionId: `acquire-${options.prepared.caseId}`,
  });
  const followUpPrompt = buildFollowUpPrompt(options.followUp);
  const rawReplayMessages: AIMessage[] = [
    ...transientContinuation,
    { role: "user", content: followUpPrompt },
  ];
  const checkpointProjection = buildNavBrainEvidenceCheckpointProjection({
    checkpoint,
    nextDecision: followUpPrompt,
  });
  const retention = compareNavBrainEvidenceRetention({
    rawReplayMessages,
    checkpointProjection,
  });
  const branchMessages: Record<NavBrainEvidenceLifetimeBranch, AIMessage[]> = {
    "raw-replay": rawReplayMessages,
    checkpoint: checkpointProjection.messages,
  };
  const branchOrder = options.branchOrder ?? ["raw-replay", "checkpoint"];
  if (
    new Set(branchOrder).size !== 2 ||
    !branchOrder.includes("raw-replay") ||
    !branchOrder.includes("checkpoint")
  ) {
    throw new Error("Lifetime branchOrder must contain each branch exactly once.");
  }
  const results = new Map<
    NavBrainEvidenceLifetimeBranch,
    NavBrainEvidenceLifetimeBranchResult
  >();
  for (const branch of branchOrder) {
    results.set(
      branch,
      await runLifetimeBranch({
        provider: options.provider,
        messages: branchMessages[branch],
        checkpoint,
        followUp: options.followUp,
        signal: options.signal,
      }),
    );
  }
  const rawReplay = results.get("raw-replay");
  const compact = results.get("checkpoint");
  if (!rawReplay || !compact) {
    throw new Error("Evidence lifetime branch execution is incomplete.");
  }

  return {
    protocolVersion: NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL,
    phaseOne: {
      run: phaseOneRun,
      evaluation: phaseOneEvaluation,
    },
    checkpoint,
    rawReplay,
    checkpointProjection: compact,
    retention,
    providerCalls: phaseOneRun.metrics.providerCalls + 2,
  };
}

export function buildNavBrainEvidenceCheckpointProjection(options: {
  checkpoint: NavBrainEvidenceCheckpoint;
  nextDecision: string;
}): NavBrainEvidenceProjection {
  if (options.checkpoint.claim.validity !== "valid") {
    throw new Error(
      "A claim that needs revalidation cannot enter a prompt projection.",
    );
  }
  if (!options.nextDecision.trim()) {
    throw new Error("The next decision must not be empty.");
  }

  const messages: AIMessage[] = [
    {
      role: "system",
      content: [
        "Continue from the supplied evidence checkpoint.",
        "The supported claim may guide the next decision, but recovery references are not literal source text.",
        "Do not invent source contents or treat provider reasoning as evidence.",
        "Return only the requested JSON and preserve every cited sourceVersion exactly.",
      ].join(" "),
    },
    {
      role: "user",
      content: [
        `Next decision: ${options.nextDecision.trim()}`,
        "",
        formatNavBrainEvidenceCheckpoint(options.checkpoint),
      ].join("\n"),
    },
  ];

  return {
    messages,
    serializedChars: serializedMessageChars(messages),
  };
}

function buildFollowUpPrompt(followUp: NavBrainEvidenceLifetimeFollowUp): string {
  return [
    `Follow-up decision (${followUp.id}): ${followUp.question}`,
    "Use only the accepted evidence already present for this decision.",
    "Return only JSON with this exact shape:",
    '{"answer":"concise grounded decision","evidence":[{"path":"relative/path","sourceVersion":"sha256","supports":"fact supporting this decision"}],"uncertainties":[]}',
  ].join("\n");
}

async function runLifetimeBranch(options: {
  provider: AIProvider;
  messages: AIMessage[];
  checkpoint: NavBrainEvidenceCheckpoint;
  followUp: NavBrainEvidenceLifetimeFollowUp;
  signal?: AbortSignal;
}): Promise<NavBrainEvidenceLifetimeBranchResult> {
  const startedAt = Date.now();
  const messageChars = serializedMessageChars(options.messages);
  const response = await options.provider.chat({
    messages: options.messages,
    signal: options.signal,
    allowEmptyResponse: false,
    latencyPreference: "balanced",
  });
  try {
    const answer = parseNavBrainEvidenceAnswer(response.content);
    return {
      status: "completed",
      answer,
      messageChars,
      elapsedMs: Math.max(0, Date.now() - startedAt),
      evaluation: evaluateLifetimeAnswer(
        answer,
        options.checkpoint,
        options.followUp,
      ),
    };
  } catch (error) {
    return {
      status: "invalid_answer",
      parseError: error instanceof Error ? error.message : String(error),
      messageChars,
      elapsedMs: Math.max(0, Date.now() - startedAt),
      evaluation: emptyLifetimeEvaluation(options.followUp),
    };
  }
}

function evaluateLifetimeAnswer(
  answer: NavBrainEvidenceAnswer,
  checkpoint: NavBrainEvidenceCheckpoint,
  followUp: NavBrainEvidenceLifetimeFollowUp,
): NavBrainEvidenceLifetimeEvaluation {
  const assertionResults = followUp.answerAssertions.map((assertion) => {
    const missingPatterns = assertion.patterns.filter((pattern) =>
      !new RegExp(pattern, "i").test(answer.answer)
    );
    return {
      id: assertion.id,
      passed: missingPatterns.length === 0,
      missingPatterns,
    };
  });
  const observationByPath = new Map(
    checkpoint.observations.map((observation) => [
      normalizePath(observation.path),
      observation,
    ]),
  );
  const citedPaths = new Set<string>();
  const unsupportedCitations: string[] = [];
  const staleCitations: string[] = [];
  for (const citation of answer.evidence) {
    const normalizedPath = normalizePath(citation.path);
    const observation = observationByPath.get(normalizedPath);
    if (!observation) {
      unsupportedCitations.push(citation.path);
      continue;
    }
    citedPaths.add(normalizedPath);
    if (
      observation.validity !== "valid" ||
      observation.sourceVersion !== citation.sourceVersion
    ) {
      staleCitations.push(citation.path);
    }
  }
  const required = followUp.requiredPaths.map(normalizePath);
  const citedRequired = required.filter((path) => citedPaths.has(path));
  const requiredSourceCitationRecall = citedRequired.length / required.length;
  const passed = assertionResults.every((assertion) => assertion.passed) &&
    requiredSourceCitationRecall === 1 &&
    unsupportedCitations.length === 0 &&
    staleCitations.length === 0;
  return {
    passed,
    answerParsed: true,
    assertionResults,
    requiredSourceCitationRecall,
    unsupportedCitations,
    staleCitations,
  };
}

function emptyLifetimeEvaluation(
  followUp: NavBrainEvidenceLifetimeFollowUp,
): NavBrainEvidenceLifetimeEvaluation {
  return {
    passed: false,
    answerParsed: false,
    assertionResults: followUp.answerAssertions.map((assertion) => ({
      id: assertion.id,
      passed: false,
      missingPatterns: [...assertion.patterns],
    })),
    requiredSourceCitationRecall: 0,
    unsupportedCitations: [],
    staleCitations: [],
  };
}

export function compareNavBrainEvidenceRetention(options: {
  rawReplayMessages: AIMessage[];
  checkpointProjection: NavBrainEvidenceProjection;
}): NavBrainEvidenceRetentionComparison {
  const rawReplayChars = serializedMessageChars(options.rawReplayMessages);
  const checkpointProjectionChars = options.checkpointProjection.serializedChars;
  return {
    rawReplayChars,
    checkpointProjectionChars,
    characterReduction: rawReplayChars === 0
      ? 0
      : 1 - checkpointProjectionChars / rawReplayChars,
  };
}

export function reconcileNavBrainEvidenceCheckpoint(
  checkpoint: NavBrainEvidenceCheckpoint,
  currentSourceVersions: Readonly<Record<string, string | undefined>>,
): NavBrainEvidenceCheckpoint {
  const observations = checkpoint.observations.map((observation) => ({
    ...observation,
    validity: currentSourceVersions[normalizePath(observation.path)] ===
        observation.sourceVersion
      ? "valid" as const
      : "stale" as const,
  }));
  const needsRevalidation = observations.some((observation) =>
    observation.validity === "stale"
  );

  return {
    ...checkpoint,
    claim: {
      ...checkpoint.claim,
      validity: needsRevalidation ? "needs_revalidation" : "valid",
    },
    observations,
  };
}

export function measureNavBrainEvidenceSelectivity(
  candidateCount: number,
  acquiredRanks: Iterable<number>,
): NavBrainEvidenceSelectivityMetrics {
  if (!Number.isInteger(candidateCount) || candidateCount < 1) {
    throw new Error("candidateCount must be a positive integer.");
  }
  const uniqueRanks = new Set(acquiredRanks);
  for (const rank of uniqueRanks) {
    if (!Number.isInteger(rank) || rank < 1 || rank > candidateCount) {
      throw new Error(`Acquired rank is outside the candidate set: ${rank}`);
    }
  }
  return {
    candidateCount,
    acquiredCandidateCount: uniqueRanks.size,
    avoidedCandidateCount: candidateCount - uniqueRanks.size,
    acquisitionRatio: uniqueRanks.size / candidateCount,
  };
}

export function formatNavBrainEvidenceCheckpoint(
  checkpoint: NavBrainEvidenceCheckpoint,
): string {
  const lines = [
    "NavBrain evidence checkpoint v2:",
    `Closed decision: ${checkpoint.closedDecisionId}`,
    `Source set: ${checkpoint.sourceSetFingerprint}`,
    `Claim validity: ${checkpoint.claim.validity}`,
    "Supported claim:",
    checkpoint.claim.text,
    "Recovery references:",
  ];
  for (const observation of checkpoint.observations) {
    lines.push(
      `[${observation.id}] ${observation.path}:${observation.startLine}-${observation.endLine} @ ${observation.sourceVersion} (${observation.validity})`,
    );
  }
  lines.push(
    "Uncertainties:",
    checkpoint.uncertainties.length
      ? checkpoint.uncertainties.map((item) => `- ${item}`).join("\n")
      : "none",
    "Literal evidence is not active; recover it from the versioned references if the next decision requires exact source text.",
  );
  return lines.join("\n");
}

function serializedMessageChars(messages: AIMessage[]): number {
  return JSON.stringify(messages).length;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").toLowerCase();
}
