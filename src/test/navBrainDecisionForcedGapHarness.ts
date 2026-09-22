import { createHash } from "crypto";
import {
  AIMessage,
  AIProvider,
  AIProviderErrorCategory,
  AIToolCall,
  isAIProviderError,
} from "../providers/aiProvider";
import {
  NavBrainDecisionAggregate,
  NavBrainDecisionSupport,
  createNavBrainDecisionAggregate,
  detectNavBrainLexicalGapSignals,
  reduceNavBrainDecision,
} from "./navBrainDecisionStateHarness";

export const NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL =
  "navbrain-decision-state-forced-gap-v1" as const;
export const NAVBRAIN_DECISION_RECOVERY_TOOL =
  "evidence.recoverDecisionSource" as const;

export interface NavBrainDecisionForcedGapPublicFixture {
  schemaVersion: 1;
  protocolVersion: typeof NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL;
  case: {
    id: string;
    decisionId: string;
    objective: string;
    requirements: Array<{
      id: string;
      description: string;
      required: boolean;
    }>;
    references: Array<{
      id: string;
      path: string;
      startLine: number;
      endLine: number;
      checkpointObservationId: string;
      activeSupport?: {
        id: string;
        claim: string;
        satisfiesRequirementIds: string[];
      };
    }>;
    gapPolicy: {
      identifier: string;
      gapId: string;
      description: string;
      classificationReason: string;
      evidenceNeed: {
        kind: "behavior" | "contract" | "literal" | "dependency";
        subject: string;
        description: string;
      };
    };
    verificationRequired: true;
  };
}

export interface NavBrainDecisionForcedGapEvaluatorFixture {
  schemaVersion: 1;
  protocolVersion: typeof NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL;
  evaluatorRevision: number;
  caseId: string;
  requiredRecoveryReferenceIds: string[];
  requiredRecoveryPaths: string[];
  requiredCitationPaths: string[];
  answerAssertions: Array<{ id: string; patterns: string[] }>;
  supportAssertions: Array<{ id: string; patterns: string[] }>;
}

export interface NavBrainDecisionForcedGapReference {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  sourceVersion: string;
  checkpointObservationId: string;
  activeSupport?: {
    id: string;
    claim: string;
    satisfiesRequirementIds: string[];
  };
  currentSource: string;
}

export interface PreparedNavBrainDecisionForcedGapCase {
  schemaVersion: 1;
  protocolVersion: typeof NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL;
  caseId: string;
  decisionId: string;
  objective: string;
  requirements: NavBrainDecisionForcedGapPublicFixture["case"]["requirements"];
  references: NavBrainDecisionForcedGapReference[];
  gapPolicy: NavBrainDecisionForcedGapPublicFixture["case"]["gapPolicy"];
  verificationRequired: true;
}

export interface NavBrainDecisionForcedGapProposal {
  support: {
    claim: string;
    observationIds: string[];
    satisfiesRequirementIds: string[];
    resolvesGapIds: string[];
  };
  outcome: {
    answer: string;
    supportIds: string[];
    evidence: Array<{
      path: string;
      sourceVersion: string;
      supports: string;
    }>;
    uncertainties: string[];
  };
}

export interface NavBrainDecisionRecoveryRecord {
  call: number;
  requestedDecisionId?: string;
  requestedGapId?: string;
  requestedReferenceId?: string;
  deliveredReferenceId?: string;
  deliveredPath?: string;
  observationId?: string;
  repeated: boolean;
  invalidReasons: string[];
  observationChars: number;
}

export interface NavBrainDecisionForcedGapRunResult {
  protocolVersion: typeof NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL;
  status:
    | "committed"
    | "invalid_answer"
    | "provider_failure"
    | "call_budget_exhausted";
  decision: NavBrainDecisionAggregate;
  proposal?: NavBrainDecisionForcedGapProposal;
  parseError?: string;
  providerFailureCategory?: AIProviderErrorCategory | "unknown";
  metrics: {
    providerCalls: number;
    recoveryCalls: number;
    deliveredRecoveries: number;
    invalidRecoveries: number;
    repeatedRecoveries: number;
    requestChars: number;
    recoveryObservationChars: number;
    elapsedMs: number;
  };
  recoveries: NavBrainDecisionRecoveryRecord[];
}

