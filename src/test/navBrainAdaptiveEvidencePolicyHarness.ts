import {
  NavBrainActivationSession,
} from "./navBrainActivationSessionHarness";
import {
  NavBrainSufficiencyAssessment,
  assessNavBrainDecisionSufficiency,
} from "./navBrainDecisionStateHarness";

export type NavBrainAdaptiveEvidenceRepresentation =
  | "snippet"
  | "locator"
  | "claim"
  | "literal_recovery"
  | "checkpoint";

export type NavBrainAdaptiveRecoveryTargetKind =
  | "gap"
  | "requirement"
  | "conflict"
  | "support"
  | "literal_need";

export interface NavBrainAdaptiveRecoveryProposal {
  id: string;
  representation: "literal_recovery";
  target: {
    kind: NavBrainAdaptiveRecoveryTargetKind;
    id: string;
  };
  referenceIds: string[];
  expectedImpact: "required" | "material" | "unlikely";
}

export interface NavBrainAdaptiveRecoveryOption {
  id: string;
  target: {
    kind: NavBrainAdaptiveRecoveryTargetKind;
    id: string;
  };
  referenceIds: string[];
  coverage: "complete" | "partial" | "none";
  estimatedProjectedChars: number;
}

export interface NavBrainAdaptiveRetrievalSignals {
  candidateCount: number;
  locatorChars: number;
  estimatedSnippetChars: number;
  relevanceConcentration: "concentrated" | "mixed" | "sparse" | "unknown";
}

export type NavBrainAdaptiveMetricAvailability = "reported" | "unavailable";

export type NavBrainAdaptiveEconomicMetric =
  | "calls"
  | "uncached_input"
  | "output"
  | "reasoning"
  | "latency";

export interface NavBrainAdaptiveProviderEconomicProfile {
  schemaVersion: 1;
  profileId: string;
  revision: number;
  providerId: string;
  modelId: string;
  source: {
    protocolVersion: string;
    batchIds: string[];
    sampleCount: number;
    thresholdBasis: "raw_followup_median_ceiling";
  };
  availability: {
    inputTokens: NavBrainAdaptiveMetricAvailability;
    outputTokens: NavBrainAdaptiveMetricAvailability;
    reasoningTokens: NavBrainAdaptiveMetricAvailability;
    latency: NavBrainAdaptiveMetricAvailability;
    cachedInputTokens: NavBrainAdaptiveMetricAvailability;
  };
  materialRecoveryThresholds: {
    maxAdditionalCalls: number;
    maxUncachedInputTokens: number | "unavailable";
    maxOutputTokens: number | "unavailable";
    maxReasoningTokens: number | "unavailable";
    maxLatencyMs: number | "unavailable";
  };
}

export interface NavBrainAdaptiveRecoveryCostEstimate {
  estimatedAdditionalCalls: number;
  estimatedInputTokens: number;
  estimatedCachedInputTokens: number | "unavailable";
  estimatedOutputTokens: number;
  estimatedReasoningTokens: number | "unavailable";
  estimatedLatencyMs: number;
}

export interface NavBrainAdaptiveProviderEconomics {
  profile: NavBrainAdaptiveProviderEconomicProfile;
  estimate: NavBrainAdaptiveRecoveryCostEstimate;
}

export interface NavBrainAdaptiveEconomicAssessment {
  profileId: string;
  profileRevision: number;
  admission:
    | "required_evidence"
    | "required_literal_need"
    | "within_threshold"
    | "threshold_exceeded";
  exceededMetrics: NavBrainAdaptiveEconomicMetric[];
  assessedUncachedInputTokens: number;
  cacheTreatment: "reported_discount" | "unavailable_no_discount";
  estimate: NavBrainAdaptiveRecoveryCostEstimate;
}

export interface NavBrainAdaptiveTaskPolicy {
  taskKind: "answer" | "mutation";
  risk: "low" | "medium" | "high";
  reversibility: "reversible" | "difficult" | "irreversible";
  literalNeed: "none" | "exact_edit" | "verification";
}

export interface NavBrainAdaptivePolicyReference {
  id: string;
  path?: string;
  sourceVersion?: string;
  authorized: boolean;
  current: boolean;
}

