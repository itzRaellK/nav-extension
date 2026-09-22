import {
  NavBrainRetentionLease,
  NavBrainRetentionNode,
  NavBrainRetentionReason,
  NavBrainRetentionState,
  auditNavBrainRetention,
  retentionConsumerKey,
  retentionLeaseKey,
} from "./navBrainRetentionLeaseHarness";

export interface NavBrainWorkingSetNode {
  node: NavBrainRetentionNode;
  leases: NavBrainRetentionLease[];
  leaseKeys: string[];
  consumerKeys: string[];
  reasons: NavBrainRetentionReason[];
}

export interface NavBrainWorkingSet {
  storedNodeIds: string[];
  workingNodeIds: string[];
  nodes: Record<string, NavBrainWorkingSetNode>;
  orphanLeaseKeys: string[];
}

export interface NavBrainAttentionLayers {
  storedNodeIds: string[];
  workingNodeIds: string[];
  projectedNodeIds: string[];
  counts: {
    stored: number;
    working: number;
    projected: number;
  };
}

export function buildNavBrainWorkingSet(
  retention: NavBrainRetentionState,
): NavBrainWorkingSet {
  const audit = auditNavBrainRetention(retention);
  const validLeaseKeys = new Set(audit.validLeaseKeys);
  const leasesByNode = new Map<string, NavBrainRetentionLease[]>();
  for (const lease of retention.leases) {
    if (!validLeaseKeys.has(retentionLeaseKey(lease))) {
      continue;
    }
    leasesByNode.set(lease.nodeId, [
      ...(leasesByNode.get(lease.nodeId) ?? []),
      lease,
    ]);
  }

  const nodes = Object.fromEntries(
    audit.activeNodeIds.map((nodeId) => {
      const leases = leasesByNode.get(nodeId) ?? [];
      return [nodeId, {
        node: { ...retention.nodes[nodeId] },
        leases: leases.map((lease) => ({ ...lease })),
        leaseKeys: leases.map(retentionLeaseKey),
        consumerKeys: unique(leases.map((lease) =>
          retentionConsumerKey(lease.consumerType, lease.consumerId)
        )),
        reasons: unique(leases.map((lease) => lease.reason)),
      }];
    }),
  );

  return {
    storedNodeIds: Object.keys(retention.nodes),
    workingNodeIds: audit.activeNodeIds,
    nodes,
    orphanLeaseKeys: audit.orphanLeases.map((orphan) => orphan.leaseKey),
  };
}

export function describeNavBrainAttentionLayers(
  workingSet: NavBrainWorkingSet,
  projectedNodeIds: string[],
): NavBrainAttentionLayers {
  const uniqueProjectedNodeIds = unique(projectedNodeIds);
  if (uniqueProjectedNodeIds.length !== projectedNodeIds.length) {
    throw new Error("Projected node ids must be unique.");
  }
  const working = new Set(workingSet.workingNodeIds);
  for (const nodeId of uniqueProjectedNodeIds) {
    if (!working.has(nodeId)) {
      throw new Error(`Projected node ${nodeId} is not in the WorkingSet.`);
    }
  }
  return {
    storedNodeIds: [...workingSet.storedNodeIds],
    workingNodeIds: [...workingSet.workingNodeIds],
    projectedNodeIds: uniqueProjectedNodeIds,
    counts: {
      stored: workingSet.storedNodeIds.length,
      working: workingSet.workingNodeIds.length,
      projected: uniqueProjectedNodeIds.length,
    },
  };
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
