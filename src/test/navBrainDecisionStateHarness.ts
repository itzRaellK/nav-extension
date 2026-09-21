export type NavBrainDecisionStatus =
  | "open"
  | "acquiring"
  | "assessing"
  | "sufficient"
  | "committed"
  | "awaiting_verification"
  | "closed"
  | "needs_revalidation"
  | "blocked";

export type NavBrainDecisionExecutionStatus =
  | "not_required"
  | "pending"
  | "running"
  | "succeeded"
  | "failed";

export type NavBrainDecisionVerificationStatus =
  | "not_required"
  | "pending"
  | "passed"
  | "failed";

export type NavBrainDecisionValidity =
  | "valid"
  | "needs_revalidation"
  | "stale";

export interface NavBrainGapSignal {
  id: string;
  kind: "lexical" | "contract" | "conflict" | "verification" | "model";
  value: string;
  source: string;
}

export interface NavBrainEvidenceNeed {
  kind: "behavior" | "contract" | "literal" | "dependency" | "verification";
  subject: string;
  description: string;
}

export interface NavBrainSupportRequirement {
  id: string;
  decisionId: string;
  description: string;
  required: boolean;
  status: "pending" | "satisfied" | "stale" | "waived";
  supportIds: string[];
}

export interface NavBrainMaterialGap {
  id: string;
  decisionId: string;
  description: string;
  status: "open" | "satisfied" | "waived" | "blocked";
  materiality: "undetermined" | "mandatory" | "optional";
  signal: NavBrainGapSignal;
  evidenceNeed: NavBrainEvidenceNeed;
  selectedReferenceIds: string[];
  resolvedBySupportIds: string[];
  resolutionReason?: string;
}

export interface NavBrainDecisionReference {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  sourceVersion: string;
  validity: "valid" | "stale";
}

export interface NavBrainDecisionObservation {
  id: string;
  referenceId: string;
  path: string;
  sourceVersion: string;
  validity: "valid" | "stale";
  acquiredForDecisionId?: string;
  acquiredForGapId?: string;
}

export interface NavBrainDecisionSupport {
  id: string;
  decisionId: string;
  claim: string;
  observationIds: string[];
  satisfiesRequirementIds: string[];
  resolvesGapIds: string[];
  supersedesSupportIds: string[];
  validity: NavBrainDecisionValidity;
}

export interface NavBrainDecisionConflict {
  id: string;
  decisionId: string;
  critical: boolean;
  status: "open" | "resolved";
}

export interface NavBrainSufficiencyAssessment {
  result: "sufficient" | "insufficient" | "blocked";
  satisfiedRequirementIds: string[];
  missingRequirementIds: string[];
  openMandatoryGapIds: string[];
  unresolvedCriticalConflictIds: string[];
  staleSupportIds: string[];
  reasons: string[];
}

export interface NavBrainClosureAssessment {
  result: "closable" | "not_closable" | "blocked";
  executionStatus: NavBrainDecisionExecutionStatus;
  verificationStatus: NavBrainDecisionVerificationStatus;
  reasons: string[];
}

export interface NavBrainDecisionOutcome {
  id: string;
  decisionId: string;
  text: string;
  supportIds: string[];
}

export interface NavBrainDecisionState {
  id: string;
  objective: string;
  status: NavBrainDecisionStatus;
  requirementIds: string[];
  supportIds: string[];
  gapIds: string[];
  conflictIds: string[];
  sufficiency: NavBrainSufficiencyAssessment;
  closure: NavBrainClosureAssessment;
  outcomeId?: string;
  blockedReason?: string;
  execution: {
    status: NavBrainDecisionExecutionStatus;
    observationIds: string[];
  };
  verification: {
    required: boolean;
    status: NavBrainDecisionVerificationStatus;
    observationIds: string[];
  };
}

export interface NavBrainPendingRecovery {
  decisionId: string;
  gapId: string;
  referenceIds: string[];
}

export interface NavBrainDecisionTransition {
  sequence: number;
  event: NavBrainDecisionEvent["type"];
  from: NavBrainDecisionStatus;
  to: NavBrainDecisionStatus;
}

