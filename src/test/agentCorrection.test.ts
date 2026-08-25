import * as assert from "assert";
import {
  buildAgentCorrectionGoal,
  formatAgentResponseWithVerification,
  mergeAgentRunResults,
} from "../core/agent/agentCorrection";
import { AgentVerificationReport } from "../core/agent/agentVerifier";
import { AgentRunResult } from "../core/agent/agentTypes";

suite("Agent correction", () => {
  test("builds a correction goal from verifier failure evidence", () => {
    const goal = buildAgentCorrectionGoal({
      originalGoal: "Create the app.",
      attempt: 1,
      maxAttempts: 1,
      result: createRunResult("run-1", "Original done.", ["src/app.ts"]),
      verification: createFailedReport(),
    });

    assert.match(goal, /Correction attempt 1 of 1/);
    assert.match(goal, /Create the app/);
    assert.match(goal, /diagnostics\.get: failed/);
    assert.match(goal, /modified: src\/app\.ts/);
    assert.match(goal, /Read files before editing/);
  });

  test("merges correction result and keeps undo order reversible", () => {
    const original = createRunResult("run-1", "Original done.", [
      "src/app.ts",
    ]);
    const correction = createRunResult("run-1-correction-1", "Fixed.", [
      "src/app.ts",
      "src/extra.ts",
    ]);

    const merged = mergeAgentRunResults(original, correction);

    assert.strictEqual(merged.runId, "run-1");
    assert.strictEqual(merged.content, "Fixed.");
    assert.deepStrictEqual(
      merged.steps.map((step) => step.index),
      [0, 1],
    );
    assert.deepStrictEqual(merged.undoPlan, [
      {
        type: "writeFile",
        path: "src/app.ts",
        content: "before correction",
      },
      {
        type: "writeFile",
        path: "src/app.ts",
        content: "before original",
      },
    ]);
    assert.deepStrictEqual(
      merged.workingSet.files.map((file) => file.path).sort(),
      ["src/app.ts", "src/extra.ts"],
    );
  });

  test("appends failed verification summary to final response", () => {
    assert.strictEqual(
      formatAgentResponseWithVerification("Done.", {
        ...createFailedReport(),
        summary: "Verification failed.",
      }),
      "Done.\n\nVerification did not pass: Verification failed.",
    );

    assert.strictEqual(
      formatAgentResponseWithVerification("Done.", {
        ...createFailedReport(),
        status: "passed",
      }),
      "Done.",
    );
  });
});

function createFailedReport(): AgentVerificationReport {
  return {
    runId: "run-1",
    status: "failed",
    summary: "Verification failed (diagnostics.get: failed).",
    steps: [
      {
        tool: "diagnostics.get",
        status: "failed",
        input: {
          severity: "error",
        },
        content: "Found 1 error.",
        metadata: {
          count: 1,
        },
      },
    ],
  };
}

function createRunResult(
  runId: string,
  content: string,
  paths: string[],
): AgentRunResult {
  return {
    runId,
    status: "completed",
    content,
    steps: [
      {
        index: 99,
        decision: {
          type: "tool",
          name: "workspace.applyPatch",
          input: {
            path: paths[0],
          },
        },
        observation: {
          content: "Patched.",
        },
        startedAt: "2026-08-22T00:00:00.000Z",
        completedAt: "2026-08-22T00:00:01.000Z",
      },
    ],
    workingSet: {
      files: paths.map((path) => ({
        path,
        operation: "modified",
      })),
      navBrainQueries: [],
      git: {
        statusRead: false,
        diffRead: false,
      },
      diagnostics: {
        read: false,
        count: 0,
      },
      commands: [],
    },
    undoPlan: [
      {
        type: "writeFile",
        path: paths[0],
        content: runId.includes("correction")
          ? "before correction"
          : "before original",
      },
    ],
    metrics: {
      startedAt: "2026-08-22T00:00:00.000Z",
      completedAt: "2026-08-22T00:00:01.000Z",
      durationMs: 1000,
      maxSteps: 12,
      modelDecisions: 1,
      toolCalls: 1,
      failedToolCalls: 0,
      repeatedToolLoopStops: 0,
      approvalRequests: 0,
      approvedApprovals: 0,
      deniedApprovals: 0,
      autoApprovals: 0,
      reusedReadObservations: 0,
      repeatedToolRecoveries: 0,
      budgetExhaustions: 0,
    },
  };
}
