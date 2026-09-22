import * as assert from "assert";
import {
  NavBrainDecisionAggregate,
  createNavBrainDecisionAggregate,
} from "./navBrainDecisionStateHarness";
import {
  NavBrainActivationSession,
  createNavBrainActivationSession,
  endNavBrainActivationSession,
  invalidateNavBrainActivationSource,
  projectNavBrainActivationDecision,
  transitionNavBrainActivationDecision,
} from "./navBrainActivationSessionHarness";

suite("NavBrain run-scoped ActivationSession", () => {
  test("deduplicates shared evidence while preserving decision consumers", () => {
    const session = sharedSession();

    assert.deepStrictEqual(session.graph.decisionIds, ["D1", "D2"]);
    assert.deepStrictEqual(session.graph.observationIds, ["O-shared"]);
    assert.deepStrictEqual(session.graph.claimIds, ["S-D1", "S-D2"]);
    assert.deepStrictEqual(session.workingSet.storedNodeIds, [
      "O-shared",
      "S-D1",
      "S-D2",
    ]);
    assert.deepStrictEqual(session.workingSet.workingNodeIds, [
      "O-shared",
      "S-D1",
      "S-D2",
    ]);
    assert.deepStrictEqual(
      session.workingSet.nodes["O-shared"].consumerKeys,
      ["decision:D1", "decision:D2"],
    );
  });

  test("projects one decision and stores only compact replay telemetry", () => {
    const initial = sharedSession();
    const first = projectNavBrainActivationDecision({
      session: initial,
      decisionId: "D1",
      purpose: "assess",
    });

    assert.ok(first.projection.prompt.includes("Claim for D1"));
    assert.ok(!first.projection.prompt.includes("Claim for D2"));
    assert.deepStrictEqual(first.projection.projectedNodeIds, [
      "O-shared",
      "S-D1",
    ]);
    assert.deepStrictEqual(first.projection.attention.counts, {
      stored: 3,
      working: 3,
      projected: 2,
    });
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(first.session.projections[0], "prompt"),
      false,
    );

    const second = projectNavBrainActivationDecision({
      session: first.session,
      decisionId: "D1",
      purpose: "assess",
    });
    assert.ok(second.session.usage.replayedProjectedChars > 0);
    assert.strictEqual(second.session.usage.projections, 2);
    assert.strictEqual(second.session.projections.length, 2);
  });

  test("closes decisions independently and retains a shared observation", () => {
    let session = sharedSession();
    session = closeDecision(session, "D1", "S-D1");

    assert.strictEqual(session.decisions.D1.decision.status, "closed");
    assert.strictEqual(session.decisions.D2.decision.status, "open");
    assert.strictEqual(Object.keys(session.checkpoints).length, 1);
    assert.deepStrictEqual(session.workingSet.workingNodeIds, [
      "O-shared",
      "S-D2",
    ]);
    assert.deepStrictEqual(
      session.workingSet.nodes["O-shared"].consumerKeys,
      ["decision:D2"],
    );

    session = closeDecision(session, "D2", "S-D2");
    assert.deepStrictEqual(session.workingSet.workingNodeIds, []);
    assert.deepStrictEqual(session.workingSet.storedNodeIds, [
      "O-shared",
      "S-D1",
      "S-D2",
    ]);
    assert.strictEqual(Object.keys(session.checkpoints).length, 2);
  });

  test("registers recovered evidence and support inside the live session", () => {
    let session = createNavBrainActivationSession({
      id: "AS-recovery",
      decisions: [pendingDecision()],
    });
    session = step(session, "D-gap", { type: "context_loaded" });
    session = step(session, "D-gap", {
      type: "gap_signal_detected",
      signal: {
        id: "signal-method",
        kind: "lexical",
        value: "requiresSecondFactor",
        source: "decision-objective",
      },
    });
    session = step(session, "D-gap", {
      type: "gap_promoted",
      signalId: "signal-method",
      gapId: "G-method",
      description: "The method behavior is unknown.",
      evidenceNeed: {
        kind: "behavior",
        subject: "requiresSecondFactor",
        description: "Read the current implementation.",
      },
    });
    session = step(session, "D-gap", {
      type: "gap_classified",
      gapId: "G-method",
      materiality: "mandatory",
      reason: "The behavior is required by the objective.",
    });
    session = step(session, "D-gap", {
      type: "recovery_requested",
      gapId: "G-method",
      referenceIds: ["R-method"],
    });
    session = step(session, "D-gap", {
      type: "recovery_observed",
      gapId: "G-method",
      referenceId: "R-method",
      observationId: "O-method",
      sourceVersion: "sha-method-v1",
    });
    session = step(session, "D-gap", {
      type: "support_proposed",
      support: {
        id: "S-method",
        decisionId: "D-gap",
        claim: "requiresSecondFactor returns the requiresMfa field.",
        observationIds: ["O-method"],
        satisfiesRequirementIds: ["Q-method"],
        resolvesGapIds: ["G-method"],
        supersedesSupportIds: [],
        validity: "valid",
      },
    });

    assert.deepStrictEqual(session.workingSet.workingNodeIds, [
      "O-method",
      "S-method",
    ]);
    assert.strictEqual(session.decisions["D-gap"].gaps["G-method"].status, "satisfied");
    assert.ok(session.graph.edges.some((edge) =>
      edge.type === "support_gap" && edge.toGapId === "D-gap:G-method"
    ));

    session = closeDecision(session, "D-gap", "S-method", false);
    assert.strictEqual(session.decisions["D-gap"].decision.status, "closed");
    assert.deepStrictEqual(session.workingSet.workingNodeIds, []);
  });

  test("propagates invalidation without rewriting a closed checkpoint", () => {
    let session = closeDecision(sharedSession(), "D1", "S-D1");
    session = step(session, "D2", { type: "context_loaded" });
    const checkpointId = Object.keys(session.checkpoints)[0];
    const historical = JSON.stringify(session.checkpoints[checkpointId]);

    session = invalidateNavBrainActivationSource({
      session,
      referenceId: "R-shared",
      current: {
        path: "src/auth/authTypes.ts",
        sourceVersion: "sha-shared-v2",
      },
    });

    assert.strictEqual(
      session.decisions.D2.decision.status,
      "needs_revalidation",
    );
    assert.strictEqual(
      session.checkpointValidity[checkpointId].result,
      "needs_revalidation",
    );
    assert.strictEqual(JSON.stringify(session.checkpoints[checkpointId]), historical);
    assert.throws(
      () => projectNavBrainActivationDecision({
        session,
        decisionId: "D2",
        purpose: "assess",
      }),
      /non-current node O-shared/,
    );
  });

  test("enforces transition and projection budgets without partial mutation", () => {
    const transitionLimited = createNavBrainActivationSession({
      id: "AS-transition-budget",
      decisions: [supportedDecision("D1", "S-D1")],
      budgets: { maxDecisionTransitions: 1 },
    });
    const afterOne = step(transitionLimited, "D1", { type: "context_loaded" });
    assert.throws(
      () => step(afterOne, "D1", { type: "sufficiency_requested" }),
      /transition budget exhausted/,
    );
    assert.strictEqual(afterOne.usage.decisionTransitions, 1);
    assert.strictEqual(afterOne.decisions.D1.decision.status, "assessing");

    const projectionLimited = createNavBrainActivationSession({
      id: "AS-projection-budget",
      decisions: [supportedDecision("D1", "S-D1")],
      budgets: { maxProjections: 1 },
    });
    const once = projectNavBrainActivationDecision({
      session: projectionLimited,
      decisionId: "D1",
      purpose: "assess",
    });
    assert.throws(
      () => projectNavBrainActivationDecision({
        session: once.session,
        decisionId: "D1",
        purpose: "assess",
      }),
      /projection budget exhausted/,
    );
    assert.strictEqual(once.session.usage.projections, 1);

    const measured = projectNavBrainActivationDecision({
      session: createNavBrainActivationSession({
        id: "AS-character-size",
        decisions: [supportedDecision("D1", "S-D1")],
      }),
      decisionId: "D1",
      purpose: "assess",
    }).projection.chars.serialized;
    const characterLimited = createNavBrainActivationSession({
      id: "AS-character-budget",
      decisions: [supportedDecision("D1", "S-D1")],
      budgets: {
        maxProjectedChars: measured,
        maxCharsPerProjection: measured,
      },
    });
    const fillsCharacterBudget = projectNavBrainActivationDecision({
      session: characterLimited,
      decisionId: "D1",
      purpose: "assess",
    });
    assert.throws(
      () => projectNavBrainActivationDecision({
        session: fillsCharacterBudget.session,
        decisionId: "D1",
        purpose: "assess",
      }),
      /projected character budget exhausted/,
    );

    let checkpointLimited = createNavBrainActivationSession({
      id: "AS-checkpoint-budget",
      decisions: [
        supportedDecision("D1", "S-D1"),
        supportedDecision("D2", "S-D2"),
      ],
      budgets: { maxCheckpoints: 1 },
    });
    checkpointLimited = closeDecision(checkpointLimited, "D1", "S-D1");
    checkpointLimited = step(checkpointLimited, "D2", {
      type: "context_loaded",
    });
    checkpointLimited = step(checkpointLimited, "D2", {
      type: "sufficiency_requested",
    });
    checkpointLimited = step(checkpointLimited, "D2", {
      type: "outcome_proposed",
      outcome: {
        id: "OUT-D2",
        decisionId: "D2",
        text: "Commit the supported outcome for D2.",
        supportIds: ["S-D2"],
      },
    });
    assert.throws(
      () => step(checkpointLimited, "D2", {
        type: "post_commit_advanced",
      }),
      /checkpoint budget exhausted/,
    );
    assert.strictEqual(checkpointLimited.decisions.D2.decision.status, "committed");
    assert.strictEqual(checkpointLimited.usage.checkpoints, 1);
  });

  test("ends ephemerally and promotes only explicitly selected checkpoints", () => {
    const active = closeDecision(sharedSession(), "D1", "S-D1");
    const checkpointId = Object.keys(active.checkpoints)[0];
    const result = endNavBrainActivationSession({
      session: active,
      promoteCheckpointIds: [checkpointId],
    });

    assert.strictEqual(result.session.status, "ended");
    assert.deepStrictEqual(result.session.decisions, {});
    assert.deepStrictEqual(result.session.workingSet.storedNodeIds, []);
    assert.deepStrictEqual(result.session.projections, []);
    assert.strictEqual(result.promotedCheckpoints.length, 1);
    assert.strictEqual(result.summary.promotedCheckpointCount, 1);
    assert.strictEqual(result.summary.discardedCheckpointCount, 0);
    assert.throws(
      () => projectNavBrainActivationDecision({
        session: result.session,
        decisionId: "D2",
        purpose: "assess",
      }),
      /has ended/,
    );
  });

  test("rejects inconsistent shared identities and invalid budgets", () => {
    const inconsistent = supportedDecision("D2", "S-D2");
    inconsistent.references["R-shared"].sourceVersion = "sha-other";
    inconsistent.observations["O-shared"].sourceVersion = "sha-other";

    assert.throws(
      () => createNavBrainActivationSession({
        id: "AS-inconsistent",
        decisions: [supportedDecision("D1", "S-D1"), inconsistent],
      }),
      /Shared observation O-shared is inconsistent/,
    );
    assert.throws(
      () => createNavBrainActivationSession({
        id: "AS-invalid-budget",
        decisions: [supportedDecision("D1", "S-D1")],
        budgets: {
          maxProjectedChars: 100,
          maxCharsPerProjection: 101,
        },
      }),
      /per-projection budget cannot exceed its total budget/,
    );
  });
});

