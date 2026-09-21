import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { AIChatRequest, AIMessage, AIProvider } from "../providers/aiProvider";
import {
  NAVBRAIN_EVIDENCE_TOOL_NAME,
  NavBrainEvidenceAnswer,
  evaluateNavBrainEvidenceRun,
  prepareNavBrainEvidenceCase,
  runNavBrainEvidenceSession,
} from "./navBrainEvidenceAcquisitionHarness";
import {
  buildNavBrainEvidenceCheckpointProjection,
  compareNavBrainEvidenceRetention,
  createNavBrainEvidenceCheckpoint,
  measureNavBrainEvidenceSelectivity,
  reconcileNavBrainEvidenceCheckpoint,
  runNavBrainEvidenceLifetimeFork,
} from "./navBrainEvidenceLifetimeHarness";
import { NavBrainDiscoveryFixtureDefinition } from "./navBrainDiscoveryEvaluation";

suite("NavBrain evidence lifetime experiment", () => {
  const fixture = loadFixture();

  test("compacts an accepted locator decision into a recoverable checkpoint", async () => {
    const prepared = prepareAuthCase(fixture);
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      {
        content: "",
        reasoningContent: "transient-reasoning-must-expire",
        toolCalls: [{
          id: "raw-read-turn-must-expire",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(answer) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);

    const checkpoint = createNavBrainEvidenceCheckpoint({
      prepared,
      run,
      evaluation,
      closedDecisionId: "understand-auth-contract",
    });

    assert.strictEqual(checkpoint.claim.validity, "valid");
    assert.strictEqual(checkpoint.claim.authority, "derived-from-current-source");
    assert.deepStrictEqual(
      checkpoint.observations.map((observation) => observation.path),
      prepared.requiredPaths,
    );
    assert.ok(checkpoint.observations.every((observation) =>
      observation.lifetime === "consumed-reference"
    ));
    assert.deepStrictEqual(checkpoint.selectivity, {
      candidateCount: 3,
      acquiredCandidateCount: 2,
      avoidedCandidateCount: 1,
      acquisitionRatio: 2 / 3,
    });

    const serialized = JSON.stringify(checkpoint);
    assert.ok(!serialized.includes("transient-reasoning-must-expire"));
    assert.ok(!serialized.includes("raw-read-turn-must-expire"));
    assert.ok(!serialized.includes("credentials.email.trim"));
    assert.ok(serialized.includes(prepared.requiredPaths[0]));
    assert.ok(serialized.includes(prepared.requiredPaths[1]));
  });

  test("projects a smaller next-decision prompt without raw evidence replay", async () => {
    const prepared = prepareAuthCase(fixture);
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "read-auth-contract",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(answer) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);
    const checkpoint = createNavBrainEvidenceCheckpoint({
      prepared,
      run,
      evaluation,
      closedDecisionId: "understand-auth-contract",
    });
    const nextDecision =
      "Decide whether requiresSecondFactor returns true for a rejected result.";
    const projection = buildNavBrainEvidenceCheckpointProjection({
      checkpoint,
      nextDecision,
    });
    const rawReplayMessages: AIMessage[] = [
      { role: "system", content: "original evidence instruction" },
      {
        role: "user",
        content: `Question: ${prepared.question}\n\n${prepared.initialContext}`,
      },
      {
        role: "assistant",
        content: "",
        reasoningContent: "raw-reasoning-sentinel",
        toolCalls: [{
          id: "read-auth-contract",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      {
        role: "tool",
        name: NAVBRAIN_EVIDENCE_TOOL_NAME,
        toolCallId: "read-auth-contract",
        content: prepared.candidates
          .filter((candidate) => requiredRanks(prepared).includes(candidate.rank))
          .map((candidate) => candidate.content)
          .join("\n"),
      },
      { role: "assistant", content: JSON.stringify(answer) },
      { role: "user", content: nextDecision },
    ];
    const comparison = compareNavBrainEvidenceRetention({
      rawReplayMessages,
      checkpointProjection: projection,
    });
    const projected = JSON.stringify(projection.messages);

    assert.ok(comparison.characterReduction > 0.4);
    assert.ok(!projected.includes("raw-reasoning-sentinel"));
    assert.ok(!projected.includes("read-auth-contract"));
    assert.ok(!projected.includes("credentials.email.trim"));
    assert.ok(projected.includes(answer.answer));
    assert.ok(projected.includes(prepared.requiredPaths[0]));
    assert.ok(projected.includes("Literal evidence is not active"));
  });

  test("forks one accepted acquisition into raw replay and checkpoint decisions", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const followUpAnswer: NavBrainEvidenceAnswer = {
      answer: "requiresSecondFactor returns false for a rejected AuthResult because rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        reasoningContent: "fork-only-transient-reasoning",
        toolCalls: [{
          id: "fork-read-auth",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(followUpAnswer) },
      { content: JSON.stringify(followUpAnswer) },
    ], requests);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      followUp: {
        id: "rejected-second-factor",
        question:
          "Decide whether requiresSecondFactor returns true or false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected"],
        }],
      },
      branchOrder: ["checkpoint", "raw-replay"],
    });

    assert.strictEqual(result.providerCalls, 4);
    assert.strictEqual(result.rawReplay.evaluation.passed, true);
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
    assert.ok(result.retention.characterReduction > 0.4);
    assert.strictEqual(requests.length, 4);
    const checkpointRequest = JSON.stringify(requests[2].messages);
    const rawRequest = JSON.stringify(requests[3].messages);
    assert.ok(rawRequest.includes("fork-only-transient-reasoning"));
    assert.ok(rawRequest.includes("fork-read-auth"));
    assert.ok(rawRequest.includes("credentials.email.trim"));
    assert.ok(!checkpointRequest.includes("fork-only-transient-reasoning"));
    assert.ok(!checkpointRequest.includes("fork-read-auth"));
    assert.ok(!checkpointRequest.includes("credentials.email.trim"));
    assert.ok(checkpointRequest.includes(phaseOneAnswer.answer));
    assert.ok(!JSON.stringify(result).includes("fork-only-transient-reasoning"));
  });

  test("does not promote a failed or unacquired decision", async () => {
    const prepared = prepareAuthCase(fixture);
    const provider = sequenceProvider([
      { content: JSON.stringify(authAnswer(prepared)) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);

    assert.strictEqual(evaluation.passed, false);
    assert.throws(
      () => createNavBrainEvidenceCheckpoint({
        prepared,
        run,
        evaluation,
        closedDecisionId: "unsupported-decision",
      }),
      /completed, accepted evidence decision/,
    );
  });

  test("marks supported claims for revalidation when a source version changes", async () => {
    const prepared = prepareAuthCase(fixture);
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "read-auth-contract",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(answer) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);
    const checkpoint = createNavBrainEvidenceCheckpoint({
      prepared,
      run,
      evaluation,
      closedDecisionId: "understand-auth-contract",
    });
    const currentVersions = Object.fromEntries(
      checkpoint.observations.map((observation) => [
        observation.path.toLowerCase(),
        observation.sourceVersion,
      ]),
    );
    currentVersions[checkpoint.observations[0].path.toLowerCase()] = "changed";

    const reconciled = reconcileNavBrainEvidenceCheckpoint(
      checkpoint,
      currentVersions,
    );

    assert.strictEqual(checkpoint.claim.validity, "valid");
    assert.strictEqual(reconciled.claim.validity, "needs_revalidation");
    assert.strictEqual(reconciled.observations[0].validity, "stale");
    assert.strictEqual(reconciled.observations[1].validity, "valid");
    assert.throws(
      () => buildNavBrainEvidenceCheckpointProjection({
        checkpoint: reconciled,
        nextDecision: "Use the old claim.",
      }),
      /needs revalidation/,
    );
  });

  test("measures dense and sparse selectivity without conflating retention", () => {
    const dense = measureNavBrainEvidenceSelectivity(3, [1, 2]);
    const sparse = measureNavBrainEvidenceSelectivity(15, [2, 11]);

    assert.deepStrictEqual(dense, {
      candidateCount: 3,
      acquiredCandidateCount: 2,
      avoidedCandidateCount: 1,
      acquisitionRatio: 2 / 3,
    });
    assert.deepStrictEqual(sparse, {
      candidateCount: 15,
      acquiredCandidateCount: 2,
      avoidedCandidateCount: 13,
      acquisitionRatio: 2 / 15,
    });
  });
});

