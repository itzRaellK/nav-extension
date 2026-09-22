import {
  NavBrainActivationSession,
} from "./navBrainActivationSessionHarness";
import {
  NavBrainDecisionAggregate,
  NavBrainSufficiencyAssessment,
  assessNavBrainDecisionSufficiency,
} from "./navBrainDecisionStateHarness";

export type NavBrainExecutiveAction =
  | "recover"
  | "verify"
  | "act"
  | "ask_user"
  | "answer_with_uncertainty"
  | "stop";

export type NavBrainExecutiveNextStep =
  | "load_context"
  | "request_recovery"
  | "await_recovery_observation"
  | "request_sufficiency_transition"
  | "propose_supported_outcome"
  | "execute_committed_outcome"
  | "advance_to_verification"
  | "run_verification"
  | "advance_to_closure"
  | "request_user_input"
  | "deliver_bounded_uncertain_answer"
  | "none";

export type NavBrainExecutiveReasonCode =
  | "context_not_loaded"
  | "pending_recovery"
  | "recoverable_blocker"
  | "insufficient_evidence"
  | "critical_conflict"
  | "source_needs_revalidation"
  | "recovery_budget_exhausted"
  | "no_valuable_recovery"
  | "user_input_required"
  | "uncertain_answer_is_safe"
  | "decision_is_sufficient"
  | "execution_pending"
  | "action_approval_required"
  | "action_permission_denied"
  | "verification_pending"
  | "verification_unavailable"
  | "verification_policy_missing"
  | "ready_for_closure"
  | "decision_closed"
  | "decision_blocked";

export type NavBrainExecutiveEvidenceTargetKind =
  | "gap"
  | "requirement"
  | "conflict"
  | "support";

export interface NavBrainExecutiveEvidenceOption {
  id: string;
  decisionId: string;
  target: {
    kind: NavBrainExecutiveEvidenceTargetKind;
    id: string;
  };
  referenceIds: string[];
  expectedImpact: "required" | "material" | "unlikely";
  estimatedCost: "low" | "medium" | "high";
  estimatedTransitions: number;
  estimatedProjections: number;
  estimatedProjectedChars: number;
  available: boolean;
}

export interface NavBrainExecutivePolicy {
  taskKind: "answer" | "mutation";
  risk: "low" | "medium" | "high";
  reversibility: "reversible" | "difficult" | "irreversible";
  allowUncertainAnswer: boolean;
  actionPermission?: "available" | "approval_required" | "denied";
  verificationAvailability?: "available" | "unavailable";
  userInputNeededForIds?: string[];
  evidenceOptions?: NavBrainExecutiveEvidenceOption[];
}

export interface NavBrainExecutiveBudgetSnapshot {
  remainingDecisionTransitions: number;
  remainingProjections: number;
  remainingProjectedChars: number;
  remainingCheckpoints: number;
}

export interface NavBrainExecutiveEvidenceEvaluation {
  optionId: string;
  accepted: boolean;
  reason:
    | "candidate"
    | "different_decision"
    | "non_blocking_target"
    | "unavailable"
    | "unlikely_to_change_decision"
    | "unknown_or_stale_reference"
    | "over_budget";
}

export interface NavBrainExecutiveRecommendation {
  decisionId: string;
  action: NavBrainExecutiveAction;
  nextStep: NavBrainExecutiveNextStep;
  investigation: "continue" | "stop";
  reasonCodes: NavBrainExecutiveReasonCode[];
  blockingNeedIds: string[];
  selectedEvidenceOptionId?: string;
  selectedReferenceIds: string[];
  budget: NavBrainExecutiveBudgetSnapshot;
  sufficiency: NavBrainSufficiencyAssessment;
  evidenceEvaluations: NavBrainExecutiveEvidenceEvaluation[];
  authority: {
    advisoryOnly: true;
    executesTools: false;
    mutatesDecisionState: false;
    grantsPermissions: false;
    determinesTruth: false;
  };
}