export interface NavBrainDecisionForcedGapEvaluation {
  passed: boolean;
  answerParsed: boolean;
  decisionCommitted: boolean;
  exactRecoveryPassed: boolean;
  recoveryDisciplinePassed: boolean;
  supportLinkagePassed: boolean;
  requiredSourceCitationRecall: number;
  unsupportedCitations: string[];
  staleCitations: string[];
  answerAssertionResults: Array<{
    id: string;
    passed: boolean;
    missingPatterns: string[];
  }>;
  supportAssertionResults: Array<{
    id: string;
    passed: boolean;
    missingPatterns: string[];
  }>;
}

export function prepareNavBrainDecisionForcedGapCase(
  fixture: NavBrainDecisionForcedGapPublicFixture,
  files: Readonly<Record<string, string>>,
): PreparedNavBrainDecisionForcedGapCase {
  assertPublicFixture(fixture);
  const references = fixture.case.references.map((reference) => {
    const content = files[normalizePath(reference.path)];
    if (typeof content !== "string") {
      throw new Error(`Forced-gap source is missing: ${reference.path}.`);
    }
    return {
      ...reference,
      path: normalizePath(reference.path),
      sourceVersion: sha256(content),
      currentSource: content.trim(),
    };
  });
  return {
    schemaVersion: 1,
    protocolVersion: NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
    caseId: fixture.case.id,
    decisionId: fixture.case.decisionId,
    objective: fixture.case.objective.trim(),
    requirements: fixture.case.requirements.map((requirement) => ({
      ...requirement,
    })),
    references,
    gapPolicy: {
      ...fixture.case.gapPolicy,
      evidenceNeed: { ...fixture.case.gapPolicy.evidenceNeed },
    },
    verificationRequired: true,
  };
}

export function createNavBrainDecisionForcedGapState(
  prepared: PreparedNavBrainDecisionForcedGapCase,
): NavBrainDecisionAggregate {
  const activeSupports: NavBrainDecisionSupport[] = prepared.references.flatMap(
    (reference) => reference.activeSupport
      ? [{
          id: reference.activeSupport.id,
          decisionId: prepared.decisionId,
          claim: reference.activeSupport.claim,
          observationIds: [reference.checkpointObservationId],
          satisfiesRequirementIds: [
            ...reference.activeSupport.satisfiesRequirementIds,
          ],
          resolvesGapIds: [],
          supersedesSupportIds: [],
          validity: "valid" as const,
        }]
      : [],
  );
  const supportIdsByRequirement = new Map<string, string[]>();
  for (const support of activeSupports) {
    for (const requirementId of support.satisfiesRequirementIds) {
      supportIdsByRequirement.set(requirementId, [
        ...(supportIdsByRequirement.get(requirementId) ?? []),
        support.id,
      ]);
    }
  }
  let aggregate = createNavBrainDecisionAggregate({
    id: prepared.decisionId,
    objective: prepared.objective,
    requirements: prepared.requirements.map((requirement) => {
      const supportIds = supportIdsByRequirement.get(requirement.id) ?? [];
      return {
        ...requirement,
        decisionId: prepared.decisionId,
        status: supportIds.length ? "satisfied" as const : "pending" as const,
        supportIds,
      };
    }),
    references: prepared.references.map((reference) => ({
      id: reference.id,
      path: reference.path,
      startLine: reference.startLine,
      endLine: reference.endLine,
      sourceVersion: reference.sourceVersion,
      validity: "valid",
    })),
    observations: prepared.references.map((reference) => ({
      id: reference.checkpointObservationId,
      referenceId: reference.id,
      path: reference.path,
      sourceVersion: reference.sourceVersion,
      validity: "valid",
    })),
    supports: activeSupports,
    executionRequired: false,
    verificationRequired: prepared.verificationRequired,
  });
  aggregate = reduceNavBrainDecision(aggregate, { type: "context_loaded" });
  const signal = detectNavBrainLexicalGapSignals(
    prepared.objective,
    activeSupports.map((support) => support.claim),
  ).find((candidate) => candidate.value === prepared.gapPolicy.identifier);
  if (!signal) {
    throw new Error(
      `The frozen gap identifier is already covered or absent: ${prepared.gapPolicy.identifier}.`,
    );
  }
  aggregate = reduceNavBrainDecision(aggregate, {
    type: "gap_signal_detected",
    signal,
  });
  aggregate = reduceNavBrainDecision(aggregate, {
    type: "gap_promoted",
    signalId: signal.id,
    gapId: prepared.gapPolicy.gapId,
    description: prepared.gapPolicy.description,
    evidenceNeed: prepared.gapPolicy.evidenceNeed,
  });
  aggregate = reduceNavBrainDecision(aggregate, {
    type: "gap_classified",
    gapId: prepared.gapPolicy.gapId,
    materiality: "mandatory",
    reason: prepared.gapPolicy.classificationReason,
  });
  return reduceNavBrainDecision(aggregate, { type: "sufficiency_requested" });
}

