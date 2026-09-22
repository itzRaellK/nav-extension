import * as assert from "assert";
import {
  NavBrainDecisionAggregate,
  NavBrainDecisionObservation,
  NavBrainDecisionReference,
  createNavBrainDecisionAggregate,
  reduceNavBrainDecision,
} from "./navBrainDecisionStateHarness";
import {
  assessNavBrainDecisionCheckpointValidity,
  createNavBrainDecisionCheckpoint,
  reduceNavBrainDecisionWithCheckpoint,
} from "./navBrainDecisionCheckpointHarness";

suite("NavBrain lifecycle-driven DecisionCheckpoint", () => {
  test("rejects emission before authoritative lifecycle closure", () => {
    let aggregate = createCheckpointDecision();
    aggregate = reduceNavBrainDecision(aggregate, { type: "context_loaded" });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "outcome_proposed",
      outcome: outcome(aggregate),
    });

    assert.strictEqual(aggregate.decision.status, "committed");
    assert.throws(
      () => createNavBrainDecisionCheckpoint(aggregate),
      /requires a closed decision/,
    );
  });

  test("emits exactly when the authoritative reducer transitions to closed", () => {
    let aggregate = createCheckpointDecision();
    const loaded = reduceNavBrainDecisionWithCheckpoint(aggregate, {
      type: "context_loaded",
    });
    assert.strictEqual(loaded.checkpoint, undefined);
    aggregate = reduceNavBrainDecision(loaded.aggregate, {
      type: "sufficiency_requested",
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "outcome_proposed",
      outcome: outcome(aggregate),
    });

    const closed = reduceNavBrainDecisionWithCheckpoint(aggregate, {
      type: "post_commit_advanced",
    });
    assert.strictEqual(closed.aggregate.decision.status, "closed");
    assert.strictEqual(
      closed.checkpoint?.checkpointId,
      `decision-checkpoint:D-checkpoint:${closed.aggregate.transitions.length}`,
    );
  });

  test("emits only outcome support with exact versioned provenance", () => {
    const aggregate = closeCheckpointDecision(createCheckpointDecision());
    const checkpoint = createNavBrainDecisionCheckpoint(aggregate);

    assert.strictEqual(checkpoint.schemaVersion, 1);
    assert.strictEqual(checkpoint.decisionId, "D-checkpoint");
    assert.strictEqual(checkpoint.closedAtTransition.event, "post_commit_advanced");
    assert.deepStrictEqual(checkpoint.outcome.supportIds, ["S-contract"]);
    assert.deepStrictEqual(
      checkpoint.supports.map((support) => support.id),
      ["S-contract"],
    );
    assert.deepStrictEqual(
      checkpoint.observations.map((observation) => ({
        id: observation.id,
        path: observation.path,
        range: [observation.startLine, observation.endLine],
        sourceVersion: observation.sourceVersion,
        roles: observation.roles,
      })),
      [{
        id: "O-contract",
        path: "src/auth/authTypes.ts",
        range: [1, 32],
        sourceVersion: "sha-auth-types",
        roles: ["decision_support"],
      }],
    );
    assert.ok(checkpoint.observations[0].supportSummary.includes("AuthResult"));
    assert.ok(!JSON.stringify(checkpoint).includes("RAW-LITERAL-SOURCE"));
    assert.ok(!JSON.stringify(checkpoint).includes("PRIVATE-REASONING"));
  });

  test("records execution and verification consequences before closure", () => {
    const aggregate = closeCheckpointDecision(
      createCheckpointDecision({
        executionRequired: true,
        verificationRequired: true,
        consequenceObservations: true,
      }),
      { executionRequired: true, verificationRequired: true },
    );
    const checkpoint = createNavBrainDecisionCheckpoint(aggregate);

    assert.strictEqual(
      checkpoint.closedAtTransition.event,
      "verification_recorded",
    );
    assert.deepStrictEqual(checkpoint.execution, {
      status: "succeeded",
      observationIds: ["O-execution"],
    });
    assert.deepStrictEqual(checkpoint.verification, {
      required: true,
      status: "passed",
      observationIds: ["O-verification"],
    });
    assert.deepStrictEqual(
      checkpoint.observations.map((observation) => observation.roles),
      [["decision_support"], ["execution"], ["verification"]],
    );
  });

  test("bounds derived per-source summaries without retaining literal source", () => {
    const aggregate = createCheckpointDecision();
    aggregate.supports["S-contract"].claim = `AuthResult ${"x".repeat(400)}`;
    const checkpoint = createNavBrainDecisionCheckpoint(
      closeCheckpointDecision(aggregate),
    );

    assert.strictEqual(checkpoint.observations[0].supportSummary.length, 240);
    assert.ok(checkpoint.observations[0].supportSummary.endsWith("…"));
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(
        checkpoint.observations[0],
        "literalSource",
      ),
      false,
    );
  });

  test("preserves optional gaps as remaining uncertainty", () => {
    let aggregate = createCheckpointDecision();
    aggregate = reduceNavBrainDecision(aggregate, { type: "context_loaded" });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_signal_detected",
      signal: {
        id: "signal-optional",
        kind: "model",
        value: "legacy behavior",
        source: "decision-assessment",
      },
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_promoted",
      signalId: "signal-optional",
      gapId: "G-optional",
      description: "Legacy behavior may differ but cannot change this contract.",
      evidenceNeed: {
        kind: "behavior",
        subject: "legacy behavior",
        description: "Optional historical confirmation.",
      },
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_classified",
      gapId: "G-optional",
      materiality: "optional",
      reason: "The current type contract is already authoritative.",
    });
    aggregate = finishClosure(aggregate);

    const checkpoint = createNavBrainDecisionCheckpoint(aggregate);
    assert.deepStrictEqual(checkpoint.remainingUncertainties, [{
      id: "G-optional",
      kind: "gap",
      description: "Legacy behavior may differ but cannot change this contract.",
      status: "open",
      materiality: "optional",
    }]);
  });

  test("deep-freezes the historical checkpoint", () => {
    const checkpoint = createNavBrainDecisionCheckpoint(
      closeCheckpointDecision(createCheckpointDecision()),
    );

    assert.strictEqual(Object.isFrozen(checkpoint), true);
    assert.strictEqual(Object.isFrozen(checkpoint.outcome), true);
    assert.strictEqual(Object.isFrozen(checkpoint.supports), true);
    assert.strictEqual(Object.isFrozen(checkpoint.supports[0]), true);
    assert.throws(
      () => {
        (checkpoint.outcome.supportIds as string[]).push("S-injected");
      },
      /object is not extensible|read only|Cannot add property/,
    );
  });

  test("keeps a matching checkpoint current and projectable", () => {
    const checkpoint = createNavBrainDecisionCheckpoint(
      closeCheckpointDecision(createCheckpointDecision()),
    );
    const assessment = assessNavBrainDecisionCheckpointValidity({
      checkpoint,
      currentSources: [{
        referenceId: "R-contract",
        path: "src/auth/authTypes.ts",
        sourceVersion: "sha-auth-types",
      }],
    });

    assert.strictEqual(assessment.result, "current");
    assert.strictEqual(assessment.projectable, true);
    assert.deepStrictEqual(assessment.affectedSupportIds, []);
    assert.strictEqual(assessment.revalidation, undefined);
  });

  test("requires revalidation without rewriting historical content", () => {
    const checkpoint = createNavBrainDecisionCheckpoint(
      closeCheckpointDecision(createCheckpointDecision()),
    );
    const historical = JSON.stringify(checkpoint);
    const changed = assessNavBrainDecisionCheckpointValidity({
      checkpoint,
      currentSources: [{
        referenceId: "R-contract",
        path: "src/auth/authTypes.ts",
        sourceVersion: "sha-auth-types-v2",
      }],
    });

    assert.strictEqual(changed.result, "needs_revalidation");
    assert.strictEqual(changed.projectable, false);
    assert.deepStrictEqual(changed.affectedSupportIds, ["S-contract"]);
    assert.deepStrictEqual(changed.revalidation, {
      checkpointId: checkpoint.checkpointId,
      objective: "Revalidate closed decision: Confirm the AuthResult contract.",
      observationIds: ["O-contract"],
      supportIds: ["S-contract"],
    });
    assert.strictEqual(JSON.stringify(checkpoint), historical);

    const missing = assessNavBrainDecisionCheckpointValidity({
      checkpoint,
      currentSources: [],
    });
    assert.strictEqual(missing.sourceAssessments[0].status, "missing");
    assert.strictEqual(JSON.stringify(checkpoint), historical);
  });
});

