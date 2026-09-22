import { createHash } from "crypto";
import {
  NavBrainCheckpointCurrentSource,
  NavBrainDecisionCheckpoint,
  NavBrainDecisionCheckpointValidityAssessment,
  assessNavBrainDecisionCheckpointValidity,
  reduceNavBrainDecisionWithCheckpoint,
} from "./navBrainDecisionCheckpointHarness";
import {
  NavBrainDecisionAggregate,
  NavBrainDecisionEvent,
} from "./navBrainDecisionStateHarness";
import {
  NavBrainPromptProjection,
  NavBrainPromptProjectionNode,
  NavBrainPromptProjectionPurpose,
  projectNavBrainPrompt,
} from "./navBrainPromptProjectionHarness";
import {
  NavBrainRetentionLease,
  NavBrainRetentionReason,
  NavBrainRetentionState,
  createNavBrainRetentionState,
  reduceNavBrainRetention,
  retentionLeaseKey,
} from "./navBrainRetentionLeaseHarness";
import {
  NavBrainWorkingSet,
  buildNavBrainWorkingSet,
  describeNavBrainAttentionLayers,
} from "./navBrainWorkingSetHarness";

export interface NavBrainActivationSessionBudgets {
  maxDecisionTransitions: number;
  maxProjections: number;
  maxProjectedChars: number;
  maxCharsPerProjection: number;
  maxCheckpoints: number;
}

export interface NavBrainActivationSessionUsage {
  decisionTransitions: number;
  projections: number;
  projectedChars: number;
  uniqueProjectedChars: number;
  replayedProjectedChars: number;
  checkpoints: number;
  sourceInvalidations: number;
}

export type NavBrainActivationEdge =
  | {
    type: "decision_support";
    fromDecisionId: string;
    toSupportId: string;
  }
  | {
    type: "support_observation";
    fromSupportId: string;
    toObservationId: string;
  }
  | {
    type: "support_gap";
    fromSupportId: string;
    toGapId: string;
  }
  | {
    type: "checkpoint_support";
    fromCheckpointId: string;
    toSupportId: string;
  };

export interface NavBrainActivationGraph {
  decisionIds: string[];
  observationIds: string[];
  claimIds: string[];
  gapIds: string[];
  checkpointIds: string[];
  edges: NavBrainActivationEdge[];
}

export interface NavBrainActivationProjectionRecord {
  sequence: number;
  decisionId: string;
  purpose: NavBrainPromptProjectionPurpose;
  projectedNodeIds: string[];
  serializedChars: number;
  uniqueChars: number;
  replayedChars: number;
  fragmentHashes: string[];
}

export interface NavBrainActivationSessionEventRecord {
  sequence: number;
  type:
    | "decision_transition"
    | "checkpoint_emitted"
    | "projection_recorded"
    | "source_invalidated"
    | "session_ended";
  decisionId?: string;
  detail: string;
}

export interface NavBrainActivationSession {
  id: string;
  status: "active" | "ended";
  decisions: Record<string, NavBrainDecisionAggregate>;
  retention: NavBrainRetentionState;
  workingSet: NavBrainWorkingSet;
  currentSources: Record<string, NavBrainCheckpointCurrentSource>;
  literalEvidence: Record<string, string>;
  leaseReasonOverrides: Record<string, NavBrainRetentionReason>;
  checkpoints: Record<string, NavBrainDecisionCheckpoint>;
  checkpointValidity:
    Record<string, NavBrainDecisionCheckpointValidityAssessment>;
  graph: NavBrainActivationGraph;
  budgets: NavBrainActivationSessionBudgets;
  usage: NavBrainActivationSessionUsage;
  projections: NavBrainActivationProjectionRecord[];
  seenProjectionFragmentHashes: string[];
  events: NavBrainActivationSessionEventRecord[];
}

export interface NavBrainActivationSessionEndResult {
  session: NavBrainActivationSession;
  promotedCheckpoints: Array<{
    checkpoint: NavBrainDecisionCheckpoint;
    validity: NavBrainDecisionCheckpointValidityAssessment;
  }>;
  summary: {
    discardedDecisionCount: number;
    discardedStoredNodeCount: number;
    discardedCheckpointCount: number;
    promotedCheckpointCount: number;
    usage: NavBrainActivationSessionUsage;
  };
}

