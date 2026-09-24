import type {
  AgentRuntimeContextProjection,
  AgentRuntimeDecisionCheckpointReference,
  AgentStep,
} from "./agentTypes";

export type AgentRuntimeDecisionStatus =
  | "open"
  | "assessing"
  | "acquiring"
  | "sufficient"
  | "committed"
  | "awaiting_verification"
  | "closed"
  | "needs_revalidation"
  | "blocked";

export type AgentRuntimeEvidenceNeed =
  | "contract"
  | "behavior"
  | "literal"
  | "dependency"
  | "verification";

export type AgentRuntimeMateriality = "mandatory" | "optional";

export type AgentRuntimeValidity = "current" | "stale";

export interface AgentRuntimeSupportRequirement {
  id: string;
  description: string;
  required: boolean;
  status: "open" | "satisfied" | "waived";
  supportIds: string[];
}

export interface AgentRuntimeMaterialGap {
  id: string;
  description: string;
  evidenceNeeded: AgentRuntimeEvidenceNeed;
  materiality: AgentRuntimeMateriality;
  status: "open" | "satisfied" | "waived";
  resolvedBySupportIds: string[];
}

export interface AgentRuntimeDecisionObservation {
  id: string;
  stepIndex: number;
  toolName: string;
  path: string;
  sourceVersion: string;
  range?: string;
  summary: string;
  validity: AgentRuntimeValidity;
  acquiredForDecisionId?: string;
  acquiredForGapId?: string;
}

export interface AgentRuntimeDecisionSupport {
  id: string;
  decisionId: string;
  claim: string;
  observationIds: string[];
  requirementIds: string[];
  gapIds: string[];
  validity: AgentRuntimeValidity;
}

export interface AgentRuntimeSufficiencyAssessment {
  status: "sufficient" | "insufficient";
  requiredSupportSatisfied: boolean;
  materialGapsResolved: boolean;
  staleSupportCount: number;
  blockers: string[];
}

export interface AgentRuntimeDecisionOutcome {
  text: string;
  supportIds: string[];
}

export interface AgentRuntimeDecisionVerification {
  required: boolean;
  status: "not_required" | "pending" | "passed" | "failed";
  summary?: string;
}

export interface AgentRuntimeDecisionState {
  id: string;
  objective: string;
  status: AgentRuntimeDecisionStatus;
  requirements: AgentRuntimeSupportRequirement[];
  materialGaps: AgentRuntimeMaterialGap[];
  observations: AgentRuntimeDecisionObservation[];
  supports: AgentRuntimeDecisionSupport[];
  sufficiency: AgentRuntimeSufficiencyAssessment;
  outcome?: AgentRuntimeDecisionOutcome;
  verification: AgentRuntimeDecisionVerification;
  transitionLog: string[];
}

export interface AgentRuntimeDecisionCheckpoint {
  id: string;
  decisionId: string;
  objective: string;
  outcome: string;
  supports: Array<{
    id: string;
    claim: string;
    observationIds: string[];
  }>;
  provenance: AgentRuntimeDecisionCheckpointReference[];
  validity: "fresh" | "needs_revalidation";
  uncertainties: string[];
  verification: AgentRuntimeDecisionVerification;
}

export interface AgentRuntimeRetentionLease {
  id: string;
  nodeType: "observation" | "support";
  nodeId: string;
  consumerType: "decision";
  consumerId: string;
  reason: "open_decision_support";
}

export interface CreateAgentRuntimeDecisionStateInput {
  id: string;
  objective: string;
  requirements?: Array<{
    id: string;
    description: string;
    required?: boolean;
  }>;
  materialGaps?: Array<{
    id: string;
    description: string;
    evidenceNeeded: AgentRuntimeEvidenceNeed;
    materiality?: AgentRuntimeMateriality;
  }>;
  verificationRequired?: boolean;
}

export interface AdmitAgentRuntimeDecisionSupportInput {
  id: string;
  claim: string;
  observationIds: string[];
  requirementIds?: string[];
  gapIds?: string[];
}

export interface CommitAgentRuntimeDecisionInput {
  outcome: string;
  supportIds: string[];
}

export interface CloseAgentRuntimeDecisionInput {
  verification?: {
    status: "not_required" | "passed";
    summary?: string;
  };
}

