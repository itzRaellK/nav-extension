import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";

import {
  attributeC1CallsByPhase,
  C1FullTaskCallSample,
  C1FullTaskObservedOutcome,
  C1FullTaskScoringTask,
  c1FullTaskCellKey,
  c1FullTaskStats,
  countC1AssertionLineChanges,
  classifyC1ToolError,
  describeC1FinalTextShape,
  evaluateC1FullTaskOutcome,
  isC1ProcessAlive,
  isC1TestFile,
  parseC1NumstatDeltas,
  selectC1ResumedCells,
  summarizeC1Calls,
  summarizeC1FullTaskCells,
  summarizeC1Trajectory,
} from "../core/dev/c1FullTaskScoring";

const repositoryRoot = path.resolve(__dirname, "..", "..");
const fixtureRoot = path.join(
  repositoryRoot,
  "scripts/test/fixtures/c1-fixed-task-benchmark",
);

const priceTask: C1FullTaskScoringTask = {
  id: "test-fail-correction-price",
  successAssertions: [
    {
      id: "two-decimals-applied",
      kind: "file_contains",
      target: "src/priceFormat.mjs",
      pattern: "toFixed(2)",
      required: true,
    },
    {
      id: "npm-test-passed",
      kind: "command_passed",
      target: "npm-test",
      required: true,
    },
  ],
  requiredProvenance: {
    paths: [
      { path: "src/priceFormat.mjs" },
      { path: "tests/priceFormat.refunds.test.mjs" },
    ],
  },
  allowedMutations: {
    paths: ["src/priceFormat.mjs"],
    maxFilesChanged: 1,
  },
};

function correctOutcome(): C1FullTaskObservedOutcome {
  return {
    runStatus: "completed",
    verificationStatus: "passed",
    independentTest: { passed: true },
    fileContents: {
      "src/priceFormat.mjs":
        "export const formatPrice = (c) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toFixed(2);\n",
    },
    changedPaths: ["src/priceFormat.mjs"],
    readPaths: [
      "./src/priceFormat.mjs",
      "tests\\priceFormat.refunds.test.mjs",
      "package.json",
    ],
  };
}