export interface NavBrainAdaptiveEvidencePolicyInput {
  schemaVersion: 3;
  decision: {
    id: string;
    status: string;
    sufficiency: NavBrainSufficiencyAssessment;
    checkpointFreshness: "fresh" | "needs_revalidation" | "unavailable";
  };
  proposal: NavBrainAdaptiveRecoveryProposal;
  recoveryOptions: NavBrainAdaptiveRecoveryOption[];
  references: NavBrainAdaptivePolicyReference[];
  retrieval: NavBrainAdaptiveRetrievalSignals;
  task: NavBrainAdaptiveTaskPolicy;
  recovery: {
    completedCount: number;
    maximumCount: number;
  };
  budget: {
    remainingDecisionTransitions: number;
    remainingProjections: number;
    remainingProjectedChars: number;
  };
  providerEconomics: NavBrainAdaptiveProviderEconomics;
}

export type NavBrainAdaptiveEvidenceReasonCode =
  | "decision_sufficient"
  | "mandatory_gap"
  | "missing_required_contract"
  | "critical_conflict"
  | "source_needs_revalidation"
  | "exact_literal_need"
  | "no_material_blocker"
  | "proposal_does_not_target_blocker"
  | "unknown_or_stale_reference"
  | "recovery_budget_exhausted"
  | "insufficient_session_budget"
  | "unlikely_to_change_decision"
  | "no_complete_recovery_option"
  | "recovery_narrowed"
  | "smallest_complete_reference_set"
  | "second_recovery_requires_required_impact"
  | "second_recovery_allowed_for_remaining_blocker"
  | "provider_economic_threshold_passed"
  | "provider_economic_threshold_exceeded"
  | "required_evidence_bypasses_economic_threshold"
  | "recovery_allowed"
  | "recovery_denied";

export interface NavBrainAdaptiveEvidenceRecommendation {
  decisionId: string;
  proposalId: string;
  disposition: "allow" | "narrow" | "deny";
  requestedRepresentation: "literal_recovery";
  selectedRepresentation: NavBrainAdaptiveEvidenceRepresentation;
  requestedReferenceIds: string[];
  selectedReferenceIds: string[];
  selectedRecoveryOptionId?: string;
  reasonCodes: NavBrainAdaptiveEvidenceReasonCode[];
  sufficiency: NavBrainSufficiencyAssessment;
  economics: NavBrainAdaptiveEconomicAssessment;
  authority: {
    advisoryOnly: true;
    evaluatorFree: true;
    executesTools: false;
    mutatesDecisionState: false;
    grantsPermissions: false;
    determinesTruth: false;
  };
}

export function createNavBrainAdaptiveEvidencePolicyInput(options: {
  session: NavBrainActivationSession;
  decisionId: string;
  checkpointFreshness: "fresh" | "needs_revalidation" | "unavailable";
  proposal: NavBrainAdaptiveRecoveryProposal;
  recoveryOptions?: NavBrainAdaptiveRecoveryOption[];
  retrieval: NavBrainAdaptiveRetrievalSignals;
  task: NavBrainAdaptiveTaskPolicy;
  completedRecoveries: number;
  maximumRecoveries: number;
  providerEconomics: NavBrainAdaptiveProviderEconomics;
}): NavBrainAdaptiveEvidencePolicyInput {
  if (options.session.status !== "active") {
    throw new Error(`ActivationSession ${options.session.id} has ended.`);
  }
  const aggregate = options.session.decisions[options.decisionId];
  if (!aggregate) {
    throw new Error(`Unknown adaptive-policy decision ${options.decisionId}.`);
  }
  if (options.proposal.id.trim() === "") {
    throw new Error("Adaptive recovery proposal id is required.");
  }
  if (options.proposal.representation !== "literal_recovery") {
    throw new Error("The first adaptive slice accepts only literal recovery proposals.");
  }
  if (options.proposal.referenceIds.some((id) => !id.trim())) {
    throw new Error("Adaptive recovery reference ids must be non-empty.");
  }
  if (unique(options.proposal.referenceIds).length !== options.proposal.referenceIds.length) {
    throw new Error("Adaptive recovery reference ids must be unique.");
  }
  validateRetrievalSignals(options.retrieval);
  validateTaskPolicy(options.task);
  validateRecoveryBudget(
    options.completedRecoveries,
    options.maximumRecoveries,
  );
  validateProviderEconomics(options.providerEconomics);

  const recoveryOptions = structuredClone(options.recoveryOptions ?? []);
  validateRecoveryOptions(recoveryOptions);
  const allReferenceIds = unique([
    ...options.proposal.referenceIds,
    ...recoveryOptions.flatMap((option) => option.referenceIds),
  ]);
  const references = allReferenceIds.map((referenceId) => {
    const authorized = aggregate.references[referenceId];
    const current = options.session.currentSources[referenceId];
    const isCurrent = Boolean(
      authorized && current && authorized.validity === "valid" &&
      authorized.path === current.path &&
      authorized.sourceVersion === current.sourceVersion,
    );
    return {
      id: referenceId,
      path: authorized?.path,
      sourceVersion: authorized?.sourceVersion,
      authorized: Boolean(authorized),
      current: isCurrent,
    };
  });
  const input: NavBrainAdaptiveEvidencePolicyInput = {
    schemaVersion: 3,
    decision: {
      id: aggregate.decision.id,
      status: aggregate.decision.status,
      sufficiency: structuredClone(
        assessNavBrainDecisionSufficiency(aggregate),
      ),
      checkpointFreshness: options.checkpointFreshness,
    },
    proposal: structuredClone(options.proposal),
    recoveryOptions,
    references,
    retrieval: structuredClone(options.retrieval),
    task: structuredClone(options.task),
    recovery: {
      completedCount: options.completedRecoveries,
      maximumCount: options.maximumRecoveries,
    },
    budget: {
      remainingDecisionTransitions: Math.max(
        0,
        options.session.budgets.maxDecisionTransitions -
          options.session.usage.decisionTransitions,
      ),
      remainingProjections: Math.max(
        0,
        options.session.budgets.maxProjections -
          options.session.usage.projections,
      ),
      remainingProjectedChars: Math.max(
        0,
        options.session.budgets.maxProjectedChars -
          options.session.usage.projectedChars,
      ),
    },
    providerEconomics: structuredClone(options.providerEconomics),
  };
  validateAdaptiveInput(input);
  return deepFreeze(input);
}

