import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import {
  NavBrainActivationSession,
  createNavBrainActivationSession,
  transitionNavBrainActivationDecision,
} from "./navBrainActivationSessionHarness";
import {
  NavBrainDecisionAggregate,
  NavBrainDecisionEvent,
  createNavBrainDecisionAggregate,
} from "./navBrainDecisionStateHarness";
import {
  NavBrainAdaptiveEvidencePolicyInput,
  NavBrainAdaptiveProviderEconomicProfile,
  NavBrainAdaptiveProviderEconomics,
  NavBrainAdaptiveRecoveryCostEstimate,
  NavBrainAdaptiveRecoveryOption,
  NavBrainAdaptiveRecoveryProposal,
  createNavBrainAdaptiveEvidencePolicyInput,
  selectNavBrainAdaptiveEvidencePolicy,
} from "./navBrainAdaptiveEvidencePolicyHarness";

suite("NavBrain adaptive evidence policy", () => {
  test("builds an evaluator-free immutable policy input", () => {
    const input = sufficientInput();

    assert.strictEqual(input.schemaVersion, 3);
    assert.strictEqual(input.decision.sufficiency.result, "sufficient");
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(input, "evaluator"),
      false,
    );
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(input, "expectedAnswer"),
      false,
    );
    assert.ok(Object.isFrozen(input));
    assert.ok(Object.isFrozen(input.decision));
    assert.ok(Object.isFrozen(input.decision.sufficiency));
    assert.ok(Object.isFrozen(input.proposal.referenceIds));
    assert.ok(Object.isFrozen(input.recoveryOptions));
    assert.ok(Object.isFrozen(input.providerEconomics));
    assert.ok(Object.isFrozen(input.providerEconomics.profile));
    assert.ok(Object.isFrozen(input.providerEconomics.estimate));
  });

  test("denies cautious recovery when a fresh checkpoint is sufficient", () => {
    const input = sufficientInput();
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(input);

    assert.strictEqual(recommendation.disposition, "deny");
    assert.strictEqual(recommendation.selectedRepresentation, "checkpoint");
    assert.deepStrictEqual(recommendation.selectedReferenceIds, []);
    assert.ok(recommendation.reasonCodes.includes("decision_sufficient"));
    assert.ok(recommendation.reasonCodes.includes("no_material_blocker"));
    assert.ok(Object.isFrozen(recommendation));
    assert.ok(Object.isFrozen(recommendation.economics));
    assert.deepStrictEqual(recommendation.authority, {
      advisoryOnly: true,
      evaluatorFree: true,
      executesTools: false,
      mutatesDecisionState: false,
      grantsPermissions: false,
      determinesTruth: false,
    });
  });

  test("keeps epistemic sufficiency independent from provider cost", () => {
    const cheap = selectNavBrainAdaptiveEvidencePolicy(sufficientInput({
      providerEconomics: economics({
        profile: economicProfile({
          profileId: "cheap",
          providerId: "deepseek",
          modelId: "deepseek-chat",
        }),
        estimate: recoveryEstimate({ estimatedLatencyMs: 2_000 }),
      }),
    }));
    const expensive = selectNavBrainAdaptiveEvidencePolicy(sufficientInput({
      providerEconomics: economics({
        profile: economicProfile({
          profileId: "expensive",
          providerId: "zai",
          modelId: "glm",
        }),
        estimate: recoveryEstimate({ estimatedLatencyMs: 47_400 }),
      }),
    }));

    assert.strictEqual(cheap.disposition, "deny");
    assert.strictEqual(expensive.disposition, "deny");
    assert.deepStrictEqual(cheap.sufficiency, expensive.sufficiency);
  });

  test("uses provider thresholds only for non-required material recovery", () => {
    const cheap = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ expectedImpact: "material" }),
      providerEconomics: economics({
        estimate: recoveryEstimate({
          estimatedInputTokens: 900,
          estimatedOutputTokens: 200,
          estimatedReasoningTokens: 100,
          estimatedLatencyMs: 2_000,
        }),
      }),
    }));
    const expensive = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ expectedImpact: "material" }),
      providerEconomics: economics({
        estimate: recoveryEstimate({
          estimatedInputTokens: 3_200,
          estimatedOutputTokens: 700,
          estimatedReasoningTokens: 900,
          estimatedLatencyMs: 40_000,
        }),
      }),
    }));

    assert.strictEqual(cheap.disposition, "allow");
    assert.strictEqual(cheap.economics.admission, "within_threshold");
    assert.ok(
      cheap.reasonCodes.includes("provider_economic_threshold_passed"),
    );
    assert.strictEqual(expensive.disposition, "deny");
    assert.strictEqual(expensive.economics.admission, "threshold_exceeded");
    assert.deepStrictEqual(expensive.economics.exceededMetrics, [
      "uncached_input",
      "output",
      "reasoning",
      "latency",
    ]);
    assert.ok(
      expensive.reasonCodes.includes("provider_economic_threshold_exceeded"),
    );
    assert.deepStrictEqual(cheap.sufficiency, expensive.sufficiency);
  });

  test("never lets an economic threshold deny required evidence", () => {
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      providerEconomics: economics({
        estimate: recoveryEstimate({
          estimatedAdditionalCalls: 2,
          estimatedInputTokens: 8_000,
          estimatedOutputTokens: 2_000,
          estimatedReasoningTokens: 3_000,
          estimatedLatencyMs: 90_000,
        }),
      }),
    }));

    assert.strictEqual(recommendation.disposition, "allow");
    assert.strictEqual(recommendation.economics.admission, "required_evidence");
    assert.deepStrictEqual(recommendation.economics.exceededMetrics, [
      "calls",
      "uncached_input",
      "output",
      "reasoning",
      "latency",
    ]);
    assert.ok(
      recommendation.reasonCodes.includes(
        "required_evidence_bypasses_economic_threshold",
      ),
    );
  });

  test("does not invent cache or reasoning savings when unavailable", () => {
    const input = gapInput({
      proposal: proposal({ expectedImpact: "material" }),
      providerEconomics: economics({
        profile: economicProfile({
          availability: {
            inputTokens: "reported",
            outputTokens: "reported",
            reasoningTokens: "unavailable",
            latency: "reported",
            cachedInputTokens: "unavailable",
          },
          materialRecoveryThresholds: {
            maxAdditionalCalls: 1,
            maxUncachedInputTokens: 1_000,
            maxOutputTokens: 500,
            maxReasoningTokens: "unavailable",
            maxLatencyMs: 5_000,
          },
        }),
        estimate: recoveryEstimate({
          estimatedInputTokens: 1_001,
          estimatedCachedInputTokens: "unavailable",
          estimatedReasoningTokens: "unavailable",
          estimatedLatencyMs: 4_000,
        }),
      }),
    });
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(input);

    assert.strictEqual(recommendation.disposition, "deny");
    assert.strictEqual(
      recommendation.economics.cacheTreatment,
      "unavailable_no_discount",
    );
    assert.strictEqual(
      recommendation.economics.assessedUncachedInputTokens,
      1_001,
    );
    assert.deepStrictEqual(recommendation.economics.exceededMetrics, [
      "uncached_input",
    ]);
  });

  test("loads versioned DeepSeek and Z.AI profiles from measured public telemetry", () => {
    const profiles = loadEconomicProfiles();
    const deepseek = profiles.find((profile) =>
      profile.profileId === "deepseek-v4-flash-sparse-v1"
    );
    const zai = profiles.find((profile) =>
      profile.profileId === "zai-glm-5.3-flash-sparse-negative-v1"
    );

    assert.ok(deepseek);
    assert.ok(zai);
    const deepseekRecommendation = selectNavBrainAdaptiveEvidencePolicy(
      gapInput({
        proposal: proposal({ expectedImpact: "material" }),
        providerEconomics: economics({
          profile: deepseek,
          estimate: recoveryEstimate({
            estimatedInputTokens: 2_000,
            estimatedOutputTokens: 260,
            estimatedReasoningTokens: "unavailable",
            estimatedLatencyMs: 1_800,
          }),
        }),
      }),
    );
    const zaiRecommendation = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ expectedImpact: "material" }),
      providerEconomics: economics({
        profile: zai,
        estimate: recoveryEstimate({
          estimatedInputTokens: 2_985,
          estimatedOutputTokens: 438,
          estimatedReasoningTokens: 131,
          estimatedLatencyMs: 10_600,
        }),
      }),
    }));

    assert.strictEqual(deepseekRecommendation.disposition, "allow");
    assert.strictEqual(deepseekRecommendation.economics.admission, "within_threshold");
    assert.strictEqual(zaiRecommendation.disposition, "allow");
    assert.strictEqual(zaiRecommendation.economics.admission, "within_threshold");
    assert.strictEqual(deepseek?.source.sampleCount, 12);
    assert.strictEqual(zai?.source.sampleCount, 3);
  });

  test("uses only reported cache tokens to reduce assessed input", () => {
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ expectedImpact: "material" }),
      providerEconomics: economics({
        profile: economicProfile({
          availability: {
            inputTokens: "reported",
            outputTokens: "reported",
            reasoningTokens: "reported",
            latency: "reported",
            cachedInputTokens: "reported",
          },
          materialRecoveryThresholds: {
            maxAdditionalCalls: 1,
            maxUncachedInputTokens: 1_000,
            maxOutputTokens: 600,
            maxReasoningTokens: 400,
            maxLatencyMs: 20_000,
          },
        }),
        estimate: recoveryEstimate({
          estimatedInputTokens: 1_500,
          estimatedCachedInputTokens: 600,
          estimatedReasoningTokens: 300,
          estimatedLatencyMs: 10_000,
        }),
      }),
    }));

    assert.strictEqual(recommendation.disposition, "allow");
    assert.strictEqual(
      recommendation.economics.cacheTreatment,
      "reported_discount",
    );
    assert.strictEqual(
      recommendation.economics.assessedUncachedInputTokens,
      900,
    );
  });

  test("allows recovery that targets a public mandatory gap", () => {
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(gapInput());

    assert.strictEqual(recommendation.disposition, "allow");
    assert.strictEqual(
      recommendation.selectedRepresentation,
      "literal_recovery",
    );
    assert.deepStrictEqual(recommendation.selectedReferenceIds, ["R-method"]);
    assert.ok(recommendation.reasonCodes.includes("mandatory_gap"));
    assert.ok(recommendation.reasonCodes.includes("recovery_allowed"));
  });

  test("narrows an over-broad request to the smallest complete public option", () => {
    const input = gapInput({
      proposal: proposal({ referenceIds: ["R-type", "R-method"] }),
      recoveryOptions: [
        recoveryOption("combined", {
          referenceIds: ["R-type", "R-method"],
          coverage: "complete",
          estimatedProjectedChars: 900,
        }),
        recoveryOption("method-only", {
          referenceIds: ["R-method"],
          coverage: "complete",
          estimatedProjectedChars: 420,
        }),
        recoveryOption("a-method-only-expensive", {
          referenceIds: ["R-method"],
          coverage: "complete",
          estimatedProjectedChars: 620,
        }),
        recoveryOption("type-only", {
          referenceIds: ["R-type"],
          coverage: "partial",
          estimatedProjectedChars: 260,
        }),
      ],
    });
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(input);

    assert.strictEqual(recommendation.disposition, "narrow");
    assert.deepStrictEqual(recommendation.requestedReferenceIds, [
      "R-type",
      "R-method",
    ]);
    assert.deepStrictEqual(recommendation.selectedReferenceIds, ["R-method"]);
    assert.strictEqual(recommendation.selectedRecoveryOptionId, "method-only");
    assert.ok(recommendation.reasonCodes.includes("recovery_narrowed"));
    assert.ok(
      recommendation.reasonCodes.includes("smallest_complete_reference_set"),
    );
  });

  test("requires a complete public option before narrowing multiple references", () => {
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ referenceIds: ["R-type", "R-method"] }),
      recoveryOptions: [recoveryOption("partial", {
        referenceIds: ["R-type"],
        coverage: "partial",
      })],
    }));

    assert.strictEqual(recommendation.disposition, "deny");
    assert.ok(
      recommendation.reasonCodes.includes("no_complete_recovery_option"),
    );

    const outsideProposal = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ referenceIds: ["R-method"] }),
      recoveryOptions: [recoveryOption("unrequested", {
        referenceIds: ["R-type"],
        coverage: "complete",
      })],
    }));
    assert.strictEqual(outsideProposal.disposition, "deny");
    assert.deepStrictEqual(outsideProposal.selectedReferenceIds, []);
  });

  test("requires required impact and a remaining blocker for second recovery", () => {
    const weak = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ expectedImpact: "material" }),
      completedRecoveries: 1,
    }));
    assert.strictEqual(weak.disposition, "deny");
    assert.ok(
      weak.reasonCodes.includes("second_recovery_requires_required_impact"),
    );

    const required = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      completedRecoveries: 1,
    }));
    assert.strictEqual(required.disposition, "allow");
    assert.ok(
      required.reasonCodes.includes(
        "second_recovery_allowed_for_remaining_blocker",
      ),
    );

    const noBlocker = selectNavBrainAdaptiveEvidencePolicy(sufficientInput({
      proposal: proposal({
        target: { kind: "support", id: "S-D1" },
        referenceIds: ["R-D1"],
      }),
      completedRecoveries: 1,
    }));
    assert.strictEqual(noBlocker.disposition, "deny");
    assert.ok(noBlocker.reasonCodes.includes("decision_sufficient"));
  });

  test("denies a proposal that does not target the actual blocker", () => {
    const input = gapInput({
      proposal: proposal({
        target: { kind: "requirement", id: "Q-unrelated" },
      }),
    });
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(input);

    assert.strictEqual(recommendation.disposition, "deny");
    assert.ok(
      recommendation.reasonCodes.includes("proposal_does_not_target_blocker"),
    );
  });

  test("denies unknown or stale references before considering materiality", () => {
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      proposal: proposal({ referenceIds: ["R-unknown"] }),
    }));

    assert.strictEqual(recommendation.disposition, "deny");
    assert.ok(
      recommendation.reasonCodes.includes("unknown_or_stale_reference"),
    );
  });

  test("allows an explicit edit or verification literal need", () => {
    const input = sufficientInput({
      task: {
        taskKind: "mutation",
        risk: "medium",
        reversibility: "reversible",
        literalNeed: "exact_edit",
      },
      proposal: proposal({
        target: { kind: "literal_need", id: "edit-location" },
        referenceIds: ["R-D1"],
        expectedImpact: "required",
      }),
    });
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(input);

    assert.strictEqual(recommendation.disposition, "allow");
    assert.ok(recommendation.reasonCodes.includes("exact_literal_need"));
  });

  test("rejects private evaluator fields and exhausted recovery budgets", () => {
    const polluted = structuredClone(sufficientInput()) as unknown as
      Record<string, unknown>;
    polluted.evaluator = { requiredReferenceIds: ["R-D1"] };
    assert.throws(
      () => selectNavBrainAdaptiveEvidencePolicy(
        polluted as unknown as NavBrainAdaptiveEvidencePolicyInput,
      ),
      /unexpected field evaluator/,
    );

    const optionPolluted = structuredClone(gapInput({
      recoveryOptions: [recoveryOption("public-option")],
    })) as unknown as Record<string, unknown>;
    const options = optionPolluted.recoveryOptions as Array<
      Record<string, unknown>
    >;
    options[0].requiredByEvaluator = true;
    assert.throws(
      () => selectNavBrainAdaptiveEvidencePolicy(
        optionPolluted as unknown as NavBrainAdaptiveEvidencePolicyInput,
      ),
      /unexpected field requiredByEvaluator/,
    );

    const exhausted = selectNavBrainAdaptiveEvidencePolicy(gapInput({
      completedRecoveries: 1,
      maximumRecoveries: 1,
    }));
    assert.strictEqual(exhausted.disposition, "deny");
    assert.ok(
      exhausted.reasonCodes.includes("recovery_budget_exhausted"),
    );
  });
});