export function createAgentRuntimeDecisionState(
  input: CreateAgentRuntimeDecisionStateInput,
): AgentRuntimeDecisionState {
  const state: AgentRuntimeDecisionState = {
    id: input.id,
    objective: input.objective,
    status: "open",
    requirements: (input.requirements ?? []).map((requirement) => ({
      id: requirement.id,
      description: requirement.description,
      required: requirement.required ?? true,
      status: "open",
      supportIds: [],
    })),
    materialGaps: (input.materialGaps ?? []).map((gap) => ({
      id: gap.id,
      description: gap.description,
      evidenceNeeded: gap.evidenceNeeded,
      materiality: gap.materiality ?? "mandatory",
      status: "open",
      resolvedBySupportIds: [],
    })),
    observations: [],
    supports: [],
    sufficiency: {
      status: "insufficient",
      requiredSupportSatisfied: false,
      materialGapsResolved: false,
      staleSupportCount: 0,
      blockers: ["no_current_support"],
    },
    verification: input.verificationRequired
      ? { required: true, status: "pending" }
      : { required: false, status: "not_required" },
    transitionLog: ["open"],
  };

  return assessAgentRuntimeDecision(state, "created");
}

export function createAgentRuntimeDecisionObservationFromStep(
  step: AgentStep,
  options: {
    id?: string;
    acquiredForDecisionId?: string;
    acquiredForGapId?: string;
    maxSummaryChars?: number;
  } = {},
): AgentRuntimeDecisionObservation | undefined {
  if (
    step.decision.type !== "tool" ||
    !step.observation ||
    step.observation.isError
  ) {
    return undefined;
  }

  const metadata = step.observation.metadata ?? {};
  const path = typeof metadata.path === "string" ? metadata.path : undefined;
  const sourceVersion = typeof metadata.sha256 === "string"
    ? metadata.sha256
    : typeof metadata.sourceVersion === "string"
    ? metadata.sourceVersion
    : undefined;

  if (!path || !sourceVersion) {
    return undefined;
  }

  const range = typeof metadata.range === "string" ? metadata.range : undefined;
  const maxSummaryChars = options.maxSummaryChars ?? 220;
  const summary = truncate(
    `${step.decision.name} observed current versioned evidence for ${path}; literal content is recoverable from provenance.`,
    maxSummaryChars,
  );

  return {
    id: options.id ?? `observation-${step.index}`,
    stepIndex: step.index,
    toolName: step.decision.name,
    path,
    sourceVersion,
    ...(range ? { range } : {}),
    summary,
    validity: "current",
    ...(options.acquiredForDecisionId
      ? { acquiredForDecisionId: options.acquiredForDecisionId }
      : {}),
    ...(options.acquiredForGapId
      ? { acquiredForGapId: options.acquiredForGapId }
      : {}),
  };
}

export function addAgentRuntimeDecisionObservation(
  state: AgentRuntimeDecisionState,
  observation: AgentRuntimeDecisionObservation,
): AgentRuntimeDecisionState {
  if (state.observations.some((entry) => entry.id === observation.id)) {
    throw new Error(`Observation already exists: ${observation.id}`);
  }

  return assessAgentRuntimeDecision({
    ...state,
    status: state.status === "open" ? "assessing" : state.status,
    observations: [...state.observations, { ...observation }],
    transitionLog: [...state.transitionLog, `observation:${observation.id}`],
  }, "observation_added");
}

export function admitAgentRuntimeDecisionSupport(
  state: AgentRuntimeDecisionState,
  input: AdmitAgentRuntimeDecisionSupportInput,
): AgentRuntimeDecisionState {
  if (state.supports.some((support) => support.id === input.id)) {
    throw new Error(`Support already exists: ${input.id}`);
  }

  const observationIds = unique(input.observationIds);
  if (!observationIds.length) {
    throw new Error("DecisionSupport requires at least one observation.");
  }

  const observations = observationIds.map((id) => {
    const observation = state.observations.find((entry) => entry.id === id);
    if (!observation) {
      throw new Error(`Unknown observation for support: ${id}`);
    }
    if (observation.validity !== "current") {
      throw new Error(`Cannot support a decision with stale observation: ${id}`);
    }
    return observation;
  });

  const requirementIds = unique(input.requirementIds ?? []);
  for (const requirementId of requirementIds) {
    if (!state.requirements.some((entry) => entry.id === requirementId)) {
      throw new Error(`Unknown support requirement: ${requirementId}`);
    }
  }

  const gapIds = unique(input.gapIds ?? []);
  for (const gapId of gapIds) {
    if (!state.materialGaps.some((entry) => entry.id === gapId)) {
      throw new Error(`Unknown material gap: ${gapId}`);
    }
  }

  const support: AgentRuntimeDecisionSupport = {
    id: input.id,
    decisionId: state.id,
    claim: input.claim,
    observationIds: observations.map((observation) => observation.id),
    requirementIds,
    gapIds,
    validity: "current",
  };

  const requirements = state.requirements.map((requirement) =>
    requirementIds.includes(requirement.id)
      ? {
        ...requirement,
        status: "satisfied" as const,
        supportIds: unique([...requirement.supportIds, support.id]),
      }
      : requirement
  );

  const materialGaps = state.materialGaps.map((gap) =>
    gapIds.includes(gap.id)
      ? {
        ...gap,
        status: "satisfied" as const,
        resolvedBySupportIds: unique([
          ...gap.resolvedBySupportIds,
          support.id,
        ]),
      }
      : gap
  );

  return assessAgentRuntimeDecision({
    ...state,
    status: "assessing",
    requirements,
    materialGaps,
    supports: [...state.supports, support],
    transitionLog: [...state.transitionLog, `support:${support.id}`],
  }, "support_admitted");
}

