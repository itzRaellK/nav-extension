import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { AIChatRequest, AIProvider } from "../providers/aiProvider";
import {
  NAVBRAIN_EVIDENCE_TOOL_NAME,
  NavBrainEvidenceAnswer,
  evaluateNavBrainEvidenceRun,
  prepareNavBrainEvidenceCase,
  runNavBrainEvidenceSession,
} from "./navBrainEvidenceAcquisitionHarness";
import { NavBrainDiscoveryFixtureDefinition } from "./navBrainDiscoveryEvaluation";

suite("NavBrain evidence acquisition experiment", () => {
  const fixture = loadFixture();

  test("changes representation without changing ranked candidate identity", () => {
    const reductions: number[] = [];

    for (const testCase of fixture.definition.cases) {
      const full = prepareNavBrainEvidenceCase(
        fixture.definition,
        fixture.files,
        testCase.id,
        "full-snippets",
      );
      const locators = prepareNavBrainEvidenceCase(
        fixture.definition,
        fixture.files,
        testCase.id,
        "locators",
      );

      assert.deepStrictEqual(
        locators.candidates.map(candidateIdentity),
        full.candidates.map(candidateIdentity),
      );
      assert.ok(full.initialContext.includes("current source:"));
      assert.ok(!locators.initialContext.includes("current source:"));
      assert.ok(!locators.initialContext.includes("const boundedDiscount"));
      reductions.push(
        1 - locators.initialContext.length / full.initialContext.length,
      );
    }

    assert.ok(median(reductions) >= 0.6);
  });

  test("allows the full-snippet control to answer without confirming reads", async () => {
    const prepared = prepareNavBrainEvidenceCase(
      fixture.definition,
      fixture.files,
      "auth-result-contract",
      "full-snippets",
    );
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      { content: JSON.stringify(answer) },
    ]);

    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);

    assert.strictEqual(run.status, "completed");
    assert.strictEqual(run.metrics.providerCalls, 1);
    assert.strictEqual(run.metrics.candidateReadCalls, 0);
    assert.strictEqual(run.metrics.callsToFirstEvidence, 0);
    assert.strictEqual(evaluation.passed, true);
    assert.strictEqual(evaluation.readPrecision, "unavailable");
  });

  test("requires locator candidates to be read before they count as evidence", async () => {
    const prepared = prepareNavBrainEvidenceCase(
      fixture.definition,
      fixture.files,
      "auth-result-contract",
      "locators",
    );
    const requiredRanks = prepared.candidates
      .filter((candidate) => prepared.requiredPaths.includes(candidate.relativePath))
      .map((candidate) => candidate.rank);
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "read-required",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks },
        }],
      },
      { content: `\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`` },
    ]);

    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);

    assert.strictEqual(run.status, "completed");
    assert.strictEqual(run.metrics.providerCalls, 2);
    assert.strictEqual(run.metrics.uniqueCandidatesRead, 2);
    assert.strictEqual(run.metrics.callsToFirstEvidence, 1);
    assert.strictEqual(evaluation.requiredSourceAcquisitionRecall, 1);
    assert.strictEqual(evaluation.readPrecision, 1);
    assert.strictEqual(evaluation.passed, true);
  });

  test("does not accept a locator-only answer that cites unread source text", async () => {
    const prepared = prepareNavBrainEvidenceCase(
      fixture.definition,
      fixture.files,
      "auth-result-contract",
      "locators",
    );
    const provider = sequenceProvider([
      { content: JSON.stringify(authAnswer(prepared)) },
    ]);

    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);

    assert.strictEqual(evaluation.requiredSourceCitationRecall, 1);
    assert.strictEqual(evaluation.requiredSourceAcquisitionRecall, 0);
    assert.deepStrictEqual(
      new Set(evaluation.unacquiredCitations),
      new Set(prepared.requiredPaths),
    );
    assert.strictEqual(evaluation.passed, false);
  });

  test("instructs locator acquisition to prefer implementation evidence over adjacent context", async () => {
    const prepared = prepareNavBrainEvidenceCase(
      fixture.definition,
      fixture.files,
      "auth-result-contract",
      "locators",
    );
    let captured: AIChatRequest | undefined;
    const provider: AIProvider = {
      capabilities: { nativeTools: true },
      supportsNativeTools: true,
      chat: async (request) => {
        captured = request;
        return { content: JSON.stringify(authAnswer(prepared)) };
      },
    };

    await runNavBrainEvidenceSession({ provider, prepared });

    assert.ok(captured);
    assert.match(
      captured.messages[0].content,
      /consumer alone as sufficient/i,
    );
    assert.match(
      captured.tools?.find((tool) => tool.name === NAVBRAIN_EVIDENCE_TOOL_NAME)
        ?.description ?? "",
      /implementation or contract sources/i,
    );
  });
});

function authAnswer(
  prepared: ReturnType<typeof prepareNavBrainEvidenceCase>,
): NavBrainEvidenceAnswer {
  return {
    answer: "AuthResult has authenticated, mfa-required, and rejected variants. requiresMfa is true for mfa-required. AuthService trims and lowercases the email, calls the gateway, records the outcome in the audit, and returns the result.",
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
): AIProvider {
  let index = 0;
  return {
    capabilities: { nativeTools: true },
    supportsNativeTools: true,
    chat: async (request: AIChatRequest) => {
      assert.ok(request.tools?.some((tool) =>
        tool.name === NAVBRAIN_EVIDENCE_TOOL_NAME
      ));
      const response = responses[index];
      index += 1;
      assert.ok(response, "Fake provider received an unexpected call.");
      return response;
    },
  };
}

function candidateIdentity(candidate: {
  rank: number;
  relativePath: string;
  startLine: number;
  endLine: number;
  sourceVersion: string;
}): unknown {
  return {
    rank: candidate.rank,
    path: candidate.relativePath,
    range: [candidate.startLine, candidate.endLine],
    sourceVersion: candidate.sourceVersion,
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

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}