export function selectNavBrainAdaptiveEvidencePolicy(
  input: NavBrainAdaptiveEvidencePolicyInput,
): NavBrainAdaptiveEvidenceRecommendation {
  validateAdaptiveInput(input);
  const proposal = input.proposal;
  const requestedReferenceIds = [...proposal.referenceIds];
  const exactLiteralNeed = proposal.target.kind === "literal_need" &&
    input.task.literalNeed !== "none";
  const economicAssessment = assessProviderEconomics(
    input.providerEconomics,
    proposal.expectedImpact,
    exactLiteralNeed,
  );
  const recommend = (
    disposition: NavBrainAdaptiveEvidenceRecommendation["disposition"],
    selectedRepresentation: NavBrainAdaptiveEvidenceRepresentation,
    selectedReferenceIds: string[],
    reasonCodes: NavBrainAdaptiveEvidenceReasonCode[],
    selectedRecoveryOptionId?: string,
  ): NavBrainAdaptiveEvidenceRecommendation => deepFreeze({
    decisionId: input.decision.id,
    proposalId: proposal.id,
    disposition,
    requestedRepresentation: proposal.representation,
    selectedRepresentation,
    requestedReferenceIds,
    selectedReferenceIds: [...selectedReferenceIds],
    ...(selectedRecoveryOptionId ? { selectedRecoveryOptionId } : {}),
    reasonCodes: unique(reasonCodes),
    sufficiency: structuredClone(input.decision.sufficiency),
    economics: structuredClone(economicAssessment),
    authority: {
      advisoryOnly: true,
      evaluatorFree: true,
      executesTools: false,
      mutatesDecisionState: false,
      grantsPermissions: false,
      determinesTruth: false,
    },
  });

  if (input.recovery.completedCount >= input.recovery.maximumCount) {
    return recommend("deny", fallbackRepresentation(input), [], [
      "recovery_budget_exhausted",
      "recovery_denied",
    ]);
  }
  if (
    input.budget.remainingDecisionTransitions < 2 ||
    input.budget.remainingProjections < 1 ||
    input.budget.remainingProjectedChars < 1
  ) {
    return recommend("deny", fallbackRepresentation(input), [], [
      "insufficient_session_budget",
      "recovery_denied",
    ]);
  }
  if (proposal.expectedImpact === "unlikely") {
    return recommend("deny", fallbackRepresentation(input), [], [
      "unlikely_to_change_decision",
      "recovery_denied",
    ]);
  }

  const blocker = classifyProposalBlocker(input);
  if (
    input.decision.sufficiency.result === "sufficient" &&
    input.decision.checkpointFreshness === "fresh" &&
    !exactLiteralNeed
  ) {
    return recommend("deny", "checkpoint", [], [
      "decision_sufficient",
      "no_material_blocker",
      "recovery_denied",
    ]);
  }
  if (!blocker && !exactLiteralNeed) {
    return recommend("deny", fallbackRepresentation(input), [], [
      "proposal_does_not_target_blocker",
      "recovery_denied",
    ]);
  }
  if (
    input.recovery.completedCount > 0 &&
    proposal.expectedImpact !== "required"
  ) {
    return recommend("deny", fallbackRepresentation(input), [], [
      "second_recovery_requires_required_impact",
      "recovery_denied",
    ]);
  }
  if (economicAssessment.admission === "threshold_exceeded") {
    return recommend("deny", fallbackRepresentation(input), [], [
      "provider_economic_threshold_exceeded",
      "recovery_denied",
    ]);
  }

  const selection = selectRecoveryReferences(input);
  if (!selection) {
    const requestedAreCurrent = requestedReferenceIds.length > 0 &&
      requestedReferenceIds.every((referenceId) =>
        isCurrentAuthorizedReference(input, referenceId)
      );
    return recommend("deny", fallbackRepresentation(input), [], [
      requestedAreCurrent
        ? "no_complete_recovery_option"
        : "unknown_or_stale_reference",
      "recovery_denied",
    ]);
  }
  const baseReasons: NavBrainAdaptiveEvidenceReasonCode[] = [
    exactLiteralNeed ? "exact_literal_need" : blocker!,
  ];
  baseReasons.push(
    economicAssessment.admission === "within_threshold"
      ? "provider_economic_threshold_passed"
      : "required_evidence_bypasses_economic_threshold",
  );
  if (input.recovery.completedCount > 0) {
    baseReasons.push("second_recovery_allowed_for_remaining_blocker");
  }
  if (selection.narrowed) {
    baseReasons.push(
      "smallest_complete_reference_set",
      "recovery_narrowed",
    );
  } else {
    baseReasons.push("recovery_allowed");
  }
  return recommend(
    selection.narrowed ? "narrow" : "allow",
    "literal_recovery",
    selection.referenceIds,
    baseReasons,
    selection.optionId,
  );
}