export interface NavBrainDecisionAggregate {
  decision: NavBrainDecisionState;
  gapSignals: Record<string, NavBrainGapSignal>;
  gaps: Record<string, NavBrainMaterialGap>;
  requirements: Record<string, NavBrainSupportRequirement>;
  references: Record<string, NavBrainDecisionReference>;
  observations: Record<string, NavBrainDecisionObservation>;
  supports: Record<string, NavBrainDecisionSupport>;
  conflicts: Record<string, NavBrainDecisionConflict>;
  outcomes: Record<string, NavBrainDecisionOutcome>;
  pendingRecovery?: NavBrainPendingRecovery;
  transitions: NavBrainDecisionTransition[];
}

export type NavBrainDecisionEvent =
  | { type: "context_loaded" }
  | { type: "gap_signal_detected"; signal: NavBrainGapSignal }
  | {
    type: "gap_promoted";
    signalId: string;
    gapId: string;
    description: string;
    evidenceNeed: NavBrainEvidenceNeed;
  }
  | {
    type: "gap_classified";
    gapId: string;
    materiality: "mandatory" | "optional";
    reason: string;
  }
  | {
    type: "recovery_requested";
    gapId: string;
    referenceIds: string[];
  }
  | {
    type: "recovery_observed";
    gapId: string;
    referenceId: string;
    observationId: string;
    sourceVersion: string;
  }
  | { type: "support_proposed"; support: NavBrainDecisionSupport }
  | { type: "sufficiency_requested" }
  | { type: "outcome_proposed"; outcome: NavBrainDecisionOutcome }
  | {
    type: "execution_recorded";
    status: "succeeded" | "failed";
    observationIds?: string[];
    recoverable?: boolean;
  }
  | { type: "post_commit_advanced" }
  | {
    type: "verification_recorded";
    status: "passed" | "failed";
    observationIds?: string[];
    recoverable?: boolean;
  }
  | { type: "source_invalidated"; observationId: string }
  | {
    type: "reference_refreshed";
    referenceId: string;
    sourceVersion: string;
  }
  | { type: "assessment_resumed" }
  | { type: "blocked"; reason: string };

export interface CreateNavBrainDecisionAggregateOptions {
  id: string;
  objective: string;
  requirements?: NavBrainSupportRequirement[];
  references?: NavBrainDecisionReference[];
  observations?: NavBrainDecisionObservation[];
  supports?: NavBrainDecisionSupport[];
  conflicts?: NavBrainDecisionConflict[];
  executionRequired?: boolean;
  verificationRequired?: boolean;
}

export function createNavBrainDecisionAggregate(
  options: CreateNavBrainDecisionAggregateOptions,
): NavBrainDecisionAggregate {
  if (!options.id.trim() || !options.objective.trim()) {
    throw new Error("Decision id and objective are required.");
  }
  const requirements = indexUnique(options.requirements ?? [], "requirement");
  const references = indexUnique(options.references ?? [], "reference");
  const observations = indexUnique(options.observations ?? [], "observation");
  const supports = indexUnique(options.supports ?? [], "support");
  const conflicts = indexUnique(options.conflicts ?? [], "conflict");

  for (const requirement of Object.values(requirements)) {
    assertDecisionIdentity(options.id, requirement.decisionId, "requirement");
  }
  for (const support of Object.values(supports)) {
    assertDecisionIdentity(options.id, support.decisionId, "support");
    validateSupportReferences(support, observations, {}, requirements);
  }
  for (const conflict of Object.values(conflicts)) {
    assertDecisionIdentity(options.id, conflict.decisionId, "conflict");
  }
  for (const observation of Object.values(observations)) {
    const reference = references[observation.referenceId];
    if (!reference) {
      throw new Error(
        `Observation ${observation.id} has unknown reference ${observation.referenceId}.`,
      );
    }
    if (
      observation.path !== reference.path ||
      observation.sourceVersion !== reference.sourceVersion
    ) {
      throw new Error(`Observation ${observation.id} does not match its reference.`);
    }
  }

  const aggregate: NavBrainDecisionAggregate = {
    decision: {
      id: options.id,
      objective: options.objective.trim(),
      status: "open",
      requirementIds: Object.keys(requirements),
      supportIds: Object.keys(supports),
      gapIds: [],
      conflictIds: Object.keys(conflicts),
      sufficiency: emptySufficiency(),
      closure: {
        result: "not_closable",
        executionStatus: options.executionRequired ? "pending" : "not_required",
        verificationStatus: options.verificationRequired
          ? "pending"
          : "not_required",
        reasons: ["The decision has not been committed."],
      },
      execution: {
        status: options.executionRequired ? "pending" : "not_required",
        observationIds: [],
      },
      verification: {
        required: options.verificationRequired ?? false,
        status: options.verificationRequired ? "pending" : "not_required",
        observationIds: [],
      },
    },
    gapSignals: {},
    gaps: {},
    requirements,
    references,
    observations,
    supports,
    conflicts,
    outcomes: {},
    transitions: [],
  };
  refreshDerivedAssessments(aggregate);
  return aggregate;
}

