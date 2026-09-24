import * as assert from "assert";
import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentActivity,
  AgentDecision,
  AgentTool,
  AgentUndoAction,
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
  buildAgentDecisionMessages,
  parseAgentDecision,
} from "../core/agent/jsonAgentTurnDriver";
import {
  buildNativeAgentMessages,
  createAgentTurnDriver,
  NativeAgentTurnDriver,
} from "../core/agent/nativeAgentTurnDriver";
import {
  estimateAgentPromptChars,
  measureAgentProviderRequestShape,
} from "../core/agent/agentWorkingMemory";
import {
  AIChatRequest,
  AIChatResponse,
  AIProvider,
  createAIProviderError,
  NativeToolCallingUnsupportedError,
} from "../providers/aiProvider";
import {
  applyExactTextEdits,
  createWorkspaceWriteTools,
  WorkspacePatchHost,
} from "../core/agent/tools/workspaceWriteTools";
import { AgentCommandPolicy } from "../core/agent/agentCommandPolicy";
import { createNavBrainTools } from "../core/agent/tools/navBrainTools";
import {
  createTerminalTools,
  TerminalRunRequest,
} from "../core/agent/tools/terminalTools";
import { createGitTools, GitHost } from "../core/agent/tools/gitTools";
import {
  createDiagnosticsTools,
  DiagnosticItem,
} from "../core/agent/tools/diagnosticsTools";
import {
  createTestTools,
  TestRunRequest,
} from "../core/agent/tools/testTools";
import {
  createMcpTools,
  getMcpAgentToolName,
} from "../core/agent/tools/mcpToolAdapter";
import { createVscodeLanguageModelTool } from "../core/agent/tools/vscodeLanguageModelToolAdapter";
import { executeAgentUndo } from "../core/agent/agentUndo";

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

const REQUIRE_COMMAND_APPROVAL: AgentCommandPolicy = {
  autoApproveTerminalCommands: [],
  autoApprovePackageScripts: [],
  requireApprovalForUnlistedCommands: true,
};

const BLOCK_UNLISTED_COMMANDS: AgentCommandPolicy = {
  autoApproveTerminalCommands: [],
  autoApprovePackageScripts: [],
  requireApprovalForUnlistedCommands: false,
};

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

function createMetadataTool(
  name: string,
  metadata: Record<string, unknown>,
  undoActions?: AgentUndoAction[],
): AgentTool {
  return {
    name,
    description: `Metadata fixture for ${name}.`,
    risk: name.startsWith("workspace.") && name !== "workspace.planChanges"
      ? "write"
      : "read",
    inputSchema: {
      type: "object",
    },
    execute: async () => ({
      content: `${name} completed.`,
      metadata,
      undoActions,
    }),
  };
}

function createEmptyDiscoveryTool(name: "workspace.listFiles" | "workspace.searchText"): AgentTool {
  return {
    name,
    description: `Empty discovery fixture for ${name}.`,
    risk: "read",
    inputSchema: {
      type: "object",
    },
    execute: async () => ({
      content: name === "workspace.listFiles"
        ? "No workspace files matched."
        : "No matches found for: index.html",
      metadata: {
        count: 0,
      },
    }),
  };
}

function createCheckpointPromptDiffRequest(
  projectionEnabled: boolean,
  commitOnlyTurn = false,
): AgentTurnRequest {
  const rawAuthLiteral = [
    "RAW_AUTH_LITERAL_SHOULD_BE_OMITTED",
    "export interface AuthResult { requiresMfa: boolean; userId: string }",
    "function requiresSecondFactor(result: AuthResult) { return result.requiresMfa; }",
  ].join("\n").repeat(24);
  const retainedLoginLiteral = [
    "RETAINED_LOGIN_LITERAL_SHOULD_STAY",
    "LoginForm renders the MFA prompt after AuthResult.requiresMfa is true.",
  ].join("\n").repeat(8);

  return {
    runId: "projection-smoke",
    goal: "Answer whether LoginForm has current MFA support.",
    context: "Use current evidence only.",
    tools: [
      {
        name: "workspace.readFile",
        description: "Read a workspace file.",
        risk: "read",
        inputSchema: { type: "object" },
      },
    ],
    steps: [
      {
        index: 0,
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/auth.ts" },
          callId: "call-auth",
        },
        observation: {
          content: rawAuthLiteral,
          metadata: {
            path: "src/auth.ts",
            sha256: "sha-auth-current",
          },
        },
        startedAt: "2026-09-23T00:00:00.000Z",
        completedAt: "2026-09-23T00:00:01.000Z",
      },
      {
        index: 1,
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/LoginForm.tsx" },
          callId: "call-login",
        },
        observation: {
          content: retainedLoginLiteral,
          metadata: {
            path: "src/LoginForm.tsx",
            sha256: "sha-login-current",
          },
        },
        startedAt: "2026-09-23T00:00:02.000Z",
        completedAt: "2026-09-23T00:00:03.000Z",
      },
    ],
    contextProjection: projectionEnabled
      ? {
          enabled: true,
          checkpoint: {
            id: "decision-auth-mfa",
            status: "sufficient",
            freshness: "fresh",
            summary: "AuthResult requires MFA support is already grounded.",
            provenance: [{
              path: "src/auth.ts",
              range: "1-12",
              sourceVersion: "sha-auth-current",
              summary: "AuthResult and requiresSecondFactor support MFA.",
            }],
            consumedStepIndexes: [0],
          },
          decisionTurn: commitOnlyTurn
            ? {
                phase: "commit",
                objective: "Commit the LoginForm MFA support decision.",
                epistemicState: {
                  sufficiency: "sufficient",
                  freshness: "fresh",
                  openMaterialGaps: 0,
                  criticalConflicts: 0,
                  requiredContracts: "satisfied",
                },
                allowedActions: ["final"],
                stopCondition: "grounded_decision_emitted",
                outputContract: "concise_grounded_decision",
              }
            : undefined,
        }
      : undefined,
  };
}