const DEFAULT_BUDGETS: NavBrainActivationSessionBudgets = {
  maxDecisionTransitions: 64,
  maxProjections: 16,
  maxProjectedChars: 64_000,
  maxCharsPerProjection: 8_000,
  maxCheckpoints: 16,
};

export function createNavBrainActivationSession(options: {
  id: string;
  decisions: NavBrainDecisionAggregate[];
  literalEvidence?: Record<string, string>;
  leaseReasonOverrides?: Array<{
    decisionId: string;
    nodeId: string;
    reason: NavBrainRetentionReason;
  }>;
  budgets?: Partial<NavBrainActivationSessionBudgets>;
}): NavBrainActivationSession {
  if (!options.id.trim()) {
    throw new Error("ActivationSession id is required.");
  }
  if (options.decisions.length === 0) {
    throw new Error("ActivationSession requires at least one decision.");
  }
  const decisions: Record<string, NavBrainDecisionAggregate> = {};
  for (const source of options.decisions) {
    if (decisions[source.decision.id]) {
      throw new Error(`Duplicate session decision ${source.decision.id}.`);
    }
    if (source.decision.status === "closed") {
      throw new Error("ActivationSession cannot adopt an already closed decision.");
    }
    decisions[source.decision.id] = structuredClone(source);
  }
  const budgets = { ...DEFAULT_BUDGETS, ...options.budgets };
  validateBudgets(budgets);
  const leaseReasonOverrides = indexLeaseReasonOverrides(
    options.leaseReasonOverrides ?? [],
    decisions,
  );
  const projectionNodes = deriveProjectionNodes(decisions, options.literalEvidence);
  const retention = createNavBrainRetentionState({
    nodes: projectionNodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      recoverable: true,
    })),
    consumers: Object.values(decisions).map((aggregate) => ({
      type: "decision" as const,
      id: aggregate.decision.id,
      status: aggregate.decision.status,
    })),
  });
  const session: NavBrainActivationSession = {
    id: options.id,
    status: "active",
    decisions,
    retention,
    workingSet: buildNavBrainWorkingSet(retention),
    currentSources: deriveCurrentSources(decisions),
    literalEvidence: { ...(options.literalEvidence ?? {}) },
    leaseReasonOverrides,
    checkpoints: {},
    checkpointValidity: {},
    graph: emptyGraph(),
    budgets,
    usage: emptyUsage(),
    projections: [],
    seenProjectionFragmentHashes: [],
    events: [],
  };
  return synchronizeSession(session);
}

export function transitionNavBrainActivationDecision(options: {
  session: NavBrainActivationSession;
  decisionId: string;
  event: NavBrainDecisionEvent;
}): NavBrainActivationSession {
  assertActive(options.session);
  if (
    options.event.type === "source_invalidated" ||
    options.event.type === "reference_refreshed"
  ) {
    throw new Error(
      "ActivationSession source changes must use the session invalidation boundary.",
    );
  }
  assertTransitionBudget(options.session, 1);
  const current = options.session.decisions[options.decisionId];
  if (!current) {
    throw new Error(`Unknown session decision ${options.decisionId}.`);
  }
  const result = reduceNavBrainDecisionWithCheckpoint(current, options.event);
  if (
    result.checkpoint &&
    options.session.usage.checkpoints + 1 >
      options.session.budgets.maxCheckpoints
  ) {
    throw new Error("ActivationSession checkpoint budget exhausted.");
  }

  let next = cloneSession(options.session);
  next.decisions[options.decisionId] = result.aggregate;
  next.usage.decisionTransitions += 1;
  next = appendEvent(next, {
    type: "decision_transition",
    decisionId: options.decisionId,
    detail: `${options.event.type}:${current.decision.status}->${result.aggregate.decision.status}`,
  });
  next.retention = ensureRetentionNodes(next);
  next.retention = reduceNavBrainRetention(next.retention, {
    type: "decision_state_synced",
    decision: result.aggregate.decision,
  });
  next = synchronizeSession(next);

  if (result.checkpoint) {
    next.checkpoints[result.checkpoint.checkpointId] = result.checkpoint;
    next.checkpointValidity[result.checkpoint.checkpointId] =
      assessNavBrainDecisionCheckpointValidity({
        checkpoint: result.checkpoint,
        currentSources: Object.values(next.currentSources),
      });
    next.usage.checkpoints += 1;
    next = appendEvent(next, {
      type: "checkpoint_emitted",
      decisionId: options.decisionId,
      detail: result.checkpoint.checkpointId,
    });
    next = synchronizeSession(next);
  }
  return next;
}