export function reduceNavBrainDecision(
  current: NavBrainDecisionAggregate,
  event: NavBrainDecisionEvent,
): NavBrainDecisionAggregate {
  const next = cloneAggregate(current);
  const from = next.decision.status;

  if (from === "closed") {
    throw new Error("Closed decisions are historical and cannot transition.");
  }

  switch (event.type) {
    case "context_loaded":
      expectStatus(next, event.type, ["open"]);
      next.decision.status = "assessing";
      break;

    case "gap_signal_detected":
      expectStatus(next, event.type, ["assessing"]);
      if (next.gapSignals[event.signal.id]) {
        throw new Error(`Gap signal already exists: ${event.signal.id}`);
      }
      next.gapSignals[event.signal.id] = { ...event.signal };
      break;

    case "gap_promoted": {
      expectStatus(next, event.type, ["assessing"]);
      const signal = next.gapSignals[event.signalId];
      if (!signal) {
        throw new Error(`Unknown gap signal: ${event.signalId}`);
      }
      if (next.gaps[event.gapId]) {
        throw new Error(`Material gap already exists: ${event.gapId}`);
      }
      next.gaps[event.gapId] = {
        id: event.gapId,
        decisionId: next.decision.id,
        description: requiredText(event.description, "Gap description"),
        status: "open",
        materiality: "undetermined",
        signal: { ...signal },
        evidenceNeed: { ...event.evidenceNeed },
        selectedReferenceIds: [],
        resolvedBySupportIds: [],
      };
      next.decision.gapIds.push(event.gapId);
      break;
    }

    case "gap_classified": {
      expectStatus(next, event.type, ["assessing"]);
      const gap = requireGap(next, event.gapId);
      if (gap.status !== "open" || gap.materiality !== "undetermined") {
        throw new Error(`Gap ${gap.id} cannot be classified again.`);
      }
      gap.materiality = event.materiality;
      gap.resolutionReason = requiredText(event.reason, "Classification reason");
      break;
    }

    case "recovery_requested": {
      expectStatus(next, event.type, ["assessing", "needs_revalidation"]);
      const gap = requireGap(next, event.gapId);
      if (gap.status !== "open" || gap.materiality !== "mandatory") {
        throw new Error(
          `Recovery requires an open mandatory gap: ${event.gapId}`,
        );
      }
      const referenceIds = uniqueNonEmpty(event.referenceIds, "reference");
      for (const referenceId of referenceIds) {
        const reference = next.references[referenceId];
        if (!reference || reference.validity !== "valid") {
          throw new Error(`Recovery reference is unavailable: ${referenceId}`);
        }
      }
      gap.selectedReferenceIds = unique([
        ...gap.selectedReferenceIds,
        ...referenceIds,
      ]);
      next.pendingRecovery = {
        decisionId: next.decision.id,
        gapId: gap.id,
        referenceIds,
      };
      next.decision.status = "acquiring";
      break;
    }

    case "recovery_observed": {
      expectStatus(next, event.type, ["acquiring"]);
      const pending = next.pendingRecovery;
      if (
        !pending ||
        pending.decisionId !== next.decision.id ||
        pending.gapId !== event.gapId ||
        !pending.referenceIds.includes(event.referenceId)
      ) {
        throw new Error("Recovery observation does not match the pending request.");
      }
      if (next.observations[event.observationId]) {
        throw new Error(`Observation already exists: ${event.observationId}`);
      }
      const reference = next.references[event.referenceId];
      if (
        !reference ||
        reference.validity !== "valid" ||
        reference.sourceVersion !== event.sourceVersion
      ) {
        throw new Error("Recovery observation is stale or unauthorized.");
      }
      next.observations[event.observationId] = {
        id: event.observationId,
        referenceId: reference.id,
        path: reference.path,
        sourceVersion: reference.sourceVersion,
        validity: "valid",
        acquiredForDecisionId: next.decision.id,
        acquiredForGapId: event.gapId,
      };
      next.pendingRecovery = undefined;
      next.decision.status = "assessing";
      break;
    }

    case "support_proposed":
      expectStatus(next, event.type, ["assessing"]);
      acceptDecisionSupport(next, event.support);
      break;

    case "sufficiency_requested":
      expectStatus(next, event.type, ["assessing"]);
      next.decision.sufficiency = assessNavBrainDecisionSufficiency(next);
      if (next.decision.sufficiency.result === "sufficient") {
        next.decision.status = "sufficient";
      } else if (next.decision.sufficiency.result === "blocked") {
        next.decision.status = "blocked";
      }
      break;

    case "outcome_proposed": {
      expectStatus(next, event.type, ["sufficient"]);
      const assessment = assessNavBrainDecisionSufficiency(next);
      if (assessment.result !== "sufficient") {
        throw new Error("A decision cannot commit after sufficiency was revoked.");
      }
      assertDecisionIdentity(next.decision.id, event.outcome.decisionId, "outcome");
      if (next.outcomes[event.outcome.id]) {
        throw new Error(`Outcome already exists: ${event.outcome.id}`);
      }
      const supportIds = uniqueNonEmpty(event.outcome.supportIds, "support");
      for (const supportId of supportIds) {
        const support = next.supports[supportId];
        if (
          !support ||
          support.decisionId !== next.decision.id ||
          support.validity !== "valid" ||
          !next.decision.supportIds.includes(supportId)
        ) {
          throw new Error(`Outcome support is unavailable: ${supportId}`);
        }
      }
      validateOutcomeCoverage(next, supportIds);
      next.outcomes[event.outcome.id] = {
        ...event.outcome,
        text: requiredText(event.outcome.text, "Outcome text"),
        supportIds,
      };
      next.decision.outcomeId = event.outcome.id;
      next.decision.status = "committed";
      if (next.decision.execution.status === "failed") {
        next.decision.execution.status = "pending";
      }
      if (
        next.decision.verification.required &&
        next.decision.verification.status === "failed"
      ) {
        next.decision.verification.status = "pending";
      }
      break;
    }

    case "execution_recorded":
      expectStatus(next, event.type, ["committed"]);
      if (next.decision.execution.status === "not_required") {
        throw new Error("Execution is not required for this decision.");
      }
      assertKnownObservations(next, event.observationIds ?? []);
      next.decision.execution = {
        status: event.status,
        observationIds: unique(event.observationIds ?? []),
      };
      if (event.status === "failed") {
        abandonCommittedOutcome(
          next,
          event.recoverable ?? false,
          "Execution failed and cannot be recovered within the current decision.",
        );
      }
      break;

    case "post_commit_advanced":
      expectStatus(next, event.type, ["committed"]);
      if (
        next.decision.execution.status !== "not_required" &&
        next.decision.execution.status !== "succeeded"
      ) {
        throw new Error("Execution must finish before verification or closure.");
      }
      if (next.decision.verification.required) {
        next.decision.status = "awaiting_verification";
      } else {
        next.decision.closure = assessNavBrainDecisionClosure(next);
        if (next.decision.closure.result !== "closable") {
          throw new Error("Decision is not ready to close.");
        }
        next.decision.status = "closed";
      }
      break;

    case "verification_recorded":
      expectStatus(next, event.type, ["awaiting_verification"]);
      assertKnownObservations(next, event.observationIds ?? []);
      next.decision.verification = {
        ...next.decision.verification,
        status: event.status,
        observationIds: unique(event.observationIds ?? []),
      };
      if (event.status === "passed") {
        next.decision.closure = assessNavBrainDecisionClosure(next);
        if (next.decision.closure.result !== "closable") {
          throw new Error("Passing verification is insufficient for closure.");
        }
        next.decision.status = "closed";
      } else {
        abandonCommittedOutcome(
          next,
          event.recoverable ?? false,
          "Verification failed and cannot be recovered within the current decision.",
        );
      }
      break;

    case "source_invalidated": {
      expectStatus(next, event.type, [
        "open",
        "acquiring",
        "assessing",
        "sufficient",
        "committed",
        "awaiting_verification",
        "needs_revalidation",
      ]);
      const observation = next.observations[event.observationId];
      if (!observation) {
        throw new Error(`Unknown observation: ${event.observationId}`);
      }
      observation.validity = "stale";
      const reference = next.references[observation.referenceId];
      if (reference) {
        reference.validity = "stale";
      }
      const affectedSupports = Object.values(next.supports).filter((support) =>
        support.observationIds.includes(observation.id) &&
        next.decision.supportIds.includes(support.id)
      );
      for (const support of affectedSupports) {
        support.validity = "needs_revalidation";
        for (const requirementId of support.satisfiesRequirementIds) {
          const requirement = next.requirements[requirementId];
          if (requirement) {
            requirement.status = "stale";
          }
        }
        for (const gapId of support.resolvesGapIds) {
          const gap = next.gaps[gapId];
          if (gap) {
            gap.status = "open";
            gap.resolvedBySupportIds = gap.resolvedBySupportIds.filter(
              (supportId) => supportId !== support.id,
            );
            gap.resolutionReason = undefined;
          }
        }
      }
      if (affectedSupports.length) {
        next.decision.status = "needs_revalidation";
        next.decision.outcomeId = undefined;
      }
      break;
    }

    case "reference_refreshed": {
      expectStatus(next, event.type, ["needs_revalidation", "assessing"]);
      const reference = next.references[event.referenceId];
      if (!reference) {
        throw new Error(`Unknown recovery reference: ${event.referenceId}`);
      }
      reference.sourceVersion = requiredText(
        event.sourceVersion,
        "Current source version",
      );
      reference.validity = "valid";
      break;
    }

    case "assessment_resumed":
      expectStatus(next, event.type, ["needs_revalidation"]);
      next.decision.status = "assessing";
      break;

    case "blocked":
      expectStatus(next, event.type, [
        "open",
        "acquiring",
        "assessing",
        "sufficient",
        "committed",
        "awaiting_verification",
        "needs_revalidation",
      ]);
      next.decision.blockedReason = requiredText(event.reason, "Blocked reason");
      next.decision.status = "blocked";
      break;
  }

  refreshDerivedAssessments(next);
  next.transitions.push({
    sequence: next.transitions.length + 1,
    event: event.type,
    from,
    to: next.decision.status,
  });
  return next;
}

