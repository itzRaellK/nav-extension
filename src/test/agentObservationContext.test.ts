import * as assert from "assert";
import { formatAgentObservationContext } from "../core/agent/agentObservationContext";
import { AgentRunResult } from "../core/agent/agentTypes";

suite("Agent observation context", () => {
  test("formats completed agent runs for the context condenser", () => {
    const context = formatAgentObservationContext("Build landing page", {
      runId: "agent-1",
      status: "completed",
      content: "Created the page and validated tests.",
      steps: [
        {
          index: 0,
          decision: {
            type: "tool",
            name: "workspace.createFile",
            input: {},
          },
          observation: {
            content: "Created.",
          },
          startedAt: "2026-08-22T00:00:00.000Z",
          completedAt: "2026-08-22T00:00:01.000Z",
        },
        {
          index: 1,
          decision: {
            type: "tool",
            name: "tests.run",
            input: {},
          },
          observation: {
            content: "Passed.",
          },
          startedAt: "2026-08-22T00:00:01.000Z",
          completedAt: "2026-08-22T00:00:02.000Z",
        },
      ],
      undoPlan: [
        {
          type: "deleteFile",
          path: "index.html",
        },
      ],
      workingSet: {
        files: [
          {
            path: "index.html",
            operation: "created",
          },
          {
            path: "src/app.ts",
            operation: "modified",
            sha256: "abc123",
          },
        ],
        navBrainQueries: ["landing page"],
        git: {
          statusRead: true,
          diffRead: true,
        },
        diagnostics: {
          read: true,
          count: 0,
        },
        commands: [
          {
            tool: "tests.run",
            script: "test",
            exitCode: 0,
            timedOut: false,
          },
        ],
      },
    });

    assert.match(context ?? "", /Agent observation agent-1/);
    assert.match(context ?? "", /Goal: Build landing page/);
    assert.match(context ?? "", /created: index\.html/);
    assert.match(context ?? "", /modified: src\/app\.ts/);
    assert.match(context ?? "", /tests\.run: test exit=0/);
    assert.match(context ?? "", /git\.diff read/);
    assert.match(context ?? "", /diagnostics read: 0/);
    assert.match(context ?? "", /undo available: 1 action/);
    assert.match(
      context ?? "",
      /Tool sequence: workspace\.createFile -> tests\.run/,
    );
  });

  test("omits failed runs and truncates long observations", () => {
    const failed: AgentRunResult = {
      runId: "agent-failed",
      status: "failed",
      content: "Failed.",
      steps: [],
      undoPlan: [],
      workingSet: {
        files: [],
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
    };

    assert.strictEqual(formatAgentObservationContext("Goal", failed), undefined);

    const truncated = formatAgentObservationContext(
      "Goal",
      {
        ...failed,
        status: "completed",
        content: "x".repeat(500),
      },
      120,
    );

    assert.match(truncated ?? "", /Agent observation truncated/);
  });
});