function sufficientInput(overrides?: {
  proposal?: NavBrainAdaptiveRecoveryProposal;
  providerEconomics?: NavBrainAdaptiveProviderEconomics;
  task?: NavBrainAdaptiveEvidencePolicyInput["task"];
  completedRecoveries?: number;
}): NavBrainAdaptiveEvidencePolicyInput {
  let session = createNavBrainActivationSession({
    id: "AS-sufficient-policy",
    decisions: [supportedDecision()],
  });
  session = step(session, "D1", { type: "context_loaded" });
  return createNavBrainAdaptiveEvidencePolicyInput({
    session,
    decisionId: "D1",
    checkpointFreshness: "fresh",
    proposal: overrides?.proposal ?? proposal({
      target: { kind: "support", id: "S-D1" },
      referenceIds: ["R-D1"],
      expectedImpact: "material",
    }),
    retrieval: {
      candidateCount: 15,
      locatorChars: 2_700,
      estimatedSnippetChars: 10_000,
      relevanceConcentration: "sparse",
    },
    task: overrides?.task ?? {
      taskKind: "answer",
      risk: "low",
      reversibility: "reversible",
      literalNeed: "none",
    },
    completedRecoveries: overrides?.completedRecoveries ?? 0,
    maximumRecoveries: 3,
    providerEconomics: overrides?.providerEconomics ?? economics(),
  });
}

