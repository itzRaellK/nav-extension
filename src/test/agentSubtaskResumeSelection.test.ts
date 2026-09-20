import * as assert from "assert";
import * as vscode from "vscode";
import {
  maybeRunSubtaskOrchestration,
} from "../core/agent/agentSubtaskOrchestrator";
import { AgentConversationRunner } from "../core/agent/agentConversationRunner";
import {
  selectAgentSubtaskResumeState,
} from "../core/agent/agentSubtaskResumeSelection";
import {
  AgentSubtaskStateHost,
  AgentSubtaskStateStore,
} from "../core/agent/agentSubtaskStore";
import {
  AgentTaskGraphState,
  buildAgentTaskGraphFromChangeSet,
  createAgentTaskGraphState,
} from "../core/agent/agentSubtasks";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import { AgentTool } from "../core/agent/agentTypes";
import { AIProvider } from "../providers/aiProvider";
import { ConversationPerformanceTrace } from "../core/performance/conversationPerformance";

suite("Agent subtask resume selection", () => {
  test("selects an older incomplete graph by explicit run id", () => {
    const latest = createState(
      "run-profile-settings",
      "Configure model profile settings",
      "src/ui/settingsPanel.ts",
      "2026-09-19T12:00:00.000Z",
    );
    const older = createState(
      "run-checkout-flow",
      "Repair checkout flow",
      "src/checkout.ts",
      "2026-09-19T10:00:00.000Z",
    );

    const selection = selectAgentSubtaskResumeState(
      [latest, older],
      "Retomar run-checkout-flow",
    );

    assert.strictEqual(selection.kind, "selected");
    assert.strictEqual(selection.state.graph.rootRunId, "run-checkout-flow");
    assert.strictEqual(selection.reason, "explicit-run-id");
  });

  test("selects the graph whose file and goal match the resume request", () => {
    const latest = createState(
      "run-profile-settings",
      "Configure model profile settings",
      "src/ui/settingsPanel.ts",
      "2026-09-19T12:00:00.000Z",
    );
    const older = createState(
      "run-checkout-flow",
      "Repair checkout payment flow",
      "src/checkout.ts",
      "2026-09-19T10:00:00.000Z",
    );

    const selection = selectAgentSubtaskResumeState(
      [latest, older],
      "Continue o checkout em src/checkout.ts",
    );

    assert.strictEqual(selection.kind, "selected");
    assert.strictEqual(selection.state.graph.rootRunId, "run-checkout-flow");
    assert.strictEqual(selection.reason, "goal-match");
  });

  test("uses recency only to break a positive semantic tie", () => {
    const latest = createState(
      "run-checkout-new",
      "Repair checkout validation",
      "src/new-checkout.ts",
      "2026-09-19T12:00:00.000Z",
    );
    const older = createState(
      "run-checkout-old",
      "Repair checkout validation",
      "src/old-checkout.ts",
      "2026-09-19T10:00:00.000Z",
    );

    const selection = selectAgentSubtaskResumeState(
      [older, latest],
      "Retomar checkout validation",
    );

    assert.strictEqual(selection.kind, "selected");
    assert.strictEqual(selection.state.graph.rootRunId, "run-checkout-new");
    assert.strictEqual(selection.reason, "recent-goal-match");
  });

  test("keeps a generic resume request ambiguous when several graphs exist", () => {
    const selection = selectAgentSubtaskResumeState(
      [
        createState(
          "run-profile-settings",
          "Configure model profile settings",
          "src/ui/settingsPanel.ts",
          "2026-09-19T12:00:00.000Z",
        ),
        createState(
          "run-checkout-flow",
          "Repair checkout flow",
          "src/checkout.ts",
          "2026-09-19T10:00:00.000Z",
        ),
      ],
      "Continuar de onde paramos",
    );

    assert.strictEqual(selection.kind, "ambiguous");
    assert.strictEqual(selection.candidates.length, 2);
  });

  test("excludes completed graphs before selecting a resumable candidate", () => {
    const completed = {
      ...createState(
        "run-latest-completed",
        "Finished profile settings",
        "src/ui/settingsPanel.ts",
        "2026-09-19T12:00:00.000Z",
      ),
      status: "completed" as const,
    };
    const incomplete = createState(
      "run-checkout-flow",
      "Repair checkout flow",
      "src/checkout.ts",
      "2026-09-19T10:00:00.000Z",
    );

    const selection = selectAgentSubtaskResumeState(
      [completed, incomplete],
      "Continue the previous task",
    );

    assert.strictEqual(selection.kind, "selected");
    assert.strictEqual(selection.state.graph.rootRunId, "run-checkout-flow");
    assert.strictEqual(selection.reason, "single");
  });

  test("loads every incomplete stored graph in update order", async () => {
    let storedContent: Uint8Array | undefined;
    const host: AgentSubtaskStateHost = {
      async readFile() {
        if (!storedContent) {
          throw new Error("State file does not exist.");
        }

        return storedContent;
      },
      async writeFile(_uri, content) {
        storedContent = content;
      },
      async createDirectory() {
        return undefined;
      },
    };
    const store = new AgentSubtaskStateStore(
      vscode.Uri.file("C:/tmp/nav-resume-selection"),
      host,
    );
    const older = createState(
      "run-checkout-old",
      "Repair checkout flow",
      "src/checkout.ts",
      "2026-09-19T10:00:00.000Z",
    );
    const newer = createState(
      "run-checkout-new",
      "Repair checkout validation",
      "src/checkoutValidation.ts",
      "2026-09-19T11:00:00.000Z",
    );
    const completed = {
      ...createState(
        "run-settings-completed",
        "Finish model settings",
        "src/ui/settingsPanel.ts",
        "2026-09-19T12:00:00.000Z",
      ),
      status: "completed" as const,
    };

    await store.saveState(older);
    await store.saveState(newer);
    await store.saveState(completed);

    const resumable = await store.loadResumableStates();

    assert.deepStrictEqual(
      resumable.map((state) => state.graph.rootRunId),
      ["run-checkout-new", "run-checkout-old"],
    );
  });

  test("does not call the provider or execute tools for an ambiguous resume", async () => {
    const states = [
      createState(
        "run-profile-settings",
        "Configure model profile settings",
        "src/ui/settingsPanel.ts",
        "2026-09-19T12:00:00.000Z",
      ),
      createState(
        "run-checkout-flow",
        "Repair checkout flow",
        "src/checkout.ts",
        "2026-09-19T10:00:00.000Z",
      ),
    ];
    let providerCalls = 0;
    let toolCalls = 0;
    const provider: AIProvider = {
      async chat() {
        providerCalls += 1;
        throw new Error("Provider must not be called.");
      },
    };
    const tools = new AgentToolRegistry([
      createNoopTool("workspace.planChanges", () => {
        toolCalls += 1;
      }),
      createNoopTool("workspace.applyPatch", () => {
        toolCalls += 1;
      }),
    ]);

    const result = await maybeRunSubtaskOrchestration({
      runId: "resume-selection-request",
      goal: "Continuar de onde paramos",
      provider,
      tools,
      recentMessages: [],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      subtaskStateStore: {
        async loadLatest() {
          return states[0];
        },
        async loadRun(runId) {
          return states.find((state) => state.graph.rootRunId === runId);
        },
        async loadResumableStates() {
          return states;
        },
        async saveState() {
          throw new Error("Ambiguous selection must not save state.");
        },
      },
      onActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result?.state, undefined);
    assert.match(result?.result.content ?? "", /run-profile-settings/);
    assert.match(result?.result.content ?? "", /run-checkout-flow/);
    assert.match(result?.result.content ?? "", /informe o runId/);
    assert.strictEqual(providerCalls, 0);
    assert.strictEqual(toolCalls, 0);
  });

  test("short-circuits exploration and planning for ambiguity in the conversation runner", async () => {
    const states = [
      createState(
        "run-profile-settings",
        "Configure model profile settings",
        "src/ui/settingsPanel.ts",
        "2026-09-19T12:00:00.000Z",
      ),
      createState(
        "run-checkout-flow",
        "Repair checkout flow",
        "src/checkout.ts",
        "2026-09-19T10:00:00.000Z",
      ),
    ];
    let providerCalls = 0;
    let toolCalls = 0;
    const provider: AIProvider = {
      async chat() {
        providerCalls += 1;
        throw new Error("Provider must not be called.");
      },
    };
    const tools = new AgentToolRegistry([
      createNoopTool("workspace.readFile", () => {
        toolCalls += 1;
      }, "read"),
      createNoopTool("workspace.planChanges", () => {
        toolCalls += 1;
      }),
      createNoopTool("workspace.applyPatch", () => {
        toolCalls += 1;
      }),
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "resume-selection-conversation",
      goal: "Continuar de onde paramos",
      provider,
      tools,
      recentMessages: [],
      autonomy: "ask",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "resume-selection-conversation",
      ),
      verifierPolicy: {
        includeGitDiff: true,
        includeDiagnostics: true,
        includePreview: true,
        includeTests: true,
      },
      enableReadOnlyExploration: true,
      subtaskStateStore: createStateRepository(states),
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.subtasks, undefined);
    assert.match(result.responseContent, /run-profile-settings/);
    assert.match(result.responseContent, /run-checkout-flow/);
    assert.strictEqual(providerCalls, 0);
    assert.strictEqual(toolCalls, 0);
  });
});

function createState(
  runId: string,
  summary: string,
  path: string,
  updatedAt: string,
): AgentTaskGraphState {
  return {
    ...createAgentTaskGraphState(
      buildAgentTaskGraphFromChangeSet(
        {
          id: `${runId}-changes`,
          summary,
          operations: [{
            kind: "edit",
            path,
            reason: summary,
          }],
          verification: [],
        },
        {
          rootRunId: runId,
          rootGoal: summary,
        },
      ),
    ),
    status: "failed",
    updatedAt,
  };
}

function createNoopTool(
  name: string,
  onExecute: () => void,
  risk: AgentTool["risk"] = "write",
): AgentTool {
  return {
    name,
    description: name,
    inputSchema: {
      type: "object",
    },
    risk,
    async execute() {
      onExecute();
      return {
        content: "Unexpected execution.",
      };
    },
  };
}

function createStateRepository(states: AgentTaskGraphState[]) {
  return {
    async loadLatest() {
      return states[0];
    },
    async loadRun(runId: string) {
      return states.find((state) => state.graph.rootRunId === runId);
    },
    async loadResumableStates() {
      return states;
    },
    async saveState() {
      throw new Error("Ambiguous selection must not save state.");
    },
  };
}
