import * as assert from "assert";

import {
  addAgentRuntimeDecisionObservation,
  admitAgentRuntimeDecisionSupport,
  closeAgentRuntimeDecision,
  commitAgentRuntimeDecision,
  createAgentRuntimeDecisionCheckpoint,
  createAgentRuntimeDecisionObservationFromStep,
  createAgentRuntimeDecisionState,
  deriveAgentRuntimeRetentionLeases,
  projectAgentRuntimeDecisionCheckpoint,
} from "../core/agent/agentDecisionLifecycle";
import type { AgentStep } from "../core/agent/agentTypes";

suite("Agent runtime decision lifecycle", () => {
  test("turns a real tool step into an observation but not support", () => {
    const decision = createAgentRuntimeDecisionState({
      id: "decision-auth",
      objective: "Determine AuthResult contract.",
      requirements: [{
        id: "auth-contract",
        description: "AuthResult contract must be observed.",
      }],
    });

    const observation = createAgentRuntimeDecisionObservationFromStep(
      createReadStep(),
      { acquiredForDecisionId: decision.id },
    );

    assert.ok(observation);
    assert.strictEqual(observation.path, "src/auth/authTypes.ts");
    assert.strictEqual(observation.sourceVersion, "sha-auth");

    const withObservation = addAgentRuntimeDecisionObservation(
      decision,
      observation,
    );

    assert.strictEqual(withObservation.observations.length, 1);
    assert.strictEqual(withObservation.supports.length, 0);
    assert.strictEqual(withObservation.sufficiency.status, "insufficient");
    assert.deepStrictEqual(withObservation.sufficiency.blockers, [
      "no_current_support",
      "required_support:auth-contract",
    ]);
  });

  test("admits support only after linking current observation and requirement", () => {
    const decision = addAgentRuntimeDecisionObservation(
      createAgentRuntimeDecisionState({
        id: "decision-auth",
        objective: "Determine AuthResult contract.",
        requirements: [{
          id: "auth-contract",
          description: "AuthResult contract must be observed.",
        }],
        materialGaps: [{
          id: "auth-gap",
          description: "Need the actual AuthResult type.",
          evidenceNeeded: "contract",
        }],
      }),
      createAgentRuntimeDecisionObservationFromStep(createReadStep(), {
        id: "observation-auth",
      })!,
    );

    const supported = admitAgentRuntimeDecisionSupport(decision, {
      id: "support-auth",
      claim: "AuthResult includes a requiresMfa contract.",
      observationIds: ["observation-auth"],
      requirementIds: ["auth-contract"],
      gapIds: ["auth-gap"],
    });

    assert.strictEqual(supported.status, "sufficient");
    assert.strictEqual(supported.sufficiency.status, "sufficient");
    assert.deepStrictEqual(supported.sufficiency.blockers, []);
    assert.strictEqual(
      supported.requirements.find((entry) => entry.id === "auth-contract")
        ?.status,
      "satisfied",
    );
    assert.strictEqual(
      supported.materialGaps.find((entry) => entry.id === "auth-gap")?.status,
      "satisfied",
    );
  });

  test("emits a checkpoint only after authoritative closure", () => {
    const sufficient = createSufficientDecision();

    assert.throws(
      () => createAgentRuntimeDecisionCheckpoint(sufficient),
      /requires a closed decision/,
    );

    const committed = commitAgentRuntimeDecision(sufficient, {
      outcome: "AuthResult requires MFA handling.",
      supportIds: ["support-auth"],
    });

    assert.throws(
      () => createAgentRuntimeDecisionCheckpoint(committed),
      /requires a closed decision/,
    );

    const closed = closeAgentRuntimeDecision(committed);
    const checkpoint = createAgentRuntimeDecisionCheckpoint(closed);

    assert.strictEqual(checkpoint.decisionId, "decision-auth");
    assert.strictEqual(checkpoint.validity, "fresh");
    assert.strictEqual(checkpoint.provenance.length, 1);
    assert.deepStrictEqual(checkpoint.provenance[0], {
      path: "src/auth/authTypes.ts",
      sourceVersion: "sha-auth",
      summary:
        "workspace.readFile observed current versioned evidence for src/auth/authTypes.ts; literal content is recoverable from provenance.",
    });
  });

  test("projects lifecycle checkpoint into the existing runtime projection shape", () => {
    const checkpoint = createAgentRuntimeDecisionCheckpoint(
      closeAgentRuntimeDecision(
        commitAgentRuntimeDecision(createSufficientDecision(), {
          outcome: "AuthResult requires MFA handling.",
          supportIds: ["support-auth"],
        }),
      ),
    );

    const projection = projectAgentRuntimeDecisionCheckpoint(checkpoint, {
      consumedStepIndexes: [0, 0, -1],
      maxProjectionChars: 1_200,
    });

    assert.strictEqual(projection.enabled, true);
    assert.strictEqual(projection.maxProjectionChars, 1_200);
    assert.strictEqual(projection.checkpoint?.status, "sufficient");
    assert.strictEqual(projection.checkpoint?.freshness, "fresh");
    assert.deepStrictEqual(projection.checkpoint?.consumedStepIndexes, [0]);
    assert.deepStrictEqual(projection.checkpoint?.provenance, [
      {
        path: "src/auth/authTypes.ts",
        sourceVersion: "sha-auth",
        summary:
          "workspace.readFile observed current versioned evidence for src/auth/authTypes.ts; literal content is recoverable from provenance.",
      },
    ]);
  });

  test("keeps retention leases while the decision is active and releases at closure", () => {
    const sufficient = createSufficientDecision();

    const activeLeases = deriveAgentRuntimeRetentionLeases(sufficient);
    assert.deepStrictEqual(
      activeLeases.map((lease) => `${lease.nodeType}:${lease.nodeId}`).sort(),
      ["observation:observation-auth", "support:support-auth"],
    );

    const closed = closeAgentRuntimeDecision(
      commitAgentRuntimeDecision(sufficient, {
        outcome: "AuthResult requires MFA handling.",
        supportIds: ["support-auth"],
      }),
    );

    assert.deepStrictEqual(deriveAgentRuntimeRetentionLeases(closed), []);
  });
});

function createSufficientDecision() {
  const decision = createAgentRuntimeDecisionState({
    id: "decision-auth",
    objective: "Determine AuthResult contract.",
    requirements: [{
      id: "auth-contract",
      description: "AuthResult contract must be observed.",
    }],
  });
  const observation = createAgentRuntimeDecisionObservationFromStep(
    createReadStep(),
    { id: "observation-auth" },
  )!;
  const withObservation = addAgentRuntimeDecisionObservation(
    decision,
    observation,
  );
  return admitAgentRuntimeDecisionSupport(withObservation, {
    id: "support-auth",
    claim: "AuthResult includes a requiresMfa contract.",
    observationIds: ["observation-auth"],
    requirementIds: ["auth-contract"],
  });
}

function createReadStep(): AgentStep {
  return {
    index: 0,
    decision: {
      type: "tool",
      name: "workspace.readFile",
      input: { path: "src/auth/authTypes.ts" },
    },
    observation: {
      content: "export interface AuthResult { requiresMfa: boolean }",
      metadata: {
        path: "src/auth/authTypes.ts",
        sha256: "sha-auth",
      },
    },
    startedAt: "2026-09-24T00:00:00.000Z",
    completedAt: "2026-09-24T00:00:01.000Z",
  };
}