function prepareAuthCase(fixture: ReturnType<typeof loadFixture>) {
  return prepareNavBrainEvidenceCase(
    fixture.definition,
    fixture.files,
    "auth-result-contract",
    "locators",
  );
}

function requiredRanks(prepared: ReturnType<typeof prepareAuthCase>): number[] {
  return prepared.candidates
    .filter((candidate) => prepared.requiredPaths.includes(candidate.relativePath))
    .map((candidate) => candidate.rank);
}

function authAnswer(
  prepared: ReturnType<typeof prepareAuthCase>,
): NavBrainEvidenceAnswer {
  return {
    answer: "AuthResult has authenticated, mfa-required, and rejected variants. requiresMfa is true only for mfa-required and false for rejected. AuthService trims and lowercases the email, calls the gateway, records the outcome in the audit, and returns the result.",
    evidence: prepared.requiredPaths.map((requiredPath) => {
      const candidate = prepared.candidates.find((item) =>
        item.relativePath === requiredPath
      );
      assert.ok(candidate);
      return {
        path: candidate.relativePath,
        sourceVersion: candidate.sourceVersion,
        supports: `Facts from ${candidate.relativePath}.`,
      };
    }),
    uncertainties: [],
  };
}

function sequenceProvider(
  responses: Array<Awaited<ReturnType<AIProvider["chat"]>>>,
  requests: AIChatRequest[] = [],
): AIProvider {
  let index = 0;
  return {
    capabilities: { nativeTools: true },
    supportsNativeTools: true,
    chat: async (request: AIChatRequest) => {
      requests.push(request);
      const response = responses[index];
      index += 1;
      assert.ok(response, "Fake provider received an unexpected call.");
      return response;
    },
  };
}

function loadFixture(): {
  definition: NavBrainDiscoveryFixtureDefinition;
  files: Record<string, string>;
} {
  const fixtureRoot = path.resolve(
    __dirname,
    "../../scripts/test/fixtures/navbrain-discovery",
  );
  const definition = JSON.parse(
    fs.readFileSync(path.join(fixtureRoot, "cases.json"), "utf8"),
  ) as NavBrainDiscoveryFixtureDefinition;
  const files: Record<string, string> = {};
  visit(path.join(fixtureRoot, "workspace"), path.join(fixtureRoot, "workspace"), files);
  return { definition, files };
}

function visit(
  root: string,
  current: string,
  files: Record<string, string>,
): void {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const absolutePath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      visit(root, absolutePath, files);
    } else {
      files[path.relative(root, absolutePath).replace(/\\/g, "/")] =
        fs.readFileSync(absolutePath, "utf8");
    }
  }
}