const IMPACT_ORDER = { required: 0, material: 1, unlikely: 2 } as const;
const COST_ORDER = { low: 0, medium: 1, high: 2 } as const;

export function selectNavBrainExecutiveAction(options: {
  session: NavBrainActivationSession;
  decisionId: string;
  policy: NavBrainExecutivePolicy;
}): NavBrainExecutiveRecommendation {
  if (options.session.status !== "active") {
    throw new Error(`ActivationSession ${options.session.id} has ended.`);
  }
  const aggregate = options.session.decisions[options.decisionId];
  if (!aggregate) {
    throw new Error(`Unknown session decision ${options.decisionId}.`);
  }
  validatePolicy(options.policy);
  const sufficiency = assessNavBrainDecisionSufficiency(aggregate);
  const budget = budgetSnapshot(options.session);
  const blockingNeedIds = deriveBlockingNeedIds(sufficiency);
  const evidence = evaluateEvidenceOptions(
    options.session,
    aggregate,
    options.policy.evidenceOptions ?? [],
    new Set(blockingNeedIds),
    budget,
  );
  const base = {
    decisionId: aggregate.decision.id,
    blockingNeedIds,
    budget,
    sufficiency,
    evidenceEvaluations: evidence.evaluations,
    authority: {
      advisoryOnly: true as const,
      executesTools: false as const,
      mutatesDecisionState: false as const,
      grantsPermissions: false as const,
      determinesTruth: false as const,
    },
  };

  const recommend = (
    action: NavBrainExecutiveAction,
    nextStep: NavBrainExecutiveNextStep,
    investigation: "continue" | "stop",
    reasonCodes: NavBrainExecutiveReasonCode[],
    selectedEvidenceOptionId?: string,
    selectedReferenceIds: string[] = [],
  ): NavBrainExecutiveRecommendation => deepFreeze({
    ...base,
    action,
    nextStep,
    investigation,
    reasonCodes: unique(reasonCodes),
    selectedEvidenceOptionId,
    selectedReferenceIds: [...selectedReferenceIds],
  });

  const decision = aggregate.decision;
  if (decision.status === "closed") {
    return recommend("stop", "none", "stop", ["decision_closed"]);
  }
  if (decision.status === "open") {
    if (budget.remainingDecisionTransitions < 1) {
      return unavailableRecommendation(
        recommend,
        aggregate,
        options.policy,
        ["recovery_budget_exhausted"],
      );
    }
    return recommend("act", "load_context", "continue", [
      "context_not_loaded",
    ]);
  }
  if (decision.status === "acquiring") {
    const pending = aggregate.pendingRecovery;
    const referencesAreCurrent = pending?.referenceIds.every((referenceId) =>
      isCurrentAuthorizedReference(options.session, aggregate, referenceId)
    ) ?? false;
    if (
      pending && referencesAreCurrent &&
      budget.remainingDecisionTransitions >= 1 &&
      budget.remainingProjections >= 1 &&
      budget.remainingProjectedChars >= 1
    ) {
      return recommend(
        "recover",
        "await_recovery_observation",
        "continue",
        ["pending_recovery"],
        undefined,
        pending.referenceIds,
      );
    }
    return unavailableRecommendation(
      recommend,
      aggregate,
      options.policy,
      [
        "pending_recovery",
        referencesAreCurrent
          ? "recovery_budget_exhausted"
          : "source_needs_revalidation",
      ],
    );
  }
  if (decision.status === "blocked") {
    return unavailableRecommendation(
      recommend,
      aggregate,
      options.policy,
      ["decision_blocked"],
    );
  }

  const verificationPolicyMissing = requiresVerification(options.policy) &&
    !decision.verification.required;
  if (
    verificationPolicyMissing &&
    (decision.status === "sufficient" || decision.status === "committed")
  ) {
    return recommend(
      "ask_user",
      "request_user_input",
      "stop",
      ["verification_policy_missing", "user_input_required"],
    );
  }

  if (decision.status === "committed") {
    if (
      decision.execution.status === "pending" ||
      decision.execution.status === "running"
    ) {
      const permission = options.policy.actionPermission ?? "available";
      if (permission !== "available") {
        return recommend(
          "ask_user",
          "request_user_input",
          "stop",
          [
            permission === "denied"
              ? "action_permission_denied"
              : "action_approval_required",
            "user_input_required",
          ],
        );
      }
      return recommend("act", "execute_committed_outcome", "stop", [
        "execution_pending",
        "decision_is_sufficient",
      ]);
    }
    if (decision.verification.required) {
      if (options.policy.verificationAvailability === "unavailable") {
        return recommend(
          "ask_user",
          "request_user_input",
          "stop",
          ["verification_unavailable", "user_input_required"],
        );
      }
      return recommend("verify", "advance_to_verification", "stop", [
        "verification_pending",
        "decision_is_sufficient",
      ]);
    }
    return recommend("stop", "advance_to_closure", "stop", [
      "ready_for_closure",
      "decision_is_sufficient",
    ]);
  }

  if (decision.status === "awaiting_verification") {
    if (options.policy.verificationAvailability === "unavailable") {
      return recommend(
        "ask_user",
        "request_user_input",
        "stop",
        ["verification_unavailable", "user_input_required"],
      );
    }
    return recommend("verify", "run_verification", "stop", [
      "verification_pending",
      "decision_is_sufficient",
    ]);
  }

  if (decision.status === "sufficient" || sufficiency.result === "sufficient") {
    return recommend(
      "stop",
      decision.status === "sufficient"
        ? "propose_supported_outcome"
        : "request_sufficiency_transition",
      "stop",
      ["decision_is_sufficient"],
    );
  }

  const selected = evidence.accepted[0];
  if (selected) {
    return recommend(
      "recover",
      "request_recovery",
      "continue",
      blockerReasonCodes(sufficiency, ["recoverable_blocker"]),
      selected.id,
      selected.referenceIds,
    );
  }

  const rejectedForBudget = evidence.evaluations.some((candidate) =>
    candidate.reason === "over_budget"
  );
  return unavailableRecommendation(
    recommend,
    aggregate,
    options.policy,
    blockerReasonCodes(sufficiency, [
      rejectedForBudget
        ? "recovery_budget_exhausted"
        : "no_valuable_recovery",
    ]),
  );
}

