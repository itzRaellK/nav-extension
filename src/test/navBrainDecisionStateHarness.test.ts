import * as assert from "assert";
import {
  NavBrainDecisionAggregate,
  NavBrainDecisionSupport,
  createNavBrainDecisionAggregate,
  detectNavBrainLexicalGapSignals,
  reduceNavBrainDecision,
} from "./navBrainDecisionStateHarness";

suite("NavBrain decision-state experiment", () => {
  test("keeps lifecycle authority in the deterministic reducer", () => {
    let aggregate = createForcedAuthDecision();

    assert.strictEqual(aggregate.decision.status, "open");
    assert.throws(
      () => reduceNavBrainDecision(aggregate, {
        type: "outcome_proposed",
        outcome: {
          id: "outcome-too-early",
          decisionId: aggregate.decision.id,
          text: "false",
          supportIds: ["support-rejected"],
        },
      }),
      /invalid from open/,
    );

    aggregate = reduceNavBrainDecision(aggregate, { type: "context_loaded" });
    assert.strictEqual(aggregate.decision.status, "assessing");
    assert.deepStrictEqual(aggregate.transitions, [{
      sequence: 1,
      event: "context_loaded",
      from: "open",
      to: "assessing",
    }]);
  });

  test("keeps a lexical signal separate from a material gap", () => {
    let aggregate = loadForcedAuthDecision();
    const signals = detectForcedAuthSignals(aggregate);

    assert.deepStrictEqual(signals.map((signal) => signal.value), [
      "requiresSecondFactor",
    ]);
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_signal_detected",
      signal: signals[0],
    });
    assert.deepStrictEqual(aggregate.decision.gapIds, []);

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_promoted",
      signalId: signals[0].id,
      gapId: "gap-requires-second-factor",
      description: "The decision lacks the method behavior.",
      evidenceNeed: {
        kind: "behavior",
        subject: "requiresSecondFactor",
        description: "Determine what value the method returns.",
      },
    });
    assert.strictEqual(
      aggregate.gaps["gap-requires-second-factor"].materiality,
      "undetermined",
    );

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_classified",
      gapId: "gap-requires-second-factor",
      materiality: "mandatory",
      reason: "The public objective directly asks for this method behavior.",
    });
    assert.strictEqual(
      aggregate.gaps["gap-requires-second-factor"].materiality,
      "mandatory",
    );
  });

  test("does not treat a recovered observation as support", () => {
    let aggregate = registerForcedAuthGap(loadForcedAuthDecision());
    aggregate = recoverForcedAuthService(aggregate, "service-v1", "obs-service-v1");

    assert.strictEqual(aggregate.decision.status, "assessing");
    assert.strictEqual(
      aggregate.gaps["gap-requires-second-factor"].status,
      "open",
    );
    assert.ok(!aggregate.decision.supportIds.includes("support-second-factor"));

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });
    assert.strictEqual(aggregate.decision.status, "assessing");
    assert.strictEqual(aggregate.decision.sufficiency.result, "insufficient");
    assert.deepStrictEqual(
      aggregate.decision.sufficiency.openMandatoryGapIds,
      ["gap-requires-second-factor"],
    );
  });

  test("completes the forced single-recovery decision lifecycle", () => {
    let aggregate = registerForcedAuthGap(loadForcedAuthDecision());
    aggregate = recoverForcedAuthService(aggregate, "service-v1", "obs-service-v1");
    aggregate = addSecondFactorSupport(
      aggregate,
      "support-second-factor",
      "obs-service-v1",
    );

    assert.strictEqual(
      aggregate.gaps["gap-requires-second-factor"].status,
      "satisfied",
    );
    assert.deepStrictEqual(
      aggregate.gaps["gap-requires-second-factor"].resolvedBySupportIds,
      ["support-second-factor"],
    );

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });
    assert.strictEqual(aggregate.decision.status, "sufficient");
    assert.strictEqual(aggregate.decision.sufficiency.result, "sufficient");

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "outcome_proposed",
      outcome: {
        id: "outcome-rejected-second-factor",
        decisionId: aggregate.decision.id,
        text:
          "requiresSecondFactor returns false because it returns result.requiresMfa and rejected has requiresMfa false.",
        supportIds: ["support-rejected", "support-second-factor"],
      },
    });
    assert.strictEqual(aggregate.decision.status, "committed");
    assert.strictEqual(aggregate.decision.execution.status, "not_required");
    assert.strictEqual(aggregate.decision.verification.status, "pending");
    assert.strictEqual(aggregate.decision.closure.result, "not_closable");

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "post_commit_advanced",
    });
    assert.strictEqual(aggregate.decision.status, "awaiting_verification");
    assert.strictEqual(aggregate.decision.closure.result, "not_closable");

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "verification_recorded",
      status: "passed",
    });
    assert.strictEqual(aggregate.decision.status, "closed");
    assert.strictEqual(aggregate.decision.closure.result, "closable");
    assert.deepStrictEqual(
      aggregate.transitions.map((transition) => transition.to),
      [
        "assessing",
        "assessing",
        "assessing",
        "assessing",
        "acquiring",
        "assessing",
        "assessing",
        "sufficient",
        "committed",
        "awaiting_verification",
        "closed",
      ],
    );
    assert.throws(
      () => reduceNavBrainDecision(aggregate, { type: "assessment_resumed" }),
      /historical and cannot transition/,
    );
  });

  test("requires a committed outcome to cite every required support chain", () => {
    let aggregate = registerForcedAuthGap(loadForcedAuthDecision());
    aggregate = recoverForcedAuthService(aggregate, "service-v1", "obs-service-v1");
    aggregate = addSecondFactorSupport(
      aggregate,
      "support-second-factor",
      "obs-service-v1",
    );
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });

    assert.throws(
      () => reduceNavBrainDecision(aggregate, {
        type: "outcome_proposed",
        outcome: {
          id: "outcome-missing-gap-support",
          decisionId: aggregate.decision.id,
          text: "requiresSecondFactor returns false.",
          supportIds: ["support-rejected"],
        },
      }),
      /omits current support for required contract requirement-second-factor-behavior/,
    );
    assert.strictEqual(aggregate.decision.status, "sufficient");
    assert.strictEqual(aggregate.decision.outcomeId, undefined);
  });

  test("keeps an optional unresolved gap visible without blocking sufficiency", () => {
    let aggregate = registerForcedAuthGap(loadForcedAuthDecision());
    aggregate = recoverForcedAuthService(aggregate, "service-v1", "obs-service-v1");
    aggregate = addSecondFactorSupport(
      aggregate,
      "support-second-factor",
      "obs-service-v1",
    );
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_signal_detected",
      signal: {
        id: "lexical-login-form",
        kind: "lexical",
        value: "LoginForm",
        source: "decision-objective",
      },
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_promoted",
      signalId: "lexical-login-form",
      gapId: "gap-login-form",
      description: "The active support does not mention the UI consumer.",
      evidenceNeed: {
        kind: "dependency",
        subject: "LoginForm",
        description: "Determine whether the UI changes this read-only answer.",
      },
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "gap_classified",
      gapId: "gap-login-form",
      materiality: "optional",
      reason: "The public objective asks only for the service return value.",
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });

    assert.strictEqual(aggregate.gaps["gap-login-form"].status, "open");
    assert.strictEqual(aggregate.decision.sufficiency.result, "sufficient");
    assert.strictEqual(aggregate.decision.status, "sufficient");
  });

  test("blocks sufficiency while a critical conflict remains unresolved", () => {
    const decisionId = "decision-conflicted-contract";
    let aggregate = createNavBrainDecisionAggregate({
      id: decisionId,
      objective: "Decide the current AuthResult contract.",
      requirements: [{
        id: "requirement-auth-result",
        decisionId,
        description: "Know the current AuthResult contract.",
        required: true,
        status: "satisfied",
        supportIds: ["support-auth-result"],
      }],
      references: [{
        id: "ref-auth-result",
        path: "src/auth/authTypes.ts",
        startLine: 1,
        endLine: 32,
        sourceVersion: "types-v1",
        validity: "valid",
      }],
      observations: [{
        id: "obs-auth-result",
        referenceId: "ref-auth-result",
        path: "src/auth/authTypes.ts",
        sourceVersion: "types-v1",
        validity: "valid",
      }],
      supports: [{
        id: "support-auth-result",
        decisionId,
        claim: "AuthResult is a discriminated union.",
        observationIds: ["obs-auth-result"],
        satisfiesRequirementIds: ["requirement-auth-result"],
        resolvesGapIds: [],
        supersedesSupportIds: [],
        validity: "valid",
      }],
      conflicts: [{
        id: "conflict-auth-result",
        decisionId,
        critical: true,
        status: "open",
      }],
    });
    aggregate = reduceNavBrainDecision(aggregate, { type: "context_loaded" });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });

    assert.strictEqual(aggregate.decision.status, "assessing");
    assert.strictEqual(aggregate.decision.sufficiency.result, "insufficient");
    assert.deepStrictEqual(
      aggregate.decision.sufficiency.unresolvedCriticalConflictIds,
      ["conflict-auth-result"],
    );
  });

  test("records an auditable reason when a decision becomes blocked", () => {
    let aggregate = loadForcedAuthDecision();
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "blocked",
      reason: "The required source is outside the authorized recovery set.",
    });

    assert.strictEqual(aggregate.decision.status, "blocked");
    assert.strictEqual(
      aggregate.decision.blockedReason,
      "The required source is outside the authorized recovery set.",
    );
    assert.strictEqual(aggregate.decision.sufficiency.result, "blocked");
    assert.throws(
      () => reduceNavBrainDecision(aggregate, {
        type: "sufficiency_requested",
      }),
      /invalid from blocked/,
    );
  });

  test("reopens a pre-closure decision when required support becomes stale", () => {
    let aggregate = registerForcedAuthGap(loadForcedAuthDecision());
    aggregate = recoverForcedAuthService(aggregate, "service-v1", "obs-service-v1");
    aggregate = addSecondFactorSupport(
      aggregate,
      "support-second-factor-v1",
      "obs-service-v1",
    );
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });
    assert.strictEqual(aggregate.decision.status, "sufficient");

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "source_invalidated",
      observationId: "obs-service-v1",
    });
    assert.strictEqual(aggregate.decision.status, "needs_revalidation");
    assert.strictEqual(
      aggregate.supports["support-second-factor-v1"].validity,
      "needs_revalidation",
    );
    assert.strictEqual(
      aggregate.gaps["gap-requires-second-factor"].status,
      "open",
    );
    assert.strictEqual(aggregate.references["ref-auth-service"].validity, "stale");
    assert.strictEqual(aggregate.decision.sufficiency.result, "insufficient");

    aggregate = reduceNavBrainDecision(aggregate, {
      type: "reference_refreshed",
      referenceId: "ref-auth-service",
      sourceVersion: "service-v2",
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "recovery_requested",
      gapId: "gap-requires-second-factor",
      referenceIds: ["ref-auth-service"],
    });
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "recovery_observed",
      gapId: "gap-requires-second-factor",
      referenceId: "ref-auth-service",
      observationId: "obs-service-v2",
      sourceVersion: "service-v2",
    });
    aggregate = addSecondFactorSupport(
      aggregate,
      "support-second-factor-v2",
      "obs-service-v2",
      ["support-second-factor-v1"],
    );
    aggregate = reduceNavBrainDecision(aggregate, {
      type: "sufficiency_requested",
    });

    assert.strictEqual(aggregate.decision.status, "sufficient");
    assert.ok(!aggregate.decision.supportIds.includes("support-second-factor-v1"));
    assert.ok(aggregate.decision.supportIds.includes("support-second-factor-v2"));
    assert.deepStrictEqual(
      aggregate.gaps["gap-requires-second-factor"].resolvedBySupportIds,
      ["support-second-factor-v2"],
    );
  });

  test("keeps decision identities isolated", () => {
    const first = loadForcedAuthDecision("decision-first");
    const second = loadForcedAuthDecision("decision-second");
    const foreignSupport: NavBrainDecisionSupport = {
      id: "foreign-support",
      decisionId: second.decision.id,
      claim: "Foreign decision claim.",
      observationIds: ["obs-auth-types"],
      satisfiesRequirementIds: [],
      resolvesGapIds: [],
      supersedesSupportIds: [],
      validity: "valid",
    };

    assert.throws(
      () => reduceNavBrainDecision(first, {
        type: "support_proposed",
        support: foreignSupport,
      }),
      /belongs to decision decision-second, not decision-first/,
    );
    assert.strictEqual(first.decision.status, "assessing");
    assert.strictEqual(second.decision.status, "assessing");
    assert.ok(!first.supports[foreignSupport.id]);
    assert.ok(!second.supports[foreignSupport.id]);
  });
});