export function assessAgentRuntimeDecision(
  state: AgentRuntimeDecisionState,
  reason = "assessed",
): AgentRuntimeDecisionState {
  const sufficiency = assessAgentRuntimeDecisionSufficiency(state);
  const nextStatus = state.status === "closed" ||
      state.status === "committed" ||
      state.status === "awaiting_verification" ||
      state.status === "needs_revalidation" ||
      state.status === "blocked"
    ? state.status
    : sufficiency.status === "sufficient"
    ? "sufficient"
    : state.observations.length || state.supports.length
    ? "assessing"
    : state.status;

  return {
    ...state,
    status: nextStatus,
    sufficiency,
    transitionLog: state.transitionLog.includes(reason)
      ? state.transitionLog
      : [...state.transitionLog, reason],
  };
}

export function assessAgentRuntimeDecisionSufficiency(
  state: AgentRuntimeDecisionState,
): AgentRuntimeSufficiencyAssessment {
  const blockers: string[] = [];
  const currentSupports = state.supports.filter((support) =>
    support.validity === "current"
  );
  const staleSupportCount = state.supports.length - currentSupports.length;

  if (!currentSupports.length) {
    blockers.push("no_current_support");
  }

  const unsatisfiedRequired = state.requirements.filter((requirement) =>
    requirement.required && requirement.status !== "satisfied" &&
    requirement.status !== "waived"
  );
  for (const requirement of unsatisfiedRequired) {
    blockers.push(`required_support:${requirement.id}`);
  }

  const openMandatoryGaps = state.materialGaps.filter((gap) =>
    gap.materiality === "mandatory" && gap.status !== "satisfied" &&
    gap.status !== "waived"
  );
  for (const gap of openMandatoryGaps) {
    blockers.push(`material_gap:${gap.id}`);
  }

  if (staleSupportCount > 0) {
    blockers.push(`stale_support:${staleSupportCount}`);
  }

  return {
    status: blockers.length ? "insufficient" : "sufficient",
    requiredSupportSatisfied: unsatisfiedRequired.length === 0,
    materialGapsResolved: openMandatoryGaps.length === 0,
    staleSupportCount,
    blockers,
  };
}

export function commitAgentRuntimeDecision(
  state: AgentRuntimeDecisionState,
  input: CommitAgentRuntimeDecisionInput,
): AgentRuntimeDecisionState {
  const assessed = assessAgentRuntimeDecision(state, "pre_commit_assessed");
  if (assessed.sufficiency.status !== "sufficient") {
    throw new Error("Cannot commit an insufficient decision.");
  }

  const supportIds = unique(input.supportIds);
  if (!supportIds.length) {
    throw new Error("A committed decision must cite at least one support.");
  }

  for (const supportId of supportIds) {
    const support = assessed.supports.find((entry) => entry.id === supportId);
    if (!support) {
      throw new Error(`Unknown outcome support: ${supportId}`);
    }
    if (support.validity !== "current") {
      throw new Error(`Cannot cite stale outcome support: ${supportId}`);
    }
  }

  return {
    ...assessed,
    status: assessed.verification.required ? "awaiting_verification" : "committed",
    outcome: {
      text: input.outcome,
      supportIds,
    },
    transitionLog: [...assessed.transitionLog, "committed"],
  };
}

export function closeAgentRuntimeDecision(
  state: AgentRuntimeDecisionState,
  input: CloseAgentRuntimeDecisionInput = {},
): AgentRuntimeDecisionState {
  if (!state.outcome) {
    throw new Error("Cannot close a decision without a committed outcome.");
  }

  const verification = state.verification.required
    ? input.verification
    : input.verification ?? { status: "not_required" as const };

  if (state.verification.required && verification?.status !== "passed") {
    throw new Error(
      "Cannot close a decision with required verification still pending.",
    );
  }

  return {
    ...state,
    status: "closed",
    verification: state.verification.required
      ? {
        required: true,
        status: "passed",
        ...(verification?.summary ? { summary: verification.summary } : {}),
      }
      : {
        required: false,
        status: "not_required",
        ...(verification?.summary ? { summary: verification.summary } : {}),
      },
    transitionLog: [...state.transitionLog, "closed"],
  };
}