function sharedSession(): NavBrainActivationSession {
  return createNavBrainActivationSession({
    id: "AS-shared",
    decisions: [
      supportedDecision("D1", "S-D1"),
      supportedDecision("D2", "S-D2"),
    ],
  });
}

function supportedDecision(
  decisionId: string,
  supportId: string,
): NavBrainDecisionAggregate {
  const requirementId = `Q-${decisionId}`;
  return createNavBrainDecisionAggregate({
    id: decisionId,
    objective: `Resolve ${decisionId} from shared evidence.`,
    requirements: [{
      id: requirementId,
      decisionId,
      description: `Current source support for ${decisionId}.`,
      required: true,
      status: "satisfied",
      supportIds: [supportId],
    }],
    references: [{
      id: "R-shared",
      path: "src/auth/authTypes.ts",
      startLine: 1,
      endLine: 32,
      sourceVersion: "sha-shared-v1",
      validity: "valid",
    }],
    observations: [{
      id: "O-shared",
      referenceId: "R-shared",
      path: "src/auth/authTypes.ts",
      sourceVersion: "sha-shared-v1",
      validity: "valid",
    }],
    supports: [{
      id: supportId,
      decisionId,
      claim: `Claim for ${decisionId}.`,
      observationIds: ["O-shared"],
      satisfiesRequirementIds: [requirementId],
      resolvesGapIds: [],
      supersedesSupportIds: [],
      validity: "valid",
    }],
  });
}

