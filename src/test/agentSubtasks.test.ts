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
} from "../core/agent/agentTypes";

suite("Agent subtasks", () => {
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