export function projectNavBrainActivationDecision(options: {
  session: NavBrainActivationSession;
  decisionId: string;
  purpose: NavBrainPromptProjectionPurpose;
  literalEvidenceNodeIds?: string[];
  maxPromptChars?: number;
}): { session: NavBrainActivationSession; projection: NavBrainPromptProjection } {
  assertActive(options.session);
  const aggregate = options.session.decisions[options.decisionId];
  if (!aggregate || aggregate.decision.status === "closed") {
    throw new Error(`Decision ${options.decisionId} is not active.`);
  }
  if (options.session.usage.projections >= options.session.budgets.maxProjections) {
    throw new Error("ActivationSession projection budget exhausted.");
  }
  const projectionNodes = deriveProjectionNodes(
    options.session.decisions,
    options.session.literalEvidence,
    options.decisionId,
  );
  const scopedWorkingSet = scopeWorkingSetForDecision(
    options.session.workingSet,
    aggregate,
  );
  const requestedMax = options.maxPromptChars ??
    options.session.budgets.maxCharsPerProjection;
  const maxPromptChars = Math.min(
    requestedMax,
    options.session.budgets.maxCharsPerProjection,
  );
  const projection = projectNavBrainPrompt({
    workingSet: scopedWorkingSet,
    nodes: projectionNodes,
    request: {
      consumer: { type: "decision", id: options.decisionId },
      purpose: options.purpose,
      objective: aggregate.decision.objective,
      gaps: projectableGaps(aggregate),
      literalEvidenceNodeIds: options.literalEvidenceNodeIds,
      maxPromptChars,
    },
  });
  projection.attention = describeNavBrainAttentionLayers(
    options.session.workingSet,
    projection.projectedNodeIds,
  );
  if (
    options.session.usage.projectedChars + projection.chars.serialized >
      options.session.budgets.maxProjectedChars
  ) {
    throw new Error("ActivationSession projected character budget exhausted.");
  }

  const seen = new Set(options.session.seenProjectionFragmentHashes);
  const fragmentHashes: string[] = [];
  let uniqueChars = 0;
  let replayedChars = 0;
  for (const fragment of projection.fragments) {
    const hash = createHash("sha256")
      .update(fragment.identity)
      .update("\0")
      .update(fragment.content)
      .digest("hex");
    fragmentHashes.push(hash);
    if (seen.has(hash)) {
      replayedChars += fragment.chars;
    } else {
      seen.add(hash);
      uniqueChars += fragment.chars;
    }
  }

  let next = cloneSession(options.session);
  next.projections.push({
    sequence: next.projections.length + 1,
    decisionId: options.decisionId,
    purpose: options.purpose,
    projectedNodeIds: [...projection.projectedNodeIds],
    serializedChars: projection.chars.serialized,
    uniqueChars,
    replayedChars,
    fragmentHashes,
  });
  next.seenProjectionFragmentHashes = [...seen];
  next.usage.projections += 1;
  next.usage.projectedChars += projection.chars.serialized;
  next.usage.uniqueProjectedChars += uniqueChars;
  next.usage.replayedProjectedChars += replayedChars;
  next = appendEvent(next, {
    type: "projection_recorded",
    decisionId: options.decisionId,
    detail: `${options.purpose}:${projection.chars.serialized}`,
  });
  return { session: next, projection };
}

