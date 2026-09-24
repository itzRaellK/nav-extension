import * as assert from "assert";

import {
  resolveAgentTaskContinuationContextProjection,
} from "../core/agent/agentTaskController";
import {
  AgentRunResult,
  AgentRuntimeContextProjection,
} from "../core/agent/agentTypes";

suite("Agent task continuation projection policy", () => {
  test("keeps projection disabled unless the caller explicitly enables it", () => {
    let builderCalled = false;
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: false,
        buildContinuationContextProjection: () => {
          builderCalled = true;
          return createValidProjection();
        },
      },
    );

    assert.strictEqual(decision.status, "disabled");
    assert.strictEqual(decision.reason, "flag_disabled");
    assert.strictEqual(decision.decisionKind, "disabled");
    assert.strictEqual(builderCalled, false);
  });

  test("admits only current sufficient checkpoints with provenance and consumed steps", () => {
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: true,
        buildContinuationContextProjection: () => createValidProjection(),
      },
    );

    assert.strictEqual(decision.status, "admitted");
    assert.strictEqual(decision.reason, "admitted");
    assert.strictEqual(decision.decisionKind, "admitted");
    assert.strictEqual(decision.projectedReferenceCount, 1);
    assert.strictEqual(decision.consumedStepCount, 1);
    assert.deepStrictEqual(decision.projectedPaths, ["src/fixture.ts"]);
    assert.ok(decision.contextProjection);
  });

  test("falls back to raw replay when the builder has no admissible projection", () => {
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: true,
        buildContinuationContextProjection: () => undefined,
      },
    );

    assert.strictEqual(decision.status, "denied");
    assert.strictEqual(decision.reason, "empty_projection");
    assert.strictEqual(decision.decisionKind, "denied_epistemic");
    assert.strictEqual(decision.contextProjection, undefined);
  });

  test("falls back to raw replay when the builder throws", () => {
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: true,
        buildContinuationContextProjection: () => {
          throw new Error("projection failed");
        },
      },
    );

    assert.strictEqual(decision.status, "error");
    assert.strictEqual(decision.reason, "builder_error");
    assert.strictEqual(decision.decisionKind, "error");
    assert.match(decision.errorMessage ?? "", /projection failed/);
    assert.strictEqual(decision.contextProjection, undefined);
  });

  test("rejects checkpoints that reference non-existent consumed steps", () => {
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: true,
        buildContinuationContextProjection: () => ({
          ...createValidProjection(),
          checkpoint: {
            ...createValidProjection().checkpoint!,
            consumedStepIndexes: [999],
          },
        }),
      },
    );

    assert.strictEqual(decision.status, "denied");
    assert.strictEqual(decision.reason, "invalid_consumed_steps");
    assert.strictEqual(decision.decisionKind, "denied_epistemic");
    assert.strictEqual(decision.contextProjection, undefined);
  });

  test("denies otherwise valid projection when the provider economic policy rejects it", () => {
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: true,
        buildContinuationContextProjection: () => createValidProjection(),
        economicPolicy: {
          provider: "zai",
          model: "glm-5.3-flash",
          policyId: "continuation-projection-economics-v1",
          admit: false,
          reason:
            "Repeated GLM profile matrix reduced input but did not clear output/reasoning/latency stability.",
        },
      },
    );

    assert.strictEqual(decision.status, "denied");
    assert.strictEqual(decision.reason, "economic_policy_denied");
    assert.strictEqual(decision.decisionKind, "denied_economic");
    assert.strictEqual(decision.contextProjection, undefined);
    assert.deepStrictEqual(decision.economics, {
      provider: "zai",
      model: "glm-5.3-flash",
      policyId: "continuation-projection-economics-v1",
      action: "deny",
      reason:
        "Repeated GLM profile matrix reduced input but did not clear output/reasoning/latency stability.",
    });
    assert.deepStrictEqual(decision.projectedPaths, ["src/fixture.ts"]);
  });

  test("does not evaluate economics before epistemic admission passes", () => {
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: true,
        buildContinuationContextProjection: () => ({
          ...createValidProjection(),
          checkpoint: {
            ...createValidProjection().checkpoint!,
            freshness: "needs_revalidation",
          },
        }),
        economicPolicy: {
          provider: "deepseek",
          model: "deepseek-v4-flash",
          policyId: "continuation-projection-economics-v1",
          admit: true,
          reason: "DeepSeek repeated profile matrix was stable.",
        },
      },
    );

    assert.strictEqual(decision.status, "denied");
    assert.strictEqual(decision.reason, "checkpoint_not_fresh");
    assert.strictEqual(decision.decisionKind, "denied_epistemic");
    assert.strictEqual(decision.contextProjection, undefined);
    assert.strictEqual(decision.economics, undefined);
  });

  test("admits with provider effort preference as telemetry without changing epistemic authority", () => {
    const decision = resolveAgentTaskContinuationContextProjection(
      createRecoverableResult(),
      {
        enabled: true,
        buildContinuationContextProjection: () => createValidProjection(),
        economicPolicy: {
          provider: "deepseek",
          model: "deepseek-v4-flash",
          policyId: "continuation-projection-economics-v1",
          admit: true,
          reason:
            "Repeated DeepSeek profile matrix showed stable input and latency savings.",
          providerEffortPreference: "fast",
        },
      },
    );

    assert.strictEqual(decision.status, "admitted");
    assert.strictEqual(decision.reason, "admitted");
    assert.strictEqual(
      decision.decisionKind,
      "admitted_with_provider_preference",
    );
    assert.ok(decision.contextProjection);
    assert.deepStrictEqual(decision.economics, {
      provider: "deepseek",
      model: "deepseek-v4-flash",
      policyId: "continuation-projection-economics-v1",
      action: "admit_with_provider_preference",
      reason:
        "Repeated DeepSeek profile matrix showed stable input and latency savings.",
      providerEffortPreference: "fast",
    });
  });
});

function createRecoverableResult(): {
  attempt: number;
  maxAttempts: number;
  result: AgentRunResult;
} {
  return {
    attempt: 1,
    maxAttempts: 3,
    result: {
      runId: "continuation-policy",
      status: "max_steps",
      content: "Stopped at max steps.",
      steps: [{
        index: 0,
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/fixture.ts" },
        },
        observation: {
          content: "literal evidence",
          metadata: {
            path: "src/fixture.ts",
            sha256: "sha-fixture",
          },
        },
        startedAt: "2026-09-24T00:00:00.000Z",
        completedAt: "2026-09-24T00:00:01.000Z",
      }],
      workingSet: {
        files: [{
          path: "src/fixture.ts",
          operation: "read",
          sha256: "sha-fixture",
        }],
        navBrainQueries: [],
        git: {
          statusRead: false,
          diffRead: false,
        },
        diagnostics: {
          read: false,
          count: 0,
        },
        commands: [],
      },
      undoPlan: [],
    },
  };
}

function createValidProjection(): AgentRuntimeContextProjection {
  return {
    enabled: true,
    checkpoint: {
      id: "continuation-checkpoint",
      status: "sufficient",
      freshness: "fresh",
      summary: "Versioned evidence is sufficient for continuation.",
      provenance: [{
        path: "src/fixture.ts",
        sourceVersion: "sha-fixture",
        summary: "Fixture evidence.",
      }],
      consumedStepIndexes: [0],
    },
  };
}
