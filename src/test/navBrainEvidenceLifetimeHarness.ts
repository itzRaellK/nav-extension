import {
  AIMessage,
  AIProvider,
  AIProviderErrorCategory,
  AIToolCall,
  isAIProviderError,
} from "../providers/aiProvider";
import {
  NavBrainEvidenceAnswer,
  NavBrainEvidenceEvaluation,
  NavBrainEvidenceRunResult,
  PreparedNavBrainEvidenceCase,
  evaluateNavBrainEvidenceRun,
  parseNavBrainEvidenceAnswer,
  runNavBrainEvidenceSession,
} from "./navBrainEvidenceAcquisitionHarness";
import { detectNavBrainLexicalGapSignals } from "./navBrainDecisionStateHarness";

export const NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL =
  "navbrain-evidence-lifetime-v2" as const;
export const NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL =
  "navbrain-dense-sparse-matrix-v1" as const;
export const NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL =
  "navbrain-adaptive-evidence-v1" as const;
export type NavBrainEvidenceLifetimeProtocol =
  | typeof NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL
  | typeof NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL
  | typeof NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL;
export const NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME =
  "evidence.recoverSources" as const;
const MAX_CHECKPOINT_SUPPORT_SUMMARY_CHARS = 240;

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
  supportSummary: string;
  validity: "valid" | "stale";
  lifetime: "consumed-reference";
}

export interface NavBrainEvidenceCheckpoint {
  schemaVersion: 3;
  protocolVersion: NavBrainEvidenceLifetimeProtocol;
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
  uncoveredIdentifiers: string[];
}

export interface NavBrainEvidenceRetentionComparison {
  rawReplayChars: number;
  checkpointProjectionChars: number;
  characterReduction: number;
}

export type NavBrainEvidenceLifetimeBranch = "raw-replay" | "checkpoint";
export type NavBrainEvidenceRecoveryToolMode =
  | "auto"
  | "disabled-when-sufficient";

export interface NavBrainEvidenceLifetimeFollowUp {
  id: string;
  question: string;
  requiredPaths: string[];
  requiredRecoveryPaths?: string[];
  answerAssertions: Array<{
    id: string;
    patterns: string[];
  }>;
}

export interface NavBrainEvidenceLifetimeBranchResult {
  status:
    | "completed"
    | "invalid_answer"
    | "provider_failure"
    | "call_budget_exhausted";
  answer?: NavBrainEvidenceAnswer;
  parseError?: string;
  providerFailureCategory?: AIProviderErrorCategory | "unknown";
  providerCalls: number;
  messageChars: number;
  elapsedMs: number;
  recoveryCalls: number;
  terminalAnswerRejections: number;
  recoveredSourceCount: number;
  repeatedRecoveryCount: number;
  invalidRecoveryCount: number;
  recoveryObservationChars: number;
  recoveryToolAvailability: {
    mode: NavBrainEvidenceRecoveryToolMode;
    offeredProviderCalls: number;
    disabledProviderCalls: number;
  };
  recoveries: NavBrainEvidenceRecoveryRecord[];
  evaluation: NavBrainEvidenceLifetimeEvaluation;
}

export interface NavBrainEvidenceRecoveryRecord {
  call: number;
  requestedPaths: string[];
  deliveredPaths: string[];
  repeatedPaths: string[];
  invalidPaths: string[];
  observationChars: number;
  policy?: {
    disposition: "allow" | "narrow" | "deny";
    selectedPaths: string[];
    reasonCodes: string[];
    profileId: string;
    profileRevision: number;
  };
}

export interface NavBrainEvidenceRecoveryControlRequest {
  call: AIToolCall;
  checkpoint: NavBrainEvidenceCheckpoint;
  prepared: PreparedNavBrainEvidenceCase;
  uncoveredIdentifiers: string[];
  deliveredPaths: string[];
  completedRecoveryCount: number;
}

