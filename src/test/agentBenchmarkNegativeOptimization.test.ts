import * as assert from "assert";

import type {
  AgentRuntimeContextProjection,
  AgentStep,
} from "../core/agent/agentTypes";
import {
  createAgentPromptBudget,
  isCommitOnlyDecisionTurn,
  selectAgentWorkingMemory,
} from "../core/agent/agentWorkingMemory";
import {
  auditNavBrainRetention,
  createNavBrainRetentionState,
  reduceNavBrainRetention,
} from "./navBrainRetentionLeaseHarness";
import {
  NavBrainDecisionCheckpoint,
  assessNavBrainDecisionCheckpointValidity,
} from "./navBrainDecisionCheckpointHarness";

suite("Agent fixed-task benchmark negative optimization gates", () => {
  test("blocks projection and bounded commit when checkpoint support is stale", () => {
    const workingMemory = selectAgentWorkingMemory(
      [createReadStep()],
      createAgentPromptBudget(),
      undefined,
      createProjection({
        checkpoint: {
          freshness: "needs_revalidation",
        },
      }),
    );

    assert.strictEqual(workingMemory.projection, undefined);
    assert.strictEqual(workingMemory.telemetry.projectedChars, 0);
    assert.strictEqual(workingMemory.telemetry.checkpointConsumedSteps, 0);
    assert.strictEqual(workingMemory.recentSteps.length, 1);
    assert.strictEqual(
      isCommitOnlyDecisionTurn(createProjection({
        checkpoint: {
          freshness: "needs_revalidation",
        },
      })),
      false,
    );
  });

  test("blocks bounded commit when a material gap remains open", () => {
    const projection = createProjection({
      checkpoint: {
        materialGaps: ["material_gap:auth-service-behavior"],
      },
    });
    const workingMemory = selectAgentWorkingMemory(
      [createReadStep()],
      createAgentPromptBudget(),
      undefined,
      projection,
    );

    assert.strictEqual(isCommitOnlyDecisionTurn(projection), false);
    assert.strictEqual(workingMemory.projection, undefined);
    assert.strictEqual(workingMemory.telemetry.checkpointConsumedSteps, 0);
  });

  test("falls back to raw replay when checkpoint provenance is invalid", () => {
    const workingMemory = selectAgentWorkingMemory(
      [createReadStep()],
      createAgentPromptBudget(),
      undefined,
      createProjection({
        checkpoint: {
          provenance: [{
            path: "src/auth/authService.ts",
            sourceVersion: "",
            summary: "Invalid provenance must not be projected.",
          }],
        },
      }),
    );

    assert.strictEqual(workingMemory.projection, undefined);
    assert.strictEqual(workingMemory.telemetry.checkpointConsumedSteps, 0);
    assert.deepStrictEqual(
      workingMemory.recentSteps.map((step) => step.index),
      [0],
    );
  });

  test("does not release a shared retained observation while another decision still consumes it", () => {
    let retention = createNavBrainRetentionState({
      nodes: [{
        id: "observation-auth",
        kind: "observation",
        recoverable: true,
      }],
      consumers: [{
        type: "decision",
        id: "decision-one",
        status: "sufficient",
      }, {
        type: "decision",
        id: "decision-two",
        status: "sufficient",
      }],
    });
    retention = reduceNavBrainRetention(retention, {
      type: "lease_acquired",
      lease: {
        nodeId: "observation-auth",
        consumerType: "decision",
        consumerId: "decision-one",
        reason: "material_support",
      },
    });
    retention = reduceNavBrainRetention(retention, {
      type: "lease_acquired",
      lease: {
        nodeId: "observation-auth",
        consumerType: "decision",
        consumerId: "decision-two",
        reason: "material_support",
      },
    });

    retention = reduceNavBrainRetention(retention, {
      type: "decision_state_synced",
      decision: {
        id: "decision-one",
        status: "closed",
      },
    });
    const audit = auditNavBrainRetention(retention);

    assert.deepStrictEqual(audit.activeNodeIds, ["observation-auth"]);
    assert.deepStrictEqual(audit.inactiveNodeIds, []);
    assert.deepStrictEqual(audit.validLeaseKeys, [
      "observation-auth::decision:decision-two",
    ]);
    assert.strictEqual(
      retention.transitions.at(-1)?.releasedLeaseCount,
      1,
    );
  });

  test("does not preserve checkpoint currentness after source version changes", () => {
    const checkpoint = createNavBrainCheckpoint();
    const assessment = assessNavBrainDecisionCheckpointValidity({
      checkpoint,
      currentSources: [{
        referenceId: "auth-service-ref",
        path: "src/auth/authService.ts",
        sourceVersion: "sha-auth-v2",
      }],
    });

    assert.strictEqual(assessment.result, "needs_revalidation");
    assert.strictEqual(assessment.projectable, false);
    assert.deepStrictEqual(assessment.affectedSupportIds, ["support-auth"]);
    assert.deepStrictEqual(assessment.revalidation, {
      checkpointId: "checkpoint-auth",
      objective:
        "Revalidate closed decision: Determine auth service MFA behavior.",
      observationIds: ["observation-auth"],
      supportIds: ["support-auth"],
    });
  });
});

