import * as assert from "assert";
import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentActivity,
  AgentDecision,
  AgentTool,
  AgentTurnDriver,
  AgentTurnRequest,
} from "../core/agent/agentTypes";
import {
  createWorkspaceReadTools,
  hashText,
  validateWorkspaceRelativePath,
} from "../core/agent/tools/workspaceReadTools";
import {
  JsonAgentTurnDriver,
  parseAgentDecision,
} from "../core/agent/jsonAgentTurnDriver";
import {
  createAgentTurnDriver,
  NativeAgentTurnDriver,
} from "../core/agent/nativeAgentTurnDriver";
import {
  AIChatRequest,
  AIChatResponse,
  AIProvider,
  NativeToolCallingUnsupportedError,
} from "../providers/aiProvider";
import {
  applyExactTextEdits,
  createWorkspaceWriteTools,
  WorkspacePatchHost,
} from "../core/agent/tools/workspaceWriteTools";

class QueuedProvider implements AIProvider {
  readonly requests: AIChatRequest[] = [];

  constructor(private readonly responses: string[]) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    this.requests.push(request);
    const content = this.responses.shift();

    if (!content) {
      throw new Error("Queued provider has no response left.");
    }

    return { content };
  }
}

class NativeQueuedProvider implements AIProvider {
  readonly supportsNativeTools = true;
  readonly requests: AIChatRequest[] = [];

  constructor(
    private readonly responses: Array<AIChatResponse | Error>,
  ) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    this.requests.push(request);
    const response = this.responses.shift();

    if (!response) {
      throw new Error("Native queued provider has no response left.");
    }

    if (response instanceof Error) {
      throw response;
    }

    return response;
  }
}

class ScriptedDriver implements AgentTurnDriver {
  readonly requests: AgentTurnRequest[] = [];

  constructor(private readonly decisions: AgentDecision[]) {}

  async decide(request: AgentTurnRequest): Promise<AgentDecision> {
    this.requests.push(request);
    const decision = this.decisions.shift();

    if (!decision) {
      throw new Error("Scripted driver has no decision left.");
    }

    return decision;
  }
}

function createEchoTool(executions: unknown[]): AgentTool {
  return {
    name: "workspace.echo",
    description: "Echo a test value.",
    risk: "read",
    inputSchema: {
      type: "object",
    },
    getActivity: () => ({
      kind: "tool",
      label: "Reading test value…",
    }),
    execute: async (input) => {
      executions.push(input);
      return {
        content: `Observed ${JSON.stringify(input)}`,
      };
    },
  };
}

