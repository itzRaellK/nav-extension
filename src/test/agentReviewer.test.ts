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