suite("Agent runtime", () => {
  test("continues when the model finalizes immediately after planChanges", async () => {
    const changeSet = {
      summary: "Create a file.",
      operations: [
        {
          kind: "create" as const,
          path: "created.txt",
          reason: "User asked for it.",
        },
      ],
      verification: [],
    };
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: changeSet,
      },
      {
        type: "final",
        content: "Planned the file.",
      },
      {
        type: "tool",
        name: "workspace.createFile",
        input: {
          files: [
            {
              path: "created.txt",
              content: "ok",
            },
          ],
        },
      },
      {
        type: "final",
        content: "Created the file.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.planChanges",
          description: "Plan changes.",
          risk: "read",
          inputSchema: {
            type: "object",
          },
          execute: async () => ({
            content: "Change set planned.",
            metadata: {
              changeSet,
            },
          }),
        },
        {
          name: "workspace.createFile",
          description: "Create files.",
          risk: "write",
          requiresChangeSet: true,
          inputSchema: {
            type: "object",
          },
          execute: async () => ({
            content: "Created file.",
            metadata: {
              files: ["created.txt"],
            },
          }),
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Create created.txt",
      autonomy: "autoEdit",
      maxSteps: 5,
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Created the file.");
    assert.match(
      driver.requests[2].context ?? "",
      /workspace\.planChanges observation is not a file edit/,
    );
    assert.deepStrictEqual(result.workingSet.files, [
      {
        path: "created.txt",
        operation: "created",
        sha256: undefined,
      },
    ]);
  });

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

  test("normalizes unique short tool aliases before execution", async () => {
    const executions: unknown[] = [];
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "readFile",
        input: { path: "src/value.ts" },
      },
      {
        type: "final",
        content: "Read complete.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.readFile",
          description: "Read fixture file.",
          risk: "read",
          inputSchema: { type: "object" },
          execute: async (input) => {
            executions.push(input);
            return {
              content: "src/value.ts\n1: export const value = 1;\n",
              metadata: {
                path: "src/value.ts",
                sha256: hashText("export const value = 1;\n"),
              },
            };
          },
        },
      ]),
    );

    const result = await runtime.run({ goal: "Read with short alias" });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(executions, [{ path: "src/value.ts" }]);
    assert.strictEqual(result.steps[0].decision.type, "tool");
    assert.strictEqual(result.steps[0].decision.name, "workspace.readFile");
    assert.deepStrictEqual(result.workingSet.files, [
      {
        path: "src/value.ts",
        operation: "read",
        sha256: hashText("export const value = 1;\n"),
      },
    ]);
  });

  test("normalizes tool input against the schema before execution", async () => {
    const executions: unknown[] = [];
    const registry = new AgentToolRegistry([
      {
        name: "workspace.createFile",
        description: "Create files.",
        risk: "read",
        inputSchema: {
          type: "object",
          required: ["files"],
          properties: {
            files: {
              type: "array",
              items: { type: "object" },
            },
          },
          additionalProperties: false,
        },
        execute: async (input) => {
          executions.push(input);
          return { content: "created" };
        },
      },
    ]);

    await registry.execute(
      "workspace.createFile",
      [{ path: "index.html", content: "\\<!DOCTYPE html>" }],
      { runId: "normalize" },
    );

    assert.deepStrictEqual(executions, [{
      files: [{ path: "index.html", content: "<!DOCTYPE html>" }],
    }]);
  });

  test("retries empty model decisions before failing the run", async () => {
    let attempts = 0;
    const driver: AgentTurnDriver = {
      decide: async () => {
        attempts += 1;

        if (attempts <= 2) {
          throw createAIProviderError({
            category: "empty_response",
            message: "Local model returned empty output.",
            retryAfterMs: 0,
          });
        }

        return {
          type: "final",
          content: "Recovered.",
        };
      },
    };
    const runtime = new AgentRuntime(driver, new AgentToolRegistry());
    const result = await runtime.run({
      runId: "empty-retry",
      goal: "Recover from empty response",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Recovered.");
    assert.strictEqual(result.metrics?.providerRetryCount, 2);
    assert.strictEqual(result.metrics?.modelDecisions, 3);
  });

  test("adds greenfield guidance after repeated empty discovery", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.listFiles",
        input: {},
      },
      {
        type: "tool",
        name: "workspace.searchText",
        input: { query: "index.html" },
      },
      {
        type: "final",
        content: "Ready to create files.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        createEmptyDiscoveryTool("workspace.listFiles"),
        createEmptyDiscoveryTool("workspace.searchText"),
        createMetadataTool("workspace.planChanges", {}),
        createMetadataTool("workspace.createFile", {}),
      ]),
    );
    const result = await runtime.run({
      runId: "greenfield-guidance",
      goal: "Create new files in an empty workspace",
    });

    assert.strictEqual(result.status, "completed");
    assert.match(
      result.steps[1].observation?.content ?? "",
      /Runtime guidance: recent discovery tools found no matching workspace files/,
    );
    assert.strictEqual(
      result.steps[1].observation?.metadata?.runtimeGuidance,
      "greenfield-creation-after-empty-discovery",
    );
  });

  test("preserves declared final issues through JSON and native drivers", async () => {
    const expected = { type: "final", content: "The edit needs correction.", unresolvedIssues: ["Duplicate assignment remains."] };
    for (const Driver of [JsonAgentTurnDriver, NativeAgentTurnDriver]) {
      const provider = new NativeQueuedProvider([{ content: JSON.stringify(expected) }]);
      const decision = await new Driver(provider).decide({ runId: "final-issues", goal: "Finish the subtask", tools: [], steps: [] });
      assert.deepStrictEqual(decision, expected);
    }
    assert.deepStrictEqual(parseAgentDecision('{"type":"final","content":"Fixed","unresolvedIssues":[]}'), { type: "final", content: "Fixed", unresolvedIssues: [] });
  });

  test("rejects malformed declared final issue lists instead of silently clearing them", () => {
    for (const unresolvedIssues of [null, "none", [123], [""], ["   "], {}]) {
      assert.throws(() => parseAgentDecision(JSON.stringify({ type: "final", content: "Done", unresolvedIssues })), /unresolvedIssues/);
    }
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
    assert.deepStrictEqual(
      parseAgentDecision(
        '{"name":"workspace.createFile","arguments":{"files":[{"path":"index.html","content":"\\<!DOCTYPE html>\\n\\<html lang=\\"pt-BR\\">\\n\\</html>"}]}}',
      ),
      {
        type: "tool",
        name: "workspace.createFile",
        input: {
          files: [{
            path: "index.html",
            content: '<!DOCTYPE html>\n<html lang="pt-BR">\n</html>',
          }],
        },
      },
    );
    assert.deepStrictEqual(
      parseAgentDecision(
        '{"type":"tool","name":"workspace.createFile","input":"{\\"files\\":[{\\"path\\":\\"index.html\\",\\"content\\":\\"\\\\<!DOCTYPE html>\\"}]}"}',
      ),
      {
        type: "tool",
        name: "workspace.createFile",
        input: {
          files: [{
            path: "index.html",
            content: "<!DOCTYPE html>",
          }],
        },
      },
    );
    assert.deepStrictEqual(
      parseAgentDecision(
        '{"name":"workspace.createFile","arguments":[{"path":"index.html","content":"\\<!DOCTYPE html>\\n\\<html lang=\\"pt-BR\\">\\n\\</html>","overwrite":false}]}',
        createWorkspaceWriteTools(),
      ),
      {
        type: "tool",
        name: "workspace.createFile",
        input: {
          files: [{
            path: "index.html",
            content: '<!DOCTYPE html>\n<html lang="pt-BR">\n</html>',
            overwrite: false,
          }],
        },
      },
    );
    assert.deepStrictEqual(
      parseAgentDecision(
        '<tool_call>{"name":"workspace.readFile","arguments":{"path":"src/a.ts"}}</tool_call>',
      ),
      {
        type: "tool",
        name: "workspace.readFile",
        input: { path: "src/a.ts" },
      },
    );
    assert.deepStrictEqual(
      parseAgentDecision(
        '<function_call><name>workspace.readFile</name><arguments>{"path":"src/b.ts"}</arguments></function_call>',
      ),
      {
        type: "tool",
        name: "workspace.readFile",
        input: { path: "src/b.ts" },
      },
    );
    assert.deepStrictEqual(
      parseAgentDecision('{"type":"tool","name":"x"}'),
      {
        type: "tool",
        name: "x",
        input: undefined,
      },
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

  test("falls back to final text when malformed repair output remains textual", async () => {
    const provider = new QueuedProvider([
      "I should inspect a file.",
      "{ invalid json",
    ]);
    const driver = new JsonAgentTurnDriver(provider);

    const decision = await driver.decide({
      runId: "invalid-json",
      goal: "Inspect",
      tools: [],
      steps: [],
    });

    assert.deepStrictEqual(decision, {
      type: "final",
      content: "{ invalid json",
    });
    assert.strictEqual(provider.requests.length, 2);
  });

  test("preserves fresh read contents even when the sha is unchanged", async () => {
    let reads = 0;
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.readFile",
        input: { path: "src/value.ts" },
      },
      {
        type: "tool",
        name: "workspace.readFile",
        input: { path: "src/value.ts" },
      },
      {
        type: "final",
        content: "Done.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.readFile",
          description: "Read fixture file.",
          risk: "read",
          inputSchema: { type: "object" },
          execute: async () => {
            reads += 1;
            return {
              content: "src/value.ts\n1: export const value = 1;\n",
              metadata: {
                path: "src/value.ts",
                sha256: hashText("export const value = 1;\n"),
              },
            };
          },
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Read twice",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(reads, 2);
    assert.strictEqual(result.steps[1].observation?.metadata?.cached, undefined);
    assert.strictEqual(result.metrics?.reusedReadObservations, 0);
    assert.strictEqual(
      result.steps[1].observation?.content,
      "src/value.ts\n1: export const value = 1;\n",
    );
  });

  for (const protocol of ["native", "json"] as const) {
    for (const readTool of ["workspace.readFile", "workspace.readRange"] as const) {
      test(`reread restores an evicted contract in ${protocol} prompts via ${readTool}`, async () => {
        const contract = 'COUNTER_CONTRACT_START\n<span id="contador-itens">0</span> itens';
        const input = readTool === "workspace.readRange"
          ? { path: "index.html", startLine: 35, endLine: 45 }
          : { path: "index.html" };
        const decisions: AgentDecision[] = [
          { type: "tool", name: readTool, input },
          { type: "tool", name: "workspace.readFile", input: { path: "one.css" } },
          { type: "tool", name: "workspace.readFile", input: { path: "two.css" } },
          { type: "tool", name: readTool, input },
          { type: "final", content: "Used the recovered contract." },
        ];
        const provider = protocol === "native"
          ? new NativeQueuedProvider(decisions.map((decision, index) => decision.type === "tool"
            ? { content: "", toolCalls: [{ id: `call-${index}`, name: decision.name, input: decision.input as Record<string, unknown> }] }
            : { content: decision.content }))
          : new QueuedProvider(decisions.map((decision) => JSON.stringify(decision)));
        let contractReads = 0;
        const tools: AgentTool[] = ["workspace.readFile", "workspace.readRange"].map((name) => ({
          name, description: "Read fixture content", risk: "read", inputSchema: { type: "object" },
          execute: async (readInput) => {
            const path = (readInput as { path: string }).path;
            const content = path === "index.html" ? contract : "x".repeat(9_000);
            if (path === "index.html") { contractReads += 1; }
            return { content, metadata: { path, sha256: hashText(content) } };
          },
        }));
        const runtime = new AgentRuntime(
          createAgentTurnDriver(provider, { contextWindow: 8_192, maxOutputTokens: 2_048 }),
          new AgentToolRegistry(tools),
        );
        const result = await runtime.run({ goal: "Recover the HTML contract after other reads", maxSteps: 6 });

        assert.strictEqual(result.status, "completed");
        assert.strictEqual(contractReads, 2);
        const beforeReread = provider.requests[3].messages.map((message) => message.content).join("\n");
        const afterReread = provider.requests[4].messages.map((message) => message.content).join("\n");
        assert.ok(!beforeReread.includes("COUNTER_CONTRACT_START"), "Fixture must evict the initial contract");
        assert.ok(afterReread.includes("COUNTER_CONTRACT_START"), "Fresh reread must reach the next model request");
        assert.ok(!afterReread.includes("Reuse the previous"));
        assert.strictEqual(result.steps[3].observation?.content, contract);
        assert.strictEqual(result.metrics?.toolCalls, 4);
      });
    }
  }

  test("keeps mutations in the working set after rereading edited files", async () => {
    const provider = new QueuedProvider([
      '{"type":"tool","name":"navbrain.search","input":{"query":"landing page"}}',
      '{"type":"tool","name":"workspace.readFile","input":{"path":"index.html"}}',
      '{"type":"tool","name":"workspace.planChanges","input":{"summary":"Update landing page","operations":[{"kind":"edit","path":"index.html","reason":"Apply requested page update."}],"verification":["Run tests"]}}',
      '{"type":"tool","name":"workspace.applyPatch","input":{}}',
      '{"type":"tool","name":"workspace.readRange","input":{"path":"index.html","startLine":1,"endLine":1}}',
      '{"type":"tool","name":"terminal.run","input":{"command":"npm","args":["test"]}}',
      '{"type":"tool","name":"git.diff","input":{}}',
      '{"type":"tool","name":"diagnostics.get","input":{}}',
      '{"type":"final","content":"Done."}',
    ]);
    const runtime = new AgentRuntime(
      new JsonAgentTurnDriver(provider),
      new AgentToolRegistry([
        createMetadataTool("navbrain.search", { query: "landing page" }),
        createMetadataTool("workspace.readFile", {
          path: "index.html",
          sha256: "abc123",
        }),
        createMetadataTool("workspace.readRange", {
          path: "index.html",
          sha256: "patched-sha",
        }),
        createMetadataTool("workspace.planChanges", {
          changeSet: {
            summary: "Update landing page",
            operations: [
              {
                kind: "edit",
                path: "index.html",
                reason: "Apply requested page update.",
              },
            ],
            verification: ["Run tests"],
          },
        }),
        createMetadataTool(
          "workspace.applyPatch",
          { files: ["index.html"] },
          [
            {
              type: "writeFile",
              path: "index.html",
              content: "<!doctype html>\n",
              expectedSha256: "patched-sha",
            },
          ],
        ),
        createMetadataTool("terminal.run", {
          command: "npm",
          args: ["test"],
          exitCode: 0,
          timedOut: false,
        }),
        createMetadataTool("git.diff", { exitCode: 0 }),
        createMetadataTool("diagnostics.get", { count: 2 }),
      ]),
    );

    const result = await runtime.run({
      goal: "Update landing page",
      maxSteps: 10,
    });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(result.workingSet.navBrainQueries, ["landing page"]);
    assert.deepStrictEqual(result.workingSet.files, [
      {
        path: "index.html",
        operation: "modified",
        sha256: "patched-sha",
      },
    ]);
    assert.deepStrictEqual(result.workingSet.commands, [
      {
        tool: "terminal.run",
        command: "npm",
        args: ["test"],
        exitCode: 0,
        timedOut: false,
      },
    ]);
    assert.strictEqual(result.workingSet.git.diffRead, true);
    assert.strictEqual(result.workingSet.diagnostics.read, true);
    assert.strictEqual(result.workingSet.diagnostics.count, 2);
    assert.strictEqual(result.workingSet.changeSet?.summary, "Update landing page");
    assert.deepStrictEqual(result.undoPlan, [
      {
        type: "writeFile",
        path: "index.html",
        content: "<!doctype html>\n",
        expectedSha256: "patched-sha",
      },
    ]);
  });

  test("orders undo actions from newest change to oldest change", async () => {
    const provider = new QueuedProvider([
      '{"type":"tool","name":"workspace.planChanges","input":{"summary":"Create and edit landing page","operations":[{"kind":"create","path":"index.html","reason":"Create page."},{"kind":"edit","path":"index.html","reason":"Apply follow-up edit."}],"verification":["Inspect diff"]}}',
      '{"type":"tool","name":"workspace.createFile","input":{}}',
      '{"type":"tool","name":"workspace.applyPatch","input":{}}',
      '{"type":"final","content":"Done."}',
    ]);
    const runtime = new AgentRuntime(
      new JsonAgentTurnDriver(provider),
      new AgentToolRegistry([
        createMetadataTool("workspace.planChanges", {
          changeSet: {
            summary: "Create and edit landing page",
            operations: [
              {
                kind: "create",
                path: "index.html",
                reason: "Create page.",
              },
              {
                kind: "edit",
                path: "index.html",
                reason: "Apply follow-up edit.",
              },
            ],
            verification: ["Inspect diff"],
          },
        }),
        createMetadataTool("workspace.createFile", { files: ["index.html"] }, [
          {
            type: "deleteFile",
            path: "index.html",
          },
        ]),
        createMetadataTool("workspace.applyPatch", { files: ["index.html"] }, [
          {
            type: "writeFile",
            path: "index.html",
            content: "before",
            expectedSha256: "after-sha",
          },
        ]),
      ]),
    );

    const result = await runtime.run({
      goal: "Create and edit landing page",
    });

    assert.deepStrictEqual(result.undoPlan, [
      {
        type: "writeFile",
        path: "index.html",
        content: "before",
        expectedSha256: "after-sha",
      },
      {
        type: "deleteFile",
        path: "index.html",
      },
    ]);
  });

  test("applies an approved agent undo plan through the workspace host", async () => {
    const files = new Map<string, string>([
      ["src/value.ts", "after\n"],
      ["created.html", "<main></main>\n"],
      ["public/new.html", "<section></section>\n"],
    ]);
    const operations: string[] = [];
    let approvalDetails = "";
    const host: WorkspacePatchHost = {
      readFile: async (filePath) => {
        const text = files.get(filePath);

        if (text === undefined) {
          throw new Error(`${filePath} does not exist.`);
        }

        return {
          resource: `memory:${filePath}`,
          displayPath: filePath,
          text,
        };
      },
      applyFiles: async (changes) => {
        for (const change of changes) {
          const path = change.displayPath;
          const current = files.get(path);

          assert.strictEqual(hashText(current ?? ""), change.expectedSha256);
          files.set(path, change.text);
          operations.push(`write ${path}`);
        }
      },
      createFiles: async (created) => {
        for (const file of created) {
          assert.strictEqual(files.has(file.displayPath), false);
          files.set(file.displayPath, file.text);
          operations.push(`create ${file.displayPath}`);
        }
      },
      deleteFiles: async (deleted) => {
        for (const file of deleted) {
          files.delete(file.displayPath);
          operations.push(`delete ${file.displayPath}`);
        }
      },
      renameFiles: async (renamed) => {
        for (const file of renamed) {
          const text = files.get(file.from);

          assert.notStrictEqual(text, undefined);
          files.delete(file.from);
          files.set(file.to, text ?? "");
          operations.push(`rename ${file.from} -> ${file.to}`);
        }
      },
    };

    const result = await executeAgentUndo({
      host,
      actions: [
        {
          type: "writeFile",
          path: "src/value.ts",
          content: "before\n",
          expectedSha256: hashText("after\n"),
        },
        {
          type: "deleteFile",
          path: "created.html",
        },
        {
          type: "renameFile",
          from: "public/new.html",
          to: "old.html",
        },
      ],
      requestApproval: async (request) => {
        approvalDetails = request.details ?? "";
        return "approved";
      },
    });

    assert.strictEqual(result.applied, 3);
    assert.deepStrictEqual(operations, [
      "write src/value.ts",
      "delete created.html",
      "rename public/new.html -> old.html",
    ]);
    assert.strictEqual(files.get("src/value.ts"), "before\n");
    assert.strictEqual(files.has("created.html"), false);
    assert.strictEqual(files.get("old.html"), "<section></section>\n");
    assert.match(approvalDetails, /restore src\/value\.ts/);
    assert.match(approvalDetails, /delete created\.html/);
  });

  test("does not apply a denied agent undo plan", async () => {
    let called = false;
    const host: WorkspacePatchHost = {
      readFile: async () => ({
        resource: "memory:file.txt",
        displayPath: "file.txt",
        text: "after",
      }),
      applyFiles: async () => {
        called = true;
      },
    };

    const result = await executeAgentUndo({
      host,
      actions: [
        {
          type: "writeFile",
          path: "file.txt",
          content: "before",
          expectedSha256: hashText("after"),
        },
      ],
      requestApproval: async () => "denied",
    });

    assert.strictEqual(called, false);
    assert.strictEqual(result.applied, 0);
  });

  test("restores a deleted file from an agent undo plan", async () => {
    const files = new Map<string, string>();
    const host: WorkspacePatchHost = {
      readFile: async (filePath) => {
        const text = files.get(filePath);

        if (text === undefined) {
          throw new Error(`${filePath} does not exist.`);
        }

        return {
          resource: `memory:${filePath}`,
          displayPath: filePath,
          text,
        };
      },
      applyFiles: async () => {
        throw new Error("apply should not be called");
      },
      createFiles: async (created) => {
        for (const file of created) {
          files.set(file.displayPath, file.text);
        }
      },
    };

    const result = await executeAgentUndo({
      host,
      actions: [
        {
          type: "writeFile",
          path: "deleted.txt",
          content: "restore me",
        },
      ],
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.applied, 1);
    assert.strictEqual(files.get("deleted.txt"), "restore me");
  });

  test("runs native tool calls and returns observations as tool messages", async () => {
    const executions: unknown[] = [];
    const provider = new NativeQueuedProvider([
      {
        content: "",
        reasoningContent: "transport-only reasoning",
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
    assert.strictEqual(provider.requests[0].parallelToolCalls, false);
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
      provider.requests[1].messages[2].reasoningContent,
      "transport-only reasoning",
    );
    assert.strictEqual(
      provider.requests[1].messages[3].toolCallId,
      "call-read-router",
    );
    assert.match(provider.requests[1].messages[3].content, /Observed/);
  });

  test("preserves native reasoning when a provider tool call omits its id", async () => {
    const provider = new NativeQueuedProvider([
      {
        content: "I will inspect the workspace.",
        reasoningContent: "transport reasoning without a stable call id",
        toolCalls: [
          {
            id: undefined as unknown as string,
            name: "workspace.echo",
            input: { path: "src/router.ts" },
          },
        ],
      },
      {
        content: "The workspace was inspected.",
      },
    ]);
    const runtime = new AgentRuntime(
      createAgentTurnDriver(provider),
      new AgentToolRegistry([createEchoTool([])]),
    );

    const result = await runtime.run({
      runId: "native-missing-call-id",
      goal: "Inspect the workspace",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(
      provider.requests[1].messages[2].reasoningContent,
      "transport reasoning without a stable call id",
    );
    assert.strictEqual(
      provider.requests[1].messages[2].content,
      "I will inspect the workspace.",
    );
    assert.strictEqual(
      provider.requests[1].messages[2].toolCalls?.[0].id,
      "native-missing-call-id-tool-0",
    );
  });

  test("queues multiple native tool calls and executes them one per step", async () => {
    const executions: unknown[] = [];
    const provider = new NativeQueuedProvider([
      {
        content: "",
        reasoningContent: "shared batch reasoning",
        toolCalls: [
          {
            id: "call-first",
            name: "workspace.echo",
            input: { path: "src/first.ts" },
          },
          {
            id: "call-second",
            name: "workspace.echo",
            input: { path: "src/second.ts" },
          },
        ],
      },
      {
        content: "Both files were inspected.",
      },
    ]);
    const runtime = new AgentRuntime(
      createAgentTurnDriver(provider),
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({
      runId: "native-tool-batch-run",
      goal: "Inspect two files",
      maxSteps: 4,
    });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(executions, [
      { path: "src/first.ts" },
      { path: "src/second.ts" },
    ]);
    assert.deepStrictEqual(
      result.steps
        .filter((step) => step.decision.type === "tool")
        .map((step) => step.decision.type === "tool" && step.decision.callId),
      ["call-first", "call-second"],
    );
    assert.strictEqual(provider.requests.length, 2);
    assert.deepStrictEqual(
      provider.requests[1].messages.map((message) => message.role),
      ["system", "user", "assistant", "tool", "assistant", "tool"],
    );
    assert.strictEqual(
      provider.requests[1].messages[2].reasoningContent,
      "shared batch reasoning",
    );
    assert.strictEqual(
      provider.requests[1].messages[4].reasoningContent,
      "shared batch reasoning",
    );
    const requestShape = measureAgentProviderRequestShape(
      provider.requests[1].messages,
      provider.requests[1].tools,
    );
    assert.strictEqual(requestShape.messageCount, 6);
    assert.strictEqual(requestShape.assistantToolCallMessages, 2);
    assert.strictEqual(requestShape.toolObservationMessages, 2);
    assert.strictEqual(requestShape.reasoningContentMessages, 2);
    assert.strictEqual(
      requestShape.reasoningContentChars,
      "shared batch reasoning".length * 2,
    );
    assert.strictEqual(
      requestShape.duplicatedReasoningContentChars,
      "shared batch reasoning".length,
    );
  });

  test("projects consumed native evidence without dropping retained reasoning content", async () => {
    const executions: unknown[] = [];
    const provider = new NativeQueuedProvider([
      {
        content: "",
        reasoningContent: "shared projection reasoning",
        toolCalls: [
          {
            id: "call-consumed",
            name: "workspace.echo",
            input: { path: "src/consumed.ts" },
          },
          {
            id: "call-retained",
            name: "workspace.echo",
            input: { path: "src/retained.ts" },
          },
        ],
      },
      {
        content: "The retained evidence and checkpoint were enough.",
      },
    ]);
    const runtime = new AgentRuntime(
      createAgentTurnDriver(provider),
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({
      runId: "native-projection-run",
      goal: "Use projected evidence",
      maxSteps: 4,
      contextProjection: {
        enabled: true,
        checkpoint: {
          id: "decision-projection",
          status: "sufficient",
          freshness: "fresh",
          summary: "Consumed file was summarized with current provenance.",
          provenance: [{
            path: "src/consumed.ts",
            sourceVersion: "sha-consumed",
            summary: "Consumed evidence summary.",
          }],
          consumedStepIndexes: [0],
        },
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(executions, [
      { path: "src/consumed.ts" },
      { path: "src/retained.ts" },
    ]);
    assert.match(
      provider.requests[1].messages[1].content,
      /Consumed file was summarized with current provenance/,
    );
    assert.doesNotMatch(
      JSON.stringify(provider.requests[1].messages),
      /call-consumed/,
    );
    assert.match(
      JSON.stringify(provider.requests[1].messages),
      /call-retained/,
    );
    assert.strictEqual(
      provider.requests[1].messages[2].reasoningContent,
      "shared projection reasoning",
    );
    assert.ok(
      provider.requests[1].tools?.some((tool) => tool.name === "workspace.echo"),
      "Projection must not hide ordinary runtime tools.",
    );
  });

  test("smoke-diffs native prompts with and without checkpoint projection", () => {
    const rawRequest = createCheckpointPromptDiffRequest(false);
    const projectedRequest = createCheckpointPromptDiffRequest(true);
    const rawMessages = buildNativeAgentMessages(rawRequest, {
      contextWindow: 32_000,
      maxOutputTokens: 2_048,
    });
    const projectedMessages = buildNativeAgentMessages(projectedRequest, {
      contextWindow: 32_000,
      maxOutputTokens: 2_048,
    });
    const rawSerialized = JSON.stringify(rawMessages);
    const projectedSerialized = JSON.stringify(projectedMessages);
    const rawChars = estimateAgentPromptChars(rawMessages, rawRequest.tools);
    const projectedChars = estimateAgentPromptChars(
      projectedMessages,
      projectedRequest.tools,
    );

    assert.match(rawSerialized, /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/);
    assert.doesNotMatch(
      projectedSerialized,
      /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/,
    );
    assert.match(
      projectedMessages[1].content,
      /Experimental runtime checkpoint projection/,
    );
    assert.match(
      projectedMessages[1].content,
      /do not reacquire or re-explain covered evidence solely for reassurance/,
    );
    assert.match(
      projectedMessages[1].content,
      /return the final answer directly and concisely/,
    );
    assert.match(
      projectedMessages[1].content,
      /AuthResult requires MFA support is already grounded/,
    );
    assert.match(projectedMessages[1].content, /sha-auth-current/);
    assert.match(projectedSerialized, /RETAINED_LOGIN_LITERAL_SHOULD_STAY/);
    assert.deepStrictEqual(
      projectedMessages.map((message) => message.role),
      ["system", "user", "assistant", "tool"],
    );
    assert.ok(
      projectedChars < rawChars,
      `Expected projection to reduce prompt chars: ${projectedChars} < ${rawChars}`,
    );
  });

  test("smoke-diffs JSON prompts with projection telemetry", () => {
    const rawRequest = createCheckpointPromptDiffRequest(false);
    const projectedRequest = createCheckpointPromptDiffRequest(true);
    const rawMessages = buildAgentDecisionMessages(rawRequest, {
      contextWindow: 32_000,
      maxOutputTokens: 2_048,
    });
    const projectedMessages = buildAgentDecisionMessages(projectedRequest, {
      contextWindow: 32_000,
      maxOutputTokens: 2_048,
    });
    const rawSerialized = JSON.stringify(rawMessages);
    const projectedSerialized = JSON.stringify(projectedMessages);
    const rawChars = estimateAgentPromptChars(rawMessages);
    const projectedChars = estimateAgentPromptChars(projectedMessages);

    assert.match(rawSerialized, /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/);
    assert.doesNotMatch(
      projectedSerialized,
      /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/,
    );
    assert.match(projectedSerialized, /checkpointProjection/);
    assert.match(projectedSerialized, /projectionTelemetry/);
    assert.match(projectedSerialized, /checkpointConsumedSteps/);
    assert.match(projectedSerialized, /do not reacquire or re-explain/);
    assert.match(projectedSerialized, /directly and concisely/);
    assert.match(
      projectedSerialized,
      /AuthResult requires MFA support is already grounded/,
    );
    assert.match(projectedSerialized, /RETAINED_LOGIN_LITERAL_SHOULD_STAY/);
    assert.ok(
      projectedChars < rawChars,
      `Expected projection to reduce JSON prompt chars: ${projectedChars} < ${rawChars}`,
    );
  });

  test("frames JSON checkpoint projection as commit-only when bounded decision turn is active", () => {
    const boundedRequest = createCheckpointPromptDiffRequest(true, true);
    const messages = buildAgentDecisionMessages(boundedRequest, {
      contextWindow: 32_000,
      maxOutputTokens: 2_048,
    });
    const serialized = JSON.stringify(messages);

    assert.match(serialized, /BoundedDecisionTurn: COMMIT/);
    assert.match(serialized, /No tools/);
    assert.match(serialized, /Commit the final grounded decision/);
    assert.match(serialized, /Do not investigate/);
    assert.doesNotMatch(serialized, /Commit the LoginForm MFA support decision/);
    assert.doesNotMatch(serialized, /"decisionTurn"/);
    assert.doesNotMatch(serialized, /Decide the next action for this agent state/);
    assert.doesNotMatch(serialized, /To call a tool/);
    assert.doesNotMatch(serialized, /Available tools:\\n/);
  });

  test("frames native checkpoint projection as commit-only when bounded decision turn is active", () => {
    const boundedRequest = createCheckpointPromptDiffRequest(true, true);
    const messages = buildNativeAgentMessages(boundedRequest, {
      contextWindow: 32_000,
      maxOutputTokens: 2_048,
    });
    const serialized = JSON.stringify(messages);

    assert.match(serialized, /BoundedDecisionTurn: COMMIT/);
    assert.match(serialized, /No tools/);
    assert.match(serialized, /Decision turn: COMMIT; final only/);
    assert.match(serialized, /Do not investigate/);
    assert.doesNotMatch(serialized, /Commit the LoginForm MFA support decision/);
    assert.doesNotMatch(serialized, /call one declared tool/);
    assert.doesNotMatch(serialized, /Read a workspace file/);
  });

  test("bounded decision turn hides tools only when the checkpoint is sufficient", async () => {
    const boundedProjection = createCheckpointPromptDiffRequest(true, true)
      .contextProjection;
    assert.ok(boundedProjection);
    const driver = new ScriptedDriver([
      { type: "final", content: "Committed." },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([createEchoTool([])]),
    );

    await runtime.run({
      runId: "bounded-turn-tools",
      goal: "Commit with sufficient checkpoint.",
      contextProjection: boundedProjection,
    });

    assert.deepStrictEqual(driver.requests[0].tools, []);

    const insufficientProjection = {
      ...boundedProjection,
      checkpoint: {
        ...boundedProjection.checkpoint!,
        status: "insufficient" as const,
      },
    };
    const fallbackDriver = new ScriptedDriver([
      { type: "final", content: "Normal projection fallback." },
    ]);
    const fallbackRuntime = new AgentRuntime(
      fallbackDriver,
      new AgentToolRegistry([createEchoTool([])]),
    );

    await fallbackRuntime.run({
      runId: "bounded-turn-fallback",
      goal: "Do not commit-only when insufficient.",
      contextProjection: insufficientProjection,
    });

    assert.ok(
      fallbackDriver.requests[0].tools.some((tool) =>
        tool.name === "workspace.echo"
      ),
    );
  });

  test("bounded decision turn asks providers for fast latency preference", async () => {
    const boundedRequest = createCheckpointPromptDiffRequest(true, true);

    const jsonProvider = new QueuedProvider([
      '{"type":"final","content":"Committed."}',
    ]);
    const jsonDriver = new JsonAgentTurnDriver(jsonProvider);
    assert.deepStrictEqual(await jsonDriver.decide(boundedRequest), {
      type: "final",
      content: "Committed.",
    });
    assert.strictEqual(jsonProvider.requests[0].latencyPreference, "fast");

    const nativeProvider = new NativeQueuedProvider([
      { content: "Committed native." },
    ]);
    const nativeDriver = new NativeAgentTurnDriver(nativeProvider);
    assert.deepStrictEqual(await nativeDriver.decide(boundedRequest), {
      type: "final",
      content: "Committed native.",
    });
    assert.strictEqual(nativeProvider.requests[0].latencyPreference, "fast");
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
    }
  });

  test("queues concatenated textual tool calls from local models", async () => {
    const provider = new NativeQueuedProvider([
      {
        content: [
          '{"name":"workspace.echo","arguments":{"path":"src/{router}.ts"}}',
          '{"name":"workspace.echo","arguments":{"path":"src/view.ts"}}',
        ].join("\n"),
      },
      {
        content: '{"type":"final","content":"Inspected both files."}',
      },
    ]);
    const driver = new NativeAgentTurnDriver(provider);
    const request: AgentTurnRequest = {
      runId: "compat-concatenated-tools",
      goal: "Inspect both files",
      tools: [],
      steps: [],
    };

    assert.deepStrictEqual(await driver.decide(request), {
      type: "tool",
      name: "workspace.echo",
      input: { path: "src/{router}.ts" },
    });
    assert.deepStrictEqual(await driver.decide(request), {
      type: "tool",
      name: "workspace.echo",
      input: { path: "src/view.ts" },
    });
    assert.deepStrictEqual(await driver.decide(request), {
      type: "final",
      content: "Inspected both files.",
    });
    assert.strictEqual(provider.requests.length, 2);
  });

  test("wraps textual array arguments using the matching tool schema", async () => {
    const provider = new NativeQueuedProvider([
      {
        content:
          '{"name":"workspace.createFile","arguments":[{"path":"index.html","content":"\\<!DOCTYPE html>","overwrite":false}]}',
      },
    ]);
    const decision = await new NativeAgentTurnDriver(provider).decide({
      runId: "compat-array-arguments",
      goal: "Create a page",
      tools: createWorkspaceWriteTools(),
      steps: [],
    });

    assert.strictEqual(decision.type, "tool");

    if (decision.type === "tool") {
      assert.strictEqual(decision.name, "workspace.createFile");
      assert.deepStrictEqual(decision.input, {
        files: [{
          path: "index.html",
          content: "<!DOCTYPE html>",
          overwrite: false,
        }],
      });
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
    assert.strictEqual(result.metrics?.modelDecisions, 2);
    assert.strictEqual(result.metrics?.toolCalls, 1);
    assert.strictEqual(result.metrics?.failedToolCalls, 0);
    assert.strictEqual(result.metrics?.approvalRequests, 0);
    assert.strictEqual(result.metrics?.repeatedToolLoopStops, 0);
    assert.strictEqual(result.metrics?.maxSteps, 12);
    assert.ok((result.metrics?.durationMs ?? -1) >= 0);
    assert.deepStrictEqual(executions, [{ value: "router" }]);
    assert.strictEqual(result.steps.length, 2);
    assert.strictEqual(result.steps[0].provenanceId, `${result.runId}.step.0`);
    assert.strictEqual(
      result.steps[0].observation?.metadata?.provenanceId,
      `${result.runId}.step.0`,
    );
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
    assert.strictEqual(result.steps[0].observation?.metadata?.code, "ERR_UNKNOWN_TOOL");
  });

  test("returns recoverable feedback for a repeated identical tool call", async () => {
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
      {
        type: "final",
        content: "Recovered from repeat guidance.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({ goal: "Loop" });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.steps.length, 4);
    assert.strictEqual(executions.length, 2);
    assert.strictEqual(
      result.steps[2].observation?.metadata?.code,
      "ERR_REPEATED_TOOL_CALL",
    );
    assert.strictEqual(result.metrics?.repeatedToolRecoveries, 1);
    assert.strictEqual(result.metrics?.repeatedToolLoopStops, 0);
  });

  test("retries invalid tool arguments once with corrective feedback and no premature execution", async () => {
    const requests: AgentTurnRequest[] = [];
    const activities: AgentActivity[] = [];
    let executions = 0;
    const driver: AgentTurnDriver = { decide: async (request) => {
      requests.push(request);
      if (requests.length === 1) {
        throw createAIProviderError({ category: "invalid_tool_arguments", message: "workspace.createFile returned invalid JSON tool arguments.", retryAfterMs: 0 });
      }
      if (requests.length === 2) {
        assert.strictEqual(executions, 0);
        assert.match(request.context ?? "", /one native tool call with a complete JSON object/);
        assert.match(request.context ?? "", /original context/);
        return { type: "tool", name: "fixture.read", input: {} };
      }
      return { type: "final", content: "Recovered." };
    } };
    const runtime = new AgentRuntime(driver, new AgentToolRegistry([{
      name: "fixture.read", description: "Read fixture", risk: "read", inputSchema: {},
      execute: async () => { executions++; return { content: "OK" }; },
    }]));
    const result = await runtime.run({ goal: "Read fixture", context: "original context", onActivity: (activity) => { activities.push(activity); } });
    assert.strictEqual(result.status, "completed");
    assert.strictEqual(executions, 1);
    assert.strictEqual(result.metrics?.providerRetryCount, 1);
    assert.ok(activities.some((activity) => activity.detail?.includes("invalid_tool_arguments")));
  });

  test("stops repeated invalid tool responses after one retry", async () => {
    let calls = 0;
    const runtime = new AgentRuntime({ decide: async () => {
      calls++;
      throw createAIProviderError({ category: "invalid_tool_arguments", message: "Invalid arguments", retryAfterMs: 0 });
    } }, new AgentToolRegistry());
    const result = await runtime.run({ goal: "Test rejection" });
    assert.strictEqual(calls, 2);
    assert.strictEqual(result.status, "failed");
    assert.strictEqual(result.metrics?.providerErrorCategory, "invalid_tool_arguments");
  });

  test("honors cancellation before retrying malformed tool arguments", async () => {
    const controller = new AbortController();
    let calls = 0;
    const runtime = new AgentRuntime({ decide: async () => {
      calls++;
      throw createAIProviderError({ category: "invalid_tool_arguments", message: "Invalid arguments", retryAfterMs: 0 });
    } }, new AgentToolRegistry());
    const result = await runtime.run({
      goal: "Test cancellation", signal: controller.signal,
      onActivity: (activity) => { if (activity.detail?.includes("retrying")) { controller.abort(); } },
    });
    assert.strictEqual(calls, 1);
    assert.strictEqual(result.status, "canceled");
  });

  test("stops only after repeated tool-call guidance is ignored", async () => {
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
      repeatedDecision,
      repeatedDecision,
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({ goal: "Loop" });

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(result.steps.length, 5);
    assert.strictEqual(executions.length, 2);
    assert.match(result.content, /guidance was ignored/i);
    assert.strictEqual(result.metrics?.failedToolCalls, 3);
    assert.strictEqual(result.metrics?.repeatedToolRecoveries, 3);
    assert.strictEqual(result.metrics?.repeatedToolLoopStops, 1);
  });

  test("guards missing file reads and prompts the model to use discovered paths", async () => {
    let readExecutions = 0;
    const missingRead: AgentDecision = {
      type: "tool",
      name: "workspace.readFile",
      input: { path: "src/App.tsx" },
    };
    const driver = new ScriptedDriver([
      missingRead,
      {
        type: "tool",
        name: "workspace.listFiles",
        input: {},
      },
      missingRead,
      {
        type: "final",
        content: "Recovered with discovered paths.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.readFile",
          description: "Read fixture file.",
          risk: "read",
          inputSchema: { type: "object" },
          execute: async () => {
            readExecutions += 1;
            return {
              content:
                "ERR_FILE_NOT_FOUND: src/App.tsx does not exist in the current workspace. Candidate path(s) with the same filename: src/components/App.tsx.",
              isError: true,
              metadata: {
                code: "ERR_FILE_NOT_FOUND",
                path: "src/App.tsx",
                candidatePaths: ["src/components/App.tsx"],
              },
            };
          },
        },
        {
          name: "workspace.listFiles",
          description: "List files.",
          risk: "read",
          inputSchema: { type: "object" },
          execute: async () => ({
            content:
              "Found 2 file(s):\nsrc/components/App.tsx\nsrc/main.tsx",
            metadata: {
              count: 2,
            },
          }),
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Inspect the app file",
      maxSteps: 5,
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(readExecutions, 1);
    assert.strictEqual(
      result.steps[2].observation?.metadata?.code,
      "ERR_KNOWN_MISSING_FILE_PATH",
    );
    assert.match(
      driver.requests[2].context ?? "",
      /Known missing file path\(s\): src\/App\.tsx/,
    );
    assert.match(driver.requests[2].context ?? "", /src\/components\/App\.tsx/);
  });

  for (const scenario of ["create", "rename", "failed-create", "unrelated-create"] as const) {
    test(`invalidates missing-read evidence only after a confirmed matching mutation: ${scenario}`, async () => {
      const files = new Map<string, string>([["draft.js", "const count = 0;\n"]]);
      let readExecutions = 0;
      const succeeds = scenario === "create" || scenario === "rename";
      const target = scenario === "unrelated-create" ? "other.js" : "script.js";
      const operation = scenario === "rename"
        ? { kind: "rename", from: "draft.js", to: target, reason: "Publish script" }
        : { kind: "create", path: target, reason: "Create script" };
      const driver = new ScriptedDriver([
        { type: "tool", name: "workspace.readFile", input: { path: "script.js" } },
        { type: "tool", name: "workspace.planChanges", input: { summary: "Prepare script", operations: [operation] } },
        scenario === "rename"
          ? { type: "tool", name: "workspace.renameFile", input: { files: [{ from: "draft.js", to: target }] } }
          : { type: "tool", name: "workspace.createFile", input: { files: [{ path: target, content: "const count = 0;\n" }] } },
        { type: "tool", name: "workspace.readRange", input: { path: "script.js", startLine: 1, endLine: 1 } },
        { type: "final", content: "Checked script state." },
      ]);
      const host: WorkspacePatchHost = {
        readFile: async (filePath) => {
          const text = files.get(filePath);
          if (text === undefined) { throw new Error("File not found"); }
          return { resource: `memory:${filePath}`, displayPath: filePath, text };
        },
        applyFiles: async () => { throw new Error("Unexpected patch"); },
        createFiles: async (created) => {
          if (scenario === "failed-create") { throw new Error("Fixture write failed"); }
          for (const file of created) { files.set(file.displayPath, file.text); }
        },
        renameFiles: async (renamed) => {
          for (const file of renamed) {
            files.set(file.to, files.get(file.from)!);
            files.delete(file.from);
          }
        },
      };
      const reads: AgentTool[] = ["workspace.readFile", "workspace.readRange"].map((name) => ({
        name, description: "Read fixture script", risk: "read", inputSchema: { type: "object" },
        execute: async () => {
          readExecutions += 1;
          const content = files.get("script.js");
          return content === undefined
            ? { content: "ERR_FILE_NOT_FOUND: script.js", isError: true, metadata: { code: "ERR_FILE_NOT_FOUND", path: "script.js" } }
            : { content, metadata: { path: "script.js", sha256: hashText(content) } };
        },
      }));
      const runtime = new AgentRuntime(driver, new AgentToolRegistry([...reads, ...createWorkspaceWriteTools(host)]));
      const result = await runtime.run({ goal: "Read script after creating it", maxSteps: 6, requestApproval: async () => "approved" });

      assert.strictEqual(result.status, scenario === "failed-create" ? "failed" : "completed");
      assert.strictEqual(readExecutions, succeeds ? 2 : 1);
      if (succeeds) {
        assert.strictEqual(result.steps[3].observation?.content, "const count = 0;\n");
        assert.doesNotMatch(driver.requests[3].context ?? "", /Known missing file path\(s\): script\.js/);
        assert.strictEqual(result.workingSet.files.find((file) => file.path === "script.js")?.operation, scenario === "rename" ? "renamed" : "created");
      } else {
        assert.strictEqual(result.steps[3].observation?.metadata?.code, "ERR_KNOWN_MISSING_FILE_PATH");
        assert.match(driver.requests[3].context ?? "", /Known missing file path\(s\): script\.js/);
      }
    });
  }

  test("does not treat missing-file phrases in successful file contents as read failures", async () => {
    let executions = 0;
    const driver = new ScriptedDriver([
      { type: "tool", name: "workspace.readFile", input: { path: "errors.ts" } },
      { type: "tool", name: "workspace.readRange", input: { path: "errors.ts", startLine: 1, endLine: 1 } },
      { type: "final", content: "Read error definitions." },
    ]);
    const runtime = new AgentRuntime(driver, new AgentToolRegistry(
      ["workspace.readFile", "workspace.readRange"].map((name): AgentTool => ({
        name, description: "Read error definitions", risk: "read", inputSchema: { type: "object" },
        execute: async () => {
          executions += 1;
          return { content: 'throw new Error("ENOENT: file not found");', metadata: { path: "errors.ts" } };
        },
      })),
    ));
    const result = await runtime.run({ goal: "Inspect error definitions" });
    assert.strictEqual(result.status, "completed");
    assert.strictEqual(executions, 2);
    assert.doesNotMatch(driver.requests[1].context ?? "", /Known missing file path/);
  });

  test("resets recovery budget after a successful observation", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.readFile",
        input: { path: "src/MissingOne.tsx" },
      },
      {
        type: "tool",
        name: "workspace.listFiles",
        input: { query: "src" },
      },
      {
        type: "tool",
        name: "workspace.readFile",
        input: { path: "src/MissingTwo.tsx" },
      },
      {
        type: "tool",
        name: "workspace.listFiles",
        input: { query: "components" },
      },
      {
        type: "final",
        content: "Recovered after intermittent errors.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.readFile",
          description: "Read fixture file.",
          risk: "read",
          inputSchema: { type: "object" },
          execute: async (input) => {
            const path = (input as { path: string }).path;
            return {
              content: `ERR_FILE_NOT_FOUND: ${path} does not exist.`,
              isError: true,
              metadata: {
                code: "ERR_FILE_NOT_FOUND",
                path,
              },
            };
          },
        },
        {
          name: "workspace.listFiles",
          description: "List files.",
          risk: "read",
          inputSchema: { type: "object" },
          execute: async () => ({
            content: "Found 1 file(s):\nsrc/main.tsx",
            metadata: {
              count: 1,
            },
          }),
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Recover after intermittent read misses",
      maxSteps: 6,
      budget: {
        maxRecoveries: 2,
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.doesNotMatch(result.content, /ERR_BUDGET_EXCEEDED/);
  });

  test("returns already-applied observations for repeated confirmed mutations", async () => {
    let applyExecutions = 0;
    const changeSet = {
      summary: "Edit the app file.",
      operations: [
        {
          kind: "edit" as const,
          path: "src/app.ts",
          reason: "Update app behavior.",
        },
      ],
      verification: ["Inspect diff."],
    };
    const repeatedApply: AgentDecision = {
      type: "tool",
      name: "workspace.applyPatch",
      input: {
        changes: [
          {
            path: "src/app.ts",
            expectedSha256: "a".repeat(64),
            edits: [{ oldText: "before", newText: "after" }],
          },
        ],
      },
    };
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: changeSet,
      },
      repeatedApply,
      repeatedApply,
      repeatedApply,
      {
        type: "final",
        content: "Recovered after duplicate mutation.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        createMetadataTool("workspace.planChanges", { changeSet }),
        {
          name: "workspace.applyPatch",
          description: "Apply a fake patch.",
          risk: "write",
          requiresChangeSet: true,
          inputSchema: { type: "object" },
          execute: async () => {
            applyExecutions += 1;
            return {
              content: "Edited src/app.ts.",
              metadata: {
                files: ["src/app.ts"],
              },
            };
          },
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Edit with a duplicate tool call",
      autonomy: "autoEdit",
      maxSteps: 6,
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(applyExecutions, 2);
    assert.strictEqual(result.metrics?.repeatedToolRecoveries, 1);
    assert.strictEqual(result.metrics?.repeatedToolLoopStops, 0);
    assert.strictEqual(result.steps[3].observation?.isError, undefined);
    assert.strictEqual(
      result.steps[3].observation?.metadata?.code,
      "ERR_ALREADY_APPLIED",
    );
    assert.deepStrictEqual(result.workingSet.files, [
      {
        path: "src/app.ts",
        operation: "modified",
        sha256: undefined,
      },
    ]);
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

  test("preserves provider failure metadata from model decisions", async () => {
    const driver: AgentTurnDriver = {
      decide: async () => {
        throw createAIProviderError({
          category: "rate_limit",
          message: "Cloud model hit a provider rate limit. Retry after 1ms.",
          provider: "nvidia",
          model: "model-id",
          statusCode: 429,
          retryAfterMs: 1,
        });
      },
    };
    const runtime = new AgentRuntime(driver, new AgentToolRegistry());

    const result = await runtime.run({ goal: "Create a file" });

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(result.failure?.source, "provider");
    assert.strictEqual(result.failure?.providerCategory, "rate_limit");
    assert.strictEqual(result.failure?.statusCode, 429);
    assert.strictEqual(result.failure?.retryAfterMs, 1);
    assert.strictEqual(result.metrics?.providerErrorCategory, "rate_limit");
    assert.strictEqual(result.metrics?.providerErrorStatusCode, 429);
    assert.strictEqual(result.metrics?.providerRetryAfterMs, 1);
    assert.strictEqual(result.metrics?.providerRetryCount, 1);
  });

  test("retries transient provider decision failures without rerunning tools", async () => {
    const executions: unknown[] = [];
    const activities: AgentActivity[] = [];
    let decisionCalls = 0;
    const driver: AgentTurnDriver = {
      decide: async () => {
        decisionCalls += 1;

        if (decisionCalls === 1) {
          return {
            type: "tool",
            name: "workspace.echo",
            input: { value: "once" },
          };
        }

        if (decisionCalls === 2) {
          throw createAIProviderError({
            category: "rate_limit",
            message: "Cloud model hit a provider rate limit. Retry after 1ms.",
            provider: "nvidia",
            model: "model-id",
            statusCode: 429,
            retryAfterMs: 1,
          });
        }

        return {
          type: "final",
          content: "Recovered after retry.",
        };
      },
    };
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([createEchoTool(executions)]),
    );

    const result = await runtime.run({
      goal: "Run a tool then recover",
      onActivity: (activity) => {
        activities.push(activity);
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Recovered after retry.");
    assert.strictEqual(executions.length, 1);
    assert.strictEqual(decisionCalls, 3);
    assert.strictEqual(result.metrics?.providerRetryCount, 1);
    assert.strictEqual(result.metrics?.modelDecisions, 3);
    assert.ok(
      activities.some((activity) =>
        /retrying model decision 1\/1/i.test(activity.detail ?? "")
      ),
    );
  });

  test("retries overloaded provider decision failures", async () => {
    let decisionCalls = 0;
    const driver: AgentTurnDriver = {
      decide: async () => {
        decisionCalls += 1;

        if (decisionCalls === 1) {
          throw createAIProviderError({
            category: "overloaded",
            message: "Cloud model provider is temporarily overloaded.",
            provider: "nvidia",
            model: "model-id",
            statusCode: 503,
          });
        }

        return {
          type: "final",
          content: "Recovered after overload.",
        };
      },
    };
    const runtime = new AgentRuntime(driver, new AgentToolRegistry());

    const result = await runtime.run({ goal: "Recover from overload" });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Recovered after overload.");
    assert.strictEqual(result.metrics?.providerRetryCount, 1);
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

  test("exposes tool contract v2 metadata in descriptors", () => {
    const registry = new AgentToolRegistry([
      ...createWorkspaceWriteTools(),
      ...createTerminalTools(),
      ...createTestTools({
        getScripts: async () => ({}),
        runScript: async () => {
          throw new Error("not used");
        },
      }),
    ]);
    const descriptors = registry.list();
    const createFile = descriptors.find((tool) => tool.name === "workspace.createFile");
    const terminalRun = descriptors.find((tool) => tool.name === "terminal.run");
    const testsRun = descriptors.find((tool) => tool.name === "tests.run");

    assert.strictEqual(createFile?.requiresChangeSet, true);
    assert.strictEqual(createFile?.effects?.workspaceMutation, true);
    assert.strictEqual(createFile?.approvalPolicy, "ask");
    assert.strictEqual(terminalRun?.effects?.command, true);
    assert.strictEqual(terminalRun?.effects?.packageInstall, "possible");
    assert.strictEqual(testsRun?.effects?.verification, true);
    assert.strictEqual(testsRun?.observationKind, "stdout");
  });

  test("adapts MCP tools through the normal agent tool registry", async () => {
    const [tool] = createMcpTools([
      {
        serverId: "docs-server",
        name: "lookup_symbol",
        description: "Lookup docs.",
        risk: "read",
        inputSchema: {
          type: "object",
        },
      },
    ], {
      callTool: async (request) => ({
        content: `MCP ${request.serverId}/${request.toolName}`,
        metadata: {
          query: (request.input as { query?: string }).query,
        },
      }),
    });
    const registry = new AgentToolRegistry([tool]);
    const result = await registry.execute(
      getMcpAgentToolName({
        serverId: "docs-server",
        name: "lookup_symbol",
      }),
      { query: "AgentRuntime" },
      { runId: "mcp" },
    );

    assert.strictEqual(result.isError, undefined);
    assert.match(result.content, /MCP docs-server\/lookup_symbol/);
    assert.strictEqual(result.metadata?.mcpTool, true);
    assert.strictEqual(result.metadata?.serverId, "docs-server");
  });

  test("describes VS Code language model tools with the agent tool contract", () => {
    const readTool = createVscodeLanguageModelTool({
      name: "mcp.docs.lookup",
      description: "Lookup docs.",
      inputSchema: {
        type: "object",
      },
      tags: ["mcp", "read"],
    });
    const unknownTool = createVscodeLanguageModelTool({
      name: "extension.sideEffect",
      description: "May run external work.",
      inputSchema: undefined,
      tags: [],
    });

    assert.strictEqual(readTool.name, "vscode.lm.mcp-docs-lookup");
    assert.strictEqual(readTool.risk, "read");
    assert.strictEqual(readTool.approvalPolicy, "auto");
    assert.strictEqual(readTool.concurrency, "parallel");
    assert.strictEqual(readTool.observationKind, "metadata");

    assert.strictEqual(unknownTool.risk, "execute");
    assert.strictEqual(unknownTool.approvalPolicy, "ask");
    assert.strictEqual(unknownTool.idempotent, false);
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

  test("exposes NavBrain search as a read-only agent tool", async () => {
    const [tool] = createNavBrainTools({
      getReferences: async (query) =>
        `NavBrain lexical references from the current workspace:\n\nContext 1: src/app.ts:1-3\n${query}`,
    });

    assert.strictEqual(tool.name, "navbrain.search");
    assert.strictEqual(tool.risk, "read");

    const result = await tool.execute(
      { query: "auth service" },
      { runId: "navbrain" },
    );

    assert.strictEqual(result.isError, undefined);
    assert.strictEqual(result.metadata?.found, true);
    assert.match(result.content, /src\/app\.ts:1-3/);
  });

  test("reports when NavBrain has no matching references", async () => {
    const [tool] = createNavBrainTools({
      getReferences: async () => undefined,
    });

    const result = await tool.execute(
      { query: "missing symbol" },
      { runId: "navbrain" },
    );

    assert.strictEqual(result.metadata?.found, false);
    assert.match(result.content, /No NavBrain references found/);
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

  test("blocks risky tools in plan-only autonomy", async () => {
    let called = false;
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.write-test",
        input: {},
      },
      {
        type: "final",
        content: "Plan only.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.write-test",
          description: "Write fixture.",
          risk: "write",
          inputSchema: { type: "object" },
          execute: async () => {
            called = true;
            return {
              content: "Should not execute.",
            };
          },
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Plan only",
      autonomy: "planOnly",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(called, false);
    assert.strictEqual(
      result.steps[0].observation?.metadata?.blockedByAutonomy,
      "planOnly",
    );
    assert.match(result.steps[0].observation?.content ?? "", /Plan Only/);
  });

  test("auto-approves write tools in auto-edit autonomy", async () => {
    const approvals: string[] = [];
    const activities: AgentActivity[] = [];
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.write-test",
        input: {},
      },
      {
        type: "final",
        content: "Edited.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.write-test",
          description: "Write fixture.",
          risk: "write",
          inputSchema: { type: "object" },
          execute: async (_input, context) => {
            const decision = await context.requestApproval?.({
              title: "Edit file?",
              description: "Write fixture",
              risk: "write",
            });

            return {
              content: decision === "approved" ? "Edited." : "Denied.",
              isError: decision !== "approved",
            };
          },
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Auto edit",
      autonomy: "autoEdit",
      onActivity: (activity) => {
        activities.push(activity);
      },
      requestApproval: async (request) => {
        approvals.push(request.title);
        return "denied";
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(approvals, []);
    assert.ok(
      activities.some(
        (activity) =>
          activity.kind === "approval" &&
          activity.status === "completed" &&
          activity.detail === "Autorizado pelo preset Auto Edit",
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
    assert.throws(
      () => applyExactTextEdits(
        "const currentValue = 1;\n",
        [{ oldText: "oldValue", newText: "newValue", replaceAll: false }],
        "src/value.ts",
      ),
      /workspace\.readFile.*latest sha256/,
    );
    assert.throws(
      () => applyExactTextEdits(
        "same same",
        [{ oldText: "same", newText: "new", replaceAll: false }],
        "src/value.ts",
      ),
      /larger unique oldText/,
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

  test("registers the initial workspace write tools", () => {
    const tools = createWorkspaceWriteTools();

    assert.deepStrictEqual(tools.map((tool) => tool.name), [
      "workspace.planChanges",
      "workspace.applyPatch",
      "workspace.createFile",
      "workspace.renameFile",
      "workspace.deleteFile",
    ]);
    assert.strictEqual(tools[0].risk, "read");
    assert.strictEqual(tools[1].risk, "write");
    assert.strictEqual(tools[2].risk, "write");
    assert.strictEqual(tools[3].risk, "write");
    assert.strictEqual(tools[4].risk, "destructive");
    assert.match(tools[1].description, /broad restructures/);
    assert.match(tools[1].description, /full current file content/);
  });

  test("stops after repeated tool input errors", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.fail-input",
        input: { attempt: 1 },
      },
      {
        type: "tool",
        name: "workspace.fail-input",
        input: { attempt: 2 },
      },
      {
        type: "tool",
        name: "workspace.fail-input",
        input: { attempt: 3 },
      },
      {
        type: "final",
        content: "Should not reach final.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        {
          name: "workspace.fail-input",
          description: "Always rejects invalid input.",
          risk: "write",
          inputSchema: { type: "object" },
          execute: async () => {
            throw new Error("Invalid tool input.");
          },
        },
      ]),
    );

    const result = await runtime.run({
      goal: "Trigger repeated tool errors",
      autonomy: "autoEdit",
    });

    assert.strictEqual(result.status, "failed");
    assert.match(result.content, /consecutive tool errors/);
    assert.strictEqual(result.steps.length, 3);
    assert.strictEqual(result.metrics?.failedToolCalls, 3);
  });

  test("requires a change set before workspace mutations", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.createFile",
        input: {
          files: [{ path: "created.txt", content: "hello\n" }],
        },
      },
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Create the requested file.",
          operations: [
            {
              kind: "create",
              path: "created.txt",
              reason: "User requested a new file.",
            },
          ],
          verification: ["Confirm created.txt exists."],
        },
      },
      {
        type: "tool",
        name: "workspace.createFile",
        input: {
          files: [{ path: "created.txt", content: "hello\n" }],
        },
      },
      {
        type: "final",
        content: "Created.",
      },
    ]);
    const created = new Map<string, string>();
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry(createWorkspaceWriteTools({
        readFile: async () => {
          throw new Error("read not needed");
        },
        applyFiles: async () => {
          throw new Error("patch not needed");
        },
        createFiles: async (files) => {
          for (const file of files) {
            created.set(file.displayPath, file.text);
          }
        },
      })),
    );

    const result = await runtime.run({
      goal: "Create a file",
      autonomy: "autoEdit",
    });

    assert.strictEqual(result.status, "completed");
    assert.match(result.steps[0].observation?.content ?? "", /workspace\.planChanges/);
    assert.strictEqual(result.steps[0].observation?.isError, true);
    assert.strictEqual(result.changeSet?.summary, "Create the requested file.");
    assert.strictEqual(result.workingSet.changeSet?.operations[0].path, "created.txt");
    assert.strictEqual(created.get("created.txt"), "hello\n");
  });

  test("fails when a run finalizes immediately after planning unapplied changes", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Create a simple landing page.",
          operations: [
            {
              kind: "create",
              path: "index.html",
              reason: "User requested a landing page.",
            },
            {
              kind: "create",
              path: "styles.css",
              reason: "User requested styling.",
            },
            {
              kind: "create",
              path: "script.js",
              reason: "User requested JavaScript.",
            },
          ],
        },
      },
      {
        type: "final",
        content: "Created the landing page files.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry(createWorkspaceWriteTools()),
    );

    const result = await runtime.run({
      goal: "Create a landing page",
      autonomy: "autoEdit",
      maxSteps: 2,
    });

    assert.strictEqual(result.status, "failed");
    assert.match(result.content, /planning changes without applying them/);
    assert.match(result.content, /create index\.html/);
    assert.deepStrictEqual(result.workingSet.files, []);
    assert.strictEqual(result.changeSet?.summary, "Create a simple landing page.");
  });

  test("continues after a partially applied change set", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Create two files.",
          operations: [
            { kind: "create", path: "a.txt", reason: "Create A." },
            { kind: "create", path: "b.txt", reason: "Create B." },
          ],
        },
      },
      {
        type: "tool",
        name: "workspace.createFile",
        input: { files: [{ path: "a.txt", content: "A\n" }] },
      },
      {
        type: "final",
        content: "Created both files.",
      },
      {
        type: "tool",
        name: "workspace.createFile",
        input: { files: [{ path: "b.txt", content: "B\n" }] },
      },
      {
        type: "final",
        content: "Created both files.",
      },
    ]);
    const created = new Map<string, string>();
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry(createWorkspaceWriteTools({
        readFile: async () => {
          throw new Error("read not needed");
        },
        applyFiles: async () => {
          throw new Error("patch not needed");
        },
        createFiles: async (files) => {
          for (const file of files) {
            created.set(file.displayPath, file.text);
          }
        },
      })),
    );

    const result = await runtime.run({
      goal: "Create two files",
      autonomy: "autoEdit",
      maxSteps: 5,
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(created.get("a.txt"), "A\n");
    assert.strictEqual(created.get("b.txt"), "B\n");
    assert.match(driver.requests[3].context ?? "", /create b\.txt/);
  });

  for (const scenario of [
    { name: "retains confirmed edits across command revisions", mode: "same", completed: true },
    { name: "keeps new paths pending", mode: "added", completed: false },
    { name: "does not reuse evidence for another plan", mode: "different", completed: false },
    { name: "does not reuse evidence after an intervening plan", mode: "intervening", completed: false },
    { name: "does not resurrect removed operations", mode: "removed", completed: false },
    { name: "does not reuse evidence for a different operation kind", mode: "kind", completed: false },
    { name: "does not accept failed writes", mode: "failed", completed: false },
  ]) {
    test(`tracks completion across plan revisions: ${scenario.name}`, async () => {
      const paths = ["src/pricing.js", "src/checkout.js", "src/receipt.js", "src/shipping.js"];
      const operations = paths.map(path => ({ kind: "edit", path, reason: "Adapt contract." }));
      const plan = (id: string, revisedOperations: unknown[]): AgentDecision => ({
        type: "tool", name: "workspace.planChanges", input: {
          id, summary: "Migrate contract and check consumers.", operations: revisedOperations,
        },
      });
      const decisions: AgentDecision[] = [
        plan("contract", operations),
        { type: "tool", name: "workspace.applyPatch", input: { changes: paths.map(path => ({
          path, expectedSha256: hashText("before\n"), edits: [{ oldText: "before", newText: "after" }],
        })) } },
      ];
      if (scenario.mode === "intervening") {
        decisions.push(plan("other", operations));
      } else if (scenario.mode === "removed") {
        decisions.push(plan("contract", [{ kind: "command", command: "node --version", reason: "Check runtime." }]));
      }
      const revised = scenario.mode === "kind"
        ? operations.map(operation => ({ ...operation, kind: "delete" }))
        : operations.map(operation => ({ ...operation, reason: "Preserve the adapted API." }));
      if (scenario.mode === "added") {
        revised.push({ kind: "edit", path: "src/new-consumer.js", reason: "Adapt new consumer." });
      }
      const id = scenario.mode === "different" ? "next-contract" : "contract";
      decisions.push(
        plan(id, [...revised, { kind: "command", command: "node --version", reason: "Check runtime." }]),
        { type: "tool", name: "terminal.run", input: { command: "node", args: ["--version"] } },
        { type: "final", content: "Migration complete." },
        { type: "final", content: "Migration complete." },
      );
      const driver = new ScriptedDriver(decisions);
      const applied: string[] = [];
      const runtime = new AgentRuntime(driver, new AgentToolRegistry([
        ...createWorkspaceWriteTools({
          readFile: async path => ({ resource: `memory:${path}`, displayPath: path, text: "before\n" }),
          applyFiles: async files => {
            if (scenario.mode === "failed") { throw new Error("Write failed."); }
            applied.push(...files.map(file => file.displayPath));
          },
        }),
        ...createTerminalTools({ run: async () => ({ exitCode: 0, stdout: "v24", stderr: "", timedOut: false }) }),
      ]));
      const result = await runtime.run({
        goal: "Migrate contract", autonomy: "ask", maxSteps: decisions.length,
        requestApproval: async () => "approved",
      });
      assert.strictEqual(result.status === "completed", scenario.completed, result.content);
      assert.deepStrictEqual(applied, scenario.mode === "failed" ? [] : paths);
      if (scenario.completed) {
        assert.strictEqual(result.steps.filter(step => step.decision.type === "final").length, 1);
      } else if (scenario.mode === "added") {
        assert.match(driver.requests.at(-1)?.context ?? "", /Pending operation\(s\): edit src\/new-consumer\.js\./);
        assert.doesNotMatch(driver.requests.at(-1)?.context ?? "", /Pending operation\(s\): edit src\/pricing/);
      }
    });
  }

  test("blocks workspace mutations outside the declared change set", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Edit the app file.",
          operations: [
            {
              kind: "edit",
              path: "src/app.ts",
              reason: "Update app behavior.",
            },
          ],
        },
      },
      {
        type: "tool",
        name: "workspace.applyPatch",
        input: {
          changes: [
            {
              path: "src/other.ts",
              expectedSha256: hashText("before\n"),
              edits: [{ oldText: "before", newText: "after" }],
            },
          ],
        },
      },
      {
        type: "final",
        content: "Stopped after violation.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry(createWorkspaceWriteTools({
        readFile: async () => ({
          resource: "memory:src/other.ts",
          displayPath: "src/other.ts",
          text: "before\n",
        }),
        applyFiles: async () => {
          throw new Error("patch should be blocked before execution");
        },
      })),
    );

    const result = await runtime.run({
      goal: "Try an uncovered edit",
      autonomy: "autoEdit",
    });

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(result.steps[1].observation?.isError, true);
    assert.match(result.steps[1].observation?.content ?? "", /outside the declared change set/);
    assert.strictEqual(
      result.steps[1].observation?.metadata?.code,
      "ERR_PATH_NOT_DECLARED",
    );
    assert.strictEqual(result.changeSet?.operations[0].path, "src/app.ts");
  });

  test("blocks workspace mutations with a stale change set capability id", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          id: "cs_current",
          summary: "Edit the app file.",
          operations: [
            {
              kind: "edit",
              path: "src/app.ts",
              reason: "Update app behavior.",
            },
          ],
        },
      },
      {
        type: "tool",
        name: "workspace.applyPatch",
        input: {
          changeSetId: "cs_old",
          changes: [
            {
              path: "src/app.ts",
              expectedSha256: hashText("before\n"),
              edits: [{ oldText: "before", newText: "after" }],
            },
          ],
        },
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry(createWorkspaceWriteTools({
        readFile: async () => ({
          resource: "memory:src/app.ts",
          displayPath: "src/app.ts",
          text: "before\n",
        }),
        applyFiles: async () => {
          throw new Error("patch should be blocked before execution");
        },
      })),
    );

    const result = await runtime.run({
      goal: "Try a stale change set",
      autonomy: "autoEdit",
    });

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(
      result.steps[1].observation?.metadata?.code,
      "ERR_CHANGESET_MISMATCH",
    );
    assert.strictEqual(result.evaluation?.compliance.status, "failed");
  });

  test("enforces separate mutation budgets", async () => {
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Create two files.",
          operations: [
            {
              kind: "create",
              path: "a.txt",
              reason: "Create A.",
            },
            {
              kind: "create",
              path: "b.txt",
              reason: "Create B.",
            },
          ],
        },
      },
      {
        type: "tool",
        name: "workspace.createFile",
        input: { files: [{ path: "a.txt", content: "A\n" }] },
      },
      {
        type: "tool",
        name: "workspace.createFile",
        input: { files: [{ path: "b.txt", content: "B\n" }] },
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry(createWorkspaceWriteTools({
        readFile: async () => {
          throw new Error("read should not run");
        },
        applyFiles: async () => {
          throw new Error("patch should not run");
        },
        createFiles: async () => undefined,
      })),
    );

    const result = await runtime.run({
      goal: "Create two files",
      autonomy: "autoEdit",
      budget: {
        maxModelTurns: 5,
        maxMutations: 1,
      },
    });

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(
      result.steps[2].observation?.metadata?.code,
      "ERR_BUDGET_EXCEEDED",
    );
    assert.strictEqual(result.metrics?.budgetExhaustions, 1);
    assert.strictEqual(result.evaluation?.compliance.status, "failed");
  });

  test("blocks terminal commands outside declared command operations", async () => {
    let executed = false;
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Run the declared validation command.",
          operations: [
            {
              kind: "command",
              command: "npm run check-types",
              reason: "Validate TypeScript after edits.",
            },
          ],
        },
      },
      {
        type: "tool",
        name: "terminal.run",
        input: {
          command: "node",
          args: ["scripts/unplanned.js"],
        },
      },
      {
        type: "final",
        content: "Reported the blocked command.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        ...createWorkspaceWriteTools(),
        ...createTerminalTools(
          {
            run: async () => {
              executed = true;
              throw new Error("terminal command should be blocked");
            },
          },
          REQUIRE_COMMAND_APPROVAL,
        ),
      ]),
    );

    const result = await runtime.run({
      goal: "Run validation",
      autonomy: "autoEdit",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(executed, false);
    assert.strictEqual(result.steps[1].observation?.isError, true);
    assert.match(result.steps[1].observation?.content ?? "", /declared command/);
  });

  test("allows terminal commands matching declared command operations", async () => {
    let executed: TerminalRunRequest | undefined;
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Run the declared validation command.",
          operations: [
            {
              kind: "command",
              command: "npm run check-types",
              reason: "Validate TypeScript after edits.",
            },
          ],
        },
      },
      {
        type: "tool",
        name: "terminal.run",
        input: {
          command: "npm",
          args: ["run", "check-types"],
        },
      },
      {
        type: "final",
        content: "Validation ran.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        ...createWorkspaceWriteTools(),
        ...createTerminalTools({
          run: async (request) => {
            executed = request;
            return {
              exitCode: 0,
              stdout: "ok\n",
              stderr: "",
              timedOut: false,
            };
          },
        }),
      ]),
    );

    const result = await runtime.run({
      goal: "Run validation",
      autonomy: "autoEdit",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(executed?.command, "npm");
    assert.strictEqual(result.steps[1].observation?.isError, false);
  });

  for (const scenario of [
    { name: "quoted inline verification", planned: `node --input-type=module -e "console.log('contract ok');"`, args: ["--input-type=module", "-e", "console.log('contract ok');"], allowed: true },
    { name: "quoted path and empty argument", planned: `node 'src/my file.js' ""`, args: ["src/my file.js", ""], allowed: true },
    { name: "argument boundaries", planned: "node check.js alpha beta", args: ["check.js", "alpha beta"], allowed: false },
    { name: "argument case", planned: "node check.js Expected", args: ["check.js", "expected"], allowed: false },
    { name: "literal repeated spaces", planned: `node check.js "a  b"`, args: ["check.js", "a b"], allowed: false },
    { name: "undeclared extra arguments", planned: "node", args: ["check.js"], allowed: false },
    { name: "placeholder is not a wildcard", planned: "node -e <script>", args: ["-e", "console.log('ok');"], allowed: false },
  ]) {
    test(`matches declared terminal commands structurally: ${scenario.name}`, async () => {
      let executed: TerminalRunRequest | undefined;
      const driver = new ScriptedDriver([
        { type: "tool", name: "workspace.planChanges", input: {
          summary: "Validate the changed contract.",
          operations: [{ kind: "command", command: scenario.planned, reason: "Contract check." }],
        } },
        { type: "tool", name: "terminal.run", input: { command: "node", args: scenario.args } },
        { type: "final", content: "Report command result." },
      ]);
      const runtime = new AgentRuntime(driver, new AgentToolRegistry([
        ...createWorkspaceWriteTools(),
        ...createTerminalTools({ run: async (request) => {
          executed = request;
          return { exitCode: 0, stdout: "ok", stderr: "", timedOut: false };
        } }),
      ]));
      const result = await runtime.run({
        goal: "Validate contract", autonomy: "ask", requestApproval: async () => "approved",
      });
      assert.strictEqual(Boolean(executed), scenario.allowed, result.steps[1].observation?.content);
      assert.strictEqual(Boolean(result.steps[1].observation?.isError), !scenario.allowed);
      if (scenario.allowed) {
        assert.deepStrictEqual(executed?.args, scenario.args);
      }
    });
  }

  for (const scenario of [
    { name: "accepts the declared check in a mixed plan", mixed: true, command: "node", script: "console.log('contract ok');", allowed: true },
    { name: "rejects different arguments in a mixed plan", mixed: true, command: "node", script: "console.log('different');", allowed: false },
    { name: "accepts the declared check in a verification-only plan", mixed: false, command: "node", script: "console.log('contract ok');", allowed: true },
    { name: "rejects different arguments in a verification-only plan", mixed: false, command: "node", script: "console.log('different');", allowed: false },
    { name: "rejects a different executable in a verification-only plan", mixed: false, command: "other", script: "console.log('contract ok');", allowed: false },
  ]) {
    test(`enforces verify.command for terminal: ${scenario.name}`, async () => {
      const executed: TerminalRunRequest[] = [];
      const operations = [
        ...(scenario.mixed ? [{ kind: "command", command: "npm test", reason: "Run existing tests." }] : []),
        { kind: "verify", command: `node --input-type=module -e "console.log('contract ok');"`, reason: "Check new contract." },
      ];
      const args = ["--input-type=module", "-e", scenario.script];
      const driver = new ScriptedDriver([
        { type: "tool", name: "workspace.planChanges", input: { summary: "Verify migrated contract.", operations } },
        { type: "tool", name: "terminal.run", input: { command: scenario.command, args } },
        { type: "final", content: "Report verification result." },
      ]);
      const runtime = new AgentRuntime(driver, new AgentToolRegistry([
        ...createWorkspaceWriteTools(),
        ...createTerminalTools({ run: async request => {
          executed.push(request);
          return { exitCode: 0, stdout: "contract ok", stderr: "", timedOut: false };
        } }, REQUIRE_COMMAND_APPROVAL),
      ]));
      let approvals = 0;
      const result = await runtime.run({
        goal: "Verify contract", autonomy: "ask",
        requestApproval: async () => { approvals += 1; return "approved"; },
      });
      assert.strictEqual(executed.length, scenario.allowed ? 1 : 0, result.steps[1].observation?.content);
      assert.strictEqual(Boolean(result.steps[1].observation?.isError), !scenario.allowed);
      if (scenario.allowed) {
        assert.deepStrictEqual(executed[0].args, args);
        assert.strictEqual(approvals, 1, "Matching scope must still require terminal approval.");
        assert.strictEqual(result.workingSet.commands[0].exitCode, 0);
      } else {
        assert.strictEqual(approvals, 0, "Reject undeclared commands before approval or execution.");
        assert.strictEqual(result.steps[1].observation?.metadata?.code, "ERR_PATH_NOT_DECLARED");
      }
    });
  }

  test("auto-approves declared Vite setup commands in auto-edit autonomy", async () => {
    const approvals: string[] = [];
    const activities: AgentActivity[] = [];
    let executed: TerminalRunRequest | undefined;
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Scaffold a Vite React TypeScript app.",
          operations: [
            {
              kind: "command",
              command: "npm create vite@latest . -- --template react-ts",
              reason: "Initialize the requested framework app.",
            },
          ],
        },
      },
      {
        type: "tool",
        name: "terminal.run",
        input: {
          command: "npm create vite@latest . -- --template react-ts",
        },
      },
      {
        type: "final",
        content: "Scaffolded.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        ...createWorkspaceWriteTools(),
        ...createTerminalTools(
          {
            run: async (request) => {
              executed = request;
              return {
                exitCode: 0,
                stdout: "created\n",
                stderr: "",
                timedOut: false,
              };
            },
          },
          REQUIRE_COMMAND_APPROVAL,
        ),
      ]),
    );

    const result = await runtime.run({
      goal: "Create a React app",
      autonomy: "autoEdit",
      onActivity: (activity) => {
        activities.push(activity);
      },
      requestApproval: async (request) => {
        approvals.push(request.title);
        return "denied";
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.deepStrictEqual(approvals, []);
    assert.strictEqual(executed?.command, "npm");
    assert.deepStrictEqual(executed?.args, [
      "create",
      "vite@latest",
      ".",
      "--",
      "--template",
      "react-ts",
    ]);
    assert.ok(
      activities.some(
        (activity) =>
          activity.kind === "approval" &&
          activity.status === "completed" &&
          activity.detail === "Autorizado pelo preset Auto Edit",
      ),
    );
  });

  test("blocks tests outside declared verification operations", async () => {
    let executed = false;
    const driver = new ScriptedDriver([
      {
        type: "tool",
        name: "workspace.planChanges",
        input: {
          summary: "Run the declared test script.",
          operations: [
            {
              kind: "verify",
              command: "npm test",
              reason: "Validate the change.",
            },
          ],
        },
      },
      {
        type: "tool",
        name: "tests.run",
        input: {
          script: "lint",
        },
      },
      {
        type: "final",
        content: "Reported the blocked verification.",
      },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([
        ...createWorkspaceWriteTools(),
        ...createTestTools({
          getScripts: async () => ({
            lint: "eslint src",
            test: "vscode-test",
          }),
          runScript: async () => {
            executed = true;
            throw new Error("test script should be blocked");
          },
        }),
      ]),
    );

    const result = await runtime.run({
      goal: "Run verification",
      autonomy: "autoEdit",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(executed, false);
    assert.strictEqual(result.steps[1].observation?.isError, true);
    assert.match(result.steps[1].observation?.content ?? "", /declared command/);
  });

  test("asks the model to reread when patch sha is stale", async () => {
    const host: WorkspacePatchHost = {
      readFile: async () => ({
        resource: "memory:src/value.ts",
        displayPath: "src/value.ts",
        text: "export const value = 2;\n",
      }),
      applyFiles: async () => {
        throw new Error("should not apply stale patch");
      },
    };
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.applyPatch",
    );

    assert.ok(tool);
    await assert.rejects(
      () => tool.execute(
        {
          changes: [
            {
              path: "src/value.ts",
              expectedSha256: hashText("export const value = 1;\n"),
              edits: [
                {
                  oldText: "value = 1",
                  newText: "value = 3",
                },
              ],
            },
          ],
        },
        {
          runId: "patch",
          requestApproval: async () => "approved",
        },
      ),
      /workspace\.readFile.*new sha256/,
    );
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
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.applyPatch",
    );

    assert.ok(tool);
    const result = await tool.execute(
      {
        changeSetId: "cs_patch",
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
    assert.deepStrictEqual(result.metadata?.operations, [
      {
        kind: "edit",
        path: "src/value.ts",
        changeSetId: "cs_patch",
      },
    ]);
    assert.match(result.content, /Edited 1 file/);
    assert.deepStrictEqual(result.undoActions, [
      {
        type: "writeFile",
        path: "src/value.ts",
        content: "export const value = 1;\n",
        expectedSha256: hashText("export const value = 2;\n"),
      },
    ]);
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
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.applyPatch",
    );

    assert.ok(tool);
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

  test("creates approved workspace files through the host", async () => {
    const created = new Map<string, string>();
    let approvalDetails = "";
    const host: WorkspacePatchHost = {
      readFile: async () => {
        throw new Error("read should not be called");
      },
      applyFiles: async () => {
        throw new Error("apply should not be called");
      },
      createFiles: async (files) => {
        for (const file of files) {
          created.set(file.displayPath, file.text);
        }
      },
    };
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.createFile",
    );

    assert.ok(tool);
    const result = await tool.execute(
      {
        changeSetId: "cs_create",
        files: [
          {
            path: "index.html",
            content: "<!doctype html>\n<title>LAN CS2</title>\n",
          },
          {
            path: "styles.css",
            content: "body { margin: 0; }\n",
          },
        ],
      },
      {
        runId: "create",
        requestApproval: async (request) => {
          approvalDetails = request.details ?? "";
          return "approved";
        },
      },
    );

    assert.strictEqual(result.isError, undefined);
    assert.deepStrictEqual(result.metadata?.operations, [
      {
        kind: "create",
        path: "index.html",
        changeSetId: "cs_create",
      },
      {
        kind: "create",
        path: "styles.css",
        changeSetId: "cs_create",
      },
    ]);
    assert.strictEqual(created.get("index.html"), "<!doctype html>\n<title>LAN CS2</title>\n");
    assert.strictEqual(created.get("styles.css"), "body { margin: 0; }\n");
    assert.match(result.content, /Created 2 file/);
    assert.deepStrictEqual(result.undoActions, [
      {
        type: "deleteFile",
        path: "index.html",
      },
      {
        type: "deleteFile",
        path: "styles.css",
      },
    ]);
    assert.match(approvalDetails, /create index\.html/);
  });

  test("does not create denied workspace files", async () => {
    let called = false;
    const host: WorkspacePatchHost = {
      readFile: async () => {
        throw new Error("read should not be called");
      },
      applyFiles: async () => {
        throw new Error("apply should not be called");
      },
      createFiles: async () => {
        called = true;
      },
    };
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.createFile",
    );

    assert.ok(tool);
    const result = await tool.execute(
      {
        files: [{ path: "index.html", content: "<main></main>" }],
      },
      {
        runId: "create",
        requestApproval: async () => "denied",
      },
    );

    assert.strictEqual(called, false);
    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.denied, true);
  });

  test("explains the required files array for empty create file input", async () => {
    const tool = createWorkspaceWriteTools({
      readFile: async () => {
        throw new Error("read should not be called");
      },
      applyFiles: async () => {
        throw new Error("apply should not be called");
      },
      createFiles: async () => {
        throw new Error("create should not be called");
      },
    }).find((candidate) => candidate.name === "workspace.createFile");

    assert.ok(tool);
    await assert.rejects(
      () => tool.execute({}, { runId: "create-empty" }),
      /workspace\.createFile requires a non-empty files array/,
    );
  });

  test("deletes approved workspace files through the host", async () => {
    const deleted: string[] = [];
    const expectedSha256 = hashText("delete me");
    const host: WorkspacePatchHost = {
      readFile: async () => ({
        resource: "memory:old.html",
        displayPath: "old.html",
        text: "delete me",
      }),
      applyFiles: async () => {
        throw new Error("apply should not be called");
      },
      deleteFiles: async (files) => {
        deleted.push(...files.map((file) => file.displayPath));
        assert.strictEqual(files[0].expectedSha256, expectedSha256);
      },
    };
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.deleteFile",
    );

    assert.ok(tool);
    const result = await tool.execute(
      {
        changeSetId: "cs_delete",
        files: [{ path: "old.html", expectedSha256 }],
      },
      {
        runId: "delete",
        requestApproval: async () => "approved",
      },
    );

    assert.strictEqual(result.isError, undefined);
    assert.deepStrictEqual(result.metadata?.operations, [
      {
        kind: "delete",
        path: "old.html",
        changeSetId: "cs_delete",
      },
    ]);
    assert.deepStrictEqual(deleted, ["old.html"]);
    assert.deepStrictEqual(result.undoActions, [
      {
        type: "writeFile",
        path: "old.html",
        content: "delete me",
      },
    ]);
    assert.match(result.content, /Deleted 1 file/);
  });

  test("renames approved workspace files through the host", async () => {
    const renamed: Array<{ from: string; to: string }> = [];
    const expectedSha256 = hashText("rename me");
    const host: WorkspacePatchHost = {
      readFile: async () => {
        throw new Error("read should not be called");
      },
      applyFiles: async () => {
        throw new Error("apply should not be called");
      },
      renameFiles: async (files) => {
        renamed.push(...files.map(({ from, to }) => ({ from, to })));
        assert.strictEqual(files[0].expectedSha256, expectedSha256);
      },
    };
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.renameFile",
    );

    assert.ok(tool);
    const result = await tool.execute(
      {
        changeSetId: "cs_rename",
        files: [
          {
            from: "old.html",
            to: "public/index.html",
            expectedSha256,
          },
        ],
      },
      {
        runId: "rename",
        requestApproval: async () => "approved",
      },
    );

    assert.strictEqual(result.isError, undefined);
    assert.deepStrictEqual(result.metadata?.operations, [
      {
        kind: "rename",
        from: "old.html",
        to: "public/index.html",
        changeSetId: "cs_rename",
      },
    ]);
    assert.deepStrictEqual(renamed, [
      { from: "old.html", to: "public/index.html" },
    ]);
    assert.deepStrictEqual(result.undoActions, [
      {
        type: "renameFile",
        from: "public/index.html",
        to: "old.html",
      },
    ]);
    assert.match(result.content, /Renamed 1 file/);
  });

  test("does not rename denied workspace files", async () => {
    let called = false;
    const host: WorkspacePatchHost = {
      readFile: async () => {
        throw new Error("read should not be called");
      },
      applyFiles: async () => {
        throw new Error("apply should not be called");
      },
      renameFiles: async () => {
        called = true;
      },
    };
    const tool = createWorkspaceWriteTools(host).find(
      (candidate) => candidate.name === "workspace.renameFile",
    );

    assert.ok(tool);
    const result = await tool.execute(
      {
        files: [{ from: "old.html", to: "new.html" }],
      },
      {
        runId: "rename",
        requestApproval: async () => "denied",
      },
    );

    assert.strictEqual(called, false);
    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.denied, true);
  });

  test("runs approved terminal commands through the host", async () => {
    let executed: TerminalRunRequest | undefined;
    const [tool] = createTerminalTools(
      {
        run: async (request) => {
          executed = request;
          return {
            exitCode: 0,
            stdout: "ok\n",
            stderr: "",
            timedOut: false,
          };
        },
      },
      REQUIRE_COMMAND_APPROVAL,
    );
    let approvalDetails = "";

    const result = await tool.execute(
      {
        command: "npm",
        args: ["run", "check-types"],
        cwd: "packages/app",
        timeoutMs: 30_000,
      },
      {
        runId: "terminal",
        requestApproval: async (request) => {
          approvalDetails = request.details ?? "";
          return "approved";
        },
      },
    );

    assert.strictEqual(result.isError, false);
    assert.strictEqual(executed?.command, "npm");
    assert.deepStrictEqual(executed?.args, ["run", "check-types"]);
    assert.strictEqual(executed?.cwd, "packages/app");
    assert.match(result.content, /STDOUT:\nok/);
    assert.match(approvalDetails, /npm run check-types/);
  });

  test("marks package install terminal commands for explicit approval", async () => {
    let executed: TerminalRunRequest | undefined;
    let approvalTitle = "";
    let approvalDescription = "";
    const [tool] = createTerminalTools(
      {
        run: async (request) => {
          executed = request;
          return {
            exitCode: 0,
            stdout: "installed\n",
            stderr: "",
            timedOut: false,
          };
        },
      },
      REQUIRE_COMMAND_APPROVAL,
    );

    const result = await tool.execute(
      {
        command: "npm",
        args: ["install", "left-pad"],
      },
      {
        runId: "terminal",
        requestApproval: async (request) => {
          approvalTitle = request.title;
          approvalDescription = request.description;
          return "approved";
        },
      },
    );

    assert.strictEqual(result.isError, false);
    assert.strictEqual(executed?.command, "npm");
    assert.deepStrictEqual(executed?.args, ["install", "left-pad"]);
    assert.strictEqual(result.metadata?.packageInstall, true);
    assert.match(approvalTitle, /Instalar pacotes/);
    assert.match(approvalDescription, /dependencies/);
  });

  test("runs allowlisted terminal commands without approval", async () => {
    let approvalRequested = false;
    let executed: TerminalRunRequest | undefined;
    const [tool] = createTerminalTools({
      run: async (request) => {
        executed = request;
        return {
          exitCode: 0,
          stdout: "ok\n",
          stderr: "",
          timedOut: false,
        };
      },
    });

    const result = await tool.execute(
      {
        command: "npm",
        args: ["run", "check-types"],
      },
      {
        runId: "terminal",
        requestApproval: async () => {
          approvalRequested = true;
          return "denied";
        },
      },
    );

    assert.strictEqual(result.isError, false);
    assert.strictEqual(approvalRequested, false);
    assert.strictEqual(executed?.command, "npm");
    assert.strictEqual(result.metadata?.autoApproved, true);
  });

  test("blocks unlisted terminal commands when approval fallback is disabled", async () => {
    let called = false;
    const [tool] = createTerminalTools(
      {
        run: async () => {
          called = true;
          throw new Error("should not run");
        },
      },
      BLOCK_UNLISTED_COMMANDS,
    );

    const result = await tool.execute(
      {
        command: "node",
        args: ["scripts/migrate.js"],
      },
      {
        runId: "terminal",
        requestApproval: async () => "approved",
      },
    );

    assert.strictEqual(called, false);
    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.blockedByPolicy, true);
  });

  test("does not run denied terminal commands", async () => {
    let called = false;
    const [tool] = createTerminalTools(
      {
        run: async () => {
          called = true;
          throw new Error("should not run");
        },
      },
      REQUIRE_COMMAND_APPROVAL,
    );

    const result = await tool.execute(
      {
        command: "npm",
        args: ["test"],
      },
      {
        runId: "terminal",
        requestApproval: async () => "denied",
      },
    );

    assert.strictEqual(called, false);
    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.denied, true);
  });

  test("splits full terminal command strings into executable and args", async () => {
    let executed: TerminalRunRequest | undefined;
    const [tool] = createTerminalTools(
      {
        run: async (request) => {
          executed = request;
          return {
            exitCode: 0,
            stdout: "created\n",
            stderr: "",
            timedOut: false,
          };
        },
      },
      REQUIRE_COMMAND_APPROVAL,
    );

    const result = await tool.execute(
      {
        command: "npm create vite@latest . -- --template react-ts",
      },
      {
        runId: "terminal",
        requestApproval: async () => "approved",
      },
    );

    assert.strictEqual(result.isError, false);
    assert.strictEqual(executed?.command, "npm");
    assert.deepStrictEqual(executed?.args, [
      "create",
      "vite@latest",
      ".",
      "--",
      "--template",
      "react-ts",
    ]);
    assert.strictEqual(result.metadata?.packageInstall, true);
  });

  test("marks failed terminal commands as error observations", async () => {
    const [tool] = createTerminalTools({
      run: async () => ({
        exitCode: 1,
        stdout: "",
        stderr: "boom\n",
        timedOut: false,
      }),
    });

    const result = await tool.execute(
      {
        command: "npm",
        args: ["test"],
      },
      {
        runId: "terminal",
        requestApproval: async () => "approved",
      },
    );

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.exitCode, 1);
    assert.match(result.content, /STDERR:\nboom/);
  });

  test("rejects shell syntax in terminal command names", async () => {
    const [tool] = createTerminalTools({
      run: async () => {
        throw new Error("should not run");
      },
    });

    await assert.rejects(
      () => tool.execute(
        {
          command: "npm && rm",
        },
        {
          runId: "terminal",
          requestApproval: async () => "approved",
        },
      ),
      /not shell syntax/,
    );
  });

  test("reads git status through the host", async () => {
    const calls: string[][] = [];
    const host: GitHost = {
      run: async (args) => {
        calls.push(args);
        return {
          exitCode: 0,
          stdout: "## main\n M src/app.ts\n?? index.html\n",
          stderr: "",
        };
      },
    };
    const [tool] = createGitTools(host);

    const result = await tool.execute({}, { runId: "git" });

    assert.strictEqual(result.isError, false);
    assert.deepStrictEqual(calls, [["status", "--short", "--branch"]]);
    assert.match(result.content, /M src\/app\.ts/);
    assert.match(result.content, /\?\? index\.html/);
  });

  test("skips git diff without running git when the workspace has no repository", async () => {
    let ranGit = false;
    const diffTool = createGitTools({
      isRepository: async () => false,
      run: async () => {
        ranGit = true;
        return {
          exitCode: 0,
          stdout: "",
          stderr: "",
        };
      },
    }).find((tool) => tool.name === "git.diff");

    assert.ok(diffTool);

    const result = await diffTool.execute(
      {
        includeUntracked: true,
        paths: ["index.html"],
      },
      { runId: "git-no-repo" },
    );

    assert.strictEqual(ranGit, false);
    assert.strictEqual(result.isError, false);
    assert.strictEqual(result.metadata?.skipped, true);
    assert.strictEqual(result.metadata?.code, "ERR_GIT_REPOSITORY_MISSING");
    assert.match(result.content, /Do not run git init automatically/);
  });

  test("reads git diff and untracked file content", async () => {
    const host: GitHost = {
      run: async (args) => {
        if (args[0] === "diff") {
          return {
            exitCode: 0,
            stdout: "diff --git a/src/app.ts b/src/app.ts\n+changed\n",
            stderr: "",
          };
        }

        return {
          exitCode: 0,
          stdout: "?? index.html\n",
          stderr: "",
        };
      },
      readWorkspaceFile: async (filePath) => {
        assert.strictEqual(filePath, "index.html");
        return "<!doctype html>\n<title>LAN</title>\n";
      },
    };
    const diffTool = createGitTools(host).find(
      (tool) => tool.name === "git.diff",
    );

    assert.ok(diffTool);
    const result = await diffTool.execute({}, { runId: "git" });

    assert.strictEqual(result.isError, false);
    assert.match(result.content, /diff --git a\/src\/app\.ts b\/src\/app\.ts/);
    assert.match(result.content, /diff --git a\/index\.html b\/index\.html/);
    assert.match(result.content, /\+<title>LAN<\/title>/);
  });

  test("marks git command failures as error observations", async () => {
    const diffTool = createGitTools({
      run: async () => ({
        exitCode: 128,
        stdout: "",
        stderr: "fatal: not a git repository\n",
      }),
    }).find((tool) => tool.name === "git.diff");

    assert.ok(diffTool);
    const result = await diffTool.execute({}, { runId: "git" });

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.exitCode, 128);
    assert.match(result.content, /fatal: not a git repository/);
  });

  test("falls back to workspace snapshots when git diff is unavailable", async () => {
    const diffTool = createGitTools({
      run: async () => ({
        exitCode: 129,
        stdout: "",
        stderr: "warning: Limiting comparison with pathspecs is only supported if both paths are directories.",
      }),
      readWorkspaceFile: async (filePath) => {
        if (filePath === "index.html") {
          return "<!doctype html>\n<title>LAN</title>\n";
        }

        if (filePath === "styles.css") {
          return "body { color: white; }\n";
        }

        throw new Error(`Unexpected file: ${filePath}`);
      },
    }).find((tool) => tool.name === "git.diff");

    assert.ok(diffTool);
    const result = await diffTool.execute({
      includeUntracked: true,
      paths: ["index.html", "styles.css"],
    }, { runId: "git" });

    assert.strictEqual(result.isError, false);
    assert.strictEqual(result.metadata?.workspaceSnapshotFallback, true);
    assert.match(result.content, /Git diff was unavailable/);
    assert.match(result.content, /diff --git a\/index\.html b\/index\.html/);
    assert.match(result.content, /\+<title>LAN<\/title>/);
    assert.match(result.content, /diff --git a\/styles\.css b\/styles\.css/);
  });

  test("reads VS Code diagnostics through the host", async () => {
    const diagnostics: DiagnosticItem[] = [
      {
        path: "src/app.ts",
        line: 4,
        character: 12,
        severity: "error",
        source: "ts",
        code: "2322",
        message: "Type 'string' is not assignable to type 'number'.",
      },
      {
        path: "src/app.ts",
        line: 8,
        character: 1,
        severity: "warning",
        source: "eslint",
        message: "Unused variable.",
      },
    ];
    const [tool] = createDiagnosticsTools({
      getDiagnostics: () => diagnostics,
    });

    const result = await tool.execute(
      { severity: "error" },
      { runId: "diagnostics" },
    );

    assert.strictEqual(result.isError, undefined);
    assert.strictEqual(result.metadata?.count, 1);
    assert.match(result.content, /src\/app\.ts:4:12/);
    assert.match(result.content, /2322/);
    assert.doesNotMatch(result.content, /Unused variable/);
  });

  test("passes path filters to diagnostics host", async () => {
    let requestedPath: string | undefined;
    const [tool] = createDiagnosticsTools({
      getDiagnostics: (path) => {
        requestedPath = path;
        return [];
      },
    });

    const result = await tool.execute(
      { path: "src/app.ts" },
      { runId: "diagnostics" },
    );

    assert.strictEqual(requestedPath, "src/app.ts");
    assert.strictEqual(result.metadata?.count, 0);
    assert.match(result.content, /No VS Code diagnostics found for src\/app\.ts/);
  });

  test("runs approved package validation scripts through the host", async () => {
    let executed: TestRunRequest | undefined;
    const [tool] = createTestTools(
      {
        getScripts: async () => ({
          "check-types": "tsc --noEmit",
          lint: "eslint src",
        }),
        runScript: async (request) => {
          executed = request;
          return {
            exitCode: 0,
            stdout: "types ok\n",
            stderr: "",
            timedOut: false,
          };
        },
      },
      REQUIRE_COMMAND_APPROVAL,
    );
    let approvalDetails = "";

    const result = await tool.execute(
      {
        script: "check-types",
        timeoutMs: 30_000,
      },
      {
        runId: "tests",
        requestApproval: async (request) => {
          approvalDetails = request.details ?? "";
          return "approved";
        },
      },
    );

    assert.strictEqual(result.isError, false);
    assert.strictEqual(executed?.script, "check-types");
    assert.match(result.content, /STDOUT:\ntypes ok/);
    assert.match(approvalDetails, /npm run check-types/);
  });

  test("rejects unsafe package validation script names", async () => {
    const [tool] = createTestTools({
      getScripts: async () => ({
        "test && bad": "node bad.js",
      }),
      runScript: async () => {
        throw new Error("should not run");
      },
    });

    await assert.rejects(
      () => tool.execute(
        {
          script: "test && bad",
        },
        {
          runId: "tests",
          requestApproval: async () => "approved",
        },
      ),
      /script must be a package\.json script name/,
    );
  });

  test("runs allowlisted package validation scripts without approval", async () => {
    let approvalRequested = false;
    let executed: TestRunRequest | undefined;
    const [tool] = createTestTools({
      getScripts: async () => ({
        "check-types": "tsc --noEmit",
      }),
      runScript: async (request) => {
        executed = request;
        return {
          exitCode: 0,
          stdout: "types ok\n",
          stderr: "",
          timedOut: false,
        };
      },
    });

    const result = await tool.execute(
      {
        script: "check-types",
      },
      {
        runId: "tests",
        requestApproval: async () => {
          approvalRequested = true;
          return "denied";
        },
      },
    );

    assert.strictEqual(result.isError, false);
    assert.strictEqual(approvalRequested, false);
    assert.strictEqual(executed?.script, "check-types");
    assert.strictEqual(result.metadata?.autoApproved, true);
  });

  test("blocks unlisted package validation scripts when approval fallback is disabled", async () => {
    let called = false;
    const [tool] = createTestTools(
      {
        getScripts: async () => ({
          migrate: "node scripts/migrate.js",
        }),
        runScript: async () => {
          called = true;
          throw new Error("should not run");
        },
      },
      BLOCK_UNLISTED_COMMANDS,
    );

    const result = await tool.execute(
      {
        script: "migrate",
      },
      {
        runId: "tests",
        requestApproval: async () => "approved",
      },
    );

    assert.strictEqual(called, false);
    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.blockedByPolicy, true);
  });

  test("picks test as the default validation script", async () => {
    let executed: TestRunRequest | undefined;
    const [tool] = createTestTools({
      getScripts: async () => ({
        test: "vscode-test",
        lint: "eslint src",
      }),
      runScript: async (request) => {
        executed = request;
        return {
          exitCode: 0,
          stdout: "passed\n",
          stderr: "",
          timedOut: false,
        };
      },
    });

    const result = await tool.execute(
      {},
      {
        runId: "tests",
        requestApproval: async () => "approved",
      },
    );

    assert.strictEqual(result.isError, false);
    assert.strictEqual(executed?.script, "test");
    assert.match(result.content, /Command: npm test/);
  });

  test("does not run denied validation scripts", async () => {
    let called = false;
    const [tool] = createTestTools(
      {
        getScripts: async () => ({ test: "vscode-test" }),
        runScript: async () => {
          called = true;
          throw new Error("should not run");
        },
      },
      REQUIRE_COMMAND_APPROVAL,
    );

    const result = await tool.execute(
      { script: "test" },
      {
        runId: "tests",
        requestApproval: async () => "denied",
      },
    );

    assert.strictEqual(called, false);
    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.metadata?.denied, true);
  });

  test("rejects missing package validation scripts", async () => {
    const [tool] = createTestTools({
      getScripts: async () => ({ lint: "eslint src" }),
      runScript: async () => {
        throw new Error("should not run");
      },
    });

    await assert.rejects(
      () => tool.execute(
        { script: "test" },
        {
          runId: "tests",
          requestApproval: async () => "approved",
        },
      ),
      /does not define script "test"/,
    );
  });
});