function createForcedAuthDecision(
  decisionId = "decision-rejected-second-factor",
): NavBrainDecisionAggregate {
  return createNavBrainDecisionAggregate({
    id: decisionId,
    objective:
      "Decide whether requiresSecondFactor returns true or false for a rejected AuthResult and explain why.",
    requirements: [
      {
        id: "requirement-rejected-contract",
        decisionId,
        description: "Know the rejected AuthResult requiresMfa value.",
        required: true,
        status: "satisfied",
        supportIds: ["support-rejected"],
      },
      {
        id: "requirement-second-factor-behavior",
        decisionId,
        description: "Know the requiresSecondFactor return behavior.",
        required: true,
        status: "pending",
        supportIds: [],
      },
    ],
    references: [
      {
        id: "ref-auth-types",
        path: "src/auth/authTypes.ts",
        startLine: 1,
        endLine: 32,
        sourceVersion: "types-v1",
        validity: "valid",
      },
      {
        id: "ref-auth-service",
        path: "src/auth/authService.ts",
        startLine: 1,
        endLine: 48,
        sourceVersion: "service-v1",
        validity: "valid",
      },
    ],
    observations: [
      {
        id: "obs-auth-types",
        referenceId: "ref-auth-types",
        path: "src/auth/authTypes.ts",
        sourceVersion: "types-v1",
        validity: "valid",
      },
      {
        id: "obs-auth-service-summary",
        referenceId: "ref-auth-service",
        path: "src/auth/authService.ts",
        sourceVersion: "service-v1",
        validity: "valid",
      },
    ],
    supports: [
      {
        id: "support-rejected",
        decisionId,
        claim: "Rejected AuthResult has requiresMfa false.",
        observationIds: ["obs-auth-types"],
        satisfiesRequirementIds: ["requirement-rejected-contract"],
        resolvesGapIds: [],
        supersedesSupportIds: [],
        validity: "valid",
      },
      {
        id: "support-authenticate",
        decisionId,
        claim: "AuthService.authenticate returns AuthResult.",
        observationIds: ["obs-auth-service-summary"],
        satisfiesRequirementIds: [],
        resolvesGapIds: [],
        supersedesSupportIds: [],
        validity: "valid",
      },
    ],
    executionRequired: false,
    verificationRequired: true,
  });
}