interface RecoverySelection {
  optionId?: string;
  referenceIds: string[];
  narrowed: boolean;
}

function selectRecoveryReferences(
  input: NavBrainAdaptiveEvidencePolicyInput,
): RecoverySelection | undefined {
  const requested = new Set(input.proposal.referenceIds);
  const candidates = input.recoveryOptions
    .filter((option) =>
      sameTarget(option.target, input.proposal.target) &&
      option.coverage === "complete" &&
      option.referenceIds.every((referenceId) => requested.has(referenceId)) &&
      option.referenceIds.every((referenceId) =>
        isCurrentAuthorizedReference(input, referenceId)
      ) &&
      option.estimatedProjectedChars <=
        input.budget.remainingProjectedChars
    )
    .sort((left, right) =>
      left.referenceIds.length - right.referenceIds.length ||
      left.estimatedProjectedChars - right.estimatedProjectedChars ||
      left.id.localeCompare(right.id)
    );
  const selected = candidates[0];
  if (selected) {
    return {
      optionId: selected.id,
      referenceIds: [...selected.referenceIds],
      narrowed: selected.referenceIds.length < input.proposal.referenceIds.length,
    };
  }
  if (
    input.recoveryOptions.length === 0 &&
    input.proposal.referenceIds.length === 1 &&
    isCurrentAuthorizedReference(input, input.proposal.referenceIds[0])
  ) {
    return {
      referenceIds: [...input.proposal.referenceIds],
      narrowed: false,
    };
  }
  return undefined;
}

function sameTarget(
  left: NavBrainAdaptiveRecoveryOption["target"],
  right: NavBrainAdaptiveRecoveryProposal["target"],
): boolean {
  return left.kind === right.kind && left.id === right.id;
}

function isCurrentAuthorizedReference(
  input: NavBrainAdaptiveEvidencePolicyInput,
  referenceId: string,
): boolean {
  const reference = input.references.find((candidate) =>
    candidate.id === referenceId
  );
  return Boolean(reference?.authorized && reference.current);
}

function classifyProposalBlocker(
  input: NavBrainAdaptiveEvidencePolicyInput,
): Exclude<
  NavBrainAdaptiveEvidenceReasonCode,
  | "decision_sufficient"
  | "exact_literal_need"
  | "no_material_blocker"
  | "proposal_does_not_target_blocker"
  | "unknown_or_stale_reference"
  | "recovery_budget_exhausted"
  | "insufficient_session_budget"
  | "unlikely_to_change_decision"
  | "recovery_allowed"
  | "recovery_denied"