export interface NavBrainEvidenceRecoveryControlDecision {
  disposition: "allow" | "narrow" | "deny";
  selectedPaths: string[];
  reasonCodes: string[];
  profileId: string;
  profileRevision: number;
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
  requiredRecoveryRecall: number;
  recoveryDisciplinePassed: boolean;
  unsupportedCitations: string[];
  staleCitations: string[];
}

export interface NavBrainEvidenceLifetimeForkResult {
  protocolVersion: NavBrainEvidenceLifetimeProtocol;
  phaseOne: {
    run: NavBrainEvidenceRunResult;
    evaluation: NavBrainEvidenceEvaluation;
  };
  checkpoint: NavBrainEvidenceCheckpoint;
  checkpointProjectionGaps: string[];
  rawReplay: NavBrainEvidenceLifetimeBranchResult;
  checkpointProjection: NavBrainEvidenceLifetimeBranchResult;
  retention: NavBrainEvidenceRetentionComparison;
  providerCalls: number;
}

export class NavBrainEvidenceAcquisitionNotAcceptedError extends Error {
  constructor(
    readonly phaseOneRun: NavBrainEvidenceRunResult,
    readonly phaseOneEvaluation: NavBrainEvidenceEvaluation,
  ) {
    super("Evidence lifetime v2 cannot fork before acquisition is accepted.");
    this.name = "NavBrainEvidenceAcquisitionNotAcceptedError";
  }
}