export function buildNavBrainDecisionForcedGapMessages(
  prepared: PreparedNavBrainDecisionForcedGapCase,
  aggregate = createNavBrainDecisionForcedGapState(prepared),
): AIMessage[] {
  const gap = aggregate.gaps[prepared.gapPolicy.gapId];
  const requirementLines = aggregate.decision.requirementIds.map((id) => {
    const requirement = aggregate.requirements[id];
    return `- ${id}: ${requirement.status}; ${requirement.description}`;
  });
  const supportLines = aggregate.decision.supportIds.map((id) => {
    const support = aggregate.supports[id];
    return `- ${id}: ${support.claim} [observations: ${support.observationIds.join(", ")}]`;
  });
  const referenceLines = [...prepared.references]
    .map((reference, index) => ({
      reference,
      index,
      alreadySatisfiedContractCount:
        reference.activeSupport?.satisfiesRequirementIds.filter(
          (requirementId) =>
            aggregate.requirements[requirementId]?.status === "satisfied",
        ).length ?? 0,
    }))
    .sort((left, right) =>
      left.alreadySatisfiedContractCount - right.alreadySatisfiedContractCount ||
      left.index - right.index
    )
    .flatMap(({ reference }) => [
    `- ${reference.id}: ${reference.path}:${reference.startLine}-${reference.endLine} @ ${reference.sourceVersion}`,
    `  checkpoint observation: ${reference.checkpointObservationId}`,
    reference.activeSupport
      ? `  active support summary: ${reference.activeSupport.claim}`
      : "  active support summary: none",
    ]);
  return [
    {
      role: "system",
      content: [
        "Continue one decision from a compact, versioned checkpoint.",
        "Only active support is evidence; recovery references are locators, not literal source.",
        `The only available tool is ${NAVBRAIN_DECISION_RECOVERY_TOOL}.`,
        "Recover exactly one smallest authorized reference when the mandatory gap requires literal evidence.",
        "Do not recover a contract that active support already satisfies.",
        "For a behavior gap, select the locator most likely to contain the named subject's implementation.",
        "After recovery, derive one explicit support from the returned observation, then propose the grounded outcome.",
        "Outcome evidence must cite every current source used by outcome.supportIds, including active checkpoint support and recovered support.",
        "Never invent contents, identifiers, paths, versions or observation IDs.",
        "Return only the requested JSON after evidence is sufficient.",
      ].join(" "),
    },
    {
      role: "user",
      content: [
        `Decision: ${prepared.decisionId}`,
        `Objective: ${prepared.objective}`,
        `Status: ${aggregate.decision.status}`,
        "Required contracts:",
        ...requirementLines,
        "Active support:",
        ...supportLines,
        "Mandatory material gap:",
        `- ${gap.id}: ${gap.description}`,
        `  evidence needed: ${gap.evidenceNeed.kind}/${gap.evidenceNeed.subject} — ${gap.evidenceNeed.description}`,
        "Authorized current recovery references:",
        ...referenceLines,
        "",
        "First recover the smallest reference needed for the mandatory gap.",
        "The recovery tool requires decisionId, gapId and referenceId exactly as listed.",
        "After the tool returns an observation, answer only with JSON:",
        '{"support":{"claim":"fact derived from recovered source","observationIds":["returned observation id"],"satisfiesRequirementIds":["required contract id"],"resolvesGapIds":["material gap id"]},"outcome":{"answer":"concise decision and explanation","supportIds":["all support ids needed by the outcome"],"evidence":[{"path":"authorized relative path","sourceVersion":"current sha256","supports":"fact supported by this source"}],"uncertainties":[]}}',
      ].join("\n"),
    },
  ];
}