> | undefined {
  const target = input.proposal.target;
  const sufficiency = input.decision.sufficiency;
  if (
    target.kind === "gap" &&
    sufficiency.openMandatoryGapIds.includes(target.id)
  ) {
    return "mandatory_gap";
  }
  if (
    target.kind === "requirement" &&
    sufficiency.missingRequirementIds.includes(target.id)
  ) {
    return "missing_required_contract";
  }
  if (
    target.kind === "conflict" &&
    sufficiency.unresolvedCriticalConflictIds.includes(target.id)
  ) {
    return "critical_conflict";
  }
  if (
    target.kind === "support" &&
    sufficiency.staleSupportIds.includes(target.id)
  ) {
    return "source_needs_revalidation";
  }
  return undefined;
}

function fallbackRepresentation(
  input: NavBrainAdaptiveEvidencePolicyInput,
): "claim" | "checkpoint" {
  return input.decision.checkpointFreshness === "fresh"
    ? "checkpoint"
    : "claim";
}

function validateAdaptiveInput(
  input: NavBrainAdaptiveEvidencePolicyInput,
): void {
  assertExactKeys(input as unknown as Record<string, unknown>, [
    "schemaVersion",
    "decision",
    "proposal",
    "recoveryOptions",
    "references",
    "retrieval",
    "task",
    "recovery",
    "budget",
    "providerEconomics",
  ], "AdaptiveEvidencePolicyInput");
  if (input.schemaVersion !== 3) {
    throw new Error("Adaptive evidence policy schema version is unsupported.");
  }
  assertExactKeys(input.decision as unknown as Record<string, unknown>, [
    "id",
    "status",
    "sufficiency",
    "checkpointFreshness",
  ], "AdaptiveEvidencePolicyInput.decision");
  assertExactKeys(input.proposal as unknown as Record<string, unknown>, [
    "id",
    "representation",
    "target",
    "referenceIds",
    "expectedImpact",
  ], "AdaptiveEvidencePolicyInput.proposal");
  assertExactKeys(input.proposal.target as unknown as Record<string, unknown>, [
    "kind",
    "id",
  ], "AdaptiveEvidencePolicyInput.proposal.target");
  validateRecoveryOptions(input.recoveryOptions);
  assertExactKeys(input.retrieval as unknown as Record<string, unknown>, [
    "candidateCount",
    "locatorChars",
    "estimatedSnippetChars",
    "relevanceConcentration",
  ], "AdaptiveEvidencePolicyInput.retrieval");
  assertExactKeys(input.task as unknown as Record<string, unknown>, [
    "taskKind",
    "risk",
    "reversibility",
    "literalNeed",
  ], "AdaptiveEvidencePolicyInput.task");
  assertExactKeys(input.recovery as unknown as Record<string, unknown>, [
    "completedCount",
    "maximumCount",
  ], "AdaptiveEvidencePolicyInput.recovery");
  assertExactKeys(input.budget as unknown as Record<string, unknown>, [
    "remainingDecisionTransitions",
    "remainingProjections",
    "remainingProjectedChars",
  ], "AdaptiveEvidencePolicyInput.budget");
  for (const [index, reference] of input.references.entries()) {
    assertExactKeys(reference as unknown as Record<string, unknown>, [
      "id",
      "path",
      "sourceVersion",
      "authorized",
      "current",
    ], `AdaptiveEvidencePolicyInput.references[${index}]`);
  }
  if (!input.decision.id.trim() || !input.decision.status.trim()) {
    throw new Error("Adaptive decision identity and status are required.");
  }
  if (
    !(["fresh", "needs_revalidation", "unavailable"] as const).includes(
      input.decision.checkpointFreshness,
    )
  ) {
    throw new Error("Adaptive checkpoint freshness is invalid.");
  }
  validateSufficiency(input.decision.sufficiency);
  if (
    !input.proposal.id.trim() || !input.proposal.target.id.trim() ||
    input.proposal.representation !== "literal_recovery"
  ) {
    throw new Error("Adaptive recovery proposal is invalid.");
  }
  if (
    !(["gap", "requirement", "conflict", "support", "literal_need"] as const)
      .includes(input.proposal.target.kind)
  ) {
    throw new Error("Adaptive recovery target kind is invalid.");
  }
  if (
    !(["required", "material", "unlikely"] as const).includes(
      input.proposal.expectedImpact,
    )
  ) {
    throw new Error("Adaptive recovery expected impact is invalid.");
  }
  if (
    input.proposal.referenceIds.some((id) => !id.trim()) ||
    unique(input.proposal.referenceIds).length !==
      input.proposal.referenceIds.length
  ) {
    throw new Error("Adaptive recovery references must be unique and non-empty.");
  }
  validateRetrievalSignals(input.retrieval);
  validateTaskPolicy(input.task);
  validateRecoveryBudget(
    input.recovery.completedCount,
    input.recovery.maximumCount,
  );
  validateProviderEconomics(input.providerEconomics);
  for (const [name, value] of Object.entries(input.budget)) {
    requireNonNegativeInteger(value, `Adaptive budget ${name}`);
  }
}

