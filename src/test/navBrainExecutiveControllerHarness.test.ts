import * as assert from "assert";
import {
  NavBrainActivationSession,
  createNavBrainActivationSession,
  invalidateNavBrainActivationSource,
  transitionNavBrainActivationDecision,
} from "./navBrainActivationSessionHarness";
import {
  NavBrainDecisionAggregate,
  NavBrainDecisionEvent,
  createNavBrainDecisionAggregate,
} from "./navBrainDecisionStateHarness";
import {
  NavBrainExecutiveEvidenceOption,
  NavBrainExecutivePolicy,
  selectNavBrainExecutiveAction,
} from "./navBrainExecutiveControllerHarness";

suite("NavBrain minimum Executive Controller", () => {
  test("selects the lowest-cost evidence that can resolve a blocker", () => {
    const session = gapSession();
    const recommendation = selectNavBrainExecutiveAction({
      session,
      decisionId: "D-gap",
      policy: mutationPolicy({
        evidenceOptions: [
          evidenceOption("expensive", {
            expectedImpact: "required",
            estimatedCost: "high",
            estimatedProjectedChars: 1_200,
          }),
          evidenceOption("cheap", {
            expectedImpact: "required",
            estimatedCost: "low",
            estimatedProjectedChars: 300,
          }),
          evidenceOption("unlikely", {
            expectedImpact: "unlikely",
            estimatedCost: "low",
          }),
          evidenceOption("wrong-kind", {
            target: { kind: "requirement", id: "G-method" },
          }),
        ],
      }),
    });

    assert.strictEqual(recommendation.action, "recover");
    assert.strictEqual(recommendation.nextStep, "request_recovery");
    assert.strictEqual(recommendation.investigation, "continue");
    assert.strictEqual(recommendation.selectedEvidenceOptionId, "cheap");
    assert.deepStrictEqual(recommendation.selectedReferenceIds, ["R-method"]);
    assert.deepStrictEqual(
      recommendation.evidenceEvaluations.map((candidate) => candidate.reason),
      [
        "candidate",
        "candidate",
        "unlikely_to_change_decision",
        "non_blocking_target",
      ],
    );
    assert.throws(
      () => selectNavBrainExecutiveAction({
        session,
        decisionId: "D-gap",
        policy: mutationPolicy({
          evidenceOptions: [evidenceOption("understated", {
            estimatedTransitions: 1,
          })],
        }),
      }),
      /understates recovery cost/,
    );
  });

  test("continues an authorized pending recovery without choosing new evidence", () => {
    let session = gapSession();
    session = step(session, "D-gap", {
      type: "recovery_requested",
      gapId: "G-method",
      referenceIds: ["R-method"],
    });

    const recommendation = selectNavBrainExecutiveAction({
      session,
      decisionId: "D-gap",
      policy: mutationPolicy(),
    });

    assert.strictEqual(recommendation.action, "recover");
    assert.strictEqual(recommendation.nextStep, "await_recovery_observation");
    assert.deepStrictEqual(recommendation.selectedReferenceIds, ["R-method"]);
    assert.ok(recommendation.reasonCodes.includes("pending_recovery"));
  });

  test("stops investigation as soon as structured sufficiency is present", () => {
    let session = createNavBrainActivationSession({
      id: "AS-sufficient",
      decisions: [supportedDecision("D1")],
    });
    session = step(session, "D1", { type: "context_loaded" });

    const assessing = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: answerPolicy(),
    });
    assert.strictEqual(assessing.action, "stop");
    assert.strictEqual(assessing.investigation, "stop");
    assert.strictEqual(assessing.nextStep, "request_sufficiency_transition");
    assert.ok(assessing.reasonCodes.includes("decision_is_sufficient"));

    session = step(session, "D1", { type: "sufficiency_requested" });
    const sufficient = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: answerPolicy(),
    });
    assert.strictEqual(sufficient.action, "stop");
    assert.strictEqual(sufficient.nextStep, "propose_supported_outcome");
  });

  test("separates committed execution from approval authority", () => {
    const session = committedSession({ executionRequired: true });

    const permitted = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: mutationPolicy({ actionPermission: "available" }),
    });
    assert.strictEqual(permitted.action, "act");
    assert.strictEqual(permitted.nextStep, "execute_committed_outcome");
    assert.strictEqual(permitted.authority.executesTools, false);

    const approval = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: mutationPolicy({ actionPermission: "approval_required" }),
    });
    assert.strictEqual(approval.action, "ask_user");
    assert.ok(approval.reasonCodes.includes("action_approval_required"));
    assert.strictEqual(approval.authority.grantsPermissions, false);
  });

  test("routes verification before closure and fails safely when unavailable", () => {
    let session = committedSession({ verificationRequired: true });
    const beforeAdvance = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: mutationPolicy(),
    });
    assert.strictEqual(beforeAdvance.action, "verify");
    assert.strictEqual(beforeAdvance.nextStep, "advance_to_verification");

    session = step(session, "D1", { type: "post_commit_advanced" });
    const pending = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: mutationPolicy(),
    });
    assert.strictEqual(pending.action, "verify");
    assert.strictEqual(pending.nextStep, "run_verification");

    const unavailable = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: mutationPolicy({ verificationAvailability: "unavailable" }),
    });
    assert.strictEqual(unavailable.action, "ask_user");
    assert.ok(unavailable.reasonCodes.includes("verification_unavailable"));
  });

  test("permits uncertainty only for a low-risk answer with current support", () => {
    let session = createNavBrainActivationSession({
      id: "AS-partial",
      decisions: [partialAnswerDecision()],
    });
    session = step(session, "D-partial", { type: "context_loaded" });

    const bounded = selectNavBrainExecutiveAction({
      session,
      decisionId: "D-partial",
      policy: answerPolicy({ allowUncertainAnswer: true }),
    });
    assert.strictEqual(bounded.action, "answer_with_uncertainty");
    assert.strictEqual(
      bounded.nextStep,
      "deliver_bounded_uncertain_answer",
    );

    const mutation = selectNavBrainExecutiveAction({
      session,
      decisionId: "D-partial",
      policy: mutationPolicy(),
    });
    assert.strictEqual(mutation.action, "ask_user");
    assert.ok(mutation.reasonCodes.includes("user_input_required"));
  });

  test("respects recovery budgets and high-risk verification policy", () => {
    const budgetLimited = gapSession({ maxDecisionTransitions: 5 });
    const noBudget = selectNavBrainExecutiveAction({
      session: budgetLimited,
      decisionId: "D-gap",
      policy: mutationPolicy({
        evidenceOptions: [evidenceOption("over-budget", {
          estimatedTransitions: 2,
        })],
      }),
    });
    assert.strictEqual(noBudget.budget.remainingDecisionTransitions, 1);
    assert.strictEqual(noBudget.action, "ask_user");
    assert.ok(noBudget.reasonCodes.includes("recovery_budget_exhausted"));

    let highRisk = createNavBrainActivationSession({
      id: "AS-high-risk",
      decisions: [supportedDecision("D1")],
    });
    highRisk = step(highRisk, "D1", { type: "context_loaded" });
    highRisk = step(highRisk, "D1", { type: "sufficiency_requested" });
    const unsafePolicy = selectNavBrainExecutiveAction({
      session: highRisk,
      decisionId: "D1",
      policy: mutationPolicy({ risk: "high", reversibility: "irreversible" }),
    });
    assert.strictEqual(unsafePolicy.action, "ask_user");
    assert.ok(unsafePolicy.reasonCodes.includes("verification_policy_missing"));
  });

  test("blocks stale evidence, preserves input state and emits immutable advice", () => {
    let session = createNavBrainActivationSession({
      id: "AS-stale",
      decisions: [supportedDecision("D1")],
    });
    session = step(session, "D1", { type: "context_loaded" });
    session = invalidateNavBrainActivationSource({
      session,
      referenceId: "R-D1",
      current: {
        path: "src/contracts.ts",
        sourceVersion: "sha-D1-v2",
      },
    });
    const before = JSON.stringify(session);
    const recommendation = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: answerPolicy({
        allowUncertainAnswer: true,
        evidenceOptions: [evidenceOption("stale", {
          decisionId: "D1",
          target: { kind: "support", id: "S-D1" },
          referenceIds: ["R-D1"],
        })],
      }),
    });

    assert.strictEqual(recommendation.action, "ask_user");
    assert.ok(recommendation.reasonCodes.includes("source_needs_revalidation"));
    assert.strictEqual(
      recommendation.evidenceEvaluations[0].reason,
      "unknown_or_stale_reference",
    );
    assert.strictEqual(JSON.stringify(session), before);
    assert.ok(Object.isFrozen(recommendation));
    assert.ok(Object.isFrozen(recommendation.reasonCodes));
    assert.deepStrictEqual(recommendation.authority, {
      advisoryOnly: true,
      executesTools: false,
      mutatesDecisionState: false,
      grantsPermissions: false,
      determinesTruth: false,
    });
  });

  test("returns terminal stop only after the authoritative lifecycle closes", () => {
    let session = committedSession({});
    const ready = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: answerPolicy(),
    });
    assert.strictEqual(ready.action, "stop");
    assert.strictEqual(ready.nextStep, "advance_to_closure");

    session = step(session, "D1", { type: "post_commit_advanced" });
    const closed = selectNavBrainExecutiveAction({
      session,
      decisionId: "D1",
      policy: answerPolicy(),
    });
    assert.strictEqual(closed.action, "stop");
    assert.strictEqual(closed.nextStep, "none");
    assert.deepStrictEqual(closed.reasonCodes, ["decision_closed"]);
  });
});