function gapInput(overrides?: {
  proposal?: NavBrainAdaptiveRecoveryProposal;
  recoveryOptions?: NavBrainAdaptiveRecoveryOption[];
  completedRecoveries?: number;
  maximumRecoveries?: number;
  providerEconomics?: NavBrainAdaptiveProviderEconomics;
}): NavBrainAdaptiveEvidencePolicyInput {
  return createNavBrainAdaptiveEvidencePolicyInput({
    session: gapSession(),
    decisionId: "D-gap",
    checkpointFreshness: "unavailable",
    proposal: overrides?.proposal ?? proposal(),
    recoveryOptions: overrides?.recoveryOptions,
    retrieval: {
      candidateCount: 15,
      locatorChars: 2_700,
      estimatedSnippetChars: 10_000,
      relevanceConcentration: "sparse",
    },
    task: {
      taskKind: "mutation",
      risk: "medium",
      reversibility: "reversible",
      literalNeed: "none",
    },
    completedRecoveries: overrides?.completedRecoveries ?? 0,
    maximumRecoveries: overrides?.maximumRecoveries ?? 3,
    providerEconomics: overrides?.providerEconomics ?? economics(),
  });
}

function recoveryOption(
  id: string,
  overrides?: Partial<NavBrainAdaptiveRecoveryOption>,
): NavBrainAdaptiveRecoveryOption {
  return {
    id,
    target: { kind: "gap", id: "G-method" },
    referenceIds: ["R-method"],
    coverage: "complete",
    estimatedProjectedChars: 500,
    ...overrides,
  };
}