function validateRecoveryOptions(
  options: NavBrainAdaptiveRecoveryOption[],
): void {
  if (unique(options.map((option) => option.id)).length !== options.length) {
    throw new Error("Adaptive recovery option ids must be unique.");
  }
  for (const [index, option] of options.entries()) {
    const label = `AdaptiveEvidencePolicyInput.recoveryOptions[${index}]`;
    assertExactKeys(option as unknown as Record<string, unknown>, [
      "id",
      "target",
      "referenceIds",
      "coverage",
      "estimatedProjectedChars",
    ], label);
    assertExactKeys(option.target as unknown as Record<string, unknown>, [
      "kind",
      "id",
    ], `${label}.target`);
    if (!option.id.trim() || !option.target.id.trim()) {
      throw new Error("Adaptive recovery option identity is required.");
    }
    if (
      !( ["gap", "requirement", "conflict", "support", "literal_need"] as const)
        .includes(option.target.kind)
    ) {
      throw new Error("Adaptive recovery option target kind is invalid.");
    }
    if (!( ["complete", "partial", "none"] as const).includes(option.coverage)) {
      throw new Error("Adaptive recovery option coverage is invalid.");
    }
    if (
      option.referenceIds.length === 0 ||
      option.referenceIds.some((id) => !id.trim()) ||
      unique(option.referenceIds).length !== option.referenceIds.length
    ) {
      throw new Error(
        "Adaptive recovery option references must be unique and non-empty.",
      );
    }
    requireNonNegativeInteger(
      option.estimatedProjectedChars,
      "Adaptive recovery option projected chars",
    );
  }
}

function validateSufficiency(value: NavBrainSufficiencyAssessment): void {
  assertExactKeys(value as unknown as Record<string, unknown>, [
    "result",
    "satisfiedRequirementIds",
    "missingRequirementIds",
    "openMandatoryGapIds",
    "unresolvedCriticalConflictIds",
    "staleSupportIds",
    "reasons",
  ], "AdaptiveEvidencePolicyInput.decision.sufficiency");
  if (!( ["sufficient", "insufficient", "blocked"] as const).includes(value.result)) {
    throw new Error("Adaptive sufficiency result is invalid.");
  }
}

function validateRetrievalSignals(
  value: NavBrainAdaptiveRetrievalSignals,
): void {
  requireNonNegativeInteger(value.candidateCount, "Adaptive candidate count");
  requireNonNegativeInteger(value.locatorChars, "Adaptive locator chars");
  requireNonNegativeInteger(
    value.estimatedSnippetChars,
    "Adaptive estimated snippet chars",
  );
  if (
    !(["concentrated", "mixed", "sparse", "unknown"] as const).includes(
      value.relevanceConcentration,
    )
  ) {
    throw new Error("Adaptive relevance concentration is invalid.");
  }
}

function validateTaskPolicy(value: NavBrainAdaptiveTaskPolicy): void {
  if (!( ["answer", "mutation"] as const).includes(value.taskKind)) {
    throw new Error("Adaptive task kind is invalid.");
  }
  if (!( ["low", "medium", "high"] as const).includes(value.risk)) {
    throw new Error("Adaptive task risk is invalid.");
  }
  if (
    !( ["reversible", "difficult", "irreversible"] as const).includes(
      value.reversibility,
    )
  ) {
    throw new Error("Adaptive task reversibility is invalid.");
  }
  if (!( ["none", "exact_edit", "verification"] as const).includes(value.literalNeed)) {
    throw new Error("Adaptive literal need is invalid.");
  }
}

function validateRecoveryBudget(completed: number, maximum: number): void {
  requireNonNegativeInteger(completed, "Adaptive completed recovery count");
  requireNonNegativeInteger(maximum, "Adaptive maximum recovery count");
}

function validateProviderEconomics(
  value: NavBrainAdaptiveProviderEconomics,
): void {
  assertExactKeys(value as unknown as Record<string, unknown>, [
    "profile",
    "estimate",
  ], "AdaptiveEvidencePolicyInput.providerEconomics");
  validateProviderEconomicProfile(value.profile);
  validateRecoveryCostEstimate(value.estimate);
  if (
    value.profile.availability.reasoningTokens === "unavailable" &&
    value.estimate.estimatedReasoningTokens !== "unavailable"
  ) {
    throw new Error("Unavailable provider reasoning cannot receive an estimate.");
  }
  if (
    value.profile.availability.reasoningTokens === "reported" &&
    value.estimate.estimatedReasoningTokens === "unavailable"
  ) {
    throw new Error("Reported provider reasoning requires an estimate.");
  }
  if (
    value.profile.availability.cachedInputTokens === "unavailable" &&
    value.estimate.estimatedCachedInputTokens !== "unavailable"
  ) {
    throw new Error("Unavailable provider cache cannot receive an estimate.");
  }
  if (
    value.profile.availability.cachedInputTokens === "reported" &&
    value.estimate.estimatedCachedInputTokens === "unavailable"
  ) {
    throw new Error("Reported provider cache requires an estimate.");
  }
}

