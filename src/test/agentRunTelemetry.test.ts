import * as assert from "assert";
import { summarizeAgentReadTelemetry } from "../core/agent/agentRunTelemetry";
import { AgentStep, AgentToolResult } from "../core/agent/agentTypes";

suite("Agent run telemetry", () => {
  test("distinguishes new file versions, same-version rereads and exact repeats", () => {
    const steps = [
      toolStep(0, "workspace.readFile", { path: "src/app.js" }, {
        content: "first snapshot",
        metadata: { path: "src/app.js", sha256: "sha-1" },
      }),
      toolStep(1, "workspace.readRange", {
        path: "src/app.js", startLine: 1, endLine: 10,
      }, {
        content: "first range",
        metadata: {
          path: "src/app.js",
          sha256: "sha-1",
          startLine: 1,
          endLine: 10,
        },
      }),
      toolStep(2, "workspace.readRange", {
        path: "src/app.js", startLine: 1, endLine: 10,
      }, {
        content: "same range",
        metadata: {
          path: "src/app.js",
          sha256: "sha-1",
          startLine: 1,
          endLine: 10,
        },
      }),
      toolStep(3, "workspace.readFile", { path: "src/app.js" }, {
        content: "changed snapshot",
        metadata: { path: "src/app.js", sha256: "sha-2" },
      }),
      toolStep(4, "workspace.readFile", { path: "missing.js" }, {
        content: "missing",
        isError: true,
        metadata: { path: "missing.js" },
      }),
      toolStep(5, "workspace.listFiles", {}, { content: "src/app.js" }),
      toolStep(6, "workspace.searchText", { query: "render" }, {
        content: "src/app.js:1",
      }),
      toolStep(7, "navbrain.search", { query: "counter" }, {
        content: "reference",
      }),
    ];

    assert.deepStrictEqual(summarizeAgentReadTelemetry(steps), {
      fileReadCalls: 5,
      successfulFileReadCalls: 4,
      failedFileReadCalls: 1,
      fullFileReadCalls: 3,
      rangeReadCalls: 2,
      uniqueFilesRead: 1,
      uniqueFileVersionsRead: 2,
      sameVersionRereads: 2,
      exactRepeatedReads: 1,
      listFileCalls: 1,
      textSearchCalls: 1,
      navBrainSearchCalls: 1,
      retrievalObservationChars:
        "first snapshot".length +
        "first range".length +
        "same range".length +
        "changed snapshot".length +
        "missing".length +
        "src/app.js".length +
        "src/app.js:1".length +
        "reference".length,
    });
  });
});

function toolStep(
  index: number,
  name: string,
  input: Record<string, unknown>,
  observation: AgentToolResult,
): AgentStep {
  return {
    index,
    decision: { type: "tool", name, input },
    observation,
    startedAt: "2026-09-19T00:00:00.000Z",
    completedAt: "2026-09-19T00:00:00.001Z",
  };
}