suite("Agent runtime", () => {
  test("registers the camelCase workspace tool names used by the runtime", () => {
    const registry = new AgentToolRegistry(createWorkspaceReadTools());

    assert.deepStrictEqual(
      registry.list().map((tool) => tool.name),
      [
        "workspace.listFiles",
        "workspace.searchText",
        "workspace.readFile",
        "workspace.readRange",
      ],
    );
  });

  test("parses strict, fenced and surrounding agent decisions", () => {
    assert.deepStrictEqual(
      parseAgentDecision(
        '```json\n{"type":"tool","name":"workspace.readFile","input":{"path":"src/a.ts"}}\n```',
      ),
      {
        type: "tool",
        name: "workspace.readFile",
        input: { path: "src/a.ts" },
      },
    );
    assert.deepStrictEqual(
      parseAgentDecision('Decision: {"type":"final","content":"Done"}'),
      { type: "final", content: "Done" },
    );
    assert.throws(
      () => parseAgentDecision('{"type":"tool","name":"x"}'),
      /input object/,
    );
  });

  test("repairs one malformed model decision", async () => {
    const provider = new QueuedProvider([
      "I should inspect a file.",
      '{"type":"final","content":"Recovered JSON."}',
    ]);
    const driver = new JsonAgentTurnDriver(provider);

    const decision = await driver.decide({
      runId: "repair",
      goal: "Inspect",
      tools: [],
      steps: [],
    });

    assert.deepStrictEqual(decision, {
      type: "final",
      content: "Recovered JSON.",
    });
    assert.strictEqual(provider.requests.length, 2);
    assert.match(
      provider.requests[1].messages.at(-1)?.content ?? "",
      /Return exactly one valid JSON object/,
    );
  });

  test("runs the normalized JSON driver through a real tool loop", async () => {
    const executions: unknown[] = [];
    const provider = new QueuedProvider([
      '{"type":"tool","name":"workspace.echo","input":{"path":"src/router.ts"}}',
      '{"type":"final","content":"The router was inspected."}',
    ]);
    const runtime = new AgentRuntime(
      new JsonAgentTurnDriver(provider),
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({
      runId: "shared-chat-run",
      goal: "Inspect the router",
      context: "Repository context",
    });

    assert.strictEqual(result.runId, "shared-chat-run");
    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "The router was inspected.");
    assert.deepStrictEqual(executions, [{ path: "src/router.ts" }]);
    assert.match(
      provider.requests[1].messages[1].content,
      /Observed/,
    );
  });

  test("runs native tool calls and returns observations as tool messages", async () => {
    const executions: unknown[] = [];
    const provider = new NativeQueuedProvider([
      {
        content: "",
        toolCalls: [
          {
            id: "call-read-router",
            name: "workspace.echo",
            input: { path: "src/router.ts" },
          },
        ],
      },
      {
        content: "The router was inspected through native tools.",
      },
    ]);
    const runtime = new AgentRuntime(
      createAgentTurnDriver(provider),
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({
      runId: "native-tool-run",
      goal: "Inspect the router",
    });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(executions, [{ path: "src/router.ts" }]);
    assert.strictEqual(provider.requests[0].toolChoice, "auto");
    assert.strictEqual(provider.requests[0].parallelToolCalls, undefined);
    assert.deepStrictEqual(provider.requests[0].tools?.[0], {
      name: "workspace.echo",
      description: "Echo a test value.",
      inputSchema: { type: "object" },
    });
    assert.deepStrictEqual(
      provider.requests[1].messages.map((message) => message.role),
      ["system", "user", "assistant", "tool"],
    );
    assert.strictEqual(
      provider.requests[1].messages[2].toolCalls?.[0].id,
      "call-read-router",
    );
    assert.strictEqual(
      provider.requests[1].messages[3].toolCallId,
      "call-read-router",
    );
    assert.match(provider.requests[1].messages[3].content, /Observed/);
  });

  test("falls back to the JSON driver when native tools are unsupported", async () => {
    const provider = new NativeQueuedProvider([
      new NativeToolCallingUnsupportedError("Tools unsupported"),
      {
        content: '{"type":"final","content":"Fallback completed."}',
      },
      {
        content: '{"type":"final","content":"Fallback reused."}',
      },
    ]);
    const driver = new NativeAgentTurnDriver(provider);
    const request: AgentTurnRequest = {
      runId: "native-fallback",
      goal: "Inspect",
      tools: [],
      steps: [],
    };

    assert.deepStrictEqual(await driver.decide(request), {
      type: "final",
      content: "Fallback completed.",
    });
    assert.deepStrictEqual(await driver.decide(request), {
      type: "final",
      content: "Fallback reused.",
    });
    assert.ok(provider.requests[0].tools);
    assert.strictEqual(provider.requests[1].tools, undefined);
    assert.strictEqual(provider.requests[2].tools, undefined);
  });

  test("normalizes textual function envelopes from local tool templates", async () => {
    const provider = new NativeQueuedProvider([
      {
        content:
          '{"name":"workspace.echo","arguments":{"path":"src/router.ts"}}',
      },
    ]);
    const decision = await new NativeAgentTurnDriver(provider).decide({
      runId: "compat-tool-envelope",
      goal: "Inspect",
      tools: [],
      steps: [],
    });

    assert.strictEqual(decision.type, "tool");

    if (decision.type === "tool") {
      assert.strictEqual(decision.name, "workspace.echo");
      assert.deepStrictEqual(decision.input, { path: "src/router.ts" });
      assert.match(decision.callId ?? "", /^compat-tool-/);
    }
  });

  test("executes a tool, returns its observation to the driver and completes", async () => {
    const executions: unknown[] = [];
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.echo",
        input: { value: "router" },
      },
      {
        type: "final",
        content: "Done.",
      },
    ]);
    const activities: AgentActivity[] = [];
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({
      goal: "Inspect the router",
      onActivity: (activity) => {
        activities.push(activity);
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Done.");
    assert.deepStrictEqual(executions, [{ value: "router" }]);
    assert.strictEqual(result.steps.length, 2);
    assert.strictEqual(
      driver.requests[1].steps[0].observation?.content,
      'Observed {"value":"router"}',
    );
    assert.ok(
      activities.some(
        (activity) =>
          activity.label === "Reading test value…" &&
          activity.status === "running",
      ),
    );
    assert.ok(
      activities.some(
        (activity) =>
          activity.label === "Reading test value…" &&
          activity.status === "completed",
      ),
    );
  });

  test("returns unknown tools as observations so the model can recover", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.missing",
        input: {},
      },
      {
        type: "final",
        content: "Recovered.",
      },
    ]);
    const runtime = new AgentRuntime(driver, new AgentToolRegistry());

    const result = await runtime.run({ goal: "Try a tool" });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.steps[0].observation?.isError, true);
    assert.match(
      result.steps[0].observation?.content ?? "",
      /Unknown tool: workspace\.missing/,
    );
  });

  test("stops a repeated identical tool loop", async () => {
    const executions: unknown[] = [];
    const repeatedDecision: AgentDecision = {
      type: "tool",
      name: "workspace.echo",
      input: { same: true },
    };
    const driver = new ScriptedDriver([
      repeatedDecision,
      repeatedDecision,
      repeatedDecision,
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({ goal: "Loop" });

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(result.steps.length, 2);
    assert.strictEqual(executions.length, 2);
    assert.match(result.content, /repeating the same tool call/i);
  });

  test("honors cancellation before asking the model for a decision", async () => {
    const abortController = new AbortController();
    abortController.abort();
    const driver = new ScriptedDriver([
      {
        type: "final",
        content: "Should not run",
      },
    ]);
    const runtime = new AgentRuntime(driver, new AgentToolRegistry());

    const result = await runtime.run({
      goal: "Canceled",
      signal: abortController.signal,
    });

    assert.strictEqual(result.status, "canceled");
    assert.strictEqual(driver.requests.length, 0);
  });

  test("registers only unique, stable tool names", () => {
    const executions: unknown[] = [];
    const tool = createEchoTool(executions);
    const registry = new AgentToolRegistry([tool]);

    assert.throws(() => registry.register(tool), /already registered/);
    assert.throws(
      () => registry.register({ ...tool, name: "Invalid Tool" }),
      /Invalid agent tool name/,
    );
  });

  test("normalizes safe workspace paths and rejects traversal or absolute paths", () => {
    assert.strictEqual(
      validateWorkspaceRelativePath("src\\core\\agent.ts"),
      "src/core/agent.ts",
    );
    assert.throws(
      () => validateWorkspaceRelativePath("../outside.txt"),
      /safe workspace-relative path/,
    );
    assert.throws(
      () => validateWorkspaceRelativePath("C:\\outside.txt"),
      /safe workspace-relative path/,
    );
    assert.throws(
      () => validateWorkspaceRelativePath("/outside.txt"),
      /safe workspace-relative path/,
    );
  });

  test("turns tool exceptions into error observations and truncates large output", async () => {
    const registry = new AgentToolRegistry([
      {
        name: "workspace.failure",
        description: "Fail for testing.",
        risk: "read",
        inputSchema: { type: "object" },
        execute: async () => {
          throw new Error("File changed before it could be read.");
        },
      },
      {
        name: "workspace.large",
        description: "Return a large observation.",
        risk: "read",
        inputSchema: { type: "object" },
        execute: async () => ({
          content: "x".repeat(40_000),
        }),
      },
    ]);

    const result = await registry.execute("workspace.failure", {}, {
      runId: "test",
    });

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.content, "File changed before it could be read.");

    const largeResult = await registry.execute("workspace.large", {}, {
      runId: "test",
    });
    assert.match(largeResult.content, /Tool observation truncated/);
    assert.strictEqual(largeResult.metadata?.truncated, true);
  });

  test("exposes the initial workspace tools as read-only", () => {
    const tools = createWorkspaceReadTools();

    assert.deepStrictEqual(
      tools.map((tool) => tool.name),
      [
        "workspace.listFiles",
        "workspace.searchText",
        "workspace.readFile",
        "workspace.readRange",
      ],
    );
    assert.ok(tools.every((tool) => tool.risk === "read"));
  });

  test("pauses write tools for approval and reports the decision as activity", async () => {
    const activities: AgentActivity[] = [];
    const approvals: string[] = [];
    const writeTool: AgentTool = {
      name: "workspace.write-test",
      description: "Test approval plumbing.",
      risk: "write",
      inputSchema: { type: "object" },
      execute: async (_input, context) => {
        const decision = await context.requestApproval?.({
          title: "Edit one file?",
          description: "+1 -1",
          risk: "write",
          details: "-before\n+after",
        });
        return {
          content: decision === "approved" ? "Edited." : "Denied.",
          isError: decision !== "approved",
        };
      },
    };
    const runtime = new AgentRuntime(
      new ScriptedDriver([
        { type: "tool", name: writeTool.name, input: {} },
        { type: "final", content: "Finished." },
      ]),
      new AgentToolRegistry([writeTool]),
    );

    const result = await runtime.run({
      goal: "Edit",
      onActivity: (activity) => {
        activities.push(activity);
      },
      requestApproval: async (request) => {
        approvals.push(request.title);
        return "approved";
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(approvals, ["Edit one file?"]);
    assert.ok(
      activities.some(
        (activity) =>
          activity.kind === "approval" && activity.status === "waiting",
      ),
    );
    assert.ok(
      activities.some(
        (activity) =>
          activity.kind === "approval" &&
          activity.status === "completed" &&
          activity.detail === "Autorizado pelo usuário",
      ),
    );
  });

  test("applies only unambiguous exact text edits", () => {
    assert.strictEqual(
      applyExactTextEdits(
        "const oldValue = 1;\n",
        [{ oldText: "oldValue", newText: "newValue", replaceAll: false }],
        "src/value.ts",
      ),
      "const newValue = 1;\n",
    );
    assert.throws(
      () => applyExactTextEdits(
        "same same",
        [{ oldText: "same", newText: "new", replaceAll: false }],
        "src/value.ts",
      ),
      /ambiguous/,
    );
    assert.strictEqual(
      applyExactTextEdits(
        "same same",
        [{ oldText: "same", newText: "new", replaceAll: true }],
        "src/value.ts",
      ),
      "new new",
    );
  });

  test("registers applyPatch as the only initial write tool", () => {
    const tools = createWorkspaceWriteTools();

    assert.deepStrictEqual(tools.map((tool) => tool.name), [
      "workspace.applyPatch",
    ]);
    assert.ok(tools.every((tool) => tool.risk === "write"));
  });

  test("previews and applies an approved exact patch through the host", async () => {
    let text = "export const value = 1;\n";
    let approvalDetails = "";
    const host: WorkspacePatchHost = {
      readFile: async () => ({
        resource: "memory:src/value.ts",
        displayPath: "src/value.ts",
        text,
      }),
      applyFiles: async (changes) => {
        assert.strictEqual(changes.length, 1);
        assert.strictEqual(changes[0].expectedSha256, hashText(text));
        text = changes[0].text;
      },
    };
    const [tool] = createWorkspaceWriteTools(host);

    const result = await tool.execute(
      {
        changes: [
          {
            path: "src/value.ts",
            expectedSha256: hashText(text),
            edits: [
              {
                oldText: "value = 1",
                newText: "value = 2",
              },
            ],
          },
        ],
      },
      {
        runId: "write",
        requestApproval: async (request) => {
          approvalDetails = request.details ?? "";
          return "approved";
        },
      },
    );

    assert.strictEqual(text, "export const value = 2;\n");
    assert.strictEqual(result.isError, undefined);
    assert.match(result.content, /Edited 1 file/);
    assert.match(approvalDetails, /-export const value = 1/);
    assert.match(approvalDetails, /\+export const value = 2/);
  });

  test("does not apply a denied patch", async () => {
    let applied = false;
    const text = "before\n";
    const host: WorkspacePatchHost = {
      readFile: async () => ({
        resource: "memory:file.txt",
        displayPath: "file.txt",
        text,
      }),
      applyFiles: async () => {
        applied = true;
      },
    };
    const [tool] = createWorkspaceWriteTools(host);

    const result = await tool.execute(
      {
        changes: [
          {
            path: "file.txt",
            expectedSha256: hashText(text),
            edits: [{ oldText: "before", newText: "after" }],
          },
        ],
      },
      {
        runId: "write",
        requestApproval: async () => "denied",
      },
    );

    assert.strictEqual(applied, false);
    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.denied, true);
  });
});
