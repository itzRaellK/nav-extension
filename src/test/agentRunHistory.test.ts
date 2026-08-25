import * as assert from "assert";
import { buildAgentRunHistorySnapshot } from "../core/agent/agentRunHistory";
import { AgentVerificationReport } from "../core/agent/agentVerifier";
import { AgentRunResult } from "../core/agent/agentTypes";

suite("Agent run history", () => {
  test("builds an inspectable snapshot from an agent run", () => {
    const verification: AgentVerificationReport = {
      runId: "run-1",
      status: "passed",
      summary: "Verification passed.",
      steps: [],
    };

    const snapshot = buildAgentRunHistorySnapshot(
      "Update app",
      createRunResult(),
      verification,
      {
        runId: "run-1",
        status: "clean",
        summary: "No concrete issues found.",
        findings: [],
      },
    );

    assert.strictEqual(snapshot.runId, "run-1");
    assert.strictEqual(snapshot.goal, "Update app");
    assert.deepStrictEqual(snapshot.files.map((file) => file.path), [
      "src/app.ts",
    ]);
    assert.deepStrictEqual(snapshot.tools.map((tool) => tool.name), [
      "workspace.readFile",
      "workspace.applyPatch",
    ]);
    assert.strictEqual(snapshot.verification?.status, "passed");
    assert.strictEqual(snapshot.review?.status, "clean");
    assert.strictEqual(snapshot.undoAvailable, true);
    assert.strictEqual(snapshot.undoActionCount, 1);
  });

  test("limits long tool observations", () => {
    const result = createRunResult();
    result.steps[0].observation = {
      content: "x".repeat(2_000),
    };

    const snapshot = buildAgentRunHistorySnapshot("Goal", result);

    assert.match(snapshot.tools[0].content, /History content truncated/);
  });
});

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
          name: "workspace.readFile",
          input: {
            path: "src/app.ts",
          },
        },
        observation: {
          content: "Read file.",
          metadata: {
            path: "src/app.ts",
          },
        },
        startedAt: "2026-08-22T00:00:00.000Z",
        completedAt: "2026-08-22T00:00:01.000Z",
      },
      {
        index: 1,
        decision: {
          type: "tool",
          name: "workspace.applyPatch",
          input: {
            path: "src/app.ts",
          },
        },
        observation: {
          content: "Patched.",
        },
        startedAt: "2026-08-22T00:00:01.000Z",
        completedAt: "2026-08-22T00:00:02.000Z",
      },
    ],
    workingSet: {
      files: [
        {
          path: "src/app.ts",
          operation: "modified",
        },
      ],
      navBrainQueries: ["app"],
      git: {
        statusRead: false,
        diffRead: true,
      },
      diagnostics: {
        read: true,
        count: 0,
      },
      commands: [],
    },
    undoPlan: [
      {
        type: "writeFile",
        path: "src/app.ts",
        content: "before",
      },
    ],
    metrics: {
      startedAt: "2026-08-22T00:00:00.000Z",
      completedAt: "2026-08-22T00:00:02.000Z",
      durationMs: 2_000,
      maxSteps: 12,
      modelDecisions: 2,
      toolCalls: 2,
      failedToolCalls: 0,
      repeatedToolLoopStops: 0,
      approvalRequests: 1,
      approvedApprovals: 1,
      deniedApprovals: 0,
      autoApprovals: 0,
      reusedReadObservations: 0,
      repeatedToolRecoveries: 0,
      budgetExhaustions: 0,
    },
  };
}