function pendingDecision(): NavBrainDecisionAggregate {
  return createNavBrainDecisionAggregate({
    id: "D-gap",
    objective: "Determine requiresSecondFactor behavior.",
    requirements: [{
      id: "Q-method",
      decisionId: "D-gap",
      description: "Current implementation behavior is source-backed.",
      required: true,
      status: "pending",
      supportIds: [],
    }],
    references: [{
      id: "R-method",
      path: "src/auth/authService.ts",
      startLine: 1,
      endLine: 40,
      sourceVersion: "sha-method-v1",
      validity: "valid",
    }],
  });
}

function step(
  session: NavBrainActivationSession,
  decisionId: string,
  event: Parameters<typeof transitionNavBrainActivationDecision>[0]["event"],
): NavBrainActivationSession {
  return transitionNavBrainActivationDecision({ session, decisionId, event });
}

function closeDecision(
  session: NavBrainActivationSession,
  decisionId: string,
  supportId: string,
  loadContext = true,
): NavBrainActivationSession {
  let next = session;
  if (loadContext) {
    next = step(next, decisionId, { type: "context_loaded" });
  }
  next = step(next, decisionId, { type: "sufficiency_requested" });
  next = step(next, decisionId, {
    type: "outcome_proposed",
    outcome: {
      id: `OUT-${decisionId}`,
      decisionId,
      text: `Commit the supported outcome for ${decisionId}.`,
      supportIds: [supportId],
    },
  });
  return step(next, decisionId, { type: "post_commit_advanced" });
}