export function assessNavBrainDecisionSufficiency(
  aggregate: NavBrainDecisionAggregate,
): NavBrainSufficiencyAssessment {
  const staleSupportIds = aggregate.decision.supportIds.filter((supportId) =>
    !isSupportCurrent(aggregate, supportId)
  );
  const satisfiedRequirementIds: string[] = [];
  const missingRequirementIds: string[] = [];
  for (const requirementId of aggregate.decision.requirementIds) {
    const requirement = aggregate.requirements[requirementId];
    if (!requirement || !requirement.required || requirement.status === "waived") {
      continue;
    }
    const hasCurrentSupport = requirement.supportIds.some((supportId) =>
      aggregate.decision.supportIds.includes(supportId) &&
      isSupportCurrent(aggregate, supportId)
    );
    if (requirement.status === "satisfied" && hasCurrentSupport) {
      satisfiedRequirementIds.push(requirement.id);
    } else {
      missingRequirementIds.push(requirement.id);
    }
  }
  const openMandatoryGapIds = aggregate.decision.gapIds.filter((gapId) => {
    const gap = aggregate.gaps[gapId];
    return gap?.materiality === "mandatory" && gap.status !== "satisfied";
  });
  const unresolvedCriticalConflictIds = aggregate.decision.conflictIds.filter(
    (conflictId) => {
      const conflict = aggregate.conflicts[conflictId];
      return conflict?.critical && conflict.status === "open";
    },
  );
  const blockedGap = openMandatoryGapIds.some((gapId) =>
    aggregate.gaps[gapId]?.status === "blocked"
  );
  const blocked = aggregate.decision.status === "blocked" || blockedGap;
  const reasons: string[] = [];
  if (missingRequirementIds.length) {
    reasons.push(`Missing required support: ${missingRequirementIds.join(", ")}.`);
  }
  if (openMandatoryGapIds.length) {
    reasons.push(`Open mandatory gaps: ${openMandatoryGapIds.join(", ")}.`);
  }
  if (unresolvedCriticalConflictIds.length) {
    reasons.push(
      `Unresolved critical conflicts: ${unresolvedCriticalConflictIds.join(", ")}.`,
    );
  }
  if (staleSupportIds.length) {
    reasons.push(`Stale decision support: ${staleSupportIds.join(", ")}.`);
  }
  if (blocked) {
    reasons.push("The decision is blocked.");
  }
  const insufficient = missingRequirementIds.length > 0 ||
    openMandatoryGapIds.length > 0 ||
    unresolvedCriticalConflictIds.length > 0 ||
    staleSupportIds.length > 0;
  return {
    result: blocked ? "blocked" : insufficient ? "insufficient" : "sufficient",
    satisfiedRequirementIds,
    missingRequirementIds,
    openMandatoryGapIds,
    unresolvedCriticalConflictIds,
    staleSupportIds,
    reasons: reasons.length ? reasons : ["All required current support is present."],
  };
}

