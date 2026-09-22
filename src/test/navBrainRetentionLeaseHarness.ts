import {
  NavBrainDecisionState,
  NavBrainDecisionStatus,
} from "./navBrainDecisionStateHarness";

export type NavBrainRetentionConsumerType =
  | "decision"
  | "verification"
  | "subtask"
  | "receipt";

export type NavBrainRetentionReason =
  | "material_support"
  | "exact_edit"
  | "pending_verification"
  | "dependency_contract"
  | "unresolved_conflict";

export interface NavBrainRetentionNode {
  id: string;
  kind: "observation" | "claim";
  recoverable: boolean;
}

export type NavBrainRetentionConsumer =
  | {
    type: "decision";
    id: string;
    status: NavBrainDecisionStatus;
  }
  | {
    type: "verification" | "subtask" | "receipt";
    id: string;
    status: "active" | "released";
  };

export interface NavBrainRetentionLease {
  nodeId: string;
  consumerType: NavBrainRetentionConsumerType;
  consumerId: string;
  reason: NavBrainRetentionReason;
}

export interface NavBrainRetentionTransition {
  sequence: number;
  event: NavBrainRetentionEvent["type"];
  consumerKey: string;
  releasedLeaseCount: number;
}

export interface NavBrainRetentionState {
  nodes: Record<string, NavBrainRetentionNode>;
  consumers: Record<string, NavBrainRetentionConsumer>;
  leases: NavBrainRetentionLease[];
  transitions: NavBrainRetentionTransition[];
}

export type NavBrainRetentionEvent =
  | { type: "lease_acquired"; lease: NavBrainRetentionLease }
  | {
    type: "decision_state_synced";
    decision: Pick<NavBrainDecisionState, "id" | "status">;
  }
  | {
    type: "consumer_released";
    consumerType: "verification" | "subtask" | "receipt";
    consumerId: string;
  };

export interface NavBrainRetentionAudit {
  activeNodeIds: string[];
  inactiveNodeIds: string[];
  validLeaseKeys: string[];
  orphanLeases: Array<{
    leaseKey: string;
    reason: "unknown_node" | "unknown_consumer" | "inactive_consumer";
  }>;
}

export function createNavBrainRetentionState(options: {
  nodes: NavBrainRetentionNode[];
  consumers: NavBrainRetentionConsumer[];
}): NavBrainRetentionState {
  return {
    nodes: indexUnique(options.nodes, (node) => node.id, "retention node"),
    consumers: indexUnique(
      options.consumers,
      (consumer) => retentionConsumerKey(consumer.type, consumer.id),
      "retention consumer",
    ),
    leases: [],
    transitions: [],
  };
}

export function reduceNavBrainRetention(
  current: NavBrainRetentionState,
  event: NavBrainRetentionEvent,
): NavBrainRetentionState {
  const next = cloneState(current);
  let consumerKey = "";
  let releasedLeaseCount = 0;

  if (event.type === "lease_acquired") {
    const lease = { ...event.lease };
    consumerKey = retentionConsumerKey(lease.consumerType, lease.consumerId);
    if (!next.nodes[lease.nodeId]) {
      throw new Error(`Retention lease names unknown node ${lease.nodeId}.`);
    }
    const consumer = next.consumers[consumerKey];
    if (!consumer) {
      throw new Error(`Retention lease names unknown consumer ${consumerKey}.`);
    }
    if (!isActiveConsumer(consumer)) {
      throw new Error(`Retention lease names inactive consumer ${consumerKey}.`);
    }
    const key = retentionLeaseKey(lease);
    if (next.leases.some((candidate) => retentionLeaseKey(candidate) === key)) {
      throw new Error(`Retention lease already exists: ${key}.`);
    }
    next.leases.push(lease);
  } else if (event.type === "decision_state_synced") {
    consumerKey = retentionConsumerKey("decision", event.decision.id);
    const consumer = next.consumers[consumerKey];
    if (!consumer || consumer.type !== "decision") {
      throw new Error(`Unknown decision consumer ${consumerKey}.`);
    }
    if (consumer.status === "closed" && event.decision.status !== "closed") {
      throw new Error(`Closed decision consumer ${consumerKey} is terminal.`);
    }
    consumer.status = event.decision.status;
    if (event.decision.status === "closed") {
      const before = next.leases.length;
      next.leases = next.leases.filter(
        (lease) =>
          retentionConsumerKey(lease.consumerType, lease.consumerId) !==
          consumerKey,
      );
      releasedLeaseCount = before - next.leases.length;
    }
  } else {
    consumerKey = retentionConsumerKey(
      event.consumerType,
      event.consumerId,
    );
    const consumer = next.consumers[consumerKey];
    if (!consumer || consumer.type === "decision") {
      throw new Error(`Unknown releasable consumer ${consumerKey}.`);
    }
    consumer.status = "released";
    const before = next.leases.length;
    next.leases = next.leases.filter(
      (lease) =>
        retentionConsumerKey(lease.consumerType, lease.consumerId) !==
        consumerKey,
    );
    releasedLeaseCount = before - next.leases.length;
  }

  next.transitions.push({
    sequence: next.transitions.length + 1,
    event: event.type,
    consumerKey,
    releasedLeaseCount,
  });
  return next;
}

