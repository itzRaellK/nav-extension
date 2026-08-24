import * as assert from "assert";
import * as vscode from "vscode";
import {
  formatProjectMemoryInspect,
  formatProjectMemoryContext,
  ProjectMemoryEntry,
  ProjectMemoryHost,
  ProjectMemorySnapshot,
  ProjectMemoryStore,
} from "../core/projectMemory/projectMemory";
import { AgentRunResult } from "../core/agent/agentTypes";
import { AgentReviewReport } from "../core/agent/agentReviewer";
import { AgentVerificationReport } from "../core/agent/agentVerifier";
import { buildContextCondenserMessages } from "../core/context/contextCondenserText";

type AgentResultOverrides = Partial<Omit<AgentRunResult, "workingSet">> &
  Partial<AgentRunResult["workingSet"]> & {
    workingSet?: Partial<AgentRunResult["workingSet"]>;
  };

class MemoryProjectMemoryHost implements ProjectMemoryHost {
  readonly files = new Map<string, Uint8Array>();

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const content = this.files.get(uri.toString());

    if (!content) {
      throw new Error("File not found.");
    }

    return content;
  }

  async writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void> {
    this.files.set(uri.toString(), content);
  }

  async createDirectory(): Promise<void> {
    // The memory host does not need directory bookkeeping.
  }

  async deleteFile(uri: vscode.Uri): Promise<void> {
    this.files.delete(uri.toString());
  }
}