type RecommendationFactory = (
  action: NavBrainExecutiveAction,
  nextStep: NavBrainExecutiveNextStep,
  investigation: "continue" | "stop",
  reasonCodes: NavBrainExecutiveReasonCode[],
  selectedEvidenceOptionId?: string,
  selectedReferenceIds?: string[],
) => NavBrainExecutiveRecommendation;

function unavailableRecommendation(
  recommend: RecommendationFactory,
  aggregate: NavBrainDecisionAggregate,
  policy: NavBrainExecutivePolicy,
  reasons: NavBrainExecutiveReasonCode[],
): NavBrainExecutiveRecommendation {
  const blockers = new Set(deriveBlockingNeedIds(
    assessNavBrainDecisionSufficiency(aggregate),
  ));
  const explicitlyNeedsUser = (policy.userInputNeededForIds ?? []).some((id) =>
    blockers.has(id)
  );
  if (!explicitlyNeedsUser && canAnswerWithUncertainty(aggregate, policy)) {
    return recommend(
      "answer_with_uncertainty",
      "deliver_bounded_uncertain_answer",
      "stop",
      [...reasons, "uncertain_answer_is_safe"],
    );
  }
  return recommend(
    "ask_user",
    "request_user_input",
    "stop",
    [...reasons, "user_input_required"],
  );
}