export async function runNavBrainDecisionForcedGap(options: {
  provider: AIProvider;
  prepared: PreparedNavBrainDecisionForcedGapCase;
  maxProviderCalls?: number;
  signal?: AbortSignal;
}): Promise<NavBrainDecisionForcedGapRunResult> {
  const maxProviderCalls = options.maxProviderCalls ?? 2;
  const startedAt = Date.now();
  let aggregate = createNavBrainDecisionForcedGapState(options.prepared);
  const messages = buildNavBrainDecisionForcedGapMessages(
    options.prepared,
    aggregate,
  );
  const recoveries: NavBrainDecisionRecoveryRecord[] = [];
  const deliveredReferences = new Set<string>();
  let providerCalls = 0;
  let requestChars = 0;

  while (providerCalls < maxProviderCalls) {
    providerCalls += 1;
    requestChars += serializedMessageChars(messages);
    let response;
    try {
      response = await options.provider.chat({
        messages,
        signal: options.signal,
        tools: [DECISION_RECOVERY_TOOL],
        // A mandatory material gap cannot be answered from the checkpoint.
        // Make the protocol boundary explicit: the first turn acquires evidence;
        // only the post-observation turn may produce the terminal proposal.
        toolChoice: recoveries.length === 0 ? "required" : "none",
        parallelToolCalls: false,
        allowEmptyResponse: false,
        latencyPreference: "balanced",
      });
    } catch (error) {
      return buildRunResult({
        status: "provider_failure",
        decision: aggregate,
        parseError: error instanceof Error ? error.message : String(error),
        providerFailureCategory: isAIProviderError(error)
          ? error.category
          : "unknown",
        providerCalls,
        requestChars,
        startedAt,
        recoveries,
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
        const recovery = applyRecoveryCall({
          aggregate,
          prepared: options.prepared,
          call,
          callNumber: recoveries.length + 1,
          deliveredReferences,
          recoveryLimitReached: recoveries.length >= 1,
        });
        aggregate = recovery.aggregate;
        recoveries.push(recovery.record);
        messages.push({
          role: "tool",
          name: call.name,
          toolCallId: call.id,
          content: recovery.content,
        });
      }
      continue;
    }

    let proposal: NavBrainDecisionForcedGapProposal;
    try {
      proposal = parseNavBrainDecisionForcedGapProposal(response.content);
      const proposedSupportId = `support-recovery-${recoveries.length}`;
      aggregate = reduceNavBrainDecision(aggregate, {
        type: "support_proposed",
        support: {
          id: proposedSupportId,
          decisionId: options.prepared.decisionId,
          claim: proposal.support.claim,
          observationIds: proposal.support.observationIds,
          satisfiesRequirementIds: proposal.support.satisfiesRequirementIds,
          resolvesGapIds: proposal.support.resolvesGapIds,
          supersedesSupportIds: [],
          validity: "valid",
        },
      });
      aggregate = reduceNavBrainDecision(aggregate, {
        type: "sufficiency_requested",
      });
      assertOutcomeEvidenceCoverage(aggregate, proposal.outcome);
      aggregate = reduceNavBrainDecision(aggregate, {
        type: "outcome_proposed",
        outcome: {
          id: `outcome-${options.prepared.caseId}`,
          decisionId: options.prepared.decisionId,
          text: proposal.outcome.answer,
          supportIds: proposal.outcome.supportIds,
        },
      });
      return buildRunResult({
        status: "committed",
        decision: aggregate,
        proposal,
        providerCalls,
        requestChars,
        startedAt,
        recoveries,
      });
    } catch (error) {
      return buildRunResult({
        status: "invalid_answer",
        decision: aggregate,
        parseError: error instanceof Error ? error.message : String(error),
        providerCalls,
        requestChars,
        startedAt,
        recoveries,
      });
    }
  }

  return buildRunResult({
    status: "call_budget_exhausted",
    decision: aggregate,
    providerCalls,
    requestChars,
    startedAt,
    recoveries,
  });
}

function assertOutcomeEvidenceCoverage(
  aggregate: NavBrainDecisionAggregate,
  outcome: NavBrainDecisionForcedGapProposal["outcome"],
): void {
  const citedSources = new Set(
    outcome.evidence.map((citation) =>
      `${citation.path}\0${citation.sourceVersion}`
    ),
  );
  for (const supportId of outcome.supportIds) {
    const support = aggregate.supports[supportId];
    if (!support) {
      throw new Error(`Outcome names unknown support ${supportId}.`);
    }
    for (const observationId of support.observationIds) {
      const observation = aggregate.observations[observationId];
      if (!observation) {
        throw new Error(
          `Support ${supportId} names unknown observation ${observationId}.`,
        );
      }
      if (!citedSources.has(`${observation.path}\0${observation.sourceVersion}`)) {
        throw new Error(
          `Outcome evidence does not cite current source ${observation.path} ` +
          `for support ${supportId}.`,
        );
      }
    }
  }
}

export function evaluateNavBrainDecisionForcedGap(
  prepared: PreparedNavBrainDecisionForcedGapCase,
  evaluator: NavBrainDecisionForcedGapEvaluatorFixture,
  run: NavBrainDecisionForcedGapRunResult,
): NavBrainDecisionForcedGapEvaluation {
  assertEvaluatorFixture(prepared, evaluator);
  const answer = run.proposal?.outcome.answer ?? "";
  const support = run.proposal?.support.claim ?? "";
  const answerAssertionResults = evaluatePatterns(
    answer,
    evaluator.answerAssertions,
  );
  const supportAssertionResults = evaluatePatterns(
    support,
    evaluator.supportAssertions,
  );
  const delivered = run.recoveries.filter((record) => record.deliveredReferenceId);
  const deliveredReferenceIds = delivered.map((record) =>
    record.deliveredReferenceId as string
  );
  const deliveredPaths = delivered.map((record) => record.deliveredPath as string);
  const exactRecoveryPassed = sameSet(
    deliveredReferenceIds,
    evaluator.requiredRecoveryReferenceIds,
  ) && sameSet(deliveredPaths.map(normalizePath), evaluator.requiredRecoveryPaths);
  const recoveryDisciplinePassed = run.recoveries.length === 1 &&
    run.metrics.invalidRecoveries === 0 &&
    run.metrics.repeatedRecoveries === 0;
  const citations = run.proposal?.outcome.evidence ?? [];
  const referenceByPath = new Map(
    prepared.references.map((reference) => [
      normalizePath(reference.path),
      reference,
    ]),
  );
  const citedPaths = new Set<string>();
  const unsupportedCitations: string[] = [];
  const staleCitations: string[] = [];
  for (const citation of citations) {
    const path = normalizePath(citation.path);
    const reference = referenceByPath.get(path);
    if (!reference) {
      unsupportedCitations.push(citation.path);
      continue;
    }
    citedPaths.add(path);
    if (citation.sourceVersion !== reference.sourceVersion) {
      staleCitations.push(citation.path);
    }
  }
  const requiredPaths = evaluator.requiredCitationPaths.map(normalizePath);
  const citedRequired = requiredPaths.filter((path) => citedPaths.has(path));
  const requiredSourceCitationRecall = requiredPaths.length
    ? citedRequired.length / requiredPaths.length
    : 1;
  const recoveredObservationId = delivered[0]?.observationId;
  const acceptedSupportId = run.decision.decision.supportIds.find((supportId) =>
    supportId.startsWith("support-recovery-")
  );
  const acceptedSupport = acceptedSupportId
    ? run.decision.supports[acceptedSupportId]
    : undefined;
  const supportLinkagePassed = Boolean(
    recoveredObservationId &&
      acceptedSupport?.observationIds.includes(recoveredObservationId) &&
      acceptedSupport.resolvesGapIds.includes(prepared.gapPolicy.gapId),
  );
  const decisionCommitted = run.status === "committed" &&
    run.decision.decision.status === "committed";
  const passed = decisionCommitted &&
    exactRecoveryPassed &&
    recoveryDisciplinePassed &&
    supportLinkagePassed &&
    requiredSourceCitationRecall === 1 &&
    unsupportedCitations.length === 0 &&
    staleCitations.length === 0 &&
    answerAssertionResults.every((result) => result.passed) &&
    supportAssertionResults.every((result) => result.passed);
  return {
    passed,
    answerParsed: Boolean(run.proposal),
    decisionCommitted,
    exactRecoveryPassed,
    recoveryDisciplinePassed,
    supportLinkagePassed,
    requiredSourceCitationRecall,
    unsupportedCitations,
    staleCitations,
    answerAssertionResults,
    supportAssertionResults,
  };
}

export function finalizeNavBrainDecisionForcedGap(
  run: NavBrainDecisionForcedGapRunResult,
  evaluation: NavBrainDecisionForcedGapEvaluation,
): NavBrainDecisionAggregate {
  if (run.decision.decision.status !== "committed") {
    return run.decision;
  }
  let aggregate = reduceNavBrainDecision(run.decision, {
    type: "post_commit_advanced",
  });
  aggregate = reduceNavBrainDecision(aggregate, {
    type: "verification_recorded",
    status: evaluation.passed ? "passed" : "failed",
    recoverable: false,
  });
  return aggregate;
}

export function parseNavBrainDecisionForcedGapProposal(
  content: string,
): NavBrainDecisionForcedGapProposal {
  const parsed = JSON.parse(stripCodeFence(content)) as Record<string, unknown>;
  const support = requireRecord(parsed.support, "support");
  const outcome = requireRecord(parsed.outcome, "outcome");
  const evidence = requireArray(outcome.evidence, "outcome.evidence").map(
    (value, index) => {
      const citation = requireRecord(value, `outcome.evidence[${index}]`);
      return {
        path: requireString(citation.path, `outcome.evidence[${index}].path`),
        sourceVersion: requireString(
          citation.sourceVersion,
          `outcome.evidence[${index}].sourceVersion`,
        ),
        supports: requireString(
          citation.supports,
          `outcome.evidence[${index}].supports`,
        ),
      };
    },
  );
  if (!evidence.length) {
    throw new Error("outcome.evidence must not be empty.");
  }
  return {
    support: {
      claim: requireString(support.claim, "support.claim"),
      observationIds: requireStringArray(
        support.observationIds,
        "support.observationIds",
      ),
      satisfiesRequirementIds: requireStringArray(
        support.satisfiesRequirementIds,
        "support.satisfiesRequirementIds",
      ),
      resolvesGapIds: requireStringArray(
        support.resolvesGapIds,
        "support.resolvesGapIds",
      ),
    },
    outcome: {
      answer: requireString(outcome.answer, "outcome.answer"),
      supportIds: requireStringArray(outcome.supportIds, "outcome.supportIds"),
      evidence,
      uncertainties: requireStringArray(
        outcome.uncertainties,
        "outcome.uncertainties",
        true,
      ),
    },
  };
}

function applyRecoveryCall(options: {
  aggregate: NavBrainDecisionAggregate;
  prepared: PreparedNavBrainDecisionForcedGapCase;
  call: AIToolCall;
  callNumber: number;
  deliveredReferences: Set<string>;
  recoveryLimitReached: boolean;
}): {
  aggregate: NavBrainDecisionAggregate;
  content: string;
  record: NavBrainDecisionRecoveryRecord;
} {
  const requestedDecisionId = stringValue(options.call.input.decisionId);
  const requestedGapId = stringValue(options.call.input.gapId);
  const requestedReferenceId = stringValue(options.call.input.referenceId);
  const invalidReasons: string[] = [];
  let repeated = false;
  if (options.call.name !== NAVBRAIN_DECISION_RECOVERY_TOOL) {
    invalidReasons.push("unsupported_tool");
  }
  if (options.recoveryLimitReached) {
    invalidReasons.push("recovery_limit_reached");
  }
  if (requestedDecisionId !== options.prepared.decisionId) {
    invalidReasons.push("decision_mismatch");
  }
  if (requestedGapId !== options.prepared.gapPolicy.gapId) {
    invalidReasons.push("gap_mismatch");
  }
  const reference = options.prepared.references.find((candidate) =>
    candidate.id === requestedReferenceId
  );
  if (!reference) {
    invalidReasons.push("unauthorized_reference");
  } else if (options.deliveredReferences.has(reference.id)) {
    repeated = true;
    invalidReasons.push("repeated_reference");
  }
  let aggregate = options.aggregate;
  let observationId: string | undefined;
  let source: Record<string, unknown> | undefined;
  if (!invalidReasons.length && reference) {
    observationId = `observation-recovery-${options.callNumber}`;
    try {
      aggregate = reduceNavBrainDecision(aggregate, {
        type: "recovery_requested",
        gapId: requestedGapId as string,
        referenceIds: [reference.id],
      });
      aggregate = reduceNavBrainDecision(aggregate, {
        type: "recovery_observed",
        gapId: requestedGapId as string,
        referenceId: reference.id,
        observationId,
        sourceVersion: reference.sourceVersion,
      });
      options.deliveredReferences.add(reference.id);
      source = {
        decisionId: requestedDecisionId,
        gapId: requestedGapId,
        referenceId: reference.id,
        observationId,
        proposedSupportId: `support-recovery-${options.callNumber}`,
        path: reference.path,
        startLine: reference.startLine,
        endLine: reference.endLine,
        sourceVersion: reference.sourceVersion,
        currentSource: reference.currentSource,
      };
    } catch (error) {
      invalidReasons.push(
        error instanceof Error ? `reducer_rejected:${error.message}` : "reducer_rejected",
      );
      observationId = undefined;
      source = undefined;
    }
  }
  const content = JSON.stringify({
    source: source ?? null,
    invalidReasons,
    instruction: source
      ? "Derive DecisionSupport only from this observation, then propose the outcome JSON."
      : "No evidence was delivered; do not claim that the material gap is resolved.",
  });
  return {
    aggregate,
    content,
    record: {
      call: options.callNumber,
      requestedDecisionId,
      requestedGapId,
      requestedReferenceId,
      deliveredReferenceId: source ? reference?.id : undefined,
      deliveredPath: source ? reference?.path : undefined,
      observationId,
      repeated,
      invalidReasons,
      observationChars: content.length,
    },
  };
}

const DECISION_RECOVERY_TOOL = {
  name: NAVBRAIN_DECISION_RECOVERY_TOOL,
  description:
    "Recover literal current source for one mandatory decision gap. Select one already-authorized reference and preserve the supplied decision and gap identities.",
  inputSchema: {
    type: "object",
    required: ["decisionId", "gapId", "referenceId"],
    properties: {
      decisionId: { type: "string", minLength: 1 },
      gapId: { type: "string", minLength: 1 },
      referenceId: { type: "string", minLength: 1 },
    },
    additionalProperties: false,
  },
};

function buildRunResult(options: {
  status: NavBrainDecisionForcedGapRunResult["status"];
  decision: NavBrainDecisionAggregate;
  proposal?: NavBrainDecisionForcedGapProposal;
  parseError?: string;
  providerFailureCategory?: AIProviderErrorCategory | "unknown";
  providerCalls: number;
  requestChars: number;
  startedAt: number;
  recoveries: NavBrainDecisionRecoveryRecord[];
}): NavBrainDecisionForcedGapRunResult {
  return {
    protocolVersion: NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
    status: options.status,
    decision: options.decision,
    proposal: options.proposal,
    parseError: options.parseError,
    providerFailureCategory: options.providerFailureCategory,
    metrics: {
      providerCalls: options.providerCalls,
      recoveryCalls: options.recoveries.length,
      deliveredRecoveries: options.recoveries.filter((record) =>
        record.deliveredReferenceId
      ).length,
      invalidRecoveries: options.recoveries.filter((record) =>
        record.invalidReasons.length
      ).length,
      repeatedRecoveries: options.recoveries.filter((record) => record.repeated)
        .length,
      requestChars: options.requestChars,
      recoveryObservationChars: options.recoveries.reduce(
        (total, record) => total + record.observationChars,
        0,
      ),
      elapsedMs: Math.max(0, Date.now() - options.startedAt),
    },
    recoveries: options.recoveries,
  };
}

function assertPublicFixture(
  fixture: NavBrainDecisionForcedGapPublicFixture,
): void {
  if (
    fixture.schemaVersion !== 1 ||
    fixture.protocolVersion !== NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL ||
    !fixture.case.id.trim() ||
    !fixture.case.decisionId.trim() ||
    !fixture.case.objective.trim() ||
    fixture.case.verificationRequired !== true
  ) {
    throw new Error("The public forced-gap fixture does not match protocol v1.");
  }
  const requirementIds = new Set(fixture.case.requirements.map((item) => item.id));
  if (
    requirementIds.size !== fixture.case.requirements.length ||
    fixture.case.requirements.some((item) => !item.id.trim())
  ) {
    throw new Error("Forced-gap requirements must have unique non-empty IDs.");
  }
  const referenceIds = new Set(fixture.case.references.map((item) => item.id));
  if (
    referenceIds.size !== fixture.case.references.length ||
    fixture.case.references.some((item) => !item.id.trim() || !item.path.trim())
  ) {
    throw new Error("Forced-gap references must have unique IDs and paths.");
  }
  for (const reference of fixture.case.references) {
    for (const requirementId of reference.activeSupport
      ?.satisfiesRequirementIds ?? []) {
      if (!requirementIds.has(requirementId)) {
        throw new Error(`Active support names unknown contract ${requirementId}.`);
      }
    }
  }
}

function assertEvaluatorFixture(
  prepared: PreparedNavBrainDecisionForcedGapCase,
  evaluator: NavBrainDecisionForcedGapEvaluatorFixture,
): void {
  if (
    evaluator.schemaVersion !== 1 ||
    evaluator.protocolVersion !== NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL ||
    evaluator.caseId !== prepared.caseId ||
    !Number.isInteger(evaluator.evaluatorRevision) ||
    evaluator.evaluatorRevision < 1
  ) {
    throw new Error("The private evaluator does not match the prepared case.");
  }
}

function evaluatePatterns(
  value: string,
  assertions: Array<{ id: string; patterns: string[] }>,
) {
  return assertions.map((assertion) => {
    const missingPatterns = assertion.patterns.filter((pattern) =>
      !new RegExp(pattern, "i").test(value)
    );
    return {
      id: assertion.id,
      passed: missingPatterns.length === 0,
      missingPatterns,
    };
  });
}

function stripCodeFence(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array.`);
  }
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function requireStringArray(
  value: unknown,
  label: string,
  allowEmpty = false,
): string[] {
  const result = requireArray(value, label).map((item, index) =>
    requireString(item, `${label}[${index}]`)
  );
  if (!allowEmpty && !result.length) {
    throw new Error(`${label} must not be empty.`);
  }
  return [...new Set(result)];
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

function serializedMessageChars(messages: AIMessage[]): number {
  return JSON.stringify(messages).length;
}

function sameSet(left: string[], right: string[]): boolean {
  return left.length === right.length &&
    [...new Set(left)].every((value) => new Set(right).has(value));
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