function gapSession(
  budgets?: Partial<NavBrainActivationSession["budgets"]>,
): NavBrainActivationSession {
  const decision = createNavBrainDecisionAggregate({
    id: "D-gap",
    objective: "Determine requiresSecondFactor behavior.",
    requirements: [{
      id: "Q-method",
      decisionId: "D-gap",
      description: "Current method behavior must be source-backed.",
      required: true,
      status: "pending",
      supportIds: [],
    }],
    references: [{
      id: "R-method",
      path: "src/authService.ts",
      startLine: 1,
      endLine: 40,
      sourceVersion: "sha-method-v1",
      validity: "valid",
    }],
  });
  let session = createNavBrainActivationSession({
    id: "AS-gap",
    decisions: [decision],
    budgets,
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
    description: "The current method behavior is unknown.",
    evidenceNeed: {
      kind: "behavior",
      subject: "requiresSecondFactor",
      description: "Read the current implementation.",
    },
  });
  return step(session, "D-gap", {
    type: "gap_classified",
    gapId: "G-method",
    materiality: "mandatory",
    reason: "The objective depends on this behavior.",
  });
}

function supportedDecision(
  decisionId: string,
  options?: { executionRequired?: boolean; verificationRequired?: boolean },
): NavBrainDecisionAggregate {
  return createNavBrainDecisionAggregate({
    id: decisionId,
    objective: `Resolve ${decisionId} from current support.`,
    requirements: [{
      id: `Q-${decisionId}`,
      decisionId,
      description: "Current contract is required.",
      required: true,
      status: "satisfied",
      supportIds: [`S-${decisionId}`],
    }],
    references: [{
      id: `R-${decisionId}`,
      path: "src/contracts.ts",
      startLine: 1,
      endLine: 24,
      sourceVersion: `sha-${decisionId}-v1`,
      validity: "valid",
    }],
    observations: [{
      id: `O-${decisionId}`,
      referenceId: `R-${decisionId}`,
      path: "src/contracts.ts",
      sourceVersion: `sha-${decisionId}-v1`,
      validity: "valid",
    }],
    supports: [{
      id: `S-${decisionId}`,
      decisionId,
      claim: `Current supported contract for ${decisionId}.`,
      observationIds: [`O-${decisionId}`],
      satisfiesRequirementIds: [`Q-${decisionId}`],
      resolvesGapIds: [],
      supersedesSupportIds: [],
      validity: "valid",
    }],
    executionRequired: options?.executionRequired,
    verificationRequired: options?.verificationRequired,
  });
}