export function invalidateNavBrainActivationSource(options: {
  session: NavBrainActivationSession;
  referenceId: string;
  current?: { path: string; sourceVersion: string };
}): NavBrainActivationSession {
  assertActive(options.session);
  if (!options.session.currentSources[options.referenceId]) {
    throw new Error(`Unknown session source ${options.referenceId}.`);
  }
  const affected = Object.values(options.session.decisions).flatMap(
    (aggregate) => aggregate.decision.status === "closed"
      ? []
      : Object.values(aggregate.observations).filter((observation) =>
        observation.referenceId === options.referenceId &&
        observation.validity === "valid"
      ).map((observation) => ({
        decisionId: aggregate.decision.id,
        observationId: observation.id,
      })),
  );
  assertTransitionBudget(options.session, affected.length);

  let next = cloneSession(options.session);
  if (options.current) {
    next.currentSources[options.referenceId] = {
      referenceId: options.referenceId,
      path: options.current.path,
      sourceVersion: options.current.sourceVersion,
    };
  } else {
    delete next.currentSources[options.referenceId];
  }
  for (const item of affected) {
    const reduced = reduceNavBrainDecisionWithCheckpoint(
      next.decisions[item.decisionId],
      { type: "source_invalidated", observationId: item.observationId },
    );
    next.decisions[item.decisionId] = reduced.aggregate;
    next.usage.decisionTransitions += 1;
    next.retention = reduceNavBrainRetention(next.retention, {
      type: "decision_state_synced",
      decision: reduced.aggregate.decision,
    });
  }
  next.usage.sourceInvalidations += 1;
  for (const checkpoint of Object.values(next.checkpoints)) {
    next.checkpointValidity[checkpoint.checkpointId] =
      assessNavBrainDecisionCheckpointValidity({
        checkpoint,
        currentSources: Object.values(next.currentSources),
      });
  }
  next = appendEvent(next, {
    type: "source_invalidated",
    detail: `${options.referenceId}:${options.current?.sourceVersion ?? "missing"}`,
  });
  return synchronizeSession(next);
}

export function endNavBrainActivationSession(options: {
  session: NavBrainActivationSession;
  promoteCheckpointIds?: string[];
}): NavBrainActivationSessionEndResult {
  assertActive(options.session);
  const promoteIds = unique(options.promoteCheckpointIds ?? []);
  if (promoteIds.length !== (options.promoteCheckpointIds ?? []).length) {
    throw new Error("Promoted checkpoint ids must be unique.");
  }
  const promotedCheckpoints = promoteIds.map((checkpointId) => {
    const checkpoint = options.session.checkpoints[checkpointId];
    const validity = options.session.checkpointValidity[checkpointId];
    if (!checkpoint || !validity) {
      throw new Error(`Unknown promoted checkpoint ${checkpointId}.`);
    }
    return { checkpoint, validity };
  });
  const summary = {
    discardedDecisionCount: Object.keys(options.session.decisions).length,
    discardedStoredNodeCount: options.session.workingSet.storedNodeIds.length,
    discardedCheckpointCount:
      Object.keys(options.session.checkpoints).length - promotedCheckpoints.length,
    promotedCheckpointCount: promotedCheckpoints.length,
    usage: { ...options.session.usage },
  };
  let ended = cloneSession(options.session);
  ended.status = "ended";
  ended.decisions = {};
  ended.retention = createNavBrainRetentionState({ nodes: [], consumers: [] });
  ended.workingSet = buildNavBrainWorkingSet(ended.retention);
  ended.currentSources = {};
  ended.literalEvidence = {};
  ended.leaseReasonOverrides = {};
  ended.checkpoints = {};
  ended.checkpointValidity = {};
  ended.graph = emptyGraph();
  ended.projections = [];
  ended.seenProjectionFragmentHashes = [];
  ended = appendEvent(ended, {
    type: "session_ended",
    detail: `promoted=${promotedCheckpoints.length}`,
  });
  return { session: ended, promotedCheckpoints, summary };
}

function synchronizeSession(
  session: NavBrainActivationSession,
): NavBrainActivationSession {
  const next = cloneSession(session);
  next.retention = ensureRetentionNodes(next);
  const existingLeaseKeys = new Set(next.retention.leases.map(retentionLeaseKey));
  for (const aggregate of Object.values(next.decisions)) {
    if (aggregate.decision.status === "closed") {
      continue;
    }
    for (const nodeId of retainedDecisionNodeIds(aggregate)) {
      const lease: NavBrainRetentionLease = {
        nodeId,
        consumerType: "decision",
        consumerId: aggregate.decision.id,
        reason: next.leaseReasonOverrides[
          leaseOverrideKey(aggregate.decision.id, nodeId)
        ] ?? defaultLeaseReason(aggregate, nodeId),
      };
      const key = retentionLeaseKey(lease);
      if (!existingLeaseKeys.has(key)) {
        next.retention = reduceNavBrainRetention(next.retention, {
          type: "lease_acquired",
          lease,
        });
        existingLeaseKeys.add(key);
      }
    }
  }
  next.workingSet = buildNavBrainWorkingSet(next.retention);
  next.graph = deriveGraph(next.decisions, next.checkpoints);
  return next;
}