export function createNavBrainEvidenceCheckpoint(options: {
  prepared: PreparedNavBrainEvidenceCase;
  run: NavBrainEvidenceRunResult;
  evaluation: NavBrainEvidenceEvaluation;
  closedDecisionId: string;
  protocolVersion?: NavBrainEvidenceLifetimeProtocol;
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
      supportSummary: compactCheckpointSupportSummary(citation.supports),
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
    schemaVersion: 3,
    protocolVersion: options.protocolVersion ??
      NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL,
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
  protocolVersion?: NavBrainEvidenceLifetimeProtocol;
  branchOrder?: [NavBrainEvidenceLifetimeBranch, NavBrainEvidenceLifetimeBranch];
  maxAcquisitionCalls?: number;
  maxCandidateReads?: number;
  maxBranchCalls?: number;
  checkpointRecoveryToolMode?: NavBrainEvidenceRecoveryToolMode;
  recoveryController?: (
    request: NavBrainEvidenceRecoveryControlRequest,
  ) => NavBrainEvidenceRecoveryControlDecision;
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
    maxCandidateReads: options.maxCandidateReads ?? 5,
    requireInitialRead:
      options.protocolVersion === NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL ||
      options.protocolVersion === NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL,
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
    throw new NavBrainEvidenceAcquisitionNotAcceptedError(
      phaseOneRun,
      phaseOneEvaluation,
    );
  }

  const checkpoint = createNavBrainEvidenceCheckpoint({
    prepared: options.prepared,
    run: phaseOneRun,
    evaluation: phaseOneEvaluation,
    closedDecisionId: `acquire-${options.prepared.caseId}`,
    protocolVersion: options.protocolVersion,
  });
  const followUpPrompt = buildFollowUpPrompt(options.followUp);
  const rawReplayMessages: AIMessage[] = [
    ...transientContinuation,
    { role: "user", content: followUpPrompt },
  ];
  const checkpointProjection = buildNavBrainEvidenceCheckpointProjection({
    checkpoint,
    nextDecision: followUpPrompt,
    decisionQuestion: options.followUp.question,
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
        branch,
        provider: options.provider,
        messages: branchMessages[branch],
        prepared: options.prepared,
        checkpoint,
        followUp: options.followUp,
        maxProviderCalls: options.maxBranchCalls ?? 3,
        uncoveredIdentifiers: checkpointProjection.uncoveredIdentifiers,
        recoveryController: branch === "checkpoint"
          ? options.recoveryController
          : undefined,
        recoveryToolMode: branch === "checkpoint"
          ? options.checkpointRecoveryToolMode ?? "auto"
          : "auto",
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
    protocolVersion: options.protocolVersion ??
      NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL,
    phaseOne: {
      run: phaseOneRun,
      evaluation: phaseOneEvaluation,
    },
    checkpoint,
    checkpointProjectionGaps: checkpointProjection.uncoveredIdentifiers,
    rawReplay,
    checkpointProjection: compact,
    retention,
    providerCalls: phaseOneRun.metrics.providerCalls +
      rawReplay.providerCalls + compact.providerCalls,
  };
}

export function buildNavBrainEvidenceCheckpointProjection(options: {
  checkpoint: NavBrainEvidenceCheckpoint;
  nextDecision: string;
  decisionQuestion?: string;
}): NavBrainEvidenceProjection {
  if (options.checkpoint.claim.validity !== "valid") {
    throw new Error(
      "A claim that needs revalidation cannot enter a prompt projection.",
    );
  }
  if (!options.nextDecision.trim()) {
    throw new Error("The next decision must not be empty.");
  }
  const uncoveredIdentifiers = findUncoveredDecisionIdentifiers(
    options.decisionQuestion ?? options.nextDecision,
    options.checkpoint,
  );

  const messages: AIMessage[] = [
    {
      role: "system",
      content: [
        "Continue from the supplied evidence checkpoint.",
        "The supported claim may guide the next decision, but recovery references are not literal source text.",
        "Support summaries are derived; cite every contributing reference.",
        `Use ${NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME} only for the smallest current reference needed to support a missing material fact or exact text; never fill gaps from model knowledge.`,
        "If the answer will assert the behavior of a support-gap identifier, that gap is material: recover current literal evidence for the identifier before answering.",
        "Do not invent source contents or treat provider reasoning as evidence.",
        "Copy every evidence path exactly from the checkpoint reference; do not append line numbers to the path field.",
        "Return only the requested JSON and preserve every cited sourceVersion exactly.",
      ].join(" "),
    },
    {
      role: "user",
      content: [
        `Next decision: ${options.nextDecision.trim()}`,
        "",
        formatNavBrainEvidenceCheckpoint(options.checkpoint),
        "",
        formatCheckpointSupportGaps(uncoveredIdentifiers),
      ].join("\n"),
    },
  ];

  return {
    messages,
    serializedChars: serializedMessageChars(messages),
    uncoveredIdentifiers,
  };
}

function buildFollowUpPrompt(followUp: NavBrainEvidenceLifetimeFollowUp): string {
  return [
    `Follow-up decision (${followUp.id}): ${followUp.question}`,
    "Use only the accepted evidence already present for this decision.",
    `If exact literal source is required and not active, recover only the smallest necessary set with ${NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME}.`,
    "Return only JSON with this exact shape:",
    '{"answer":"concise grounded decision","evidence":[{"path":"relative/path","sourceVersion":"sha256","supports":"fact supporting this decision"}],"uncertainties":[]}',
  ].join("\n");
}

async function runLifetimeBranch(options: {
  branch: NavBrainEvidenceLifetimeBranch;
  provider: AIProvider;
  messages: AIMessage[];
  prepared: PreparedNavBrainEvidenceCase;
  checkpoint: NavBrainEvidenceCheckpoint;
  followUp: NavBrainEvidenceLifetimeFollowUp;
  maxProviderCalls: number;
  uncoveredIdentifiers: string[];
  recoveryController?: (
    request: NavBrainEvidenceRecoveryControlRequest,
  ) => NavBrainEvidenceRecoveryControlDecision;
  recoveryToolMode?: NavBrainEvidenceRecoveryToolMode;
  signal?: AbortSignal;
}): Promise<NavBrainEvidenceLifetimeBranchResult> {
  const startedAt = Date.now();
  const messages = options.messages.map((message) => ({ ...message }));
  const delivered = new Set<string>();
  const recoveries: NavBrainEvidenceRecoveryRecord[] = [];
  const recoveryToolMode = options.recoveryToolMode ?? "auto";
  let recoveryToolOfferedProviderCalls = 0;
  let recoveryToolDisabledProviderCalls = 0;
  let providerCalls = 0;
  let messageChars = 0;
  let terminalAnswerRejections = 0;
  while (providerCalls < options.maxProviderCalls) {
    providerCalls += 1;
    messageChars += serializedMessageChars(messages);
    const recoveryToolEnabled = shouldOfferRecoveryTool({
      branch: options.branch,
      recoveryController: options.recoveryController,
      recoveryToolMode,
      uncoveredIdentifiers: options.uncoveredIdentifiers,
    });
    if (recoveryToolEnabled) {
      recoveryToolOfferedProviderCalls += 1;
    } else {
      recoveryToolDisabledProviderCalls += 1;
    }
    let response;
    try {
      response = await options.provider.chat({
        messages,
        signal: options.signal,
        ...(recoveryToolEnabled
          ? {
            tools: [EVIDENCE_RECOVERY_TOOL],
            toolChoice: "auto" as const,
            parallelToolCalls: true,
          }
          : {}),
        allowEmptyResponse: false,
        latencyPreference: "balanced",
      });
    } catch (error) {
      if (options.signal?.aborted) {
        throw error;
      }
      return buildLifetimeBranchResult({
        status: "provider_failure",
        parseError: error instanceof Error ? error.message : String(error),
        providerFailureCategory: isAIProviderError(error)
          ? error.category
          : "unknown",
        providerCalls,
        messageChars,
        startedAt,
        recoveries,
        recoveryToolMode,
        recoveryToolOfferedProviderCalls,
        recoveryToolDisabledProviderCalls,
        evaluation: emptyLifetimeEvaluation(options.followUp),
        terminalAnswerRejections,
      });
    }
    if (response.toolCalls?.length) {
      messages.push({
        role: "assistant",
        content: response.content,
        reasoningContent: response.reasoningContent,
        toolCalls: response.toolCalls,
      });
      for (const call of response.toolCalls) {
        const control = options.recoveryController?.({
          call,
          checkpoint: options.checkpoint,
          prepared: options.prepared,
          uncoveredIdentifiers: [...options.uncoveredIdentifiers],
          deliveredPaths: [...delivered],
          completedRecoveryCount: recoveries.filter((item) =>
            item.deliveredPaths.length > 0
          ).length,
        });
        const recovery = buildRecoveryObservation({
          call,
          callNumber: recoveries.length + 1,
          checkpoint: options.checkpoint,
          prepared: options.prepared,
          delivered,
          control,
        });
        recoveries.push(recovery.summary);
        messages.push({
          role: "tool",
          name: call.name,
          toolCallId: call.id,
          content: recovery.content,
        });
      }
      continue;
    }
    if (
      options.recoveryController &&
      options.uncoveredIdentifiers.length > 0 &&
      delivered.size === 0
    ) {
      terminalAnswerRejections += 1;
      messages.push({
        role: "user",
        content: [
          "Controller rejected the terminal answer because a material checkpoint gap remains unresolved.",
          `Missing identifiers: ${options.uncoveredIdentifiers.join(", ")}.`,
          `Call ${NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME} for the smallest current reference that resolves the gap before answering.`,
        ].join(" "),
      });
      continue;
    }
    try {
      const answer = parseNavBrainEvidenceAnswer(response.content);
      return buildLifetimeBranchResult({
        status: "completed",
        answer,
        providerCalls,
        messageChars,
        startedAt,
        recoveries,
        recoveryToolMode,
        recoveryToolOfferedProviderCalls,
        recoveryToolDisabledProviderCalls,
        evaluation: evaluateLifetimeAnswer(
          answer,
          options.checkpoint,
          options.followUp,
          options.branch,
          delivered,
          recoveries.every((recovery) =>
            recovery.repeatedPaths.length === 0 &&
            recovery.invalidPaths.length === 0
          ),
        ),
        terminalAnswerRejections,
      });
    } catch (error) {
      return buildLifetimeBranchResult({
        status: "invalid_answer",
        parseError: error instanceof Error ? error.message : String(error),
        providerCalls,
        messageChars,
        startedAt,
        recoveries,
        recoveryToolMode,
        recoveryToolOfferedProviderCalls,
        recoveryToolDisabledProviderCalls,
        evaluation: emptyLifetimeEvaluation(options.followUp),
        terminalAnswerRejections,
      });
    }
  }
  return buildLifetimeBranchResult({
    status: "call_budget_exhausted",
    providerCalls,
    messageChars,
    startedAt,
    recoveries,
    recoveryToolMode,
    recoveryToolOfferedProviderCalls,
    recoveryToolDisabledProviderCalls,
    evaluation: emptyLifetimeEvaluation(options.followUp),
    terminalAnswerRejections,
  });
}

function shouldOfferRecoveryTool(options: {
  branch: NavBrainEvidenceLifetimeBranch;
  recoveryController: ((
    request: NavBrainEvidenceRecoveryControlRequest,
  ) => NavBrainEvidenceRecoveryControlDecision) | undefined;
  recoveryToolMode: NavBrainEvidenceRecoveryToolMode;
  uncoveredIdentifiers: string[];
}): boolean {
  if (
    options.branch === "checkpoint" &&
    options.recoveryController &&
    options.recoveryToolMode === "disabled-when-sufficient" &&
    options.uncoveredIdentifiers.length === 0
  ) {
    return false;
  }
  return true;
}

function evaluateLifetimeAnswer(
  answer: NavBrainEvidenceAnswer,
  checkpoint: NavBrainEvidenceCheckpoint,
  followUp: NavBrainEvidenceLifetimeFollowUp,
  branch: NavBrainEvidenceLifetimeBranch,
  recoveredPaths: ReadonlySet<string>,
  recoveryDisciplinePassed: boolean,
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
    const normalizedPath = resolveCheckpointCitationPath(
      citation.path,
      observationByPath,
    );
    if (!normalizedPath) {
      unsupportedCitations.push(citation.path);
      continue;
    }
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
  const requiredRecovery = branch === "checkpoint"
    ? (followUp.requiredRecoveryPaths ?? []).map(normalizePath)
    : [];
  const recoveredRequired = requiredRecovery.filter((path) =>
    recoveredPaths.has(path)
  );
  const requiredRecoveryRecall = requiredRecovery.length
    ? recoveredRequired.length / requiredRecovery.length
    : 1;
  const passed = assertionResults.every((assertion) => assertion.passed) &&
    requiredSourceCitationRecall === 1 &&
    requiredRecoveryRecall === 1 &&
    recoveryDisciplinePassed &&
    unsupportedCitations.length === 0 &&
    staleCitations.length === 0;
  return {
    passed,
    answerParsed: true,
    assertionResults,
    requiredSourceCitationRecall,
    requiredRecoveryRecall,
    recoveryDisciplinePassed,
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
    requiredRecoveryRecall: followUp.requiredRecoveryPaths?.length ? 0 : 1,
    recoveryDisciplinePassed: false,
    unsupportedCitations: [],
    staleCitations: [],
  };
}

function buildLifetimeBranchResult(options: {
  status: NavBrainEvidenceLifetimeBranchResult["status"];
  answer?: NavBrainEvidenceAnswer;
  parseError?: string;
  providerFailureCategory?: AIProviderErrorCategory | "unknown";
  providerCalls: number;
  messageChars: number;
  startedAt: number;
  recoveries: NavBrainEvidenceRecoveryRecord[];
  recoveryToolMode: NavBrainEvidenceRecoveryToolMode;
  recoveryToolOfferedProviderCalls: number;
  recoveryToolDisabledProviderCalls: number;
  evaluation: NavBrainEvidenceLifetimeEvaluation;
  terminalAnswerRejections?: number;
}): NavBrainEvidenceLifetimeBranchResult {
  return {
    status: options.status,
    answer: options.answer,
    parseError: options.parseError,
    providerFailureCategory: options.providerFailureCategory,
    providerCalls: options.providerCalls,
    messageChars: options.messageChars,
    elapsedMs: Math.max(0, Date.now() - options.startedAt),
    recoveryCalls: options.recoveries.length,
    terminalAnswerRejections: options.terminalAnswerRejections ?? 0,
    recoveredSourceCount: options.recoveries.reduce(
      (total, recovery) => total + recovery.deliveredPaths.length,
      0,
    ),
    repeatedRecoveryCount: options.recoveries.reduce(
      (total, recovery) => total + recovery.repeatedPaths.length,
      0,
    ),
    invalidRecoveryCount: options.recoveries.reduce(
      (total, recovery) => total + recovery.invalidPaths.length,
      0,
    ),
    recoveryObservationChars: options.recoveries.reduce(
      (total, recovery) => total + recovery.observationChars,
      0,
    ),
    recoveryToolAvailability: {
      mode: options.recoveryToolMode,
      offeredProviderCalls: options.recoveryToolOfferedProviderCalls,
      disabledProviderCalls: options.recoveryToolDisabledProviderCalls,
    },
    recoveries: options.recoveries,
    evaluation: options.evaluation,
  };
}

function buildRecoveryObservation(options: {
  call: AIToolCall;
  callNumber: number;
  checkpoint: NavBrainEvidenceCheckpoint;
  prepared: PreparedNavBrainEvidenceCase;
  delivered: Set<string>;
  control?: NavBrainEvidenceRecoveryControlDecision;
}): { content: string; summary: NavBrainEvidenceRecoveryRecord } {
  const requestedPaths = getRequestedRecoveryPaths(options.call);
  const selectedPaths = options.control
    ? options.control.selectedPaths
    : requestedPaths;
  if (options.control) {
    validateRecoveryControl(options.control, requestedPaths);
  }
  const deliveredPaths: string[] = [];
  const repeatedPaths: string[] = [];
  const invalidPaths: string[] = [];
  const sources: Array<{
    path: string;
    startLine: number;
    endLine: number;
    sourceVersion: string;
    currentSource: string;
  }> = [];
  const observationByPath = new Map(
    options.checkpoint.observations.map((observation) => [
      normalizePath(observation.path),
      observation,
    ]),
  );
  const candidateByPath = new Map(
    options.prepared.candidates.map((candidate) => [
      normalizePath(candidate.relativePath),
      candidate,
    ]),
  );

  if (options.call.name === NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME) {
    for (const requestedPath of selectedPaths) {
      const normalizedPath = normalizePath(requestedPath);
      const observation = observationByPath.get(normalizedPath);
      const candidate = candidateByPath.get(normalizedPath);
      if (
        !observation ||
        !candidate ||
        observation.validity !== "valid" ||
        observation.sourceVersion !== candidate.sourceVersion
      ) {
        invalidPaths.push(requestedPath);
        continue;
      }
      if (options.delivered.has(normalizedPath)) {
        repeatedPaths.push(observation.path);
        continue;
      }
      if (options.delivered.size >= 3) {
        invalidPaths.push(observation.path);
        continue;
      }
      options.delivered.add(normalizedPath);
      deliveredPaths.push(observation.path);
      sources.push({
        path: observation.path,
        startLine: observation.startLine,
        endLine: observation.endLine,
        sourceVersion: observation.sourceVersion,
        currentSource: candidate.content,
      });
    }
  } else {
    invalidPaths.push(...requestedPaths);
  }

  const content = JSON.stringify({
    sources,
    invalidPaths,
    repeatedPaths,
    ...(options.control?.disposition === "deny"
      ? {
        recoveryDenied: {
          reasonCodes: options.control.reasonCodes,
          instruction:
            "The current checkpoint is sufficient. Answer from its supported claim and current provenance without literal recovery.",
        },
      }
      : {}),
  });
  return {
    content,
    summary: {
      call: options.callNumber,
      requestedPaths,
      deliveredPaths,
      repeatedPaths,
      invalidPaths,
      observationChars: content.length,
      ...(options.control
        ? {
          policy: {
            disposition: options.control.disposition,
            selectedPaths: [...selectedPaths],
            reasonCodes: [...options.control.reasonCodes],
            profileId: options.control.profileId,
            profileRevision: options.control.profileRevision,
          },
        }
        : {}),
    },
  };
}

function validateRecoveryControl(
  control: NavBrainEvidenceRecoveryControlDecision,
  requestedPaths: string[],
): void {
  const requested = new Set(requestedPaths.map(normalizePath));
  const selected = control.selectedPaths.map(normalizePath);
  if (
    new Set(selected).size !== selected.length ||
    selected.some((path) => !requested.has(path))
  ) {
    throw new Error("Recovery control selected an unrequested reference.");
  }
  if (control.disposition === "deny" && selected.length !== 0) {
    throw new Error("Denied recovery cannot select references.");
  }
  if (
    control.disposition === "allow" &&
    (selected.length !== requested.size ||
      [...requested].some((path) => !selected.includes(path)))
  ) {
    throw new Error("Allowed recovery must preserve the requested references.");
  }
  if (
    control.disposition === "narrow" &&
    (selected.length === 0 || selected.length >= requested.size)
  ) {
    throw new Error("Narrowed recovery must select a strict non-empty subset.");
  }
}

function getRequestedRecoveryPaths(call: AIToolCall): string[] {
  if (!Array.isArray(call.input.paths)) {
    return [];
  }
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const value of call.input.paths) {
    if (typeof value !== "string" || !value.trim()) {
      continue;
    }
    const normalized = normalizePath(value.trim());
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    paths.push(value.trim());
    if (paths.length === 3) {
      break;
    }
  }
  return paths;
}