function loadForcedAuthDecision(
  decisionId = "decision-rejected-second-factor",
): NavBrainDecisionAggregate {
  return reduceNavBrainDecision(createForcedAuthDecision(decisionId), {
    type: "context_loaded",
  });
}

function detectForcedAuthSignals(aggregate: NavBrainDecisionAggregate) {
  return detectNavBrainLexicalGapSignals(
    aggregate.decision.objective,
    aggregate.decision.supportIds.map((supportId) =>
      aggregate.supports[supportId].claim
    ),
  );
}

function registerForcedAuthGap(
  aggregate: NavBrainDecisionAggregate,
): NavBrainDecisionAggregate {
  const [signal] = detectForcedAuthSignals(aggregate);
  assert.ok(signal);
  let next = reduceNavBrainDecision(aggregate, {
    type: "gap_signal_detected",
    signal,
  });
  next = reduceNavBrainDecision(next, {
    type: "gap_promoted",
    signalId: signal.id,
    gapId: "gap-requires-second-factor",
    description: "The decision lacks the requiresSecondFactor behavior.",
    evidenceNeed: {
      kind: "behavior",
      subject: "requiresSecondFactor",
      description: "Determine what the method returns for AuthResult.",
    },
  });
  return reduceNavBrainDecision(next, {
    type: "gap_classified",
    gapId: "gap-requires-second-factor",
    materiality: "mandatory",
    reason: "The public objective directly asks for this method behavior.",
  });
}

function recoverForcedAuthService(
  aggregate: NavBrainDecisionAggregate,
  sourceVersion: string,
  observationId: string,
): NavBrainDecisionAggregate {
  let next = reduceNavBrainDecision(aggregate, {
    type: "recovery_requested",
    gapId: "gap-requires-second-factor",
    referenceIds: ["ref-auth-service"],
  });
  next = reduceNavBrainDecision(next, {
    type: "recovery_observed",
    gapId: "gap-requires-second-factor",
    referenceId: "ref-auth-service",
    observationId,
    sourceVersion,
  });
  return next;
}

function addSecondFactorSupport(
  aggregate: NavBrainDecisionAggregate,
  supportId: string,
  observationId: string,
  supersedesSupportIds: string[] = [],
): NavBrainDecisionAggregate {
  return reduceNavBrainDecision(aggregate, {
    type: "support_proposed",
    support: {
      id: supportId,
      decisionId: aggregate.decision.id,
      claim: "requiresSecondFactor returns result.requiresMfa.",
      observationIds: [observationId],
      satisfiesRequirementIds: ["requirement-second-factor-behavior"],
      resolvesGapIds: ["gap-requires-second-factor"],
      supersedesSupportIds,
      validity: "valid",
    },
  });
}