function proposal(
  overrides?: Partial<NavBrainAdaptiveRecoveryProposal>,
): NavBrainAdaptiveRecoveryProposal {
  return {
    id: "P-recovery",
    representation: "literal_recovery",
    target: { kind: "gap", id: "G-method" },
    referenceIds: ["R-method"],
    expectedImpact: "required",
    ...overrides,
  };
}

function economics(overrides?: {
  profile?: NavBrainAdaptiveProviderEconomicProfile;
  estimate?: NavBrainAdaptiveRecoveryCostEstimate;
}): NavBrainAdaptiveProviderEconomics {
  return {
    profile: overrides?.profile ?? economicProfile(),
    estimate: overrides?.estimate ?? recoveryEstimate(),
  };
}

function economicProfile(
  overrides?: Partial<NavBrainAdaptiveProviderEconomicProfile>,
): NavBrainAdaptiveProviderEconomicProfile {
  return {
    schemaVersion: 1,
    profileId: "zai-sparse-v1",
    revision: 1,
    providerId: "zai",
    modelId: "glm",
    source: {
      protocolVersion: "navbrain-dense-sparse-matrix-v1",
      batchIds: ["main-matrix-zai-20260922-v3"],
      sampleCount: 12,
      thresholdBasis: "raw_followup_median_ceiling",
    },
    availability: {
      inputTokens: "reported",
      outputTokens: "reported",
      reasoningTokens: "reported",
      latency: "reported",
      cachedInputTokens: "unavailable",
    },
    materialRecoveryThresholds: {
      maxAdditionalCalls: 1,
      maxUncachedInputTokens: 3_000,
      maxOutputTokens: 600,
      maxReasoningTokens: 400,
      maxLatencyMs: 20_000,
    },
    ...overrides,
  };
}