function partialAnswerDecision(): NavBrainDecisionAggregate {
  const decision = supportedDecision("D-partial");
  decision.requirements["Q-missing"] = {
    id: "Q-missing",
    decisionId: "D-partial",
    description: "A second detail remains unknown.",
    required: true,
    status: "pending",
    supportIds: [],
  };
  decision.decision.requirementIds.push("Q-missing");
  return decision;
}

function committedSession(options: {
  executionRequired?: boolean;
  verificationRequired?: boolean;
}): NavBrainActivationSession {
  let session = createNavBrainActivationSession({
    id: "AS-committed",
    decisions: [supportedDecision("D1", options)],
  });
  session = step(session, "D1", { type: "context_loaded" });
  session = step(session, "D1", { type: "sufficiency_requested" });
  return step(session, "D1", {
    type: "outcome_proposed",
    outcome: {
      id: "OUT-D1",
      decisionId: "D1",
      text: "Use the current supported contract.",
      supportIds: ["S-D1"],
    },
  });
}

function evidenceOption(
  id: string,
  overrides?: Partial<NavBrainExecutiveEvidenceOption>,
): NavBrainExecutiveEvidenceOption {
  return {
    id,
    decisionId: "D-gap",
    target: { kind: "gap", id: "G-method" },
    referenceIds: ["R-method"],
    expectedImpact: "material",
    estimatedCost: "medium",
    estimatedTransitions: 2,
    estimatedProjections: 1,
    estimatedProjectedChars: 500,
    available: true,
    ...overrides,
  };
}

function answerPolicy(
  overrides?: Partial<NavBrainExecutivePolicy>,
): NavBrainExecutivePolicy {
  return {
    taskKind: "answer",
    risk: "low",
    reversibility: "reversible",
    allowUncertainAnswer: false,
    ...overrides,
  };
}

function mutationPolicy(
  overrides?: Partial<NavBrainExecutivePolicy>,
): NavBrainExecutivePolicy {
  return {
    taskKind: "mutation",
    risk: "medium",
    reversibility: "reversible",
    allowUncertainAnswer: false,
    ...overrides,
  };
}

function step(
  session: NavBrainActivationSession,
  decisionId: string,
  event: NavBrainDecisionEvent,
): NavBrainActivationSession {
  return transitionNavBrainActivationDecision({ session, decisionId, event });
}
