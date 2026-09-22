import {
  NavBrainDecisionAggregate,
  NavBrainDecisionEvent,
  NavBrainDecisionExecutionStatus,
  NavBrainDecisionVerificationStatus,
  reduceNavBrainDecision,
} from "./navBrainDecisionStateHarness";

const MAX_CHECKPOINT_SUPPORT_SUMMARY_CHARS = 240;

export interface NavBrainDecisionCheckpointRequirement {
  readonly id: string;
  readonly description: string;
  readonly status: "satisfied" | "waived";
  readonly supportIds: readonly string[];
}

export interface NavBrainDecisionCheckpointSupport {
  readonly id: string;
  readonly claim: string;
  readonly validityAtClosure: "valid";
  readonly observationIds: readonly string[];
  readonly satisfiesRequirementIds: readonly string[];
  readonly resolvesGapIds: readonly string[];
}

export interface NavBrainDecisionCheckpointObservation {
  readonly id: string;
  readonly referenceId: string;
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly sourceVersion: string;
  readonly validityAtClosure: "valid";
  readonly supportSummary: string;
  readonly roles: readonly (
    | "decision_support"
    | "execution"
    | "verification"
  )[];
}

export interface NavBrainDecisionCheckpointUncertainty {
  readonly id: string;
  readonly kind: "gap" | "conflict";
  readonly description: string;
  readonly status: string;
  readonly materiality?: "undetermined" | "mandatory" | "optional";
}

export interface NavBrainDecisionCheckpoint {
  readonly schemaVersion: 1;
  readonly checkpointId: string;
  readonly decisionId: string;
  readonly objective: string;
  readonly closedAtTransition: {
    readonly sequence: number;
    readonly event: "post_commit_advanced" | "verification_recorded";
  };
  readonly outcome: {
    readonly id: string;
    readonly text: string;
    readonly supportIds: readonly string[];
  };
  readonly requirements: readonly NavBrainDecisionCheckpointRequirement[];
  readonly supports: readonly NavBrainDecisionCheckpointSupport[];
  readonly observations: readonly NavBrainDecisionCheckpointObservation[];
  readonly execution: {
    readonly status: NavBrainDecisionExecutionStatus;
    readonly observationIds: readonly string[];
  };
  readonly verification: {
    readonly required: boolean;
    readonly status: NavBrainDecisionVerificationStatus;
    readonly observationIds: readonly string[];
  };
  readonly remainingUncertainties:
    readonly NavBrainDecisionCheckpointUncertainty[];
}

export interface NavBrainCheckpointCurrentSource {
  referenceId: string;
  path: string;
  sourceVersion?: string;
}

export interface NavBrainDecisionCheckpointValidityAssessment {
  checkpointId: string;
  result: "current" | "needs_revalidation";
  projectable: boolean;
  sourceAssessments: Array<{
    observationId: string;
    referenceId: string;
    recordedSourceVersion: string;
    currentSourceVersion?: string;
    status: "current" | "changed" | "missing";
  }>;
  affectedSupportIds: string[];
  reasons: string[];
  revalidation?: {
    checkpointId: string;
    objective: string;
    observationIds: string[];
    supportIds: string[];
  };
}

export interface NavBrainDecisionCheckpointTransitionResult {
  aggregate: NavBrainDecisionAggregate;
  checkpoint?: NavBrainDecisionCheckpoint;
}

export function reduceNavBrainDecisionWithCheckpoint(
  current: NavBrainDecisionAggregate,
  event: NavBrainDecisionEvent,
): NavBrainDecisionCheckpointTransitionResult {
  const aggregate = reduceNavBrainDecision(current, event);
  return {
    aggregate,
    checkpoint: current.decision.status !== "closed" &&
        aggregate.decision.status === "closed"
      ? createNavBrainDecisionCheckpoint(aggregate)
      : undefined,
  };
}