export function assessNavBrainDecisionClosure(
  aggregate: NavBrainDecisionAggregate,
): NavBrainClosureAssessment {
  const executionStatus = aggregate.decision.execution.status;
  const verificationStatus = aggregate.decision.verification.status;
  const reasons: string[] = [];
  if (aggregate.decision.status === "blocked") {
    reasons.push("The decision is blocked.");
  }
  if (executionStatus !== "not_required" && executionStatus !== "succeeded") {
    reasons.push(`Execution is ${executionStatus}.`);
  }
  if (
    verificationStatus !== "not_required" &&
    verificationStatus !== "passed"
  ) {
    reasons.push(`Verification is ${verificationStatus}.`);
  }
  if (!aggregate.decision.outcomeId) {
    reasons.push("No committed outcome is present.");
  }
  return {
    result: aggregate.decision.status === "blocked"
      ? "blocked"
      : reasons.length
      ? "not_closable"
      : "closable",
    executionStatus,
    verificationStatus,
    reasons: reasons.length ? reasons : ["Execution and verification are complete."],
  };
}

export function detectNavBrainLexicalGapSignals(
  objective: string,
  activeSupport: Iterable<string>,
): NavBrainGapSignal[] {
  const normalizedSupport = [...activeSupport].join("\n")
    .toLocaleLowerCase("en-US");
  const identifiers = objective.match(
    /\b[A-Za-z][A-Za-z0-9]*(?:[A-Z][A-Za-z0-9]*)+\b/g,
  ) ?? [];
  return unique(identifiers).filter((identifier) =>
    !normalizedSupport.includes(identifier.toLocaleLowerCase("en-US"))
  ).map((identifier) => ({
    id: `lexical-${identifier.toLocaleLowerCase("en-US")}`,
    kind: "lexical" as const,
    value: identifier,
    source: "decision-objective",
  }));
}