export function auditNavBrainRetention(
  state: NavBrainRetentionState,
): NavBrainRetentionAudit {
  const activeNodeIds = new Set<string>();
  const validLeaseKeys: string[] = [];
  const orphanLeases: NavBrainRetentionAudit["orphanLeases"] = [];

  for (const lease of state.leases) {
    const leaseKey = retentionLeaseKey(lease);
    if (!state.nodes[lease.nodeId]) {
      orphanLeases.push({ leaseKey, reason: "unknown_node" });
      continue;
    }
    const consumer = state.consumers[
      retentionConsumerKey(lease.consumerType, lease.consumerId)
    ];
    if (!consumer) {
      orphanLeases.push({ leaseKey, reason: "unknown_consumer" });
      continue;
    }
    if (!isActiveConsumer(consumer)) {
      orphanLeases.push({ leaseKey, reason: "inactive_consumer" });
      continue;
    }
    validLeaseKeys.push(leaseKey);
    activeNodeIds.add(lease.nodeId);
  }

  return {
    activeNodeIds: Object.keys(state.nodes).filter((id) => activeNodeIds.has(id)),
    inactiveNodeIds: Object.keys(state.nodes).filter((id) => !activeNodeIds.has(id)),
    validLeaseKeys,
    orphanLeases,
  };
}

export function retentionConsumerKey(
  type: NavBrainRetentionConsumerType,
  id: string,
): string {
  if (!id.trim()) {
    throw new Error("Retention consumer id is required.");
  }
  return `${type}:${id}`;
}

export function retentionLeaseKey(lease: NavBrainRetentionLease): string {
  return [
    lease.nodeId,
    retentionConsumerKey(lease.consumerType, lease.consumerId),
  ].join("::");
}

function isActiveConsumer(consumer: NavBrainRetentionConsumer): boolean {
  return consumer.type === "decision"
    ? consumer.status !== "closed"
    : consumer.status === "active";
}

function cloneState(state: NavBrainRetentionState): NavBrainRetentionState {
  return {
    nodes: Object.fromEntries(
      Object.entries(state.nodes).map(([id, node]) => [id, { ...node }]),
    ),
    consumers: Object.fromEntries(
      Object.entries(state.consumers).map(([key, consumer]) => [
        key,
        { ...consumer },
      ]),
    ),
    leases: state.leases.map((lease) => ({ ...lease })),
    transitions: state.transitions.map((transition) => ({ ...transition })),
  };
}

function indexUnique<T>(
  values: T[],
  keyOf: (value: T) => string,
  label: string,
): Record<string, T> {
  const result: Record<string, T> = {};
  for (const value of values) {
    const key = keyOf(value);
    if (!key.trim()) {
      throw new Error(`${label} id is required.`);
    }
    if (result[key]) {
      throw new Error(`Duplicate ${label} ${key}.`);
    }
    result[key] = { ...value };
  }
  return result;
}