function createCheckpointDecision(options?: {
  executionRequired?: boolean;
  verificationRequired?: boolean;
  consequenceObservations?: boolean;
}): NavBrainDecisionAggregate {
  const references: NavBrainDecisionReference[] = [{
    id: "R-contract",
    path: "src/auth/authTypes.ts",
    startLine: 1,
    endLine: 32,
    sourceVersion: "sha-auth-types",
    validity: "valid",
  }];
  const observations: NavBrainDecisionObservation[] = [{
    id: "O-contract",
    referenceId: "R-contract",
    path: "src/auth/authTypes.ts",
    sourceVersion: "sha-auth-types",
    validity: "valid",
  }];
  if (options?.consequenceObservations) {
    references.push({
      id: "R-execution",
      path: "src/auth/authService.ts",
      startLine: 10,
      endLine: 28,
      sourceVersion: "sha-auth-service",
      validity: "valid",
    }, {
      id: "R-verification",
      path: "src/auth/authService.test.ts",
      startLine: 5,
      endLine: 30,
      sourceVersion: "sha-auth-test",
      validity: "valid",
    });
    observations.push({
      id: "O-execution",
      referenceId: "R-execution",
      path: "src/auth/authService.ts",
      sourceVersion: "sha-auth-service",
      validity: "valid",
    }, {
      id: "O-verification",
      referenceId: "R-verification",
      path: "src/auth/authService.test.ts",
      sourceVersion: "sha-auth-test",
      validity: "valid",
    });
  }
  return createNavBrainDecisionAggregate({
    id: "D-checkpoint",
    objective: "Confirm the AuthResult contract.",
    requirements: [{
      id: "Q-contract",
      decisionId: "D-checkpoint",
      description: "Current AuthResult contract is source-backed.",
      required: true,
      status: "satisfied",
      supportIds: ["S-contract"],
    }],
    references,
    observations,
    supports: [{
      id: "S-contract",
      decisionId: "D-checkpoint",
      claim: "AuthResult is the current source-backed authentication contract.",
      observationIds: ["O-contract"],
      satisfiesRequirementIds: ["Q-contract"],
      resolvesGapIds: [],
      supersedesSupportIds: [],
      validity: "valid",
    }, {
      id: "S-unused",
      decisionId: "D-checkpoint",
      claim: "An unrelated valid observation is not part of the outcome.",
      observationIds: ["O-contract"],
      satisfiesRequirementIds: [],
      resolvesGapIds: [],
      supersedesSupportIds: [],
      validity: "valid",
    }],
    executionRequired: options?.executionRequired,
    verificationRequired: options?.verificationRequired,
  });
}