function acceptDecisionSupport(
  aggregate: NavBrainDecisionAggregate,
  proposed: NavBrainDecisionSupport,
): void {
  assertDecisionIdentity(aggregate.decision.id, proposed.decisionId, "support");
  if (aggregate.supports[proposed.id]) {
    throw new Error(`Support already exists: ${proposed.id}`);
  }
  const support: NavBrainDecisionSupport = {
    ...proposed,
    claim: requiredText(proposed.claim, "Support claim"),
    observationIds: uniqueNonEmpty(proposed.observationIds, "observation"),
    satisfiesRequirementIds: unique(proposed.satisfiesRequirementIds),
    resolvesGapIds: unique(proposed.resolvesGapIds),
    supersedesSupportIds: unique(proposed.supersedesSupportIds),
  };
  validateSupportReferences(
    support,
    aggregate.observations,
    aggregate.gaps,
    aggregate.requirements,
  );
  if (support.validity !== "valid") {
    throw new Error("New decision support must be current and valid.");
  }
  for (const gapId of support.resolvesGapIds) {
    const linkedObservation = support.observationIds.some((observationId) =>
      aggregate.observations[observationId]?.acquiredForDecisionId ===
          aggregate.decision.id &&
      aggregate.observations[observationId]?.acquiredForGapId === gapId
    );
    if (!linkedObservation) {
      throw new Error(
        `Support ${support.id} cannot resolve gap ${gapId} without a linked recovery observation.`,
      );
    }
  }
  for (const supersededId of support.supersedesSupportIds) {
    if (!aggregate.decision.supportIds.includes(supersededId)) {
      throw new Error(`Cannot supersede inactive support: ${supersededId}`);
    }
    aggregate.decision.supportIds = aggregate.decision.supportIds.filter(
      (supportId) => supportId !== supersededId,
    );
    for (const requirement of Object.values(aggregate.requirements)) {
      requirement.supportIds = requirement.supportIds.filter(
        (supportId) => supportId !== supersededId,
      );
    }
  }
  aggregate.supports[support.id] = support;
  aggregate.decision.supportIds = unique([
    ...aggregate.decision.supportIds,
    support.id,
  ]);
  for (const requirementId of support.satisfiesRequirementIds) {
    const requirement = aggregate.requirements[requirementId];
    if (!requirement) {
      throw new Error(`Unknown support requirement: ${requirementId}`);
    }
    requirement.supportIds = unique([...requirement.supportIds, support.id]);
    requirement.status = "satisfied";
  }
  for (const gapId of support.resolvesGapIds) {
    const gap = requireGap(aggregate, gapId);
    gap.resolvedBySupportIds = unique([
      ...gap.resolvedBySupportIds,
      support.id,
    ]);
    gap.status = "satisfied";
    gap.resolutionReason = `Resolved by current support ${support.id}.`;
  }
}

