import * as assert from "assert";
import {
  NavBrainRetentionLease,
  NavBrainRetentionState,
  auditNavBrainRetention,
  createNavBrainRetentionState,
  reduceNavBrainRetention,
} from "./navBrainRetentionLeaseHarness";

suite("NavBrain retention leases", () => {
  test("keeps a shared node active when only one decision closes", () => {
    let state = baseState();
    state = acquire(state, lease("decision", "D1"));
    state = acquire(state, lease("decision", "D2"));

    state = reduceNavBrainRetention(state, {
      type: "decision_state_synced",
      decision: { id: "D1", status: "closed" },
    });

    const audit = auditNavBrainRetention(state);
    assert.deepStrictEqual(audit.activeNodeIds, ["O1"]);
    assert.strictEqual(state.leases.length, 1);
    assert.strictEqual(state.leases[0].consumerId, "D2");
    assert.strictEqual(state.transitions.at(-1)?.releasedLeaseCount, 1);
  });

  test("removes a node from attention after its last consumer closes", () => {
    let state = baseState();
    state = acquire(state, lease("decision", "D1"));
    state = reduceNavBrainRetention(state, {
      type: "decision_state_synced",
      decision: { id: "D1", status: "closed" },
    });

    const audit = auditNavBrainRetention(state);
    assert.deepStrictEqual(audit.activeNodeIds, []);
    assert.deepStrictEqual(audit.inactiveNodeIds, ["O1"]);
    assert.strictEqual(state.nodes.O1.recoverable, true);
  });

  test("retains decision leases through commitment and verification", () => {
    let state = baseState();
    state = acquire(state, lease("decision", "D1"));

    for (const status of ["committed", "awaiting_verification"] as const) {
      state = reduceNavBrainRetention(state, {
        type: "decision_state_synced",
        decision: { id: "D1", status },
      });
      assert.deepStrictEqual(auditNavBrainRetention(state).activeNodeIds, ["O1"]);
      assert.strictEqual(state.leases.length, 1);
    }

    state = reduceNavBrainRetention(state, {
      type: "decision_state_synced",
      decision: { id: "D1", status: "closed" },
    });
    assert.deepStrictEqual(auditNavBrainRetention(state).activeNodeIds, []);
  });

  test("does not release a verification consumer when its decision closes", () => {
    let state = baseState();
    state = acquire(state, lease("decision", "D1"));
    state = acquire(state, {
      ...lease("verification", "V1"),
      reason: "pending_verification",
    });

    state = reduceNavBrainRetention(state, {
      type: "decision_state_synced",
      decision: { id: "D1", status: "closed" },
    });
    assert.deepStrictEqual(auditNavBrainRetention(state).activeNodeIds, ["O1"]);

    state = reduceNavBrainRetention(state, {
      type: "consumer_released",
      consumerType: "verification",
      consumerId: "V1",
    });
    assert.deepStrictEqual(auditNavBrainRetention(state).activeNodeIds, []);
  });

  test("detects orphan leases and excludes them from active attention", () => {
    const state = baseState();
    const corrupted: NavBrainRetentionState = {
      ...state,
      leases: [
        lease("decision", "missing"),
        { ...lease("decision", "D1"), nodeId: "missing-node" },
      ],
    };

    const audit = auditNavBrainRetention(corrupted);
    assert.deepStrictEqual(audit.activeNodeIds, []);
    assert.deepStrictEqual(
      audit.orphanLeases.map((orphan) => orphan.reason),
      ["unknown_consumer", "unknown_node"],
    );
  });

  test("rejects leases for inactive consumers and terminal decision reopening", () => {
    let state = baseState();
    state = reduceNavBrainRetention(state, {
      type: "decision_state_synced",
      decision: { id: "D1", status: "closed" },
    });

    assert.throws(
      () => acquire(state, lease("decision", "D1")),
      /inactive consumer decision:D1/,
    );
    assert.throws(
      () => reduceNavBrainRetention(state, {
        type: "decision_state_synced",
        decision: { id: "D1", status: "assessing" },
      }),
      /terminal/,
    );
  });
});

function baseState(): NavBrainRetentionState {
  return createNavBrainRetentionState({
    nodes: [{ id: "O1", kind: "observation", recoverable: true }],
    consumers: [
      { type: "decision", id: "D1", status: "assessing" },
      { type: "decision", id: "D2", status: "assessing" },
      { type: "verification", id: "V1", status: "active" },
    ],
  });
}

function lease(
  consumerType: NavBrainRetentionLease["consumerType"],
  consumerId: string,
): NavBrainRetentionLease {
  return {
    nodeId: "O1",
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
