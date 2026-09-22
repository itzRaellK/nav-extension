import * as assert from "assert";
import {
  NavBrainRetentionLease,
  NavBrainRetentionState,
  createNavBrainRetentionState,
  reduceNavBrainRetention,
} from "./navBrainRetentionLeaseHarness";
import {
  buildNavBrainWorkingSet,
  describeNavBrainAttentionLayers,
} from "./navBrainWorkingSetHarness";

suite("NavBrain decision-oriented WorkingSet", () => {
  test("reports stored, working and projected nodes separately", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("O1", "decision", "D1"));
    retention = acquire(retention, lease("O2", "verification", "V1"));

    const workingSet = buildNavBrainWorkingSet(retention);
    const layers = describeNavBrainAttentionLayers(workingSet, ["O2"]);

    assert.deepStrictEqual(layers.storedNodeIds, ["O1", "O2", "C1"]);
    assert.deepStrictEqual(layers.workingNodeIds, ["O1", "O2"]);
    assert.deepStrictEqual(layers.projectedNodeIds, ["O2"]);
    assert.deepStrictEqual(layers.counts, {
      stored: 3,
      working: 2,
      projected: 1,
    });
  });

  test("deduplicates a shared node while preserving every valid consumer", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("O1", "decision", "D1"));
    retention = acquire(retention, {
      ...lease("O1", "decision", "D2"),
      reason: "dependency_contract",
    });

    const workingSet = buildNavBrainWorkingSet(retention);

    assert.deepStrictEqual(workingSet.workingNodeIds, ["O1"]);
    assert.deepStrictEqual(workingSet.nodes.O1.consumerKeys, [
      "decision:D1",
      "decision:D2",
    ]);
    assert.deepStrictEqual(workingSet.nodes.O1.reasons, [
      "material_support",
      "dependency_contract",
    ]);
  });

  test("excludes orphan-only nodes from the WorkingSet", () => {
    const retention = baseRetention();
    const corrupted: NavBrainRetentionState = {
      ...retention,
      leases: [lease("O1", "decision", "missing")],
    };

    const workingSet = buildNavBrainWorkingSet(corrupted);

    assert.deepStrictEqual(workingSet.workingNodeIds, []);
    assert.strictEqual(workingSet.orphanLeaseKeys.length, 1);
  });

  test("updates working attention after closure without deleting storage", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("O1", "decision", "D1"));
    retention = reduceNavBrainRetention(retention, {
      type: "decision_state_synced",
      decision: { id: "D1", status: "closed" },
    });

    const workingSet = buildNavBrainWorkingSet(retention);

    assert.deepStrictEqual(workingSet.storedNodeIds, ["O1", "O2", "C1"]);
    assert.deepStrictEqual(workingSet.workingNodeIds, []);
    assert.strictEqual(retention.nodes.O1.recoverable, true);
  });

  test("rejects projection of inactive or duplicate nodes", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("O1", "decision", "D1"));
    const workingSet = buildNavBrainWorkingSet(retention);

    assert.throws(
      () => describeNavBrainAttentionLayers(workingSet, ["O2"]),
      /not in the WorkingSet/,
    );
    assert.throws(
      () => describeNavBrainAttentionLayers(workingSet, ["O1", "O1"]),
      /must be unique/,
    );
  });
});

function baseRetention(): NavBrainRetentionState {
  return createNavBrainRetentionState({
    nodes: [
      { id: "O1", kind: "observation", recoverable: true },
      { id: "O2", kind: "observation", recoverable: true },
      { id: "C1", kind: "claim", recoverable: true },
    ],
    consumers: [
      { type: "decision", id: "D1", status: "assessing" },
      { type: "decision", id: "D2", status: "assessing" },
      { type: "verification", id: "V1", status: "active" },
    ],
  });
}

function lease(
  nodeId: string,
  consumerType: NavBrainRetentionLease["consumerType"],
  consumerId: string,
): NavBrainRetentionLease {
  return {
    nodeId,
    consumerType,
    consumerId,
    reason: "material_support",
  };
}

function acquire(
  state: NavBrainRetentionState,
  candidate: NavBrainRetentionLease,
): NavBrainRetentionState {
  return reduceNavBrainRetention(state, {
    type: "lease_acquired",
    lease: candidate,
  });
}