function closeCheckpointDecision(
  aggregate: NavBrainDecisionAggregate,
  options?: { executionRequired?: boolean; verificationRequired?: boolean },
): NavBrainDecisionAggregate {
  let next = reduceNavBrainDecision(aggregate, { type: "context_loaded" });
  next = reduceNavBrainDecision(next, { type: "sufficiency_requested" });
  next = reduceNavBrainDecision(next, {
    type: "outcome_proposed",
    outcome: outcome(next),
  });
  if (options?.executionRequired) {
    next = reduceNavBrainDecision(next, {
      type: "execution_recorded",
      status: "succeeded",
      observationIds: ["O-execution"],
    });
  }
  next = reduceNavBrainDecision(next, { type: "post_commit_advanced" });
  if (options?.verificationRequired) {
    next = reduceNavBrainDecision(next, {
      type: "verification_recorded",
      status: "passed",
      observationIds: ["O-verification"],
    });
  }
  return next;
}

function finishClosure(
  aggregate: NavBrainDecisionAggregate,
): NavBrainDecisionAggregate {
  let next = reduceNavBrainDecision(aggregate, { type: "sufficiency_requested" });
  next = reduceNavBrainDecision(next, {
    type: "outcome_proposed",
    outcome: outcome(next),
  });
  return reduceNavBrainDecision(next, { type: "post_commit_advanced" });
}

function outcome(aggregate: NavBrainDecisionAggregate) {
  return {
    id: "OUT-contract",
    decisionId: aggregate.decision.id,
    text: "Use the current source-backed AuthResult contract.",
    supportIds: ["S-contract"],
  };
}
