import * as assert from "assert";
import {
  NavBrainAdaptiveProviderEconomicProfile,
} from "./navBrainAdaptiveEvidencePolicyHarness";
import {
  buildLivePolicyInput,
  createNavBrainAdaptiveEvidenceRecoveryController,
} from "./navBrainAdaptiveEvidenceLiveHarness";
import {
  NavBrainEvidenceRecoveryControlRequest,
} from "./navBrainEvidenceLifetimeHarness";

suite("NavBrain adaptive evidence live controller", () => {
  test("denies cautious literal recovery when the fresh checkpoint is sufficient", () => {
    const controller = createNavBrainAdaptiveEvidenceRecoveryController(config());
    const result = controller(request({ uncoveredIdentifiers: [] }));

    assert.strictEqual(result.disposition, "deny");
    assert.deepStrictEqual(result.selectedPaths, []);
    assert.ok(result.reasonCodes.includes("decision_sufficient"));
    assert.ok(result.reasonCodes.includes("recovery_denied"));
  });

  test("narrows a mandatory lexical gap to the smallest exact current source", () => {
    const controller = createNavBrainAdaptiveEvidenceRecoveryController(config());
    const result = controller(request({
      uncoveredIdentifiers: ["requiresSecondFactor"],
    }));

    assert.strictEqual(result.disposition, "narrow");
    assert.deepStrictEqual(result.selectedPaths, ["src/auth/authService.ts"]);
    assert.ok(result.reasonCodes.includes("mandatory_gap"));
    assert.ok(result.reasonCodes.includes("recovery_narrowed"));
  });

  test("builds evaluator-free sufficiency and recovery options from public state", () => {
    const input = buildLivePolicyInput(config(), request({
      uncoveredIdentifiers: ["requiresSecondFactor"],
    }));

    assert.strictEqual(input.decision.sufficiency.result, "insufficient");
    assert.deepStrictEqual(
      input.decision.sufficiency.openMandatoryGapIds,
      ["gap-requiressecondfactor"],
    );
    assert.deepStrictEqual(
      input.recoveryOptions.map((option) => option.referenceIds),
      [["src/auth/authService.ts"]],
    );
    assert.strictEqual(input.providerEconomics.profile.profileId, "test-profile");
  });
});

function config() {
  return {
    policyRevision: 3 as const,
    profile: profile(),
    recoveryEstimate: {
      estimatedAdditionalCalls: 1,
      estimatedInputTokens: 2_000,
      estimatedCachedInputTokens: "unavailable" as const,
      estimatedOutputTokens: 300,
      estimatedReasoningTokens: "unavailable" as const,
      estimatedLatencyMs: 2_000,
    },
    locatorChars: 2_700,
    estimatedSnippetChars: 10_000,
    maximumRecoveries: 3,
  };
}

function profile(): NavBrainAdaptiveProviderEconomicProfile {
  return {
    schemaVersion: 1,
    profileId: "test-profile",
    revision: 1,
    providerId: "deepseek",
    modelId: "deepseek-v4-flash",
    source: {
      protocolVersion: "navbrain-dense-sparse-matrix-v1",
      batchIds: ["test-batch"],
      sampleCount: 12,
      thresholdBasis: "raw_followup_median_ceiling",
    },
    availability: {
      inputTokens: "reported",
      outputTokens: "reported",
      reasoningTokens: "unavailable",
      latency: "reported",
      cachedInputTokens: "unavailable",
    },
    materialRecoveryThresholds: {
      maxAdditionalCalls: 1,
      maxUncachedInputTokens: "unavailable",
      maxOutputTokens: 261,
      maxReasoningTokens: "unavailable",
      maxLatencyMs: 1_840,
    },
  };
}

function request(overrides: {
  uncoveredIdentifiers: string[];
}): NavBrainEvidenceRecoveryControlRequest {
  const authTypes = {
    rank: 1,
    relativePath: "src/auth/authTypes.ts",
    startLine: 1,
    endLine: 10,
    sourceVersion: "types-v1",
    matchedTerms: ["AuthResult"],
    content: "export type AuthResult = { requiresMfa: boolean };",
  };
  const authService = {
    rank: 2,
    relativePath: "src/auth/authService.ts",
    startLine: 1,
    endLine: 10,
    sourceVersion: "service-v1",
    matchedTerms: ["requiresSecondFactor"],
    content:
      "export async function requiresSecondFactor() { return result.requiresMfa; }",
  };
  return {
    call: {
      id: "call-1",
      name: "evidence.recoverSources",
      input: {
        paths: [authTypes.relativePath, authService.relativePath],
      },
    },
    checkpoint: {
      schemaVersion: 3,
      protocolVersion: "navbrain-adaptive-evidence-v1",
      closedDecisionId: "acquire-auth-result-contract",
      sourceSetFingerprint: "source-set",
      claim: {
        id: "claim-auth",
        text: "Rejected AuthResult has requiresMfa false.",
        authority: "derived-from-current-source",
        validity: "valid",
        supportIds: ["observation-1", "observation-2"],
      },
      observations: [authTypes, authService].map((candidate) => ({
        id: `observation-${candidate.rank}`,
        path: candidate.relativePath,
        startLine: candidate.startLine,
        endLine: candidate.endLine,
        sourceVersion: candidate.sourceVersion,
        supportSummary: `Support from ${candidate.relativePath}`,
        validity: "valid" as const,
        lifetime: "consumed-reference" as const,
      })),
      uncertainties: [],
      selectivity: {
        candidateCount: 15,
        acquiredCandidateCount: 2,
        avoidedCandidateCount: 13,
        acquisitionRatio: 2 / 15,
      },
    },
    prepared: {
      schemaVersion: 1,
      caseId: "auth-result-contract",
      query: "auth",
      question: "Explain auth.",
      variant: "locators",
      sourceSetFingerprint: "source-set",
      initialContext: "locators",
      candidates: [authTypes, authService],
      requiredPaths: [authTypes.relativePath, authService.relativePath],
      answerAssertions: [],
    },
    uncoveredIdentifiers: overrides.uncoveredIdentifiers,
    deliveredPaths: [],
    completedRecoveryCount: 0,
  };
}
