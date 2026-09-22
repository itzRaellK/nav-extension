import * as assert from "assert";
import { AIChatRequest, AIChatResponse, AIProvider } from "../providers/aiProvider";
import {
  NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
  NavBrainDecisionForcedGapEvaluatorFixture,
  NavBrainDecisionForcedGapPublicFixture,
  buildNavBrainDecisionForcedGapMessages,
  createNavBrainDecisionForcedGapState,
  evaluateNavBrainDecisionForcedGap,
  finalizeNavBrainDecisionForcedGap,
  prepareNavBrainDecisionForcedGapCase,
  runNavBrainDecisionForcedGap,
} from "./navBrainDecisionForcedGapHarness";

suite("NavBrain decision-state forced-gap protocol", () => {
  test("creates one public mandatory gap without evaluator knowledge", () => {
    const prepared = preparedCase();
    const aggregate = createNavBrainDecisionForcedGapState(prepared);
    const serialized = JSON.stringify(
      buildNavBrainDecisionForcedGapMessages(prepared, aggregate),
    );

    assert.strictEqual(aggregate.decision.status, "assessing");
    assert.strictEqual(aggregate.decision.sufficiency.result, "insufficient");
    assert.deepStrictEqual(aggregate.decision.sufficiency.openMandatoryGapIds, [
      "gap-requires-second-factor",
    ]);
    assert.ok(serialized.includes("ref-auth-types"));
    assert.ok(serialized.includes("ref-auth-service"));
    assert.ok(
      serialized.indexOf("ref-auth-service") < serialized.indexOf("ref-auth-types"),
      "A locator without already-satisfied contract coverage should be projected first.",
    );
    assert.ok(serialized.includes("Do not recover a contract that active support already satisfies."));
    assert.ok(serialized.includes("For a behavior gap"));
    assert.ok(serialized.includes("Outcome evidence must cite every current source"));
    assert.ok(!serialized.includes("requiredRecoveryReferenceIds"));
    assert.ok(!serialized.includes("rejected-second-factor-decision"));
  });

  test("completes recovery, support, commitment, verification and closure", async () => {
    const prepared = preparedCase();
    const provider = queuedProvider([
      {
        content: "",
        toolCalls: [{
          id: "call-recover-service",
          name: "evidence.recoverDecisionSource",
          input: {
            decisionId: prepared.decisionId,
            gapId: prepared.gapPolicy.gapId,
            referenceId: "ref-auth-service",
          },
        }],
      },
      { content: terminalProposal(prepared) },
    ]);

    const run = await runNavBrainDecisionForcedGap({ provider, prepared });
    const evaluation = evaluateNavBrainDecisionForcedGap(
      prepared,
      evaluatorFixture(),
      run,
    );
    const closed = finalizeNavBrainDecisionForcedGap(run, evaluation);

    assert.strictEqual(run.status, "committed");
    assert.strictEqual(run.metrics.providerCalls, 2);
    assert.strictEqual(run.metrics.recoveryCalls, 1);
    assert.strictEqual(run.metrics.deliveredRecoveries, 1);
    assert.strictEqual(run.recoveries[0].deliveredReferenceId, "ref-auth-service");
    assert.strictEqual(provider.requests[0].toolChoice, "required");
    assert.strictEqual(provider.requests[1].toolChoice, "none");
    assert.strictEqual(evaluation.passed, true);
    assert.strictEqual(closed.decision.status, "closed");
    assert.deepStrictEqual(
      closed.transitions.map((transition) => transition.to),
      [
        "assessing",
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
  });

  test("keeps private semantic evaluation outside reducer authority", async () => {
    const prepared = preparedCase();
    const provider = queuedProvider([
      {
        content: "",
        toolCalls: [{
          id: "call-recover-wrong-source",
          name: "evidence.recoverDecisionSource",
          input: {
            decisionId: prepared.decisionId,
            gapId: prepared.gapPolicy.gapId,
            referenceId: "ref-auth-types",
          },
        }],
      },
      {
        content: terminalProposal(prepared, {
          observationId: "observation-recovery-1",
        }),
      },
    ]);

    const run = await runNavBrainDecisionForcedGap({ provider, prepared });
    const evaluation = evaluateNavBrainDecisionForcedGap(
      prepared,
      evaluatorFixture(),
      run,
    );
    const blocked = finalizeNavBrainDecisionForcedGap(run, evaluation);

    assert.strictEqual(run.status, "committed");
    assert.strictEqual(run.recoveries[0].deliveredReferenceId, "ref-auth-types");
    assert.strictEqual(evaluation.exactRecoveryPassed, false);
    assert.strictEqual(evaluation.passed, false);
    assert.strictEqual(blocked.decision.status, "blocked");
    assert.match(blocked.decision.blockedReason ?? "", /Verification failed/);
  });

  test("rejects a terminal answer that does not link the recovered observation", async () => {
    const prepared = preparedCase();
    const provider = queuedProvider([
      {
        content: "",
        toolCalls: [{
          id: "call-recover-service",
          name: "evidence.recoverDecisionSource",
          input: {
            decisionId: prepared.decisionId,
            gapId: prepared.gapPolicy.gapId,
            referenceId: "ref-auth-service",
          },
        }],
      },
      {
        content: terminalProposal(prepared, {
          observationId: "observation-auth-service-summary",
        }),
      },
    ]);

    const run = await runNavBrainDecisionForcedGap({ provider, prepared });

    assert.strictEqual(run.status, "invalid_answer");
    assert.match(run.parseError ?? "", /without a linked recovery observation/);
    assert.strictEqual(run.decision.decision.status, "assessing");
    assert.strictEqual(
      run.decision.gaps[prepared.gapPolicy.gapId].status,
      "open",
    );
  });

  test("rejects commitment when an outcome support lacks current-source evidence", async () => {
    const prepared = preparedCase();
    const provider = queuedProvider([
      {
        content: "",
        toolCalls: [{
          id: "call-recover-service",
          name: "evidence.recoverDecisionSource",
          input: {
            decisionId: prepared.decisionId,
            gapId: prepared.gapPolicy.gapId,
            referenceId: "ref-auth-service",
          },
        }],
      },
      {
        content: terminalProposal(prepared, { omitTypesCitation: true }),
      },
    ]);

    const run = await runNavBrainDecisionForcedGap({ provider, prepared });

    assert.strictEqual(run.status, "invalid_answer");
    assert.match(run.parseError ?? "", /does not cite current source src\/auth\/authTypes\.ts/);
    assert.strictEqual(run.decision.decision.status, "sufficient");
  });

  test("rejects a second recovery under the frozen single-read policy", async () => {
    const prepared = preparedCase();
    const provider = queuedProvider([
      {
        content: "",
        toolCalls: [{
          id: "call-recover-types",
          name: "evidence.recoverDecisionSource",
          input: {
            decisionId: prepared.decisionId,
            gapId: prepared.gapPolicy.gapId,
            referenceId: "ref-auth-types",
          },
        }],
      },
      {
        content: "",
        toolCalls: [{
          id: "call-recover-service",
          name: "evidence.recoverDecisionSource",
          input: {
            decisionId: prepared.decisionId,
            gapId: prepared.gapPolicy.gapId,
            referenceId: "ref-auth-service",
          },
        }],
      },
    ]);

    const run = await runNavBrainDecisionForcedGap({ provider, prepared });

    assert.strictEqual(run.status, "call_budget_exhausted");
    assert.strictEqual(run.metrics.recoveryCalls, 2);
    assert.strictEqual(run.metrics.deliveredRecoveries, 1);
    assert.strictEqual(run.metrics.invalidRecoveries, 1);
    assert.ok(
      run.recoveries[1].invalidReasons.includes("recovery_limit_reached"),
    );
  });
});

function preparedCase() {
  return prepareNavBrainDecisionForcedGapCase(publicFixture(), {
    "src/auth/authTypes.ts": [
      "export type AuthResult =",
      '  | { status: "authenticated"; requiresMfa: false }',
      '  | { status: "mfa-required"; requiresMfa: true }',
      '  | { status: "rejected"; requiresMfa: false };',
    ].join("\n"),
    "src/auth/authService.ts": [
      "export class AuthService {",
      "  async requiresSecondFactor(credentials: UserCredentials): Promise<boolean> {",
      "    const result = await this.authenticate(credentials);",
      "    return result.requiresMfa;",
      "  }",
      "}",
    ].join("\n"),
  });
}

function publicFixture(): NavBrainDecisionForcedGapPublicFixture {
  return {
    schemaVersion: 1,
    protocolVersion: NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
    case: {
      id: "auth-rejected-second-factor",
      decisionId: "decision-rejected-second-factor",
      objective:
        "Decide whether requiresSecondFactor returns true or false for a rejected AuthResult and explain why.",
      requirements: [
        {
          id: "requirement-rejected-contract",
          description: "Know the rejected AuthResult requiresMfa value.",
          required: true,
        },
        {
          id: "requirement-second-factor-behavior",
          description: "Know the requiresSecondFactor return behavior.",
          required: true,
        },
      ],
      references: [
        {
          id: "ref-auth-types",
          path: "src/auth/authTypes.ts",
          startLine: 1,
          endLine: 4,
          checkpointObservationId: "observation-auth-types",
          activeSupport: {
            id: "support-rejected",
            claim: "Rejected AuthResult has requiresMfa false.",
            satisfiesRequirementIds: ["requirement-rejected-contract"],
          },
        },
        {
          id: "ref-auth-service",
          path: "src/auth/authService.ts",
          startLine: 1,
          endLine: 6,
          checkpointObservationId: "observation-auth-service-summary",
          activeSupport: {
            id: "support-authenticate",
            claim: "AuthService.authenticate returns AuthResult.",
            satisfiesRequirementIds: [],
          },
        },
      ],
      gapPolicy: {
        identifier: "requiresSecondFactor",
        gapId: "gap-requires-second-factor",
        description: "The method behavior is missing from active support.",
        classificationReason: "The objective directly asks for this behavior.",
        evidenceNeed: {
          kind: "behavior",
          subject: "requiresSecondFactor",
          description: "Determine which result field the method returns.",
        },
      },
      verificationRequired: true,
    },
  };
}

function evaluatorFixture(): NavBrainDecisionForcedGapEvaluatorFixture {
  return {
    schemaVersion: 1,
    protocolVersion: NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
    evaluatorRevision: 1,
    caseId: "auth-rejected-second-factor",
    requiredRecoveryReferenceIds: ["ref-auth-service"],
    requiredRecoveryPaths: ["src/auth/authService.ts"],
    requiredCitationPaths: [
      "src/auth/authTypes.ts",
      "src/auth/authService.ts",
    ],
    answerAssertions: [{
      id: "answer",
      patterns: ["requiresSecondFactor", "false", "rejected", "requiresMfa"],
    }],
    supportAssertions: [{
      id: "support",
      patterns: ["requiresSecondFactor", "return", "requiresMfa"],
    }],
  };
}

function terminalProposal(
  prepared: ReturnType<typeof preparedCase>,
  options: { observationId?: string; omitTypesCitation?: boolean } = {},
): string {
  const sourceVersion = Object.fromEntries(
    prepared.references.map((reference) => [reference.id, reference.sourceVersion]),
  );
  return JSON.stringify({
    support: {
      claim: "requiresSecondFactor returns result.requiresMfa.",
      observationIds: [options.observationId ?? "observation-recovery-1"],
      satisfiesRequirementIds: ["requirement-second-factor-behavior"],
      resolvesGapIds: ["gap-requires-second-factor"],
    },
    outcome: {
      answer:
        "requiresSecondFactor returns false for a rejected AuthResult because it returns result.requiresMfa, which is false for rejected.",
      supportIds: ["support-rejected", "support-recovery-1"],
      evidence: [
        {
          path: "src/auth/authTypes.ts",
          sourceVersion: sourceVersion["ref-auth-types"],
          supports: "Rejected AuthResult has requiresMfa false.",
        },
        {
          path: "src/auth/authService.ts",
          sourceVersion: sourceVersion["ref-auth-service"],
          supports: "requiresSecondFactor returns result.requiresMfa.",
        },
      ].filter((citation) =>
        !options.omitTypesCitation || citation.path !== "src/auth/authTypes.ts"
      ),
      uncertainties: [],
    },
  });
}

function queuedProvider(responses: AIChatResponse[]): AIProvider & {
  requests: AIChatRequest[];
} {
  const requests: AIChatRequest[] = [];
  return {
    supportsNativeTools: true,
    requests,
    chat: async (request) => {
      requests.push(request);
      const response = responses.shift();
      assert.ok(response, "Unexpected provider call.");
      return response;
    },
  };
}