function validateOutcomeCoverage(
  aggregate: NavBrainDecisionAggregate,
  outcomeSupportIds: string[],
): void {
  for (const requirementId of aggregate.decision.requirementIds) {
    const requirement = aggregate.requirements[requirementId];
    if (!requirement?.required || requirement.status === "waived") {
      continue;
    }
    const citedCurrentSupport = requirement.supportIds.some((supportId) =>
      outcomeSupportIds.includes(supportId) &&
      isSupportCurrent(aggregate, supportId)
    );
    if (!citedCurrentSupport) {
      throw new Error(
        `Outcome omits current support for required contract ${requirementId}.`,
      );
    }
  }
  for (const gapId of aggregate.decision.gapIds) {
    const gap = aggregate.gaps[gapId];
    if (gap?.materiality !== "mandatory" || gap.status !== "satisfied") {
      continue;
    }
    const citedResolution = gap.resolvedBySupportIds.some((supportId) =>
      outcomeSupportIds.includes(supportId) &&
      isSupportCurrent(aggregate, supportId)
    );
    if (!citedResolution) {
      throw new Error(
        `Outcome omits current support that resolves mandatory gap ${gapId}.`,
      );
    }
  }
}

function validateSupportReferences(
  support: NavBrainDecisionSupport,
  observations: Readonly<Record<string, NavBrainDecisionObservation>>,
  gaps: Readonly<Record<string, NavBrainMaterialGap>>,
  requirements: Readonly<Record<string, NavBrainSupportRequirement>>,
): void {
  for (const observationId of support.observationIds) {
    const observation = observations[observationId];
    if (!observation || observation.validity !== "valid") {
      throw new Error(`Support observation is unavailable: ${observationId}`);
    }
  }
  for (const gapId of support.resolvesGapIds) {
    const gap = gaps[gapId];
    if (!gap || gap.decisionId !== support.decisionId || gap.status !== "open") {
      throw new Error(`Support gap is unavailable: ${gapId}`);
    }
  }
  for (const requirementId of support.satisfiesRequirementIds) {
    const requirement = requirements[requirementId];
    if (!requirement || requirement.decisionId !== support.decisionId) {
      throw new Error(`Support requirement is unavailable: ${requirementId}`);
    }
  }
}