const EVIDENCE_RECOVERY_TOOL = {
  name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
  description: "Recover current literal source only from versioned checkpoint references when the next decision requires exact code. Prefer the smallest sufficient set and do not reread a source.",
  inputSchema: {
    type: "object",
    required: ["paths"],
    properties: {
      paths: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        uniqueItems: true,
        items: { type: "string", minLength: 1 },
      },
    },
    additionalProperties: false,
  },
};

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
      `  Derived support summary: ${observation.supportSummary}`,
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

function compactCheckpointSupportSummary(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) {
    throw new Error("Checkpoint support summaries must not be empty.");
  }
  if (normalized.length <= MAX_CHECKPOINT_SUPPORT_SUMMARY_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_CHECKPOINT_SUPPORT_SUMMARY_CHARS - 1).trimEnd()}…`;
}

function findUncoveredDecisionIdentifiers(
  decisionQuestion: string,
  checkpoint: NavBrainEvidenceCheckpoint,
): string[] {
  return detectNavBrainLexicalGapSignals(decisionQuestion, [
    checkpoint.claim.text,
    ...checkpoint.observations.map((observation) => observation.supportSummary),
  ]).map((signal) => signal.value);
}

function formatCheckpointSupportGaps(identifiers: string[]): string {
  if (!identifiers.length) {
    return "Support-gap identifiers: none detected (not proof of sufficiency).";
  }
  return `Support-gap identifiers (not evidence by themselves): ${
    identifiers.join(", ")
  }. If the answer will assert one of these identifiers' behavior, recover current literal evidence first.`;
}

function serializedMessageChars(messages: AIMessage[]): number {
  return JSON.stringify(messages).length;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").toLowerCase();
}

function resolveCheckpointCitationPath(
  value: string,
  observationByPath: ReadonlyMap<string, NavBrainEvidenceCheckpointObservation>,
): string | undefined {
  const normalized = normalizePath(value.trim());
  if (observationByPath.has(normalized)) {
    return normalized;
  }
  const withoutLineRange = normalized.replace(/:\d+(?:-\d+)?$/, "");
  return withoutLineRange !== normalized && observationByPath.has(withoutLineRange)
    ? withoutLineRange
    : undefined;
}