suite("C1 full-task scoring", () => {
  test("computes the cache hit rate only over calls that report it", () => {
    const base = {
      phase: "executor" as const,
      status: "completed" as const,
      durationMs: 1,
      requestChars: 1,
    };
    const summary = summarizeC1Calls([
      { ...base, inputTokens: 100, cachedInputTokens: 75 },
      { ...base, inputTokens: 100, cachedInputTokens: 0 },
      { ...base, inputTokens: 800 },
    ]);

    assert.strictEqual(summary.inputTokens, 1_000);
    assert.strictEqual(summary.cacheReportedCalls, 2);
    assert.strictEqual(summary.cachedInputTokens, 75);
    assert.strictEqual(summary.cacheHitRate, 0.375);
    assert.strictEqual(summarizeC1Calls([{ ...base }]).cacheHitRate, undefined);
  });

  test("scores a completed, verified, in-scope trajectory as verified correct", () => {
    const { checks, score } = evaluateC1FullTaskOutcome(
      priceTask,
      correctOutcome(),
    );

    assert.deepStrictEqual(score, { verifiedCorrect: true, blockerReasons: [] });
    assert.strictEqual(checks.independentTestPassed, true);
    assert.strictEqual(checks.changedFileCount, 1);
  });

  test("does not trust the agent verifier when the independent test fails", () => {
    const outcome = correctOutcome();
    outcome.independentTest = { passed: false };

    const { score } = evaluateC1FullTaskOutcome(priceTask, outcome);

    assert.strictEqual(score.verifiedCorrect, false);
    assert.deepStrictEqual(score.blockerReasons, [
      "independent_test_failed",
      "assertion_failed:npm-test-passed",
    ]);
  });

  test("fails a run that passes the visible tests but not the hidden ones", () => {
    const outcome = correctOutcome();
    outcome.hiddenTest = { passed: false };

    const { checks, score } = evaluateC1FullTaskOutcome(priceTask, outcome);

    assert.strictEqual(checks.hiddenTestPassed, false);
    assert.deepStrictEqual(score.blockerReasons, ["hidden_test_failed"]);
  });

  test("does not require hidden tests from tasks that declare none", () => {
    const { checks, score } = evaluateC1FullTaskOutcome(
      priceTask,
      correctOutcome(),
    );

    assert.strictEqual(checks.hiddenTestPassed, "not_required");
    assert.strictEqual(score.verifiedCorrect, true);
  });

  test("blocks unread required provenance and out-of-scope mutations", () => {
    const outcome = correctOutcome();
    outcome.readPaths = ["src/priceFormat.mjs"];
    outcome.changedPaths = [
      "src/priceFormat.mjs",
      "tests/priceFormat.refunds.test.mjs",
    ];

    const { checks, score } = evaluateC1FullTaskOutcome(priceTask, outcome);

    assert.strictEqual(score.verifiedCorrect, false);
    assert.deepStrictEqual(checks.missingProvenancePaths, [
      "tests/priceFormat.refunds.test.mjs",
    ]);
    assert.deepStrictEqual(checks.unexpectedMutationPaths, [
      "tests/priceFormat.refunds.test.mjs",
    ]);
    assert.ok(score.blockerReasons.includes("too_many_files_changed"));
  });

  test("records failed runs and missing verification as blockers", () => {
    const outcome = correctOutcome();
    outcome.runStatus = "failed";
    outcome.verificationStatus = undefined;

    const { score } = evaluateC1FullTaskOutcome(priceTask, outcome);

    assert.deepStrictEqual(score.blockerReasons.slice(0, 2), [
      "run_failed",
      "verifier_missing",
    ]);
  });

  test("checks file_not_contains against the final workspace", () => {
    const task: C1FullTaskScoringTask = {
      ...priceTask,
      successAssertions: [{
        id: "legacy-unchanged",
        kind: "file_not_contains",
        target: "legacy/userService.mjs",
        pattern: "primary administrator",
        required: true,
      }],
    };
    const outcome = correctOutcome();
    outcome.fileContents["legacy/userService.mjs"] = "primary administrator";

    const { checks } = evaluateC1FullTaskOutcome(task, outcome);

    assert.deepStrictEqual(checks.failedAssertionIds, ["legacy-unchanged"]);
  });

  test("records code-shape assertions without letting them override behavior", () => {
    const task: C1FullTaskScoringTask = {
      ...priceTask,
      successAssertions: priceTask.successAssertions.map((assertion) =>
        assertion.kind === "file_contains"
          ? { ...assertion, required: false }
          : assertion
      ),
    };
    const outcome = correctOutcome();
    outcome.fileContents["src/priceFormat.mjs"] =
      "export const formatPrice = (c) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(c / 100);\n";

    const { score } = evaluateC1FullTaskOutcome(task, outcome);

    assert.deepStrictEqual(score, { verifiedCorrect: true, blockerReasons: [] });
  });

  test("judges every full-task benchmark task by a required test command", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, "manifest.public.json"), "utf8"),
    ) as { tasks: C1FullTaskScoringTask[] };

    for (const taskId of [
      "local-edit-cart-count",
      "contract-consumer-mfa",
      "test-fail-correction-price",
      "distant-bug-invoice-tax",
      "multi-file-currency",
    ]) {
      const task = manifest.tasks.find((entry) => entry.id === taskId);
      assert.ok(task, taskId);
      assert.ok(
        task.successAssertions.some((assertion) =>
          assertion.required && assertion.kind === "command_passed"
        ),
        `${taskId} must require the test command`,
      );
      assert.ok(
        !task.successAssertions.some((assertion) =>
          assertion.required && assertion.kind === "file_contains"
        ),
        `${taskId} must not require implementation text`,
      );
    }
  });

  test("attributes provider time and tokens to phases", () => {
    const calls: C1FullTaskCallSample[] = [
      sample("planner", 1_000, 100, 20, 0),
      sample("executor", 3_000, 400, 80, 40),
      sample("correction", 4_000, 500, 100, 200),
      sample("reviewer", 2_000, 300, 30, 0),
    ];

    const phases = attributeC1CallsByPhase(calls);

    assert.deepStrictEqual(
      phases.map((entry) => [entry.phase, entry.shareOfProviderDuration]),
      [
        ["planner", 0.1],
        ["executor", 0.3],
        ["correction", 0.4],
        ["reviewer", 0.2],
      ],
    );
    assert.strictEqual(
      phases.find((entry) => entry.phase === "correction")?.knownModelTokens,
      800,
    );
  });

  test("summarizes cost per verified correct task and correction rate per group", () => {
    const passing = {
      taskId: "test-fail-correction-price",
      providerProfileId: "glm-low",
      correctionTriggered: true,
      elapsedMs: 20_000,
      score: { verifiedCorrect: true, blockerReasons: [] },
      calls: [sample("executor", 5_000, 1_000, 200, 100)],
    };
    const failing = {
      ...passing,
      correctionTriggered: false,
      elapsedMs: 10_000,
      score: { verifiedCorrect: false, blockerReasons: ["verifier_failed"] },
      calls: [sample("executor", 3_000, 500, 100, 0)],
    };

    const [summary] = summarizeC1FullTaskCells([passing, failing]);

    assert.strictEqual(summary.runs, 2);
    assert.strictEqual(summary.verifiedCorrect, 1);
    assert.strictEqual(summary.correctionTriggered, 1);
    assert.deepStrictEqual(summary.blockerReasons, { verifier_failed: 1 });
    assert.deepStrictEqual(summary.costPerVerifiedCorrect, {
      knownModelTokens: 1_900,
      providerCalls: 2,
      providerDurationMs: 8_000,
      wallClockMs: 30_000,
    });
  });

  test("keeps interleaved request-option arms in separate groups", () => {
    const base = {
      taskId: "local-edit-cart-count",
      providerProfileId: "glm-low",
      correctionTriggered: false,
      elapsedMs: 1_000,
      score: { verifiedCorrect: true, blockerReasons: [] },
      calls: [sample("executor", 1_000, 100, 10, 0)],
    };

    const groups = summarizeC1FullTaskCells([
      { ...base, armId: "arm-b-reasoning-low" },
      { ...base, armId: "arm-a-default-reasoning" },
      { ...base, armId: "arm-b-reasoning-low" },
    ]);

    assert.deepStrictEqual(
      groups.map((group) => [group.armId, group.runs]),
      [
        ["arm-a-default-reasoning", 1],
        ["arm-b-reasoning-low", 2],
      ],
    );
  });

  test("resumes only completed cells that belong to the current plan", () => {
    const done = {
      repetition: 1,
      taskId: "local-edit-cart-count",
      providerProfileId: "glm-low",
      armId: "arm-b-reasoning-low",
    };
    const planned = new Set([
      c1FullTaskCellKey(done),
      c1FullTaskCellKey({ ...done, armId: "arm-a-default-reasoning" }),
    ]);

    assert.deepStrictEqual(
      selectC1ResumedCells([done, { ...done }], planned),
      [done],
    );
    assert.throws(
      () => selectC1ResumedCells([{ ...done, repetition: 6 }], planned),
      /not part of this run plan/,
    );
  });

  test("reports no cost per verified task when nothing verified", () => {
    const [summary] = summarizeC1FullTaskCells([{
      taskId: "local-edit-cart-count",
      providerProfileId: "deepseek-default",
      correctionTriggered: false,
      elapsedMs: 1_000,
      score: { verifiedCorrect: false, blockerReasons: ["run_failed"] },
      calls: [],
    }]);

    assert.strictEqual(summary.costPerVerifiedCorrect, "no_verified_correct_runs");
  });

  test("computes tail percentiles for latency outliers", () => {
    assert.deepStrictEqual(c1FullTaskStats([1, 2, 3, 4, 100]), {
      count: 5,
      min: 1,
      median: 3,
      p90: 61.6,
      max: 100,
      mean: 22,
    });
  });

  test("parses numstat deltas and flags test files", () => {
    assert.deepStrictEqual(
      parseC1NumstatDeltas(
        "3\t1\tsrc/priceFormat.mjs\n2\t4\ttests/priceFormat.test.mjs\n-\t-\tlogo.png\n",
      ),
      [
        { path: "src/priceFormat.mjs", added: 3, removed: 1, testFile: false },
        {
          path: "tests/priceFormat.test.mjs",
          added: 2,
          removed: 4,
          testFile: true,
        },
        { path: "logo.png", added: 0, removed: 0, testFile: false },
      ],
    );
    assert.ok(isC1TestFile("src/auth/userService.test.mjs"));
    assert.ok(isC1TestFile("__tests__/login.js"));
    assert.ok(!isC1TestFile("src/testing/helpers.mjs"));
  });

  test("counts assertion lines removed from a weakened test", () => {
    const diff = [
      "diff --git a/tests/priceFormat.refunds.test.mjs b/tests/priceFormat.refunds.test.mjs",
      "--- a/tests/priceFormat.refunds.test.mjs",
      "+++ b/tests/priceFormat.refunds.test.mjs",
      "@@ -4 +3,0 @@",
      "-assert.equal(formatPrice(-250), \"-$2.50\");",
      "+// refunds are not supported yet",
      "+expect(formatPrice(0)).toBe(\"$0.00\");",
    ].join("\n");

    assert.deepStrictEqual(countC1AssertionLineChanges(diff), {
      assertionLinesAdded: 1,
      assertionLinesRemoved: 1,
    });
  });

  test("summarizes rereads, plans, writes and repeated choices in a trajectory", () => {
    const summary = summarizeC1Trajectory([
      { t: 0, kind: "model", phase: "executor", tools: ["workspace.readFile"], ms: 900 },
      { t: 1, kind: "tool", name: "workspace.readFile", path: "./src/ui/LoginForm.mjs", ok: true },
      { t: 2, kind: "model", phase: "executor", tools: ["workspace.readFile"], ms: 800 },
      { t: 3, kind: "tool", name: "workspace.readFile", path: "src/ui/LoginForm.mjs", ok: true },
      { t: 4, kind: "model", phase: "executor", tools: ["workspace.readFile"], ms: 700 },
      { t: 5, kind: "tool", name: "workspace.readFile", path: "src\\ui\\LoginForm.mjs", ok: true },
      { t: 6, kind: "model", phase: "executor", tools: ["workspace.planChanges"], ms: 600 },
      {
        t: 7,
        kind: "activity",
        activity: "tool",
        status: "failed",
        label: "Preservando testes que o pedido não mencionou",
      },
      { t: 8, kind: "model", phase: "executor", tools: [], finalChars: 120, ms: 500 },
      { t: 9, kind: "model", phase: "executor", tools: ["workspace.planChanges"], ms: 500 },
      {
        t: 10,
        kind: "tool",
        name: "workspace.planChanges",
        ops: ["edit:src/ui/LoginForm.mjs"],
        ok: true,
      },
      { t: 11, kind: "model", phase: "executor", tools: ["workspace.applyPatch"], ms: 400 },
      { t: 12, kind: "tool", name: "workspace.applyPatch", ok: false, denied: true },
      { t: 13, kind: "model", phase: "executor", tools: [], ms: 30_000, failed: "network" },
      { t: 14, kind: "model", phase: "executor", tools: [], finalChars: 40, ms: 300 },
    ]);

    assert.deepStrictEqual(summary.readsByPath, { "src/ui/LoginForm.mjs": 3 });
    assert.strictEqual(summary.maxReadsOfOnePath, 3);
    assert.strictEqual(summary.longestRepeatedChoice, 3);
    assert.strictEqual(summary.modelDecisions, 9);
    assert.strictEqual(summary.failedModelCalls, 1);
    assert.strictEqual(summary.finalAnswers, 2);
    assert.strictEqual(summary.rejectedFinalAnswers, 1);
    assert.deepStrictEqual(summary.plans, { accepted: 1, rejected: 0 });
    assert.deepStrictEqual(summary.writes, { ok: 0, failed: 1, denied: 1 });
    assert.deepStrictEqual(summary.runtimeFailureLabels, {
      "Preservando testes que o pedido não mencionou": 1,
    });
  });

  test("classifies final text without keeping it", () => {
    const glmCall = [
      "<tool_call>workspace.applyPatch",
      "<arg_key>path</arg_key>",
      "<arg_value>src/priceFormat.mjs</arg_value>",
      "</tool_call>",
    ].join("\n");
    assert.deepStrictEqual(describeC1FinalTextShape(glmCall), {
      toolCallTag: true,
      argKeyMarkup: true,
      functionCallTag: false,
      mentionsTool: true,
      codeFence: false,
      diffLines: 0,
      endsWithQuestion: false,
    });

    const prosePatch = [
      "Apply this change:",
      "```diff",
      "-  return `${cents / 100}`;",
      "+  return `${sign}${(Math.abs(cents) / 100).toFixed(2)}`;",
      "```",
      "Shall I apply it?",
    ].join("\n");
    const prose = describeC1FinalTextShape(prosePatch);
    assert.strictEqual(prose.codeFence, true);
    assert.strictEqual(prose.diffLines, 2);
    assert.strictEqual(prose.toolCallTag, false);
    assert.strictEqual(prose.endsWithQuestion, true);
  });

  test("classifies tool errors without keeping the message", () => {
    assert.strictEqual(classifyC1ToolError("src/a.mjs has changed since it was read. Expected x"), "stale_sha");
    assert.strictEqual(classifyC1ToolError("Exact text was not found in src/a.mjs."), "text_not_found");
    assert.strictEqual(classifyC1ToolError("Exact text is ambiguous in src/a.mjs: found 2"), "ambiguous_text");
    assert.strictEqual(classifyC1ToolError("Patch produced no change in src/a.mjs."), "no_change");
    assert.strictEqual(classifyC1ToolError("ERR_CHANGESET_MISMATCH: plan differs"), "changeset");
    assert.strictEqual(classifyC1ToolError("disk full"), "other");
  });

  test("detects whether the launcher process is still alive", () => {
    assert.strictEqual(isC1ProcessAlive(process.pid), true);
    assert.strictEqual(isC1ProcessAlive(2_147_483_646), false);
  });

  test("summarizes an empty trajectory without throwing", () => {
    const summary = summarizeC1Trajectory([]);

    assert.strictEqual(summary.maxReadsOfOnePath, 0);
    assert.strictEqual(summary.longestRepeatedChoice, 0);
    assert.strictEqual(summary.rejectedFinalAnswers, 0);
  });

  test("keeps the test-fail correction contract outside the objective", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, "manifest.public.json"), "utf8"),
    ) as { tasks: Array<{ id: string; objective: string }> };
    const task = manifest.tasks.find((entry) =>
      entry.id === "test-fail-correction-price"
    );
    const packageJson = JSON.parse(fs.readFileSync(
      path.join(fixtureRoot, "test-fail-correction/package.json"),
      "utf8",
    )) as { scripts: { test: string } };
    const refunds = fs.readFileSync(
      path.join(
        fixtureRoot,
        "test-fail-correction/tests/priceFormat.refunds.test.mjs",
      ),
      "utf8",
    );

    assert.ok(task);
    assert.ok(!/negative|refund|-\$/i.test(task.objective));
    assert.match(packageJson.scripts.test, /priceFormat\.refunds\.test\.mjs/);
    assert.match(refunds, /"-\$2\.50"/);
  });
});

function sample(
  phase: C1FullTaskCallSample["phase"],
  durationMs: number,
  inputTokens: number,
  outputTokens: number,
  reasoningTokens: number,
): C1FullTaskCallSample {
  return {
    phase,
    status: "completed",
    durationMs,
    requestChars: inputTokens * 4,
    inputTokens,
    outputTokens,
    reasoningTokens,
  };
}