function createProjection(overrides: {
  checkpoint?: Partial<AgentRuntimeContextProjection["checkpoint"]>;
} = {}): AgentRuntimeContextProjection {
  return {
    enabled: true,
    checkpoint: {
      id: "checkpoint-auth",
      status: "sufficient",
      freshness: "fresh",
      summary: "Auth service requires MFA handling.",
      provenance: [{
        path: "src/auth/authService.ts",
        sourceVersion: "sha-auth-v1",
        summary: "Observed current auth service behavior.",
      }],
      consumedStepIndexes: [0],
      materialGaps: [],
      ...overrides.checkpoint,
    },
    decisionTurn: {
      phase: "commit",
      objective: "Commit the grounded auth decision.",
      epistemicState: {
        sufficiency: "sufficient",
        freshness: "fresh",
        openMaterialGaps: 0,
        criticalConflicts: 0,
        requiredContracts: "satisfied",
      },
      allowedActions: ["final"],
      stopCondition: "grounded_decision_emitted",
      outputContract: "concise_grounded_decision",
    },
  };
}

function createReadStep(): AgentStep {
  return {
    index: 0,
    decision: {
      type: "tool",
      name: "workspace.readFile",
      input: { path: "src/auth/authService.ts" },
    },
    observation: {
      content: "export function requiresMfa() { return true; }",
      metadata: {
        path: "src/auth/authService.ts",
        sha256: "sha-auth-v1",
      },
    },
    startedAt: "2026-09-24T00:00:00.000Z",
    completedAt: "2026-09-24T00:00:01.000Z",
  };
}

function createNavBrainCheckpoint(): NavBrainDecisionCheckpoint {
  return {
    schemaVersion: 1,
    checkpointId: "checkpoint-auth",
    decisionId: "decision-auth",
    objective: "Determine auth service MFA behavior.",
    closedAtTransition: {
      sequence: 7,
      event: "verification_recorded",
    },
    outcome: {
      id: "outcome-auth",
      text: "Auth service requires MFA handling.",
      supportIds: ["support-auth"],
    },
    requirements: [{
      id: "requirement-auth",
      description: "Implementation behavior must be observed.",
      status: "satisfied",
      supportIds: ["support-auth"],
    }],
    supports: [{
      id: "support-auth",
      claim: "Auth service requires MFA handling.",
      validityAtClosure: "valid",
      observationIds: ["observation-auth"],
      satisfiesRequirementIds: ["requirement-auth"],
      resolvesGapIds: [],
    }],
    observations: [{
      id: "observation-auth",
      referenceId: "auth-service-ref",
      path: "src/auth/authService.ts",
      startLine: 1,
      endLine: 20,
      sourceVersion: "sha-auth-v1",
      validityAtClosure: "valid",
      supportSummary: "Observed current auth service behavior.",
      roles: ["decision_support"],
    }],
    execution: {
      status: "not_required",
      observationIds: [],
    },
    verification: {
      required: true,
      status: "passed",
      observationIds: [],
    },
    remainingUncertainties: [],
  };
}