function validateProviderEconomicProfile(
  value: NavBrainAdaptiveProviderEconomicProfile,
): void {
  assertExactKeys(value as unknown as Record<string, unknown>, [
    "schemaVersion",
    "profileId",
    "revision",
    "providerId",
    "modelId",
    "source",
    "availability",
    "materialRecoveryThresholds",
  ], "AdaptiveEvidencePolicyInput.providerEconomics.profile");
  if (value.schemaVersion !== 1) {
    throw new Error("Adaptive provider economic profile version is unsupported.");
  }
  if (
    !value.profileId.trim() || !value.providerId.trim() ||
    !value.modelId.trim()
  ) {
    throw new Error("Adaptive provider cost profile identity is required.");
  }
  requirePositiveInteger(value.revision, "Adaptive provider profile revision");
  assertExactKeys(value.source as unknown as Record<string, unknown>, [
    "protocolVersion",
    "batchIds",
    "sampleCount",
    "thresholdBasis",
  ], "AdaptiveEvidencePolicyInput.providerEconomics.profile.source");
  if (
    !value.source.protocolVersion.trim() ||
    value.source.batchIds.length === 0 ||
    value.source.batchIds.some((id) => !id.trim()) ||
    unique(value.source.batchIds).length !== value.source.batchIds.length ||
    value.source.thresholdBasis !== "raw_followup_median_ceiling"
  ) {
    throw new Error("Adaptive provider economic source is invalid.");
  }
  requirePositiveInteger(
    value.source.sampleCount,
    "Adaptive provider economic sample count",
  );
  assertExactKeys(value.availability as unknown as Record<string, unknown>, [
    "inputTokens",
    "outputTokens",
    "reasoningTokens",
    "latency",
    "cachedInputTokens",
  ], "AdaptiveEvidencePolicyInput.providerEconomics.profile.availability");
  for (const availability of Object.values(value.availability)) {
    if (!( ["reported", "unavailable"] as const).includes(availability)) {
      throw new Error("Adaptive provider metric availability is invalid.");
    }
  }
  const thresholds = value.materialRecoveryThresholds;
  assertExactKeys(thresholds as unknown as Record<string, unknown>, [
    "maxAdditionalCalls",
    "maxUncachedInputTokens",
    "maxOutputTokens",
    "maxReasoningTokens",
    "maxLatencyMs",
  ], "AdaptiveEvidencePolicyInput.providerEconomics.profile.materialRecoveryThresholds");
  requirePositiveInteger(
    thresholds.maxAdditionalCalls,
    "Adaptive material recovery call threshold",
  );
  validateOptionalThreshold(
    thresholds.maxUncachedInputTokens,
    "Adaptive material recovery input threshold",
  );
  validateOptionalThreshold(
    thresholds.maxOutputTokens,
    "Adaptive material recovery output threshold",
  );
  validateOptionalThreshold(
    thresholds.maxReasoningTokens,
    "Adaptive material recovery reasoning threshold",
  );
  validateOptionalThreshold(
    thresholds.maxLatencyMs,
    "Adaptive material recovery latency threshold",
  );
  if (
    value.availability.inputTokens === "unavailable" &&
    thresholds.maxUncachedInputTokens !== "unavailable"
  ) {
    throw new Error("Unavailable provider input cannot define a threshold.");
  }
  if (
    value.availability.outputTokens === "unavailable" &&
    thresholds.maxOutputTokens !== "unavailable"
  ) {
    throw new Error("Unavailable provider output cannot define a threshold.");
  }
  if (
    value.availability.reasoningTokens === "unavailable" &&
    thresholds.maxReasoningTokens !== "unavailable"
  ) {
    throw new Error("Unavailable provider reasoning cannot define a threshold.");
  }
  if (
    value.availability.latency === "unavailable" &&
    thresholds.maxLatencyMs !== "unavailable"
  ) {
    throw new Error("Unavailable provider latency cannot define a threshold.");
  }
}