function recoveryEstimate(
  overrides?: Partial<NavBrainAdaptiveRecoveryCostEstimate>,
): NavBrainAdaptiveRecoveryCostEstimate {
  return {
    estimatedAdditionalCalls: 1,
    estimatedInputTokens: 1_500,
    estimatedCachedInputTokens: "unavailable",
    estimatedOutputTokens: 300,
    estimatedReasoningTokens: 1_100,
    estimatedLatencyMs: 47_400,
    ...overrides,
  };
}

function loadEconomicProfiles(): NavBrainAdaptiveProviderEconomicProfile[] {
  const fixturePath = path.resolve(
    __dirname,
    "../../scripts/test/fixtures/navbrain-discovery/adaptive-provider-economic-profiles.json",
  );
  const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as {
    schemaVersion: number;
    profiles: NavBrainAdaptiveProviderEconomicProfile[];
  };
  assert.strictEqual(fixture.schemaVersion, 1);
  return fixture.profiles;
}

function gapSession(): NavBrainActivationSession {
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
    }, {
      id: "R-type",
      path: "src/authTypes.ts",
      startLine: 1,
      endLine: 30,
      sourceVersion: "sha-type-v1",
      validity: "valid",
    }],
  });
  let session = createNavBrainActivationSession({
    id: "AS-gap-policy",
    decisions: [decision],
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

function supportedDecision(): NavBrainDecisionAggregate {
  return createNavBrainDecisionAggregate({
    id: "D1",
    objective: "Answer from current support.",
    requirements: [{
      id: "Q-D1",
      decisionId: "D1",
      description: "Current contract is required.",
      required: true,
      status: "satisfied",
      supportIds: ["S-D1"],
    }],
    references: [{
      id: "R-D1",
      path: "src/contracts.ts",
      startLine: 1,
      endLine: 24,
      sourceVersion: "sha-D1-v1",
      validity: "valid",
    }],
    observations: [{
      id: "O-D1",
      referenceId: "R-D1",
      path: "src/contracts.ts",
      sourceVersion: "sha-D1-v1",
      validity: "valid",
    }],
    supports: [{
      id: "S-D1",
      decisionId: "D1",
      claim: "The current contract is supported.",
      observationIds: ["O-D1"],
      satisfiesRequirementIds: ["Q-D1"],
      resolvesGapIds: [],
      supersedesSupportIds: [],
      validity: "valid",
    }],
  });
}

function step(
  session: NavBrainActivationSession,
  decisionId: string,
  event: NavBrainDecisionEvent,
): NavBrainActivationSession {
  return transitionNavBrainActivationDecision({ session, decisionId, event });
}