function ensureRetentionNodes(
  session: NavBrainActivationSession,
): NavBrainRetentionState {
  const nodes = { ...session.retention.nodes };
  for (const node of deriveProjectionNodes(
    session.decisions,
    session.literalEvidence,
  )) {
    const existing = nodes[node.id];
    if (existing && existing.kind !== node.kind) {
      throw new Error(`Activation node kind changed for ${node.id}.`);
    }
    nodes[node.id] = existing ?? {
      id: node.id,
      kind: node.kind,
      recoverable: true,
    };
  }
  return { ...session.retention, nodes };
}

function deriveProjectionNodes(
  decisions: Record<string, NavBrainDecisionAggregate>,
  literalEvidence: Record<string, string> = {},
  focusDecisionId?: string,
): NavBrainPromptProjectionNode[] {
  const observations = new Map<string, {
    node: Extract<NavBrainPromptProjectionNode, { kind: "observation" }>;
    claims: string[];
  }>();
  const claims = new Map<string, {
    ownerDecisionId: string;
    node: Extract<NavBrainPromptProjectionNode, { kind: "claim" }>;
  }>();
  for (const aggregate of Object.values(decisions)) {
    // A closed decision is represented by its checkpoint. Its historical
    // observation copies must not compete with current shared evidence after
    // another active decision invalidates or refreshes that source.
    if (aggregate.decision.status === "closed") {
      continue;
    }
    for (const observation of Object.values(aggregate.observations)) {
      const reference = aggregate.references[observation.referenceId];
      if (!reference) {
        throw new Error(`Observation ${observation.id} lost its reference.`);
      }
      const node = {
        id: observation.id,
        kind: "observation" as const,
        path: observation.path,
        startLine: reference.startLine,
        endLine: reference.endLine,
        sourceVersion: observation.sourceVersion,
        supportSummary: "",
        validity: observation.validity,
        recoveryReference: reference.id,
        literalEvidence: literalEvidence[observation.id],
      };
      const existing = observations.get(observation.id);
      if (existing && !sameObservationIdentity(existing.node, node)) {
        throw new Error(`Shared observation ${observation.id} is inconsistent.`);
      }
      observations.set(observation.id, existing ?? { node, claims: [] });
    }
    for (const support of Object.values(aggregate.supports)) {
      const node = {
        id: support.id,
        kind: "claim" as const,
        text: support.claim,
        authority: "derived-from-current-source" as const,
        validity: support.validity,
        supportIds: [...support.observationIds],
      };
      const existing = claims.get(support.id);
      if (existing && existing.ownerDecisionId !== support.decisionId) {
        throw new Error(`Claim id ${support.id} is not session-unique.`);
      }
      claims.set(support.id, { ownerDecisionId: support.decisionId, node });
      if (focusDecisionId && support.decisionId !== focusDecisionId) {
        continue;
      }
      for (const observationId of support.observationIds) {
        const observation = observations.get(observationId);
        if (!observation) {
          throw new Error(
            `Support ${support.id} names unknown observation ${observationId}.`,
          );
        }
        observation.claims.push(support.claim);
      }
    }
  }
  return [
    ...Array.from(observations.values()).map(({ node, claims: supportClaims }) => ({
      ...node,
      supportSummary: unique(supportClaims).join(" "),
    })),
    ...Array.from(claims.values()).map(({ node }) => node),
  ];
}

function retainedDecisionNodeIds(
  aggregate: NavBrainDecisionAggregate,
): string[] {
  const supportIds = aggregate.decision.supportIds;
  const supportObservationIds = supportIds.flatMap((supportId) =>
    aggregate.supports[supportId]?.observationIds ?? []
  );
  const acquiredObservationIds = Object.values(aggregate.observations)
    .filter((observation) =>
      observation.acquiredForDecisionId === aggregate.decision.id
    ).map((observation) => observation.id);
  return unique([
    ...supportIds,
    ...supportObservationIds,
    ...acquiredObservationIds,
    ...aggregate.decision.execution.observationIds,
    ...aggregate.decision.verification.observationIds,
  ]);
}

function scopeWorkingSetForDecision(
  workingSet: NavBrainWorkingSet,
  aggregate: NavBrainDecisionAggregate,
): NavBrainWorkingSet {
  const allowed = new Set(retainedDecisionNodeIds(aggregate));
  const workingNodeIds = workingSet.workingNodeIds.filter((nodeId) =>
    allowed.has(nodeId)
  );
  return {
    storedNodeIds: [...workingSet.storedNodeIds],
    workingNodeIds,
    nodes: Object.fromEntries(workingNodeIds.map((nodeId) => [
      nodeId,
      workingSet.nodes[nodeId],
    ])),
    orphanLeaseKeys: [...workingSet.orphanLeaseKeys],
  };
}