export function createNavBrainDecisionCheckpoint(
  aggregate: NavBrainDecisionAggregate,
): NavBrainDecisionCheckpoint {
  assertCheckpointEligible(aggregate);
  const decision = aggregate.decision;
  const outcome = aggregate.outcomes[decision.outcomeId!];
  const closingTransition = aggregate.transitions.at(-1)!;
  const outcomeSupports = outcome.supportIds.map((supportId) => {
    const support = aggregate.supports[supportId];
    if (
      !support ||
      support.decisionId !== decision.id ||
      support.validity !== "valid"
    ) {
      throw new Error(`Checkpoint outcome support is unavailable: ${supportId}.`);
    }
    return support;
  });

  const supportObservationIds = unique(
    outcomeSupports.flatMap((support) => support.observationIds),
  );
  const observationIds = unique([
    ...supportObservationIds,
    ...decision.execution.observationIds,
    ...decision.verification.observationIds,
  ]);
  const observations = observationIds.map((observationId) => {
    const observation = aggregate.observations[observationId];
    if (!observation || observation.validity !== "valid") {
      throw new Error(
        `Checkpoint observation is unavailable: ${observationId}.`,
      );
    }
    const reference = aggregate.references[observation.referenceId];
    if (
      !reference ||
      reference.validity !== "valid" ||
      reference.path !== observation.path ||
      reference.sourceVersion !== observation.sourceVersion
    ) {
      throw new Error(
        `Checkpoint observation ${observationId} lacks current provenance.`,
      );
    }
    const supportingClaims = outcomeSupports.filter((support) =>
      support.observationIds.includes(observationId)
    ).map((support) => support.claim);
    const roles: NavBrainDecisionCheckpointObservation["roles"][number][] = [];
    if (supportObservationIds.includes(observationId)) {
      roles.push("decision_support");
    }
    if (decision.execution.observationIds.includes(observationId)) {
      roles.push("execution");
    }
    if (decision.verification.observationIds.includes(observationId)) {
      roles.push("verification");
    }
    return {
      id: observation.id,
      referenceId: reference.id,
      path: reference.path,
      startLine: reference.startLine,
      endLine: reference.endLine,
      sourceVersion: reference.sourceVersion,
      validityAtClosure: "valid" as const,
      supportSummary: compactSupportSummary(supportingClaims),
      roles,
    };
  });

  const checkpoint: NavBrainDecisionCheckpoint = {
    schemaVersion: 1,
    checkpointId: `decision-checkpoint:${decision.id}:${closingTransition.sequence}`,
    decisionId: decision.id,
    objective: decision.objective,
    closedAtTransition: {
      sequence: closingTransition.sequence,
      event: closingTransition.event as
        | "post_commit_advanced"
        | "verification_recorded",
    },
    outcome: {
      id: outcome.id,
      text: outcome.text,
      supportIds: [...outcome.supportIds],
    },
    requirements: decision.requirementIds.map((requirementId) => {
      const requirement = aggregate.requirements[requirementId];
      if (
        !requirement ||
        (requirement.status !== "satisfied" &&
          requirement.status !== "waived")
      ) {
        throw new Error(
          `Checkpoint requirement is unresolved: ${requirementId}.`,
        );
      }
      return {
        id: requirement.id,
        description: requirement.description,
        status: requirement.status,
        supportIds: requirement.supportIds.filter((supportId) =>
          outcome.supportIds.includes(supportId)
        ),
      };
    }),
    supports: outcomeSupports.map((support) => ({
      id: support.id,
      claim: support.claim,
      validityAtClosure: "valid" as const,
      observationIds: [...support.observationIds],
      satisfiesRequirementIds: [...support.satisfiesRequirementIds],
      resolvesGapIds: [...support.resolvesGapIds],
    })),
    observations,
    execution: {
      status: decision.execution.status,
      observationIds: [...decision.execution.observationIds],
    },
    verification: {
      required: decision.verification.required,
      status: decision.verification.status,
      observationIds: [...decision.verification.observationIds],
    },
    remainingUncertainties: collectRemainingUncertainties(aggregate),
  };
  return deepFreeze(checkpoint);
}

