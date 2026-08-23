import * as assert from "assert";
import { AgentVerifier } from "../core/agent/agentVerifier";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentRunResult,
  AgentTool,
  AgentToolResult,
} from "../core/agent/agentTypes";

suite("Agent verifier", () => {
  test("runs diff, diagnostics and package validation for changed files", async () => {
    const calls: Array<{ name: string; input: unknown }> = [];
    const verifier = new AgentVerifier(
      new AgentToolRegistry([
        createTool("git.diff", calls, {
          content: "diff ok",
          metadata: { exitCode: 0 },
        }),
        createTool("diagnostics.get", calls, {
          content: "No diagnostics.",
          metadata: { count: 0 },
        }),
        createTool("tests.run", calls, {
          content: "Tests passed.",
          metadata: { exitCode: 0 },
        }),
      ]),
    );

    const report = await verifier.verify(createRunResult(), {
      testScript: "check-types",
    });

    assert.strictEqual(report.status, "passed");
    assert.match(report.summary, /git\.diff: passed/);
    assert.deepStrictEqual(calls, [
      {
        name: "git.diff",
        input: {
          includeUntracked: true,
          paths: ["src/app.ts", "index.html"],
        },
      },
      {
        name: "diagnostics.get",
        input: {
          severity: "error",
          limit: 100,
        },
      },
      {
        name: "tests.run",
        input: {
          script: "check-types",
        },
      },
    ]);
  });

  test("marks diagnostics with errors as failed", async () => {
    const verifier = new AgentVerifier(
      new AgentToolRegistry([
        createTool("diagnostics.get", [], {
          content: "Found 1 diagnostic.",
          metadata: { count: 1 },
        }),
      ]),
    );

    const report = await verifier.verify(createRunResult(), {
      includeGitDiff: false,
      includeTests: false,
    });

    assert.strictEqual(report.status, "failed");
    assert.strictEqual(report.steps[0].status, "failed");
  });

  test("runs browser preview for changed HTML files when enabled", async () => {
    const calls: Array<{ name: string; input: unknown }> = [];
    const verifier = new AgentVerifier(
      new AgentToolRegistry([
        createTool("browser.preview", calls, {
          content: "Preview checked index.html.",
        }),
      ]),
    );

    const report = await verifier.verify(createRunResult(), {
      includeGitDiff: false,
      includeDiagnostics: false,
      includeTests: false,
      includePreview: true,
    });

    assert.strictEqual(report.status, "passed");
    assert.deepStrictEqual(calls, [
      {
        name: "browser.preview",
        input: {
          path: "index.html",
          open: true,
        },
      },
    ]);
  });

  test("skips missing verification tools", async () => {
    const report = await new AgentVerifier(new AgentToolRegistry()).verify(
      createRunResult(),
      {
        includeTests: false,
      },
    );

    assert.strictEqual(report.status, "skipped");
    assert.deepStrictEqual(
      report.steps.map((step) => step.status),
      ["skipped", "skipped"],
    );
  });
});

function createTool(
  name: string,
  calls: Array<{ name: string; input: unknown }>,
  result: AgentToolResult,
): AgentTool {
  return {
    name,
    description: `${name} test tool.`,
    risk: name === "tests.run" ? "execute" : "read",
    inputSchema: {
      type: "object",
    },
    execute: async (input) => {
      calls.push({ name, input });
      return result;
    },
  };
}

function createRunResult(): AgentRunResult {
  return {
    runId: "agent-verify",
    status: "completed",
    content: "Done.",
    steps: [],
    undoPlan: [],
    workingSet: {
      files: [
        {
          path: "src/app.ts",
          operation: "modified",
        },
        {
          path: "index.html",
          operation: "created",
        },
        {
          path: "src/readme.md",
          operation: "read",
        },
      ],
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
}