suite("Project memory", () => {
  test("loads an empty snapshot when no memory exists", async () => {
    const store = createMemoryStore();
    const snapshot = await store.load();

    assert.strictEqual(snapshot.schemaVersion, 1);
    assert.deepStrictEqual(snapshot.entries, []);
    assert.strictEqual(formatProjectMemoryContext(snapshot), undefined);
  });

  test("stores and formats durable project facts", async () => {
    const store = createMemoryStore();

    await store.addEntry({
      category: "architecture",
      text: "Nav is the agent runtime; models are configurable resources.",
      source: "docs/details.md",
      tags: ["architecture"],
    });
    await store.addEntry({
      category: "decision",
      text: "Intent is resolved by the orchestrator before model routing.",
    });

    const snapshot = await store.load();
    const context = formatProjectMemoryContext(snapshot);

    assert.strictEqual(snapshot.entries.length, 2);
    assert.match(context ?? "", /Project memory/);
    assert.match(context ?? "", /Architecture/);
    assert.match(context ?? "", /Nav is the agent runtime/);
    assert.match(context ?? "", /Decisions/);
    assert.match(context ?? "", /orchestrator/);
  });

  test("records completed agent runs as useful task memory", async () => {
    const store = createMemoryStore();
    const result = createAgentResult("agent-1", {
      content: "Implemented terminal.run and validated tests.",
      files: [
        {
          path: "src/core/agent/tools/terminalTools.ts",
          operation: "created",
        },
        {
          path: "src/test/agentRuntime.test.ts",
          operation: "modified",
        },
      ],
      commands: [
        {
          tool: "tests.run",
          script: "test",
          exitCode: 0,
          timedOut: false,
        },
      ],
      navBrainQueries: ["terminal.run"],
    });
    const verification: AgentVerificationReport = {
      runId: "agent-1",
      status: "passed",
      summary: "Verification passed.",
      steps: [
        {
          tool: "git.diff",
          status: "passed",
          input: {},
          content: "diff",
        },
        {
          tool: "tests.run",
          status: "passed",
          input: {},
          content: "ok",
        },
      ],
    };

    const entry = await store.recordAgentRun({
      goal: "Add terminal.run",
      result,
      autonomy: "ask",
      verification,
    });
    const context = formatProjectMemoryContext(await store.load());

    assert.ok(entry);
    assert.strictEqual(entry.category, "task");
    assert.deepStrictEqual(entry.tags, [
      "agent-run",
      "ask",
      "changed-files",
      "verification:passed",
    ]);
    assert.match(context ?? "", /Recent Tasks/);
    assert.match(context ?? "", /Add terminal\.run/);
    assert.match(context ?? "", /terminalTools\.ts/);
    assert.match(context ?? "", /tests\.run test exit=0/);
    assert.match(context ?? "", /Verification: passed \(tests\.run:passed\)/);
  });

  test("can omit recent task memory from prompt context", async () => {
    const store = createMemoryStore();

    await store.addEntry({
      category: "decision",
      text: "Keep generated task history out of fresh chats by default.",
    });
    await store.recordAgentRun({
      goal: "Create a CS2 landing page",
      result: createAgentResult("agent-task", {
        content: "Created landing page files.",
        files: [
          {
            path: "index.html",
            operation: "created",
          },
        ],
      }),
      autonomy: "autoEdit",
    });

    const context = formatProjectMemoryContext(await store.load(), undefined, {
      includeTasks: false,
    });

    assert.match(context ?? "", /Keep generated task history/);
    assert.doesNotMatch(context ?? "", /CS2 landing page/);
    assert.doesNotMatch(context ?? "", /Recent Tasks/);
  });

  test("does not record failed agent runs", async () => {
    const store = createMemoryStore();
    const result = createAgentResult("agent-2", {
      status: "failed",
      content: "Failed.",
    });

    const entry = await store.recordAgentRun({
      goal: "Broken task",
      result,
      autonomy: "ask",
    });

    assert.strictEqual(entry, undefined);
    assert.deepStrictEqual((await store.load()).entries, []);
  });

  test("does not record read-only completed agent runs", async () => {
    const store = createMemoryStore();
    const result = createAgentResult("agent-3", {
      content: "Read files and explained the architecture.",
      files: [
        {
          path: "src/extension.ts",
          operation: "read",
        },
      ],
    });

    const entry = await store.recordAgentRun({
      goal: "Explain the extension entrypoint",
      result,
      autonomy: "ask",
    });

    assert.strictEqual(entry, undefined);
    assert.deepStrictEqual((await store.load()).entries, []);
  });

  test("records failed verification and review findings when useful", async () => {
    const store = createMemoryStore();
    const result = createAgentResult("agent-4", {
      content: "Updated the agent verifier.",
    });
    const verification: AgentVerificationReport = {
      runId: "agent-4",
      status: "failed",
      summary: "Tests failed.",
      steps: [
        {
          tool: "tests.run",
          status: "failed",
          input: {},
          content: "1 failing",
        },
      ],
    };
    const review: AgentReviewReport = {
      runId: "agent-4",
      status: "findings",
      summary: "Review found one issue.",
      findings: [
        {
          severity: "warning",
          title: "Verifier result is not persisted",
          detail: "ProjectMemory would miss verification context.",
        },
      ],
    };

    const entry = await store.recordAgentRun({
      goal: "Tighten verifier memory",
      result,
      autonomy: "autoEdit",
      verification,
      review,
    });

    assert.ok(entry);
    assert.match(entry.text, /Verification: failed \(tests\.run:failed\)/);
    assert.match(entry.text, /Review findings: warning Verifier result/);
    assert.deepStrictEqual(entry.tags, [
      "agent-run",
      "autoEdit",
      "verification:failed",
      "review:findings",
    ]);
  });

  test("deduplicates and prunes stale task entries", async () => {
    const store = createMemoryStore();
    const entries: ProjectMemoryEntry[] = Array.from({ length: 45 }, (_, index) =>
      createTaskEntry(index),
    );
    const snapshot: ProjectMemorySnapshot = {
      schemaVersion: 1,
      updatedAt: "2026-08-22T00:00:00.000Z",
      entries: [
        ...entries,
        {
          ...entries[44],
          id: "task-duplicate-old",
          updatedAt: "2026-06-20T00:00:00.000Z",
        },
      ],
    };

    await store.save(snapshot);

    const pruned = await store.load();

    assert.strictEqual(pruned.entries.length, 40);
    assert.ok(pruned.entries.some((entry) => entry.source === "agent:run-44"));
    assert.ok(!pruned.entries.some((entry) => entry.source === "agent:run-0"));
    assert.ok(!pruned.entries.some((entry) => entry.id === "task-duplicate-old"));
  });

  test("formats memory for inspection", async () => {
    const store = createMemoryStore();

    await store.addEntry({
      category: "decision",
      text: "Keep ProjectMemory outside the repository.",
      source: "docs/product/post-foundation-attack-plan.md",
      tags: ["manual", "memory"],
    });

    const inspect = formatProjectMemoryInspect(await store.load());

    assert.match(inspect, /## Decisions - decision-/);
    assert.match(inspect, /Keep ProjectMemory outside the repository/);
    assert.match(inspect, /Source: docs\/product/);
    assert.match(inspect, /Tags: manual, memory/);
  });

  test("feeds useful multi-run memory into the condenser evidence", async () => {
    const store = createMemoryStore();

    await store.recordAgentRun({
      goal: "Add terminal.run",
      result: createAgentResult("agent-5", {
        content: "Created terminal tool support.",
        files: [
          {
            path: "src/core/agent/tools/terminalTools.ts",
            operation: "created",
          },
        ],
      }),
      autonomy: "ask",
    });
    await store.recordAgentRun({
      goal: "Explain routing only",
      result: createAgentResult("agent-6", {
        content: "Read-only explanation.",
        files: [{ path: "src/core/modelRouter.ts", operation: "read" }],
      }),
      autonomy: "ask",
    });
    await store.recordAgentRun({
      goal: "Add ProjectMemory pruning",
      result: createAgentResult("agent-7", {
        content: "Updated memory pruning.",
        files: [
          {
            path: "src/core/projectMemory/projectMemory.ts",
            operation: "modified",
          },
        ],
      }),
      autonomy: "autoEdit",
    });

    const context = formatProjectMemoryContext(await store.load());
    const request = buildContextCondenserMessages(
      [{ role: "user", content: "Continue the agent runtime work" }],
      context,
      undefined,
      8_000,
    );
    const payload = JSON.parse(request[1].content) as {
      repositoryReferences?: string;
    };

    assert.match(payload.repositoryReferences ?? "", /Project memory/);
    assert.match(payload.repositoryReferences ?? "", /Add terminal\.run/);
    assert.match(payload.repositoryReferences ?? "", /Add ProjectMemory pruning/);
    assert.doesNotMatch(payload.repositoryReferences ?? "", /Explain routing only/);
  });

  test("clears workspace project memory", async () => {
    const store = createMemoryStore();

    await store.addEntry({
      category: "decision",
      text: "Persist ProjectMemory outside the repository.",
    });
    await store.clear();

    assert.deepStrictEqual((await store.load()).entries, []);
  });
});

function createMemoryStore(): ProjectMemoryStore {
  return new ProjectMemoryStore(
    vscode.Uri.parse("memory:/project-memory"),
    new MemoryProjectMemoryHost(),
    () => new Date("2026-08-22T00:00:00.000Z"),
  );
}

function createAgentResult(
  runId: string,
  overrides: AgentResultOverrides = {},
): AgentRunResult {
  const {
    files,
    navBrainQueries,
    git,
    diagnostics,
    commands,
    workingSet,
    ...resultOverrides
  } = overrides;
  const defaultWorkingSet: AgentRunResult["workingSet"] = {
    files: [],
    navBrainQueries: [],
    git: {
      statusRead: true,
      diffRead: true,
    },
    diagnostics: {
      read: true,
      count: 0,
    },
    commands: [],
  };

  return {
    runId,
    status: "completed",
    content: "Agent completed.",
    steps: [],
    undoPlan: [],
    ...resultOverrides,
    workingSet: {
      ...defaultWorkingSet,
      ...workingSet,
      files: files ?? workingSet?.files ?? defaultWorkingSet.files,
      navBrainQueries: navBrainQueries ?? workingSet?.navBrainQueries ??
        defaultWorkingSet.navBrainQueries,
      git: git ?? workingSet?.git ?? defaultWorkingSet.git,
      diagnostics: diagnostics ?? workingSet?.diagnostics ??
        defaultWorkingSet.diagnostics,
      commands: commands ?? workingSet?.commands ?? defaultWorkingSet.commands,
    },
  };
}

function createTaskEntry(index: number): ProjectMemoryEntry {
  const timestamp = new Date(Date.UTC(2026, 6, index + 1)).toISOString();

  return {
    id: `task-${index}`,
    category: "task",
    text: [
      `Goal: Task ${index}`,
      `Outcome: Completed task ${index}`,
      `Files: modified src/task-${index}.ts`,
      "Autonomy: ask",
    ].join("\n"),
    source: `agent:run-${index}`,
    tags: ["agent-run", "ask", "changed-files"],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