function projectableGaps(
  aggregate: NavBrainDecisionAggregate,
) {
  return aggregate.decision.gapIds.flatMap((gapId) => {
    const gap = aggregate.gaps[gapId];
    if (
      !gap ||
      (gap.materiality !== "mandatory" && gap.materiality !== "optional")
    ) {
      return [];
    }
    return [{
      id: gap.id,
      description: gap.description,
      evidenceNeeded: gap.evidenceNeed.description,
      materiality: gap.materiality,
      status: gap.status === "satisfied" ? "satisfied" as const : "open" as const,
    }];
  });
}

function deriveCurrentSources(
  decisions: Record<string, NavBrainDecisionAggregate>,
): Record<string, NavBrainCheckpointCurrentSource> {
  const sources: Record<string, NavBrainCheckpointCurrentSource> = {};
  for (const aggregate of Object.values(decisions)) {
    for (const reference of Object.values(aggregate.references)) {
      const next = {
        referenceId: reference.id,
        path: reference.path,
        sourceVersion: reference.validity === "valid"
          ? reference.sourceVersion
          : undefined,
      };
      const existing = sources[reference.id];
      if (
        existing &&
        (existing.path !== next.path ||
          existing.sourceVersion !== next.sourceVersion)
      ) {
        throw new Error(`Shared reference ${reference.id} is inconsistent.`);
      }
      sources[reference.id] = next;
    }
  }
  return sources;
}

function deriveGraph(
  decisions: Record<string, NavBrainDecisionAggregate>,
  checkpoints: Record<string, NavBrainDecisionCheckpoint>,
): NavBrainActivationGraph {
  const observationIds = new Set<string>();
  const claimIds = new Set<string>();
  const gapIds = new Set<string>();
  const edges: NavBrainActivationEdge[] = [];
  for (const aggregate of Object.values(decisions)) {
    for (const observationId of Object.keys(aggregate.observations)) {
      observationIds.add(observationId);
    }
    for (const supportId of aggregate.decision.supportIds) {
      const support = aggregate.supports[supportId];
      if (!support) {
        continue;
      }
      claimIds.add(supportId);
      edges.push({
        type: "decision_support",
        fromDecisionId: aggregate.decision.id,
        toSupportId: supportId,
      });
      for (const observationId of support.observationIds) {
        edges.push({
          type: "support_observation",
          fromSupportId: supportId,
          toObservationId: observationId,
        });
      }
      for (const gapId of support.resolvesGapIds) {
        const sessionGapId = `${aggregate.decision.id}:${gapId}`;
        gapIds.add(sessionGapId);
        edges.push({
          type: "support_gap",
          fromSupportId: supportId,
          toGapId: sessionGapId,
        });
      }
    }
    for (const gapId of aggregate.decision.gapIds) {
      gapIds.add(`${aggregate.decision.id}:${gapId}`);
    }
  }
  for (const checkpoint of Object.values(checkpoints)) {
    for (const supportId of checkpoint.outcome.supportIds) {
      edges.push({
        type: "checkpoint_support",
        fromCheckpointId: checkpoint.checkpointId,
        toSupportId: supportId,
      });
    }
  }
  return {
    decisionIds: Object.keys(decisions),
    observationIds: [...observationIds],
    claimIds: [...claimIds],
    gapIds: [...gapIds],
    checkpointIds: Object.keys(checkpoints),
    edges,
  };
}

function indexLeaseReasonOverrides(
  overrides: Array<{
    decisionId: string;
    nodeId: string;
    reason: NavBrainRetentionReason;
  }>,
  decisions: Record<string, NavBrainDecisionAggregate>,
): Record<string, NavBrainRetentionReason> {
  const indexed: Record<string, NavBrainRetentionReason> = {};
  for (const override of overrides) {
    if (!decisions[override.decisionId]) {
      throw new Error(`Unknown lease override decision ${override.decisionId}.`);
    }
    const key = leaseOverrideKey(override.decisionId, override.nodeId);
    if (indexed[key]) {
      throw new Error(`Duplicate lease reason override ${key}.`);
    }
    indexed[key] = override.reason;
  }
  return indexed;
}