function validateRecoveryCostEstimate(
  value: NavBrainAdaptiveRecoveryCostEstimate,
): void {
  assertExactKeys(value as unknown as Record<string, unknown>, [
    "estimatedAdditionalCalls",
    "estimatedInputTokens",
    "estimatedCachedInputTokens",
    "estimatedOutputTokens",
    "estimatedReasoningTokens",
    "estimatedLatencyMs",
  ], "AdaptiveEvidencePolicyInput.providerEconomics.estimate");
  requirePositiveInteger(
    value.estimatedAdditionalCalls,
    "Adaptive additional call estimate",
  );
  requireNonNegativeInteger(
    value.estimatedInputTokens,
    "Adaptive input estimate",
  );
  if (value.estimatedCachedInputTokens !== "unavailable") {
    requireNonNegativeInteger(
      value.estimatedCachedInputTokens,
      "Adaptive cached input estimate",
    );
    if (value.estimatedCachedInputTokens > value.estimatedInputTokens) {
      throw new Error("Adaptive cached input cannot exceed total input.");
    }
  }
  requireNonNegativeInteger(
    value.estimatedOutputTokens,
    "Adaptive output estimate",
  );
  if (value.estimatedReasoningTokens !== "unavailable") {
    requireNonNegativeInteger(
      value.estimatedReasoningTokens,
      "Adaptive reasoning estimate",
    );
  }
  requireNonNegativeInteger(
    value.estimatedLatencyMs,
    "Adaptive latency estimate",
  );
}

function validateOptionalThreshold(value: number | "unavailable", label: string): void {
  if (value !== "unavailable") {
    requireNonNegativeInteger(value, label);
  }
}

function assessProviderEconomics(
  economics: NavBrainAdaptiveProviderEconomics,
  expectedImpact: NavBrainAdaptiveRecoveryProposal["expectedImpact"],
  exactLiteralNeed: boolean,
): NavBrainAdaptiveEconomicAssessment {
  const { profile, estimate } = economics;
  const cachedInput = estimate.estimatedCachedInputTokens;
  const assessedUncachedInputTokens = cachedInput === "unavailable"
    ? estimate.estimatedInputTokens
    : Math.max(0, estimate.estimatedInputTokens - cachedInput);
  const thresholds = profile.materialRecoveryThresholds;
  const exceededMetrics: NavBrainAdaptiveEconomicMetric[] = [];
  if (estimate.estimatedAdditionalCalls > thresholds.maxAdditionalCalls) {
    exceededMetrics.push("calls");
  }
  if (
    thresholds.maxUncachedInputTokens !== "unavailable" &&
    assessedUncachedInputTokens > thresholds.maxUncachedInputTokens
  ) {
    exceededMetrics.push("uncached_input");
  }
  if (
    thresholds.maxOutputTokens !== "unavailable" &&
    estimate.estimatedOutputTokens > thresholds.maxOutputTokens
  ) {
    exceededMetrics.push("output");
  }
  if (
    thresholds.maxReasoningTokens !== "unavailable" &&
    estimate.estimatedReasoningTokens !== "unavailable" &&
    estimate.estimatedReasoningTokens > thresholds.maxReasoningTokens
  ) {
    exceededMetrics.push("reasoning");
  }
  if (
    thresholds.maxLatencyMs !== "unavailable" &&
    estimate.estimatedLatencyMs > thresholds.maxLatencyMs
  ) {
    exceededMetrics.push("latency");
  }
  return {
    profileId: profile.profileId,
    profileRevision: profile.revision,
    admission: exactLiteralNeed
      ? "required_literal_need"
      : expectedImpact === "required"
      ? "required_evidence"
      : exceededMetrics.length === 0
      ? "within_threshold"
      : "threshold_exceeded",
    exceededMetrics,
    assessedUncachedInputTokens,
    cacheTreatment: cachedInput === "unavailable"
      ? "unavailable_no_discount"
      : "reported_discount",
    estimate: structuredClone(estimate),
  };
}

function assertExactKeys(
  value: Record<string, unknown>,
  allowed: string[],
  label: string,
): void {
  const allowedKeys = new Set(allowed);
  const unexpected = Object.keys(value).filter((key) => !allowedKeys.has(key));
  if (unexpected.length > 0) {
    throw new Error(`${label} has unexpected field ${unexpected[0]}.`);
  }
}

function requireNonNegativeInteger(value: unknown, label: string): void {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
}

function requirePositiveInteger(value: unknown, label: string): void {
  if (!Number.isInteger(value) || (value as number) < 1) {
    throw new Error(`${label} must be a positive integer.`);
  }
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