function isSupportCurrent(
  aggregate: NavBrainDecisionAggregate,
  supportId: string,
): boolean {
  const support = aggregate.supports[supportId];
  return Boolean(
    support &&
      support.validity === "valid" &&
      support.observationIds.length > 0 &&
      support.observationIds.every((observationId) =>
        aggregate.observations[observationId]?.validity === "valid"
      ),
  );
}

function abandonCommittedOutcome(
  aggregate: NavBrainDecisionAggregate,
  recoverable: boolean,
  blockedReason: string,
): void {
  aggregate.decision.outcomeId = undefined;
  aggregate.decision.status = recoverable ? "assessing" : "blocked";
  aggregate.decision.blockedReason = recoverable ? undefined : blockedReason;
}

function refreshDerivedAssessments(aggregate: NavBrainDecisionAggregate): void {
  aggregate.decision.sufficiency = assessNavBrainDecisionSufficiency(aggregate);
  aggregate.decision.closure = assessNavBrainDecisionClosure(aggregate);
}

function requireGap(
  aggregate: NavBrainDecisionAggregate,
  gapId: string,
): NavBrainMaterialGap {
  const gap = aggregate.gaps[gapId];
  if (!gap || gap.decisionId !== aggregate.decision.id) {
    throw new Error(`Unknown material gap: ${gapId}`);
  }
  return gap;
}

function expectStatus(
  aggregate: NavBrainDecisionAggregate,
  event: NavBrainDecisionEvent["type"],
  allowed: NavBrainDecisionStatus[],
): void {
  if (!allowed.includes(aggregate.decision.status)) {
    throw new Error(
      `Event ${event} is invalid from ${aggregate.decision.status}; expected ${allowed.join(" or ")}.`,
    );
  }
}

function assertKnownObservations(
  aggregate: NavBrainDecisionAggregate,
  observationIds: string[],
): void {
  for (const observationId of observationIds) {
    if (!aggregate.observations[observationId]) {
      throw new Error(`Unknown observation: ${observationId}`);
    }
  }
}

function assertDecisionIdentity(
  expected: string,
  actual: string,
  label: string,
): void {
  if (expected !== actual) {
    throw new Error(
      `${label} belongs to decision ${actual}, not ${expected}.`,
    );
  }
}

function emptySufficiency(): NavBrainSufficiencyAssessment {
  return {
    result: "insufficient",
    satisfiedRequirementIds: [],
    missingRequirementIds: [],
    openMandatoryGapIds: [],
    unresolvedCriticalConflictIds: [],
    staleSupportIds: [],
    reasons: ["The decision has not been assessed."],
  };
}

function requiredText(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`${label} is required.`);
  }
  return normalized;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function uniqueNonEmpty(values: string[], label: string): string[] {
  const normalized = unique(values.map((value) => value.trim()).filter(Boolean));
  if (!normalized.length) {
    throw new Error(`At least one ${label} is required.`);
  }
  return normalized;
}

function indexUnique<T extends { id: string }>(
  values: T[],
  label: string,
): Record<string, T> {
  const indexed: Record<string, T> = {};
  for (const value of values) {
    if (!value.id.trim()) {
      throw new Error(`${label} id is required.`);
    }
    if (indexed[value.id]) {
      throw new Error(`Duplicate ${label} id: ${value.id}`);
    }
    indexed[value.id] = cloneValue(value);
  }
  return indexed;
}

function cloneAggregate(
  aggregate: NavBrainDecisionAggregate,
): NavBrainDecisionAggregate {
  return cloneValue(aggregate);
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