function defaultLeaseReason(
  aggregate: NavBrainDecisionAggregate,
  nodeId: string,
): NavBrainRetentionReason {
  if (aggregate.decision.verification.observationIds.includes(nodeId)) {
    return "pending_verification";
  }
  if (aggregate.decision.execution.observationIds.includes(nodeId)) {
    return "exact_edit";
  }
  return "material_support";
}

function leaseOverrideKey(decisionId: string, nodeId: string): string {
  return `${decisionId}::${nodeId}`;
}

function validateBudgets(budgets: NavBrainActivationSessionBudgets): void {
  for (const [name, value] of Object.entries(budgets)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`ActivationSession budget ${name} must be positive.`);
    }
  }
  if (budgets.maxCharsPerProjection > budgets.maxProjectedChars) {
    throw new Error(
      "ActivationSession per-projection budget cannot exceed its total budget.",
    );
  }
}

function assertTransitionBudget(
  session: NavBrainActivationSession,
  additions: number,
): void {
  if (
    session.usage.decisionTransitions + additions >
      session.budgets.maxDecisionTransitions
  ) {
    throw new Error("ActivationSession decision transition budget exhausted.");
  }
}

function assertActive(session: NavBrainActivationSession): void {
  if (session.status !== "active") {
    throw new Error(`ActivationSession ${session.id} has ended.`);
  }
}

function appendEvent(
  session: NavBrainActivationSession,
  event: Omit<NavBrainActivationSessionEventRecord, "sequence">,
): NavBrainActivationSession {
  return {
    ...session,
    events: [...session.events, {
      sequence: session.events.length + 1,
      ...event,
    }],
  };
}

function cloneSession(
  session: NavBrainActivationSession,
): NavBrainActivationSession {
  return {
    ...session,
    decisions: { ...session.decisions },
    retention: {
      nodes: Object.fromEntries(Object.entries(session.retention.nodes).map(
        ([id, node]) => [id, { ...node }],
      )),
      consumers: Object.fromEntries(
        Object.entries(session.retention.consumers).map(([id, consumer]) => [
          id,
          { ...consumer },
        ]),
      ),
      leases: session.retention.leases.map((lease) => ({ ...lease })),
      transitions: session.retention.transitions.map((transition) => ({
        ...transition,
      })),
    },
    workingSet: {
      storedNodeIds: [...session.workingSet.storedNodeIds],
      workingNodeIds: [...session.workingSet.workingNodeIds],
      nodes: { ...session.workingSet.nodes },
      orphanLeaseKeys: [...session.workingSet.orphanLeaseKeys],
    },
    currentSources: Object.fromEntries(
      Object.entries(session.currentSources).map(([id, source]) => [
        id,
        { ...source },
      ]),
    ),
    literalEvidence: { ...session.literalEvidence },
    leaseReasonOverrides: { ...session.leaseReasonOverrides },
    checkpoints: { ...session.checkpoints },
    checkpointValidity: Object.fromEntries(
      Object.entries(session.checkpointValidity).map(([id, assessment]) => [
        id,
        structuredClone(assessment),
      ]),
    ),
    graph: structuredClone(session.graph),
    budgets: { ...session.budgets },
    usage: { ...session.usage },
    projections: session.projections.map((projection) => ({
      ...projection,
      projectedNodeIds: [...projection.projectedNodeIds],
      fragmentHashes: [...projection.fragmentHashes],
    })),
    seenProjectionFragmentHashes: [...session.seenProjectionFragmentHashes],
    events: session.events.map((event) => ({ ...event })),
  };
}

function sameObservationIdentity(
  left: Extract<NavBrainPromptProjectionNode, { kind: "observation" }>,
  right: Extract<NavBrainPromptProjectionNode, { kind: "observation" }>,
): boolean {
  return left.path === right.path &&
    left.startLine === right.startLine &&
    left.endLine === right.endLine &&
    left.sourceVersion === right.sourceVersion &&
    left.validity === right.validity;
}

function emptyUsage(): NavBrainActivationSessionUsage {
  return {
    decisionTransitions: 0,
    projections: 0,
    projectedChars: 0,
    uniqueProjectedChars: 0,
    replayedProjectedChars: 0,
    checkpoints: 0,
    sourceInvalidations: 0,
  };
}

function emptyGraph(): NavBrainActivationGraph {
  return {
    decisionIds: [],
    observationIds: [],
    claimIds: [],
    gapIds: [],
    checkpointIds: [],
    edges: [],
  };
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