export function createAgentRuntimeDecisionCheckpoint(
  state: AgentRuntimeDecisionState,
): AgentRuntimeDecisionCheckpoint {
  if (state.status !== "closed") {
    throw new Error("A DecisionCheckpoint requires a closed decision.");
  }
  if (!state.outcome) {
    throw new Error("A DecisionCheckpoint requires a committed outcome.");
  }

  const supports = state.outcome.supportIds.map((supportId) => {
    const support = state.supports.find((entry) => entry.id === supportId);
    if (!support) {
      throw new Error(`Missing checkpoint support: ${supportId}`);
    }
    return support;
  });

  const provenance = supports.flatMap((support) =>
    support.observationIds.map((observationId) => {
      const observation = state.observations.find((entry) =>
        entry.id === observationId
      );
      if (!observation) {
        throw new Error(`Missing checkpoint observation: ${observationId}`);
      }
      const reference: AgentRuntimeDecisionCheckpointReference = {
        path: observation.path,
        sourceVersion: observation.sourceVersion,
        ...(observation.range ? { range: observation.range } : {}),
        summary: observation.summary,
      };
      return reference;
    })
  );

  const uncertainties = [
    ...state.materialGaps
      .filter((gap) => gap.status !== "satisfied")
      .map((gap) => `${gap.id}: ${gap.description}`),
    ...state.requirements
      .filter((requirement) => requirement.status === "waived")
      .map((requirement) => `${requirement.id}: waived`),
  ];

  return {
    id: `${state.id}-checkpoint`,
    decisionId: state.id,
    objective: state.objective,
    outcome: state.outcome.text,
    supports: supports.map((support) => ({
      id: support.id,
      claim: support.claim,
      observationIds: [...support.observationIds],
    })),
    provenance: dedupeReferences(provenance),
    validity: "fresh",
    uncertainties,
    verification: { ...state.verification },
  };
}

export function projectAgentRuntimeDecisionCheckpoint(
  checkpoint: AgentRuntimeDecisionCheckpoint,
  options: {
    consumedStepIndexes: number[];
    maxProjectionChars?: number;
  },
): AgentRuntimeContextProjection {
  return {
    enabled: true,
    maxProjectionChars: options.maxProjectionChars,
    checkpoint: {
      id: checkpoint.id,
      status: checkpoint.validity === "fresh" ? "sufficient" : "insufficient",
      freshness: checkpoint.validity === "fresh"
        ? "fresh"
        : "needs_revalidation",
      summary: checkpoint.outcome,
      provenance: checkpoint.provenance,
      consumedStepIndexes: uniqueNumbers(options.consumedStepIndexes),
      materialGaps: checkpoint.uncertainties,
    },
  };
}

export function deriveAgentRuntimeRetentionLeases(
  state: AgentRuntimeDecisionState,
): AgentRuntimeRetentionLease[] {
  if (state.status === "closed") {
    return [];
  }

  const leases: AgentRuntimeRetentionLease[] = [];
  for (const support of state.supports) {
    leases.push({
      id: `lease:${state.id}:support:${support.id}`,
      nodeType: "support",
      nodeId: support.id,
      consumerType: "decision",
      consumerId: state.id,
      reason: "open_decision_support",
    });
    for (const observationId of support.observationIds) {
      leases.push({
        id: `lease:${state.id}:observation:${observationId}`,
        nodeType: "observation",
        nodeId: observationId,
        consumerType: "decision",
        consumerId: state.id,
        reason: "open_decision_support",
      });
    }
  }

  return leases;
}

function dedupeReferences(
  references: AgentRuntimeDecisionCheckpointReference[],
): AgentRuntimeDecisionCheckpointReference[] {
  const seen = new Set<string>();
  const result: AgentRuntimeDecisionCheckpointReference[] = [];
  for (const reference of references) {
    const key = `${reference.path}\u0000${reference.sourceVersion}\u0000${reference.range ?? ""}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(reference);
  }
  return result;
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function uniqueNumbers(values: number[]): number[] {
  return Array.from(new Set(values.filter((value) =>
    Number.isInteger(value) && value >= 0
  )));
}

function truncate(value: string, maxChars: number): string {
  return value.length <= maxChars ? value : `${value.slice(0, maxChars - 1)}…`;
}
