import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import {
  NavBrainAdaptiveReplayEvaluatorFixture,
  NavBrainAdaptiveReplayPublicFixture,
  runNavBrainAdaptiveRecoveryReplay,
} from "./navBrainAdaptiveRecoveryReplayHarness";

suite("NavBrain adaptive recovery replay", () => {
  test("replays the three recorded negative Z.AI cells without provider calls", () => {
    const publicFixture = loadPublicFixture();
    const evaluatorFixture = loadEvaluatorFixture();
    const economicProfiles = loadJson<{
      profiles: NavBrainAdaptiveReplayPublicFixture["cells"][number]["policyInput"]["providerEconomics"]["profile"][];
    }>("adaptive-provider-economic-profiles.json");
    const zaiProfile = economicProfiles.profiles.find((profile) =>
      profile.profileId === "zai-glm-5.3-flash-sparse-negative-v1"
    );
    const serializedPublicFixture = JSON.stringify(publicFixture);

    assert.ok(!serializedPublicFixture.includes("expectedDisposition"));
    assert.ok(!serializedPublicFixture.includes("expectedSelectedReferenceIds"));
    assert.ok(!serializedPublicFixture.includes("requiredCitationPaths"));
    assert.ok(!serializedPublicFixture.includes("answerAssertions"));
    assert.ok(zaiProfile);
    for (const cell of publicFixture.cells) {
      assert.deepStrictEqual(
        cell.policyInput.providerEconomics.profile,
        zaiProfile,
      );
    }

    const result = runNavBrainAdaptiveRecoveryReplay({
      publicFixture,
      evaluatorFixture,
    });

    assert.strictEqual(result.passed, true);
    assert.deepStrictEqual(
      result.cells.map((cell) => cell.recommendation.disposition),
      ["narrow", "deny", "deny"],
    );
    assert.deepStrictEqual(
      result.cells[0].recommendation.selectedReferenceIds,
      ["src/auth/authService.ts"],
    );
    assert.deepStrictEqual(result.cells[0].suppressedReferenceIds, [
      "src/auth/authTypes.ts",
    ]);
    assert.deepStrictEqual(result.cells[1].recommendation.selectedReferenceIds, []);
    assert.deepStrictEqual(result.cells[2].recommendation.selectedReferenceIds, []);
    assert.ok(result.cells.every((cell) => cell.evaluation.passed));
    assert.ok(result.cells.every((cell) => cell.evaluation.semanticQualityPassed));
    assert.ok(result.cells.every((cell) => cell.evaluation.provenancePassed));
    assert.ok(
      result.cells.every((cell) =>
        cell.evaluation.currentSourceDisciplinePassed
      ),
    );
    assert.deepStrictEqual(result.totals, {
      cells: 3,
      deniedRecoveries: 2,
      narrowedRecoveries: 1,
      selectedReferences: 1,
      suppressedReferences: 4,
      avoidedLiteralChars: 2677,
      avoidedRecoveryUsage: {
        calls: 2,
        requestChars: 19943,
        inputTokens: 4479,
        outputTokens: 1151,
        reasoningTokens: 380,
        providerDurationMs: 27396,
      },
    });
    assert.deepStrictEqual(result.authority, {
      evaluatorAppliedAfterPolicy: true,
      replayOnly: true,
      providerCalls: 0,
      productionChanges: false,
    });
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.cells));
    assert.ok(Object.isFrozen(result.cells[0].recommendation));
  });

  test("reports evaluator disagreement without changing the policy output", () => {
    const publicFixture = loadPublicFixture();
    const evaluatorFixture = loadEvaluatorFixture();
    const baseline = runNavBrainAdaptiveRecoveryReplay({
      publicFixture,
      evaluatorFixture,
    });
    const tampered = structuredClone(evaluatorFixture);
    tampered.cells[0].expectedDisposition = "allow";

    const replay = runNavBrainAdaptiveRecoveryReplay({
      publicFixture,
      evaluatorFixture: tampered,
    });

    assert.strictEqual(replay.passed, false);
    assert.strictEqual(replay.cells[0].evaluation.dispositionPassed, false);
    assert.deepStrictEqual(
      replay.cells[0].recommendation,
      baseline.cells[0].recommendation,
    );
  });

  test("rejects evaluator-only fields leaked into the public policy input", () => {
    const publicFixture = loadPublicFixture() as unknown as Record<
      string,
      unknown
    >;
    const cells = publicFixture.cells as Array<Record<string, unknown>>;
    const policyInput = cells[0].policyInput as Record<string, unknown>;
    policyInput.evaluator = { expectedDisposition: "narrow" };

    assert.throws(
      () => runNavBrainAdaptiveRecoveryReplay({
        publicFixture: publicFixture as unknown as
          NavBrainAdaptiveReplayPublicFixture,
        evaluatorFixture: loadEvaluatorFixture(),
      }),
      /unexpected field evaluator/,
    );
  });
});

function loadPublicFixture(): NavBrainAdaptiveReplayPublicFixture {
  return loadJson<NavBrainAdaptiveReplayPublicFixture>(
    "adaptive-recovery-replay.public.json",
  );
}

function loadEvaluatorFixture(): NavBrainAdaptiveReplayEvaluatorFixture {
  return loadJson<NavBrainAdaptiveReplayEvaluatorFixture>(
    "adaptive-recovery-replay.evaluator.json",
  );
}

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(fixturePath(fileName), "utf8")) as T;
}

function fixturePath(fileName: string): string {
  return path.resolve(
    __dirname,
    "../../scripts/test/fixtures/navbrain-discovery",
    fileName,
  );
}