export function assessNavBrainDecisionCheckpointValidity(options: {
  checkpoint: NavBrainDecisionCheckpoint;
  currentSources: NavBrainCheckpointCurrentSource[];
}): NavBrainDecisionCheckpointValidityAssessment {
  const sources = indexCurrentSources(options.currentSources);
  const sourceAssessments = options.checkpoint.observations.map(
    (observation) => {
      const current = sources[observation.referenceId];
      const status = !current
        ? "missing" as const
        : current.path !== observation.path ||
            current.sourceVersion !== observation.sourceVersion
        ? "changed" as const
        : "current" as const;
      return {
        observationId: observation.id,
        referenceId: observation.referenceId,
        recordedSourceVersion: observation.sourceVersion,
        currentSourceVersion: current?.sourceVersion,
        status,
      };
    },
  );
  const invalidObservationIds = new Set(
    sourceAssessments.filter((assessment) => assessment.status !== "current")
      .map((assessment) => assessment.observationId),
  );
  const affectedSupportIds = options.checkpoint.supports.filter((support) =>
    support.observationIds.some((observationId) =>
      invalidObservationIds.has(observationId)
    )
  ).map((support) => support.id);
  const result = invalidObservationIds.size
    ? "needs_revalidation" as const
    : "current" as const;
  const reasons = sourceAssessments.filter(
    (assessment) => assessment.status !== "current",
  ).map((assessment) =>
    assessment.status === "missing"
      ? `Checkpoint source ${assessment.referenceId} is missing.`
      : `Checkpoint source ${assessment.referenceId} changed version.`
  );

  return {
    checkpointId: options.checkpoint.checkpointId,
    result,
    projectable: result === "current",
    sourceAssessments,
    affectedSupportIds,
    reasons: reasons.length
      ? reasons
      : ["Every checkpoint source still matches its recorded version."],
    revalidation: result === "needs_revalidation"
      ? {
        checkpointId: options.checkpoint.checkpointId,
        objective: `Revalidate closed decision: ${options.checkpoint.objective}`,
        observationIds: [...invalidObservationIds],
        supportIds: affectedSupportIds,
      }
      : undefined,
  };
}

function assertCheckpointEligible(aggregate: NavBrainDecisionAggregate): void {
  const decision = aggregate.decision;
  if (decision.status !== "closed") {
    throw new Error("A DecisionCheckpoint requires a closed decision.");
  }
  if (
    decision.sufficiency.result !== "sufficient" ||
    decision.closure.result !== "closable"
  ) {
    throw new Error(
      "A DecisionCheckpoint requires sufficient and closable terminal state.",
    );
  }
  if (aggregate.pendingRecovery) {
    throw new Error("A DecisionCheckpoint cannot retain pending recovery.");
  }
  if (!decision.outcomeId || !aggregate.outcomes[decision.outcomeId]) {
    throw new Error("A DecisionCheckpoint requires a committed outcome.");
  }
  const closingTransition = aggregate.transitions.at(-1);
  if (
    !closingTransition ||
    closingTransition.to !== "closed" ||
    (closingTransition.event !== "post_commit_advanced" &&
      closingTransition.event !== "verification_recorded")
  ) {
    throw new Error(
      "A DecisionCheckpoint requires an authoritative closing transition.",
    );
  }
}

function collectRemainingUncertainties(
  aggregate: NavBrainDecisionAggregate,
): NavBrainDecisionCheckpointUncertainty[] {
  const gaps = aggregate.decision.gapIds.flatMap((gapId) => {
    const gap = aggregate.gaps[gapId];
    if (!gap || gap.status === "satisfied") {
      return [];
    }
    return [{
      id: gap.id,
      kind: "gap" as const,
      description: gap.description,
      status: gap.status,
      materiality: gap.materiality,
    }];
  });
  const conflicts = aggregate.decision.conflictIds.flatMap((conflictId) => {
    const conflict = aggregate.conflicts[conflictId];
    if (!conflict || conflict.status === "resolved") {
      return [];
    }
    return [{
      id: conflict.id,
      kind: "conflict" as const,
      description: conflict.critical
        ? "Critical conflict remained open at closure."
        : "Non-critical conflict remained open at closure.",
      status: conflict.status,
    }];
  });
  return [...gaps, ...conflicts];
}

function compactSupportSummary(claims: string[]): string {
  const normalized = unique(claims.map((claim) =>
    claim.replace(/\s+/g, " ").trim()
  ).filter(Boolean)).join(" ");
  if (normalized.length <= MAX_CHECKPOINT_SUPPORT_SUMMARY_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_CHECKPOINT_SUPPORT_SUMMARY_CHARS - 1)
    .trimEnd()}…`;
}

function indexCurrentSources(
  sources: NavBrainCheckpointCurrentSource[],
): Record<string, NavBrainCheckpointCurrentSource> {
  const indexed: Record<string, NavBrainCheckpointCurrentSource> = {};
  for (const source of sources) {
    if (!source.referenceId.trim() || !source.path.trim()) {
      throw new Error("Current checkpoint source identity is required.");
    }
    if (indexed[source.referenceId]) {
      throw new Error(`Duplicate current source ${source.referenceId}.`);
    }
    indexed[source.referenceId] = { ...source };
  }
  return indexed;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested);
    }
  }
  return value;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
