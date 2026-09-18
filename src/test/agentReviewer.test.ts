import * as assert from "assert";
import {
  buildAgentReviewMessages,
  formatAgentResponseWithReview,
  parseAgentReviewReport,
  shouldRunAgentReview,
} from "../core/agent/agentReviewer";
import { AgentVerificationReport } from "../core/agent/agentVerifier";
import { AgentRunResult } from "../core/agent/agentTypes";

suite("Agent reviewer", () => {
  test("runs only for completed changed runs without failed verification", () => {
    const result = createRunResult();

    assert.strictEqual(shouldRunAgentReview(result), true);
    assert.strictEqual(
      shouldRunAgentReview(result, {
        runId: "run-1",
        status: "failed",
        summary: "Verification failed.",
        steps: [],
      }),
      false,
    );
    assert.strictEqual(
      shouldRunAgentReview({
        ...result,
        workingSet: {
          ...result.workingSet,
          files: [{ path: "src/app.ts", operation: "read" }],
        },
      }),
      false,
    );
  });

  test("builds review messages with verification evidence", () => {
    const messages = buildAgentReviewMessages({
      goal: "Update app",
      result: createRunResult(),
      verification: createVerificationReport(),
    });

    assert.strictEqual(messages.length, 2);
    assert.match(messages[0].content, /bounded reviewer/);
    assert.match(messages[0].content, /Current date: \d{4}-\d{2}-\d{2}\./);
    assert.match(messages[1].content, /Original user goal/);
    assert.match(messages[1].content, /git\.diff: passed/);
    assert.match(messages[1].content, /src\/app\.ts/);

    const withoutInput = createRunResult();
    if (withoutInput.steps[0].decision.type === "tool") {
      withoutInput.steps[0].decision.input = undefined;
    }
    const partial = buildAgentReviewMessages({ goal: "Inspect partial evidence", result: withoutInput })[1].content;
    assert.match(partial, /input: undefined/);
    assert.doesNotMatch(partial, /"exitCode":0/, "Missing exit metadata must remain unknown.");
  });

  for (const failed of [false, true]) {
    test(`preserves the latest ${failed ? "failure" : "success"} after large earlier evidence`, () => {
      const result = createCrowdedRunResult(failed);
      const content = buildAgentReviewMessages({ goal: "Migrate contract", result })[1].content;

      assert.match(content, /step 9: terminal\.run/);
      assert.ok(content.includes(failed ? "LATEST_CHECK_FAILED" : "LATEST_CHECK_PASSED"));
      assert.match(content, failed ? /"exitCode":7/ : /"exitCode":0/);
      assert.match(content, failed ? /"isError":true/ : /"isError":false/);
      // Keep the previous attempt as evidence too; do not filter by outcome.
      assert.match(content, /step 8: terminal\.run/);
      assert.match(content, /PREVIOUS_ATTEMPT/);
      assert.ok(content.length <= 22_000, `Context used ${content.length} characters.`);
    });
  }

  test("reserves evidence space when goal response and verifier metadata are oversized", () => {
    const result = createCrowdedRunResult(false);
    result.content = "Agent claims completion. ".repeat(2_000);
    result.workingSet.files = Array.from({ length: 500 }, (_, index) => ({
      path: `src/consumer-${index}.ts`, operation: "modified" as const,
    }));
    const verification = createVerificationReport();
    verification.steps[0].input = { paths: ["x".repeat(30_000)] };
    verification.steps[0].metadata = { diff: "x".repeat(30_000) };
    verification.steps.push({
      tool: "tests.run", status: "passed", input: { script: "test" },
      content: "PUBLIC_TESTS_PASSED", metadata: { exitCode: 0, timedOut: false },
    });
    const content = buildAgentReviewMessages({
      goal: "Migrate contract. ".repeat(2_000), result, verification,
    })[1].content;

    assert.match(content, /LATEST_CHECK_PASSED/);
    assert.match(content, /Agent final response:/);
    assert.match(content, /Changed files:/);
    assert.match(content, /PUBLIC_TESTS_PASSED/);
    assert.match(content, /truncated|omitted/i);
    assert.ok(content.length <= 22_000);
  });

  test("parses fenced review JSON", () => {
    const report = parseAgentReviewReport("run-1", `\`\`\`json
{
  "summary": "One issue found.",
  "findings": [
    {
      "severity": "warning",
      "title": "Missing empty state",
      "detail": "The new UI path has no empty state.",
      "file": "src/app.ts",
      "line": 42
    }
  ]
}
\`\`\``);

    assert.strictEqual(report.status, "findings");
    assert.strictEqual(report.findings[0].severity, "warning");
    assert.strictEqual(report.findings[0].file, "src/app.ts");
    assert.strictEqual(report.findings[0].line, 42);
  });

  test("appends review findings to the final response", () => {
    const response = formatAgentResponseWithReview("Done.", {
      runId: "run-1",
      status: "findings",
      summary: "One issue found.",
      findings: [
        {
          severity: "error",
          title: "Broken import",
          detail: "The file imports a missing symbol.",
          file: "src/app.ts",
        },
      ],
    });

    assert.match(response, /Review notes/);
    assert.match(response, /error: Broken import/);
  });
});

function createCrowdedRunResult(failed: boolean): AgentRunResult {
  const result = createRunResult();
  const longScript = "/* " + "contract details ".repeat(500) + " */";
  result.steps = Array.from({ length: 10 }, (_, index) => ({
    index,
    decision: {
      type: "tool" as const,
      name: index < 8 ? "workspace.planChanges" : "terminal.run",
      input: index < 8
        ? { summary: longScript, operations: [{ kind: "verify", command: longScript }] }
        : { command: "node", args: ["--input-type=module", "-e", longScript] },
    },
    observation: index < 8
      ? { content: "Plan recorded. " + "x".repeat(2_000) }
      : {
        isError: index === 8 ? !failed : failed,
        content: `Command: node -e ${longScript}\nSTDOUT:\n${index === 8 ? "PREVIOUS_ATTEMPT" : failed ? "LATEST_CHECK_FAILED" : "LATEST_CHECK_PASSED"}`,
        metadata: { exitCode: (index === 8 ? !failed : failed) ? 7 : 0, timedOut: false },
      },
    startedAt: `2026-09-18T17:41:${String(index).padStart(2, "0")}.000Z`,
    completedAt: `2026-09-18T17:41:${String(index).padStart(2, "0")}.500Z`,
  }));
  return result;
}

function createVerificationReport(): AgentVerificationReport {
  return {
    runId: "run-1",
    status: "passed",
    summary: "Verification passed.",
    steps: [
      {
        tool: "git.diff",
        status: "passed",
        input: {
          paths: ["src/app.ts"],
        },
        content: "diff --git a/src/app.ts b/src/app.ts",
      },
    ],
  };
}

function createRunResult(): AgentRunResult {
  return {
    runId: "run-1",
    status: "completed",
    content: "Done.",
    steps: [
      {
        index: 0,
        decision: {
          type: "tool",
          name: "workspace.applyPatch",
          input: {
            path: "src/app.ts",
          },
        },
        observation: {
          content: "Patched src/app.ts.",
        },
        startedAt: "2026-08-22T00:00:00.000Z",
        completedAt: "2026-08-22T00:00:01.000Z",
      },
    ],
    workingSet: {
      files: [
        {
          path: "src/app.ts",
          operation: "modified",
        },
      ],
      navBrainQueries: [],
      git: {
        statusRead: false,
        diffRead: true,
      },
      diagnostics: {
        read: false,
        count: 0,
      },
      commands: [],
    },
    undoPlan: [],
  };
}