function canAnswerWithUncertainty(
  aggregate: NavBrainDecisionAggregate,
  policy: NavBrainExecutivePolicy,
): boolean {
  if (
    policy.taskKind !== "answer" ||
    policy.risk !== "low" ||
    !policy.allowUncertainAnswer
  ) {
    return false;
  }
  const sufficiency = assessNavBrainDecisionSufficiency(aggregate);
  if (
    sufficiency.unresolvedCriticalConflictIds.length > 0 ||
    aggregate.decision.status === "needs_revalidation"
  ) {
    return false;
  }
  return aggregate.decision.supportIds.some((supportId) => {
    const support = aggregate.supports[supportId];
    return support?.validity === "valid" && support.observationIds.every(
      (observationId) => aggregate.observations[observationId]?.validity === "valid",
    );
  });
}

function evaluateEvidenceOptions(
  session: NavBrainActivationSession,
  aggregate: NavBrainDecisionAggregate,
  options: NavBrainExecutiveEvidenceOption[],
  blockers: Set<string>,
  budget: NavBrainExecutiveBudgetSnapshot,
): {
  evaluations: NavBrainExecutiveEvidenceEvaluation[];
  accepted: NavBrainExecutiveEvidenceOption[];
} {
  const ids = new Set<string>();
  const evaluations: NavBrainExecutiveEvidenceEvaluation[] = [];
  const accepted: NavBrainExecutiveEvidenceOption[] = [];
  for (const option of options) {
    validateEvidenceOption(option);
    if (ids.has(option.id)) {
      throw new Error(`Duplicate executive evidence option ${option.id}.`);
    }
    ids.add(option.id);
    let reason: NavBrainExecutiveEvidenceEvaluation["reason"] = "candidate";
    if (option.decisionId !== aggregate.decision.id) {
      reason = "different_decision";
    } else if (!isBlockingTarget(aggregate, option.target, blockers)) {
      reason = "non_blocking_target";
    } else if (!option.available) {
      reason = "unavailable";
    } else if (option.expectedImpact === "unlikely") {
      reason = "unlikely_to_change_decision";
    } else if (option.referenceIds.length === 0) {
      reason = "unknown_or_stale_reference";
    } else if (!option.referenceIds.every((referenceId) =>
      isCurrentAuthorizedReference(session, aggregate, referenceId)
    )) {
      reason = "unknown_or_stale_reference";
    } else if (
      option.estimatedTransitions > budget.remainingDecisionTransitions ||
      option.estimatedProjections > budget.remainingProjections ||
      option.estimatedProjectedChars > budget.remainingProjectedChars
    ) {
      reason = "over_budget";
    }
    const evaluation = {
      optionId: option.id,
      accepted: reason === "candidate",
      reason,
    };
    evaluations.push(evaluation);
    if (evaluation.accepted) {
      accepted.push(structuredClone(option));
    }
  }
  accepted.sort((left, right) =>
    IMPACT_ORDER[left.expectedImpact] - IMPACT_ORDER[right.expectedImpact] ||
    COST_ORDER[left.estimatedCost] - COST_ORDER[right.estimatedCost] ||
    left.estimatedProjectedChars - right.estimatedProjectedChars ||
    left.id.localeCompare(right.id)
  );
  return { evaluations, accepted };
}

function isBlockingTarget(
  aggregate: NavBrainDecisionAggregate,
  target: NavBrainExecutiveEvidenceOption["target"],
  blockers: Set<string>,
): boolean {
  if (!blockers.has(target.id)) {
    return false;
  }
  if (target.kind === "gap") {
    return Boolean(aggregate.gaps[target.id]);
  }
  if (target.kind === "requirement") {
    return Boolean(aggregate.requirements[target.id]);
  }
  if (target.kind === "conflict") {
    return Boolean(aggregate.conflicts[target.id]);
  }
  return Boolean(aggregate.supports[target.id]);
}

function isCurrentAuthorizedReference(
  session: NavBrainActivationSession,
  aggregate: NavBrainDecisionAggregate,
  referenceId: string,
): boolean {
  const authorized = aggregate.references[referenceId];
  const current = session.currentSources[referenceId];
  return Boolean(
    authorized && current &&
    authorized.validity === "valid" &&
    authorized.path === current.path &&
    authorized.sourceVersion === current.sourceVersion,
  );
}

