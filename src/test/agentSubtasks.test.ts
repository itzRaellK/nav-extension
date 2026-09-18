import * as assert from "assert";
import {
  hasBroadPlanSignal,
  hasBroadTaskSignal,
} from "../core/agent/agentSubtaskOrchestrator";
import {
  AgentTaskGraph,
  buildAgentTaskGraphFromChangeSet,
  getRunnableSubtaskBatches,
  validateAgentTaskGraph,
} from "../core/agent/agentSubtasks";
import {
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentTool,
} from "../core/agent/agentTypes";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import { scopeToolsForSubtask } from "../core/agent/agentSubtaskScope";
import { buildChildContext, buildChildGoal } from "../core/agent/agentSubtaskPrompts";
import { selectAgentTurnTools } from "../core/agent/agentRuntime";
import { AgentSubtaskReceipt } from "../core/agent/agentSubtasks";

suite("Agent subtasks", () => {
  test("a creation child can read companion files without gaining permission to overwrite them", async () => {
    const graph = buildAgentTaskGraphFromChangeSet({
      summary: "Create markup and its stylesheet.",
      operations: [
        { kind: "create", path: "index.html", reason: "Define the product markup." },
        { kind: "create", path: "styles.css", reason: "Style the existing product markup." },
      ],
      verification: [],
    }, { rootGoal: "Create index.html and styles.css." });
    const cssTask = graph.tasks[1];
    let writes = 0;
    const readTool: AgentTool = {
      name: "workspace.readFile", description: "Read current markup.", risk: "read",
      inputSchema: { type: "object" },
      execute: async () => ({ content: '<article class="produto-card">Cafe</article>', metadata: { path: "index.html", sha256: "current-sha" } }),
    };
    const createTool: AgentTool = {
      name: "workspace.createFile", description: "Create a file.", risk: "write",
      inputSchema: { type: "object" },
      execute: async () => { writes += 1; return { content: "created" }; },
    };
    const planTool: AgentTool = { ...createTool, name: "workspace.planChanges", risk: "read" };
    const scoped = scopeToolsForSubtask(new AgentToolRegistry([readTool, createTool, planTool]), cssTask,
      new Map(graph.operations.map(operation => [operation.id, operation])));
    assert.ok(selectAgentTurnTools(scoped.list(), []).some(tool => tool.name === "workspace.readFile"));
    assert.ok(cssTask.allowedTools.includes("workspace.readRange"));
    const read = await scoped.execute("workspace.readFile", { path: "index.html" }, { runId: "test" });
    assert.ok(!read.isError, read.content);
    assert.match(read.content, /produto-card/);
    const overwrite = await scoped.execute("workspace.createFile", {
      files: [{ path: "index.html", content: "wrong", overwrite: true }],
    }, { runId: "test" });
    assert.strictEqual(overwrite.metadata?.subtaskScopeViolation, true);
    const replan = await scoped.execute("workspace.planChanges", {
      summary: "Expand scope", operations: [{ kind: "create", path: "index.html", reason: "wrong" }],
    }, { runId: "test" });
    assert.strictEqual(replan.metadata?.subtaskScopeViolation, true);
    assert.strictEqual(writes, 0);
    assert.deepStrictEqual(cssTask.writeSet, ["styles.css"]);
    const create = await scoped.execute("workspace.createFile", {
      files: [{ path: "styles.css", content: ".produto-card { display: grid; }" }],
    }, { runId: "test" });
    assert.ok(!create.isError, create.content);
    assert.strictEqual(writes, 1);
  });

  test("creation context points to completed companion artifacts when receipts omit their contracts", () => {
    const graph = buildAgentTaskGraphFromChangeSet({
      summary: "Create markup and styles.",
      operations: [
        { kind: "create", path: "index.html", reason: "Create markup." },
        { kind: "create", path: "styles.css", reason: "Style the markup." },
      ], verification: [],
    }, { rootGoal: "Create index.html and styles.css." });
    const receipt: AgentSubtaskReceipt = {
      taskId: graph.tasks[0].id, status: "completed", summary: "File created.",
      changedFiles: [{ path: "index.html", operation: "created", sha256: "html-sha" }],
      fileShas: { "index.html": { after: "html-sha" } }, resultingSha256: { "index.html": "html-sha" },
      exportedContracts: ["task.result"], acceptance: [], unresolvedIssues: [], undoActions: [], completedAt: new Date(0).toISOString(),
    };
    const task = graph.tasks[1];
    const context = buildChildContext({ prompt: {}, graph, task, receipts: [receipt] });
    const goal = buildChildGoal({ graph, task, operationsById: new Map(graph.operations.map(op => [op.id, op])) });
    assert.match(context, /Completed artifact references:[\s\S]*index\.html/);
    assert.match(goal, /Read relevant companion files/);
    assert.match(goal, /exact identifiers and interfaces/);
    assert.doesNotMatch(buildChildContext({ prompt: {}, graph, task, receipts: [{ ...receipt, status: "stale" }] }), /Completed artifact references:/);
    assert.doesNotMatch(buildChildContext({ prompt: {}, graph, task, receipts: [] }), /Completed artifact references:/);
    assert.doesNotMatch(buildChildContext({ prompt: {}, graph, task: { ...task, allowedTools: ["browser.preview"] }, receipts: [receipt] }), /Completed artifact references:/);
    const deleted = { ...receipt, taskId: "delete", changedFiles: [{ path: "index.html", operation: "deleted" as const }] };
    assert.doesNotMatch(buildChildContext({ prompt: {}, graph, task, receipts: [receipt, deleted] }), /Completed artifact references:/);
  });

  test("does not treat technology stack slashes as broad file scope", () => {
    assert.strictEqual(
      hasBroadTaskSignal(
        "Crie um botao reutilizavel para Next.js/React/TS com children.",
      ),
      false,
    );
    assert.strictEqual(
      hasBroadPlanSignal({
        summary: "Criar um Button reutilizavel.",
        steps: [
          "Definir props do componente.",
          "Compor classes externas.",
          "Renderizar children.",
        ],
        risks: [],
        verification: ["Revisar tipagem."],
      }),
      false,
    );
  });

  test("does not treat slash-separated landing page wording as file scope", () => {
    assert.strictEqual(
      hasBroadTaskSignal(
        "Crie uma landing page de CS2/esports em um unico arquivo HTML com estados hover/focus.",
      ),
      false,
    );
  });

  test("uses model-declared artifact scope before textual broad plan signals", () => {
    assert.strictEqual(
      hasBroadPlanSignal({
        summary: "Create one self-contained landing page file.",
        steps: [
          "Create index.html.",
          "Keep HTML, CSS, and JavaScript in the same file.",
        ],
        risks: [],
        verification: ["Confirm no extra files were created."],
        artifactScope: {
          mode: "single",
          paths: ["index.html"],
        },
      }),
      false,
    );

    assert.strictEqual(
      hasBroadPlanSignal({
        summary: "Create a split landing page implementation.",
        steps: ["Create markup.", "Create styles.", "Create interaction."],
        risks: [],
        verification: ["Confirm all artifacts exist."],
        artifactScope: {
          mode: "multiple",
          paths: ["index.html", "styles.css", "script.js"],
        },
      }),
      true,
    );
  });

  test("allows framework scaffolds with more than twelve bounded tasks", () => {
    const operations: AgentChangeSetOperation[] = [
      ...[
        "package.json",
        "index.html",
        "src/main.tsx",
        "src/App.tsx",
        "src/styles.css",
        "src/components/Hero.tsx",
        "src/components/Experiences.tsx",
        "src/components/Tickets.tsx",
        "src/components/Schedule.tsx",
        "src/components/Footer.tsx",
        "src/components/Navbar.tsx",
        "src/components/CTA.tsx",
        "src/components/AnimatedSection.tsx",
      ].map((path): AgentChangeSetOperation => ({
        kind: "create",
        path,
        reason: `Create ${path}.`,
      })),
      {
        kind: "command",
        command: "npm install",
        reason: "Install frontend dependencies.",
      },
    ];
    const changeSet: AgentChangeSet = {
      summary: "Create a Vite React landing page project.",
      operations,
      verification: ["Run npm run build."],
    };

    const graph = buildAgentTaskGraphFromChangeSet(changeSet, {
      rootGoal: "Create a React/Vite anime landing page with dependencies.",
    });

    assert.strictEqual(graph.tasks.length, 14);
    assert.deepStrictEqual(validateAgentTaskGraph(graph), {
      valid: true,
      errors: [],
    });
  });

  test("builds a sequential task graph from a three-file change set", () => {
    const changeSet: AgentChangeSet = {
      summary: "Improve landing page structure, presentation, and interaction.",
      operations: [
        {
          kind: "edit",
          path: "index.html",
          reason: "Add stable DOM sections for the page.",
        },
        {
          kind: "edit",
          path: "styles.css",
          reason: "Style the confirmed sections.",
        },
        {
          kind: "edit",
          path: "script.js",
          reason: "Animate the confirmed sections.",
        },
        {
          kind: "verify",
          reason: "Confirm preview, diff, and diagnostics.",
        },
      ],
      verification: ["Run browser preview", "Inspect git diff"],
    };

    const graph = buildAgentTaskGraphFromChangeSet(changeSet, {
      rootRunId: "run-1",
      rootGoal: "Improve the landing page with animations.",
      artifactHints: [
        {
          path: "index.html",
          kind: "markup-document",
          role: "page-structure",
        },
        {
          path: "styles.css",
          kind: "stylesheet",
          role: "page-presentation",
        },
        {
          path: "script.js",
          kind: "client-script",
          role: "page-interaction",
        },
      ],
    });

    assert.strictEqual(graph.tasks.length, 4);
    assert.deepStrictEqual(
      graph.tasks.map((task) => task.status),
      ["ready", "ready", "ready", "pending"],
    );
    assert.deepStrictEqual(graph.tasks[0].primaryArtifacts, [
      {
        path: "index.html",
        kind: "markup-document",
        role: "page-structure",
      },
    ]);
    assert.deepStrictEqual(
      graph.tasks[3].dependencyIds,
      graph.tasks.slice(0, 3).map((task) => task.id),
    );
    assert.deepStrictEqual(graph.tasks[0].writeSet, ["index.html"]);
    assert.ok(graph.tasks[0].allowedTools.includes("workspace.applyPatch"));
    assert.ok(graph.tasks[3].allowedTools.includes("browser.preview"));
  });

  test("groups runnable tasks by disjoint write sets", () => {
    const graph = buildAgentTaskGraphFromChangeSet(
      {
        summary: "Edit independent files and verify.",
        operations: [
          {
            kind: "edit",
            path: "src/a.ts",
            reason: "Change A.",
          },
          {
            kind: "edit",
            path: "src/b.ts",
            reason: "Change B.",
          },
          {
            kind: "verify",
            reason: "Verify both edits.",
          },
        ],
        verification: [],
      },
      {
        rootGoal: "Change A and B.",
      },
    );

    assert.deepStrictEqual(getRunnableSubtaskBatches(graph), [
      {
        taskIds: [graph.tasks[0].id, graph.tasks[1].id],
        writeSet: ["src/a.ts", "src/b.ts"],
      },
    ]);
    assert.deepStrictEqual(
      getRunnableSubtaskBatches(graph, [{
        taskId: graph.tasks[0].id,
        status: "completed",
        summary: "A done.",
        changedFiles: [],
        fileShas: {},
        resultingSha256: {},
        exportedContracts: [],
        acceptance: [],
        unresolvedIssues: [],
        undoActions: [],
        completedAt: "2026-08-25T00:00:00.000Z",
      }, {
        taskId: graph.tasks[1].id,
        status: "completed",
        summary: "B done.",
        changedFiles: [],
        fileShas: {},
        resultingSha256: {},
        exportedContracts: [],
        acceptance: [],
        unresolvedIssues: [],
        undoActions: [],
        completedAt: "2026-08-25T00:00:00.000Z",
      }]),
      [{
        taskIds: [graph.tasks[2].id],
        writeSet: [],
      }],
    );
  });

  test("keeps artifact semantics open instead of validating a language enum", () => {
    const changeSet: AgentChangeSet = {
      summary: "Update rendering shader.",
      operations: [
        {
          kind: "edit",
          path: "Shaders/Water.usf",
          reason: "Adjust refraction.",
        },
      ],
      verification: [],
    };

    const graph = buildAgentTaskGraphFromChangeSet(changeSet, {
      rootGoal: "Make the water shader less noisy.",
      artifactHints: [
        {
          path: "Shaders/Water.usf",
          kind: "unreal-shader-source",
          role: "water-refraction",
        },
      ],
    });

    assert.strictEqual(
      graph.tasks[0].primaryArtifacts[0].kind,
      "unreal-shader-source",
    );
    assert.deepStrictEqual(validateAgentTaskGraph(graph), {
      valid: true,
      errors: [],
    });
  });

  test("adds dependencies for repeated operations on the same artifact", () => {
    const changeSet: AgentChangeSet = {
      summary: "Update session implementation and verification.",
      operations: [
        {
          kind: "edit",
          path: "src/auth/session.ts",
          reason: "Add session parsing.",
        },
        {
          kind: "edit",
          path: "src/auth/session.ts",
          reason: "Wire validation after parsing.",
        },
      ],
      verification: [],
    };

    const graph = buildAgentTaskGraphFromChangeSet(changeSet, {
      rootGoal: "Harden session handling.",
    });

    assert.deepStrictEqual(graph.tasks[1].dependencyIds, [graph.tasks[0].id]);
  });

  test("rejects child ownership outside the root change set", () => {
    const graph = buildAgentTaskGraphFromChangeSet(
      {
        summary: "Edit one file.",
        operations: [
          {
            kind: "edit",
            path: "src/a.ts",
            reason: "Change A.",
          },
        ],
        verification: [],
      },
      {
        rootGoal: "Change A.",
      },
    );

    const invalid: AgentTaskGraph = {
      ...graph,
      tasks: [
        {
          ...graph.tasks[0],
          primaryArtifacts: [
            {
              path: "src/b.ts",
              kind: "typescript-source",
              role: "unplanned-file",
            },
          ],
          writeSet: ["src/b.ts"],
        },
      ],
    };
    const validation = validateAgentTaskGraph(invalid);

    assert.strictEqual(validation.valid, false);
    assert.match(validation.errors.join("\n"), /outside the root change set/);
  });

  test("rejects dependency cycles", () => {
    const graph = buildAgentTaskGraphFromChangeSet(
      {
        summary: "Edit two files.",
        operations: [
          {
            kind: "edit",
            path: "src/a.ts",
            reason: "Change A.",
          },
          {
            kind: "edit",
            path: "src/b.ts",
            reason: "Change B.",
          },
        ],
        verification: [],
      },
      {
        rootGoal: "Change A and B.",
      },
    );
    const invalid: AgentTaskGraph = {
      ...graph,
      tasks: [
        {
          ...graph.tasks[0],
          dependencyIds: [graph.tasks[1].id],
        },
        {
          ...graph.tasks[1],
          dependencyIds: [graph.tasks[0].id],
        },
      ],
    };
    const validation = validateAgentTaskGraph(invalid);

    assert.strictEqual(validation.valid, false);
    assert.match(validation.errors.join("\n"), /dependency cycle/);
  });
});