function deriveBlockingNeedIds(
  sufficiency: NavBrainSufficiencyAssessment,
): string[] {
  return unique([
    ...sufficiency.missingRequirementIds,
    ...sufficiency.openMandatoryGapIds,
    ...sufficiency.unresolvedCriticalConflictIds,
    ...sufficiency.staleSupportIds,
  ]);
}

function blockerReasonCodes(
  sufficiency: NavBrainSufficiencyAssessment,
  additional: NavBrainExecutiveReasonCode[],
): NavBrainExecutiveReasonCode[] {
  const reasons: NavBrainExecutiveReasonCode[] = ["insufficient_evidence"];
  if (sufficiency.unresolvedCriticalConflictIds.length > 0) {
    reasons.push("critical_conflict");
  }
  if (sufficiency.staleSupportIds.length > 0) {
    reasons.push("source_needs_revalidation");
  }
  return [...reasons, ...additional];
}

function budgetSnapshot(
  session: NavBrainActivationSession,
): NavBrainExecutiveBudgetSnapshot {
  return {
    remainingDecisionTransitions: Math.max(
      0,
      session.budgets.maxDecisionTransitions -
        session.usage.decisionTransitions,
    ),
    remainingProjections: Math.max(
      0,
      session.budgets.maxProjections - session.usage.projections,
    ),
    remainingProjectedChars: Math.max(
      0,
      session.budgets.maxProjectedChars - session.usage.projectedChars,
    ),
    remainingCheckpoints: Math.max(
      0,
      session.budgets.maxCheckpoints - session.usage.checkpoints,
    ),
  };
}

function requiresVerification(policy: NavBrainExecutivePolicy): boolean {
  return policy.taskKind === "mutation" &&
    (policy.risk === "high" || policy.reversibility === "irreversible");
}

function validatePolicy(policy: NavBrainExecutivePolicy): void {
  if (!(["answer", "mutation"] as const).includes(policy.taskKind)) {
    throw new Error("Executive task kind is invalid.");
  }
  if (!(["low", "medium", "high"] as const).includes(policy.risk)) {
    throw new Error("Executive risk is invalid.");
  }
  if (
    !(["reversible", "difficult", "irreversible"] as const).includes(
      policy.reversibility,
    )
  ) {
    throw new Error("Executive reversibility is invalid.");
  }
  const userIds = policy.userInputNeededForIds ?? [];
  if (userIds.some((id) => !id.trim()) || unique(userIds).length !== userIds.length) {
    throw new Error("Executive user-input need ids must be unique and non-empty.");
  }
}

function validateEvidenceOption(option: NavBrainExecutiveEvidenceOption): void {
  if (!option.id.trim() || !option.decisionId.trim() || !option.target.id.trim()) {
    throw new Error("Executive evidence option identities are required.");
  }
  if (
    option.referenceIds.some((id) => !id.trim()) ||
    unique(option.referenceIds).length !== option.referenceIds.length
  ) {
    throw new Error(
      `Executive evidence option ${option.id} has invalid references.`,
    );
  }
  if (
    !(["required", "material", "unlikely"] as const).includes(
      option.expectedImpact,
    ) ||
    !(["low", "medium", "high"] as const).includes(option.estimatedCost)
  ) {
    throw new Error(`Executive evidence option ${option.id} has invalid value.`);
  }
  for (const [name, value] of [
    ["estimatedTransitions", option.estimatedTransitions],
    ["estimatedProjections", option.estimatedProjections],
    ["estimatedProjectedChars", option.estimatedProjectedChars],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`Executive evidence option ${option.id} has invalid ${name}.`);
    }
  }
  if (
    option.estimatedTransitions < 2 ||
    option.estimatedProjections < 1 ||
    option.estimatedProjectedChars < 1
  ) {
    throw new Error(
      `Executive evidence option ${option.id} understates recovery cost.`,
    );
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
