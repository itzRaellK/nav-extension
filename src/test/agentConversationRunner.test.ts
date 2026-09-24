import * as assert from "assert";
import {
  AIChatRequest,
  AIChatResponse,
  AIProvider,
  createAIProviderError,
} from "../providers/aiProvider";
import {
  AgentConversationRunFailedError,
  AgentConversationRunner,
  buildAgentContext,
  selectAgentToolsForGoal,
} from "../core/agent/agentConversationRunner";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import { maybeRunSubtaskOrchestration } from "../core/agent/agentSubtaskOrchestrator";
import { AgentTool } from "../core/agent/agentTypes";
import { ConversationPerformanceTrace } from "../core/performance/conversationPerformance";

suite("Agent conversation runner", () => {
  test("builds agent context with autonomy policy", () => {
    const context = buildAgentContext(
      "Repo facts",
      [{ role: "user", content: "Change the app" }],
      "planOnly",
      {
        summary: "Plan first",
        steps: ["Read files", "Propose edit"],
        risks: [],
        verification: ["Check diff"],
      },
    );

    assert.match(context, /Repo facts/);
    assert.match(context, /Structured agent plan/);
    assert.match(context, /Current agent autonomy: Plan Only/);
  });

  test("keeps user-facing agent text in Brazilian Portuguese for Portuguese goals", () => {
    const context = buildAgentContext(
      undefined,
      [{ role: "user", content: "Olá, vamos criar uma landing page." }],
      "ask",
    );

    assert.match(context, /Brazilian Portuguese/);
  });

  test("keeps the tool surface stable for greenfield creation goals", () => {
    const selected = selectAgentToolsForGoal(
      new AgentToolRegistry([navBrainTool, planChangesTool, createFileTool]),
      "Crie uma landing page com HTML, CSS e JS.",
    );
    const toolNames = selected.list().map((tool) => tool.name);

    assert.ok(toolNames.includes("navbrain.search"));
    assert.ok(toolNames.includes("workspace.planChanges"));
    assert.ok(toolNames.includes("workspace.createFile"));
  });

  test("keeps NavBrain search for repository maintenance goals", () => {
    const selected = selectAgentToolsForGoal(
      new AgentToolRegistry([navBrainTool, planChangesTool, createFileTool]),
      "Encontre onde o roteador atual monta a tela de processos.",
    );
    const toolNames = selected.list().map((tool) => tool.name);

    assert.ok(toolNames.includes("navbrain.search"));
  });

  test("runs agent workflow outside the chat view provider", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          summary: "Try the write and report denial if it is blocked.",
          steps: ["Request the write tool", "Report the result"],
          risks: ["The user may deny the write"],
          verification: ["No verification when no files change"],
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create the requested file.",
            operations: [
              {
                kind: "create",
                path: "created.txt",
                reason: "User asked for a file.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.createFile",
          input: {
            path: "created.txt",
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Created the file.",
        }),
      },
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);
    const activities: string[] = [];
    const result = await new AgentConversationRunner().run({
      runId: "runner-test",
      goal: "Create a file",
      provider,
      tools: new AgentToolRegistry([planChangesTool, createFileTool]),
      recentMessages: [{ role: "user", content: "Create a file" }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-test"),
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: (activity) => {
        activities.push(activity.kind);
      },
      startActivity: async (kind) => {
        activities.push(kind);
      },
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.responseContent, "Created the file.");
    assert.strictEqual(result.verification?.status, "passed");
    assert.strictEqual(result.review?.status, "clean");
    assert.strictEqual(result.result.workingSet.files[0].path, "created.txt");
    assert.strictEqual(result.result.workingSet.files[0].operation, "created");
    assert.ok(activities.includes("inference"));
    assert.ok(activities.includes("validation"));
    assert.ok(activities.includes("review"));
  });

  test("continues conversation agent runs after the per-round step budget", async () => {
    const provider = new QueueProvider([
      ...Array.from({ length: 21 }, (_, index) => ({
        content: JSON.stringify({
          type: "tool",
          name: "workspace.probe",
          input: { index },
        }),
      })),
      createFinalDecision("Finished after the longer tool sequence."),
    ]);
    const executions: number[] = [];

    const result = await new AgentConversationRunner().run({
      runId: "runner-continuation-budget",
      goal: "Run a longer non-mutating agent sequence.",
      provider,
      tools: new AgentToolRegistry([createProbeTool(executions)]),
      recentMessages: [{
        role: "user",
        content: "Run a longer non-mutating agent sequence.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-continuation-budget"),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.responseContent, "Finished after the longer tool sequence.");
    assert.strictEqual(result.result.steps.length, 22);
    assert.strictEqual(result.result.metrics?.maxSteps, 40);
    assert.deepStrictEqual(executions, Array.from({ length: 21 }, (_, index) => index));
  });

  test("projects real continuation evidence only when explicitly enabled", async () => {
    const provider = new QueueProvider([
      ...Array.from({ length: 20 }, (_, index) => ({
        content: JSON.stringify({
          type: "tool",
          name: "workspace.readFile",
          input: { path: `src/fixture-${index}.ts` },
        }),
      })),
      createFinalDecision("Finished from projected continuation evidence."),
    ]);
    const reads: string[] = [];
    const readTool: AgentTool = {
      name: "workspace.readFile",
      description: "Read a fixture file.",
      inputSchema: {
        type: "object",
      },
      risk: "read",
      async execute(input) {
        const path = typeof (input as { path?: unknown }).path === "string"
          ? (input as { path: string }).path
          : "src/fixture.ts";
        reads.push(path);
        const index = reads.length - 1;

        return {
          content: `RAW_CONTINUATION_LITERAL_SHOULD_BE_OMITTED ${index} `.repeat(80),
          metadata: {
            path,
            sha256: `sha-${index}`,
          },
        };
      },
    };
    const projectionDecisions: Array<{
      status: string;
      reason: string;
      projectedPaths: string[];
    }> = [];

    const result = await new AgentConversationRunner().run({
      runId: "runner-continuation-projection",
      goal: "Continue from versioned read evidence.",
      provider,
      tools: new AgentToolRegistry([readTool]),
      recentMessages: [{
        role: "user",
        content: "Continue from versioned read evidence.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-continuation-projection",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      enableContinuationContextProjection: true,
      onContinuationProjectionDecision: async (decision) => {
        projectionDecisions.push({
          status: decision.status,
          reason: decision.reason,
          projectedPaths: decision.projectedPaths,
        });
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    const continuationRequest = provider.requests[20];
    assert.ok(continuationRequest, "Expected a continuation provider request.");
    const serialized = JSON.stringify(continuationRequest.messages);

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(
      result.responseContent,
      "Finished from projected continuation evidence.",
    );
    assert.match(serialized, /checkpointProjection/);
    assert.match(serialized, /runner-continuation-projection-continuation-checkpoint/);
    assert.match(serialized, /src\/fixture-19\.ts/);
    assert.match(serialized, /sha-19/);
    assert.match(serialized, /covered by continuation checkpoint/);
    assert.doesNotMatch(serialized, /RAW_CONTINUATION_LITERAL_SHOULD_BE_OMITTED/);
    assert.match(serialized, /workspace\.readFile/);
    assert.deepStrictEqual(projectionDecisions, [{
      status: "admitted",
      reason: "admitted",
      projectedPaths: [
        "src/fixture-12.ts",
        "src/fixture-13.ts",
        "src/fixture-14.ts",
        "src/fixture-15.ts",
        "src/fixture-16.ts",
        "src/fixture-17.ts",
        "src/fixture-18.ts",
        "src/fixture-19.ts",
      ],
    }]);
    assert.deepStrictEqual(
      reads,
      Array.from({ length: 20 }, (_, index) => `src/fixture-${index}.ts`),
    );
  });

  test("uses lifecycle-driven continuation projection behind its own explicit flag", async () => {
    const provider = new QueueProvider([
      ...Array.from({ length: 20 }, (_, index) => ({
        content: JSON.stringify({
          type: "tool",
          name: "workspace.readFile",
          input: { path: `src/lifecycle-${index}.ts` },
        }),
      })),
      createFinalDecision("Finished from lifecycle projection."),
    ]);
    const readTool: AgentTool = {
      name: "workspace.readFile",
      description: "Read a lifecycle fixture file.",
      inputSchema: {
        type: "object",
      },
      risk: "read",
      async execute(input) {
        const path = typeof (input as { path?: unknown }).path === "string"
          ? (input as { path: string }).path
          : "src/lifecycle.ts";
        return {
          content: `RAW_LIFECYCLE_LITERAL_SHOULD_BE_OMITTED ${path} `.repeat(70),
          metadata: {
            path,
            sha256: `sha-${path}`,
          },
        };
      },
    };
    const projectionDecisions: Array<{
      status: string;
      reason: string;
      projectedPaths: string[];
      retention?: {
        decisionId: string;
        activeLeaseCountBeforeClose: number;
        activeLeaseCountAfterClose: number;
        releasedLeaseCountOnClose: number;
        recoverableReferenceCount: number;
        activeLeaseIdsBeforeClose: string[];
        releasedLeaseIdsOnClose: string[];
      };
    }> = [];

    const result = await new AgentConversationRunner().run({
      runId: "runner-continuation-lifecycle",
      goal: "Continue from lifecycle read evidence.",
      provider,
      tools: new AgentToolRegistry([readTool]),
      recentMessages: [{
        role: "user",
        content: "Continue from lifecycle read evidence.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-continuation-lifecycle",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      enableContinuationDecisionLifecycleProjection: true,
      onContinuationProjectionDecision: async (decision) => {
        projectionDecisions.push({
          status: decision.status,
          reason: decision.reason,
          projectedPaths: decision.projectedPaths,
          retention: decision.contextProjection?.retention,
        });
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    const continuationRequest = provider.requests[20];
    assert.ok(continuationRequest, "Expected a continuation provider request.");
    const serialized = JSON.stringify(continuationRequest.messages);

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(
      result.responseContent,
      "Finished from lifecycle projection.",
    );
    assert.match(serialized, /checkpointProjection/);
    assert.match(serialized, /runner-continuation-lifecycle-continuation-decision-checkpoint/);
    assert.match(serialized, /src\/lifecycle-19\.ts/);
    assert.match(serialized, /sha-src\/lifecycle-19\.ts/);
    assert.match(serialized, /covered by continuation checkpoint/);
    assert.doesNotMatch(serialized, /RAW_LIFECYCLE_LITERAL_SHOULD_BE_OMITTED/);
    assert.deepStrictEqual(projectionDecisions, [{
      status: "admitted",
      reason: "admitted",
      projectedPaths: [
        "src/lifecycle-12.ts",
        "src/lifecycle-13.ts",
        "src/lifecycle-14.ts",
        "src/lifecycle-15.ts",
        "src/lifecycle-16.ts",
        "src/lifecycle-17.ts",
        "src/lifecycle-18.ts",
        "src/lifecycle-19.ts",
      ],
      retention: {
        decisionId: "runner-continuation-lifecycle-continuation-decision",
        activeLeaseCountBeforeClose: 9,
        activeLeaseCountAfterClose: 0,
        releasedLeaseCountOnClose: 9,
        recoverableReferenceCount: 8,
        activeLeaseIdsBeforeClose: [
          "lease:runner-continuation-lifecycle-continuation-decision:support:continuation-support",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-12",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-13",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-14",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-15",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-16",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-17",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-18",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-19",
        ],
        releasedLeaseIdsOnClose: [
          "lease:runner-continuation-lifecycle-continuation-decision:support:continuation-support",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-12",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-13",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-14",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-15",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-16",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-17",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-18",
          "lease:runner-continuation-lifecycle-continuation-decision:observation:continuation-observation-19",
        ],
      },
    }]);
  });

  test("keeps lifecycle-driven continuation projection default-off", async () => {
    const provider = new QueueProvider([
      ...Array.from({ length: 20 }, (_, index) => ({
        content: JSON.stringify({
          type: "tool",
          name: "workspace.readFile",
          input: { path: `src/lifecycle-default-${index}.ts` },
        }),
      })),
      createFinalDecision("Finished from raw lifecycle replay."),
    ]);
    const readTool: AgentTool = {
      name: "workspace.readFile",
      description: "Read a lifecycle default-off fixture file.",
      inputSchema: {
        type: "object",
      },
      risk: "read",
      async execute(input) {
        const path = typeof (input as { path?: unknown }).path === "string"
          ? (input as { path: string }).path
          : "src/lifecycle-default.ts";
        return {
          content: `RAW_LIFECYCLE_DEFAULT_OFF_LITERAL ${path} `.repeat(50),
          metadata: {
            path,
            sha256: `sha-${path}`,
          },
        };
      },
    };
    const projectionDecisions: Array<{
      status: string;
      reason: string;
    }> = [];

    const result = await new AgentConversationRunner().run({
      runId: "runner-continuation-lifecycle-default-off",
      goal: "Continue from lifecycle read evidence without enabling projection.",
      provider,
      tools: new AgentToolRegistry([readTool]),
      recentMessages: [{
        role: "user",
        content: "Continue from lifecycle read evidence without projection.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-continuation-lifecycle-default-off",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onContinuationProjectionDecision: async (decision) => {
        projectionDecisions.push({
          status: decision.status,
          reason: decision.reason,
        });
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    const continuationRequest = provider.requests[20];
    assert.ok(continuationRequest, "Expected a continuation provider request.");
    const serialized = JSON.stringify(continuationRequest.messages);

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(
      result.responseContent,
      "Finished from raw lifecycle replay.",
    );
    assert.deepStrictEqual(projectionDecisions, [{
      status: "disabled",
      reason: "flag_disabled",
    }]);
    assert.doesNotMatch(serialized, /checkpointProjection/);
    assert.match(serialized, /RAW_LIFECYCLE_DEFAULT_OFF_LITERAL/);
  });

  test("falls back to raw continuation replay when projection has no source versions", async () => {
    const provider = new QueueProvider([
      ...Array.from({ length: 20 }, (_, index) => ({
        content: JSON.stringify({
          type: "tool",
          name: "workspace.readFile",
          input: { path: `src/unversioned-${index}.ts` },
        }),
      })),
      createFinalDecision("Finished from raw continuation replay."),
    ]);
    const readTool: AgentTool = {
      name: "workspace.readFile",
      description: "Read an unversioned fixture file.",
      inputSchema: {
        type: "object",
      },
      risk: "read",
      async execute(input) {
        const path = typeof (input as { path?: unknown }).path === "string"
          ? (input as { path: string }).path
          : "src/unversioned.ts";

        return {
          content: `RAW_UNVERSIONED_CONTINUATION_LITERAL ${path} `.repeat(40),
          metadata: {
            path,
          },
        };
      },
    };
    const projectionDecisions: Array<{
      status: string;
      reason: string;
    }> = [];

    const result = await new AgentConversationRunner().run({
      runId: "runner-continuation-projection-fallback",
      goal: "Continue from unversioned read evidence.",
      provider,
      tools: new AgentToolRegistry([readTool]),
      recentMessages: [{
        role: "user",
        content: "Continue from unversioned read evidence.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-continuation-projection-fallback",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      enableContinuationContextProjection: true,
      onContinuationProjectionDecision: async (decision) => {
        projectionDecisions.push({
          status: decision.status,
          reason: decision.reason,
        });
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    const continuationRequest = provider.requests[20];
    assert.ok(continuationRequest, "Expected a continuation provider request.");
    const serialized = JSON.stringify(continuationRequest.messages);

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(
      result.responseContent,
      "Finished from raw continuation replay.",
    );
    assert.deepStrictEqual(projectionDecisions, [{
      status: "denied",
      reason: "empty_projection",
    }]);
    assert.doesNotMatch(serialized, /checkpointProjection/);
    assert.match(serialized, /RAW_UNVERSIONED_CONTINUATION_LITERAL/);
    assert.match(serialized, /workspace\.readFile/);
  });

  test("carries the accepted change set and completion checkpoint into continuations", async () => {
    const changeSet = {
      id: "cs-continuation",
      summary: "Update the requested file.",
      operations: [{
        kind: "edit",
        path: "index.html",
        reason: "Apply the requested text update.",
      }],
      verification: [],
    };
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: changeSet,
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.applyPatch",
          input: { changes: [{ path: "index.html" }] },
        }),
      },
      ...Array.from({ length: 38 }, (_, index) => ({
        content: JSON.stringify({
          type: "tool",
          name: "workspace.probe",
          input: { index },
        }),
      })),
      createFinalDecision("The requested change is complete."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);
    const executions: number[] = [];

    const result = await new AgentConversationRunner().run({
      runId: "runner-continuation-checkpoint",
      goal: "Update the requested text in index.html.",
      provider,
      tools: new AgentToolRegistry([
        planChangesTool,
        applyPatchTool,
        createProbeTool(executions),
      ]),
      recentMessages: [{
        role: "user",
        content: "Update the requested text in index.html.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-continuation-checkpoint",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    const continuationMessage = provider.requests[40]?.messages.find(
      (message) => message.role === "user",
    )?.content ?? "";
    const continuationRequest = JSON.parse(
      continuationMessage.slice(continuationMessage.indexOf("{")),
    ) as {
      context?: string;
    };
    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.result.changeSet?.id, "cs-continuation");
    assert.strictEqual(
      result.result.workingSet.changeSet?.id,
      "cs-continuation",
    );
    assert.match(continuationRequest.context ?? "", /Accepted change set:/);
    assert.match(
      continuationRequest.context ?? "",
      /Pending workspace operations:\n- None\./,
    );
    assert.match(
      continuationMessage,
      /If no concrete work remains, return the final answer now/,
    );
    assert.deepStrictEqual(executions, Array.from({ length: 38 }, (_, index) => index));
  });

  test("continues conversation agent runs after recoverable repeated-tool stops", async () => {
    const repeatedProbe = {
      content: JSON.stringify({
        type: "tool",
        name: "workspace.probe",
        input: { index: 1 },
      }),
    };
    const provider = new QueueProvider([
      repeatedProbe,
      repeatedProbe,
      repeatedProbe,
      repeatedProbe,
      repeatedProbe,
      createFinalDecision("Recovered in continuation."),
    ]);
    const executions: number[] = [];

    const result = await new AgentConversationRunner().run({
      runId: "runner-repeated-tool-continuation",
      goal: "Recover after a repeated tool loop.",
      provider,
      tools: new AgentToolRegistry([createProbeTool(executions)]),
      recentMessages: [{
        role: "user",
        content: "Recover after a repeated tool loop.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-repeated-tool-continuation",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.responseContent, "Recovered in continuation.");
    assert.strictEqual(result.result.failure, undefined);
    assert.strictEqual(result.result.metrics?.repeatedToolLoopStops, 1);
    assert.strictEqual(result.result.metrics?.repeatedToolRecoveries, 3);
    assert.deepStrictEqual(executions, [1, 1]);
  });

  test("uses dedicated planner and reviewer providers around executor", async () => {
    const plannerProvider = new QueueProvider([
      {
        content: JSON.stringify({
          summary: "Plan the change before editing.",
          steps: ["Declare a change set", "Create the requested file"],
          risks: [],
          verification: ["Confirm the file is tracked in the working set"],
        }),
      },
    ]);
    const executorProvider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create the requested file.",
            operations: [
              {
                kind: "create",
                path: "created.txt",
                reason: "User asked for a file.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.createFile",
          input: {
            path: "created.txt",
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Created the file.",
        }),
      },
    ]);
    const reviewerProvider = new QueueProvider([
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-role-providers",
      goal: "Create a file",
      provider: executorProvider,
      plannerProvider,
      reviewerProvider,
      roleLabels: {
        executor: "Fast Agent",
        planner: "Smart Planner",
        reviewer: "Smart Reviewer",
      },
      tools: new AgentToolRegistry([planChangesTool, createFileTool]),
      recentMessages: [{ role: "user", content: "Create a file" }],
      autonomy: "ask",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-role-providers"),
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.responseContent, "Created the file.");
    assert.strictEqual(plannerProvider.requests.length, 1);
    assert.strictEqual(executorProvider.requests.length, 3);
    assert.strictEqual(reviewerProvider.requests.length, 1);
  });

  test("does not decompose single-file landing pages from slash-separated wording", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          summary: "Create a single-file tournament landing page.",
          steps: [
            "Declare the single HTML artifact.",
            "Create the complete HTML, CSS, and JavaScript in index.html.",
            "Report the created file.",
          ],
          risks: [],
          verification: ["Confirm only index.html is in the working set."],
          artifactScope: {
            mode: "single",
            paths: ["index.html"],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create the single-file landing page.",
            operations: [
              {
                kind: "create",
                path: "index.html",
                reason:
                  "Create the complete CS2/esports page with hover/focus states in one HTML file.",
              },
            ],
          },
        }),
      },
      createCreateFileDecision("index.html"),
      createFinalDecision("Created index.html."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-single-file-slash-wording",
      goal:
        "Crie uma landing page de CS2/esports em um unico arquivo HTML com hero, tres secoes, footer e estados hover/focus.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, createFileTool]),
      recentMessages: [{
        role: "user",
        content:
          "Crie uma landing page de CS2/esports em um unico arquivo HTML com estados hover/focus.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-single-file-slash-wording",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.subtasks, undefined);
    assert.strictEqual(result.responseContent, "Created index.html.");
    assert.strictEqual(provider.requests.length, 5);
    assert.deepStrictEqual(
      result.result.workingSet.files.map((file) => file.path),
      ["index.html"],
    );
  });

  test("decomposes broad multi-file work into scoped child runs", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Update three landing page files.",
            operations: [
              {
                kind: "edit",
                path: "index.html",
                reason: "Update page structure.",
              },
              {
                kind: "edit",
                path: "styles.css",
                reason: "Update page presentation.",
              },
              {
                kind: "edit",
                path: "script.js",
                reason: "Update page interaction.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Root change set planned.",
        }),
      },
      createPlanChangeDecision("index.html"),
      createPatchDecision("index.html"),
      createFinalDecision("Edited index.html."),
      createPlanChangeDecision("styles.css"),
      createPatchDecision("styles.css"),
      createFinalDecision("Edited styles.css."),
      createPlanChangeDecision("script.js"),
      createPatchDecision("script.js"),
      createFinalDecision("Edited script.js."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-subtasks",
      goal: "Update multiple files: index.html, styles.css, and script.js.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, applyPatchTool]),
      recentMessages: [{
        role: "user",
        content: "Update multiple files: index.html, styles.css, and script.js.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-subtasks"),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });
    const toolNames = result.result.steps
      .map((step) => step.decision)
      .filter((decision) => decision.type === "tool")
      .map((decision) => decision.name);

    assert.strictEqual(result.status, "completed");
    assert.match(result.responseContent, /Completed 3 bounded subtask/);
    assert.deepStrictEqual(toolNames, [
      "workspace.planChanges",
      "workspace.applyPatch",
      "workspace.planChanges",
      "workspace.applyPatch",
      "workspace.planChanges",
      "workspace.applyPatch",
    ]);
    assert.deepStrictEqual(
      result.result.workingSet.files
        .filter((file) => file.operation === "modified")
        .map((file) => file.path),
      ["index.html", "styles.css", "script.js"],
    );
    assert.deepStrictEqual(
      result.result.workingSet.changeSet?.operations.map((operation) => ({
        kind: operation.kind,
        path: operation.path,
      })),
      [
        { kind: "edit", path: "index.html" },
        { kind: "edit", path: "styles.css" },
        { kind: "edit", path: "script.js" },
      ],
    );
  });

  test("fills omitted explicit file paths before building subtasks", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Update the landing page.",
            operations: [
              {
                kind: "edit",
                path: "index.html",
                reason: "Update page structure.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Root change set planned.",
        }),
      },
      createPlanChangeDecision("index.html"),
      createPatchDecision("index.html"),
      createFinalDecision("Edited index.html."),
      createPlanChangeDecision("styles.css"),
      createPatchDecision("styles.css"),
      createFinalDecision("Edited styles.css."),
      createPlanChangeDecision("script.js"),
      createPatchDecision("script.js"),
      createFinalDecision("Edited script.js."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-subtasks-completed-coverage",
      goal: "Update multiple files: index.html, styles.css, and script.js.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, applyPatchTool]),
      recentMessages: [{
        role: "user",
        content: "Update multiple files: index.html, styles.css, and script.js.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-subtasks-completed-coverage",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      subtaskBudget: {
        contextWindow: 4_096,
        maxOutputTokens: 1_024,
        maxSteps: 11,
        maxArtifactsPerTask: 3,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.match(result.responseContent, /Completed 3 bounded subtask/);
    assert.deepStrictEqual(result.subtasks?.graph.budget.contextBudget, {
      contextWindow: 4_096,
      maxOutputTokens: 1_024,
    });
    assert.strictEqual(result.subtasks?.graph.budget.maxChildSteps, 11);
    assert.strictEqual(result.subtasks?.graph.budget.maxArtifactsPerTask, 3);
    assert.ok(result.subtasks?.graph.tasks.every((task) =>
      task.maxSteps === 11 &&
      task.contextBudget.contextWindow === 4_096 &&
      task.contextBudget.maxOutputTokens === 1_024
    ));
    assert.deepStrictEqual(
      result.result.workingSet.changeSet?.operations.map((operation) =>
        operation.path
      ),
      ["index.html", "styles.css", "script.js"],
    );
  });

  test("runs verify operations as bounded subtasks", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Update two files and verify the result.",
            operations: [
              {
                kind: "edit",
                path: "index.html",
                reason: "Update page structure.",
              },
              {
                kind: "edit",
                path: "styles.css",
                reason: "Update page presentation.",
              },
              {
                kind: "verify",
                reason: "Inspect the final diff after the child edits.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Root change set planned.",
        }),
      },
      createPlanChangeDecision("index.html"),
      createPatchDecision("index.html"),
      createFinalDecision("Edited index.html."),
      createPlanChangeDecision("styles.css"),
      createPatchDecision("styles.css"),
      createFinalDecision("Edited styles.css."),
      {
        content: JSON.stringify({
          type: "tool",
          name: "git.diff",
          input: {},
        }),
      },
      createFinalDecision("Verified the final diff."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-subtasks-verify",
      goal: "Update multiple files: index.html and styles.css, then verify.",
      provider,
      tools: new AgentToolRegistry([
        planChangesTool,
        applyPatchTool,
        ...createVerificationTools([true]),
      ]),
      recentMessages: [{
        role: "user",
        content: "Update multiple files: index.html and styles.css, then verify.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-subtasks-verify"),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });
    const toolNames = result.result.steps
      .map((step) => step.decision)
      .filter((decision) => decision.type === "tool")
      .map((decision) => decision.name);

    assert.strictEqual(result.status, "completed");
    assert.match(result.responseContent, /Completed 3 bounded subtask/);
    assert.deepStrictEqual(toolNames, [
      "workspace.planChanges",
      "workspace.applyPatch",
      "workspace.planChanges",
      "workspace.applyPatch",
      "git.diff",
    ]);
  });

  test("decomposes broad multi-file creation into scoped child runs", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create a static landing page.",
            operations: [
              {
                kind: "create",
                path: "index.html",
                reason: "Create the page structure.",
              },
              {
                kind: "create",
                path: "styles.css",
                reason: "Create the page presentation.",
              },
              {
                kind: "create",
                path: "script.js",
                reason: "Create the page interaction.",
              },
              {
                kind: "create",
                path: "extra.md",
                reason: "A model-proposed extra artifact outside the explicit scope.",
              },
              {
                kind: "create",
                path: "index.html",
                reason: "Duplicate page structure operation.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Root creation change set planned.",
        }),
      },
      createPlanChangeDecision("index.html", "create"),
      createCreateFileDecision("index.html"),
      createFinalDecision("Created index.html."),
      createPlanChangeDecision("styles.css", "create"),
      createCreateFileDecision("styles.css"),
      createFinalDecision("Created styles.css."),
      createPlanChangeDecision("script.js", "create"),
      createCreateFileDecision("script.js"),
      createFinalDecision("Created script.js."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-subtasks-create",
      goal: "Create exactly these files: index.html, styles.css, and script.js.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, createFileTool]),
      recentMessages: [{
        role: "user",
        content: "Create exactly these files: index.html, styles.css, and script.js.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-subtasks-create"),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });
    const toolNames = result.result.steps
      .map((step) => step.decision)
      .filter((decision) => decision.type === "tool")
      .map((decision) => decision.name);

    assert.strictEqual(result.status, "completed");
    assert.match(result.responseContent, /Completed 3 bounded subtask/);
    assert.deepStrictEqual(toolNames, [
      "workspace.planChanges",
      "workspace.createFile",
      "workspace.planChanges",
      "workspace.createFile",
      "workspace.planChanges",
      "workspace.createFile",
    ]);
    assert.deepStrictEqual(
      result.result.workingSet.files
        .filter((file) => file.operation === "created")
        .map((file) => file.path),
      ["index.html", "styles.css", "script.js"],
    );
  });

  test("passes current markup from an earlier creation child to the stylesheet child through a read", async () => {
    const html = '<article class="produto-card"><button class="adicionar">Adicionar</button></article>';
    const css = ".produto-card { display: grid; } .adicionar { color: orange; }";
    const files = new Map<string, string>();
    const toolResponse = (name: string, input: unknown): AIChatResponse => ({
      content: JSON.stringify({ type: "tool", name, input }),
    });
    const provider = new QueueProvider([
      toolResponse("workspace.planChanges", {
        summary: "Create markup and matching styles.",
        operations: [
          { kind: "create", path: "index.html", reason: "Create product markup." },
          { kind: "create", path: "styles.css", reason: "Style the existing markup." },
        ],
      }),
      createFinalDecision("Root plan ready."),
      createPlanChangeDecision("index.html", "create"),
      toolResponse("workspace.createFile", { files: [{ path: "index.html", content: html }] }),
      createFinalDecision("Created index.html."),
      toolResponse("workspace.readFile", { path: "index.html" }),
      createPlanChangeDecision("styles.css", "create"),
      toolResponse("workspace.createFile", { files: [{ path: "styles.css", content: css }] }),
      createFinalDecision("Created matching styles."),
      { content: JSON.stringify({ summary: "No issues.", findings: [] }) },
    ]);
    const result = await new AgentConversationRunner().run({
      runId: "runner-create-companions", goal: "Create exactly index.html and styles.css with matching product cards.",
      provider,
      tools: new AgentToolRegistry([
        planChangesTool,
        { ...createFileTool, execute: async (input) => {
          for (const file of (input as { files: Array<{ path: string; content: string }> }).files) {
            files.set(file.path, file.content);
          }
          return createFileTool.execute(input, { runId: "test" });
        } },
        {
          name: "workspace.readFile", description: "Read an existing file.", risk: "read", inputSchema: { type: "object" },
          execute: async (input) => {
            const path = (input as { path: string }).path;
            const content = files.get(path);
            assert.ok(content, "Companion must have been created before it is read");
            return { content, metadata: { path } };
          },
        },
      ]),
      recentMessages: [], autonomy: "autoEdit", signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-create-companions"),
      promptBudget: { contextWindow: 8192, maxOutputTokens: 2048 },
      verifierPolicy: { includeGitDiff: false, includeDiagnostics: false, includePreview: false, includeTests: false },
      onActivity: async () => undefined, startActivity: async () => undefined, finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });
    assert.strictEqual(result.status, "completed");
    const read = result.result.steps.find(step => step.decision.type === "tool" && step.decision.name === "workspace.readFile");
    assert.strictEqual(read?.observation?.content, html);
    assert.ok(provider.requests.some(request => request.messages.some(message => message.content.includes(html))),
      "The stylesheet model must receive the actual markup read, not only the receipt");
    assert.strictEqual(files.get("index.html"), html);
    assert.strictEqual(files.get("styles.css"), css);
    assert.deepStrictEqual(result.result.workingSet.files.filter(file => file.operation === "created").map(file => file.path), ["index.html", "styles.css"]);
  });

  test("runs browser preview only during final verification for subtasks", async () => {
    let previewCount = 0;
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create a Vite React app shell.",
            operations: [
              {
                kind: "create",
                path: "index.html",
                reason: "Create the Vite HTML entry.",
              },
              {
                kind: "create",
                path: "src/main.tsx",
                reason: "Create the React entry.",
              },
            ],
          },
        }),
      },
      createFinalDecision("Root Vite shell change set planned."),
      createPlanChangeDecision("index.html", "create"),
      createCreateFileDecision("index.html"),
      createFinalDecision("Created index.html."),
      createPlanChangeDecision("src/main.tsx", "create"),
      createCreateFileDecision("src/main.tsx"),
      createFinalDecision("Created src/main.tsx."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);
    const browserPreviewTool: AgentTool = {
      name: "browser.preview",
      description: "Preview HTML.",
      inputSchema: {
        type: "object",
      },
      risk: "read",
      async execute() {
        previewCount += 1;
        return {
          content: "Preview checked index.html.",
          metadata: {
            assetCount: 0,
            missingAssets: [],
          },
        };
      },
    };

    const result = await new AgentConversationRunner().run({
      runId: "runner-subtasks-preview-final-only",
      goal: "Create multiple files for a Vite React app: index.html and src/main.tsx.",
      provider,
      tools: new AgentToolRegistry([
        planChangesTool,
        createFileTool,
        browserPreviewTool,
        ...createVerificationTools([true]).filter((tool) =>
          tool.name !== "tests.run"
        ),
      ]),
      recentMessages: [{
        role: "user",
        content:
          "Create multiple files for a Vite React app: index.html and src/main.tsx.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-subtasks-preview-final-only",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: true,
        includePreview: true,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(previewCount, 1);
    assert.deepStrictEqual(
      result.verification?.steps
        .filter((step) => step.tool === "browser.preview")
        .map((step) => step.status),
      ["passed"],
    );
  });

  test("continues child subtasks after recoverable runtime limits", async () => {
    const repeatedAPlan = createPlanChangeDecision("a.txt", "create");
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create two files.",
            operations: [
              {
                kind: "create",
                path: "a.txt",
                reason: "Create the first file.",
              },
              {
                kind: "create",
                path: "b.txt",
                reason: "Create the second file.",
              },
            ],
          },
        }),
      },
      createFinalDecision("Root creation change set planned."),
      repeatedAPlan,
      repeatedAPlan,
      repeatedAPlan,
      repeatedAPlan,
      repeatedAPlan,
      createPlanChangeDecision("a.txt", "create"),
      createCreateFileDecision("a.txt"),
      createFinalDecision("Created a.txt."),
      createPlanChangeDecision("b.txt", "create"),
      createCreateFileDecision("b.txt"),
      createFinalDecision("Created b.txt."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-child-continuation",
      goal: "Create multiple files: a.txt and b.txt.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, createFileTool]),
      recentMessages: [{
        role: "user",
        content: "Create multiple files: a.txt and b.txt.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-child-continuation"),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.match(result.responseContent, /Completed 2 bounded subtask/);
    assert.strictEqual(result.result.failure, undefined);
    assert.deepStrictEqual(
      result.result.workingSet.files
        .filter((file) => file.operation === "created")
        .map((file) => file.path),
      ["a.txt", "b.txt"],
    );
    assert.strictEqual(result.result.metrics?.repeatedToolLoopStops, 1);
  });

  test("uses deterministic subtask change set when broad root planning omits planChanges", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "final",
          content: "I will create the files.",
        }),
      },
      createPlanChangeDecision("index.html", "create"),
      createCreateFileDecision("index.html"),
      createFinalDecision("Created index.html."),
      createPlanChangeDecision("styles.css", "create"),
      createCreateFileDecision("styles.css"),
      createFinalDecision("Created styles.css."),
      createPlanChangeDecision("script.js", "create"),
      createCreateFileDecision("script.js"),
      createFinalDecision("Created script.js."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-subtasks-deterministic-create",
      goal: "Create exactly these files: index.html, styles.css, and script.js.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, createFileTool]),
      recentMessages: [{
        role: "user",
        content: "Create exactly these files: index.html, styles.css, and script.js.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-subtasks-deterministic-create",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.match(result.responseContent, /Completed 3 bounded subtask/);
    assert.deepStrictEqual(
      result.result.workingSet.changeSet?.operations.map((operation) => ({
        kind: operation.kind,
        path: operation.path,
      })),
      [
        { kind: "create", path: "index.html" },
        { kind: "create", path: "styles.css" },
        { kind: "create", path: "script.js" },
      ],
    );
  });

  for (const [label, goal] of [
    ["Portuguese prohibition", "Altere somente index.html e src/app.js. Nao edite testes, estilos ou configuracao; nao crie arquivos nem instale dependencias."],
    ["accented Portuguese prohibition", "Não crie arquivos. Altere index.html e src/app.js."],
    ["English prohibition", "Edit index.html and src/app.js. Do not create files or delete existing files."],
    ["English contraction", "Edit index.html and src/app.js; don't create or delete files."],
    ["negated deletion", "Altere index.html e src/app.js. Nunca remover ou apagar arquivos."],
  ]) {
    test(`keeps edit subtasks when fallback sees ${label}`, async () => {
      const paths = ["index.html", "src/app.js"];
      const provider = new QueueProvider([
        createFinalDecision("Root planning ended without an executable plan."),
        ...paths.flatMap((path) => [
          createPlanChangeDecision(path),
          createPatchDecision(path),
          createFinalDecision(`Edited ${path}.`),
        ]),
      ]);
      const unexpectedMutations: string[] = [];
      const result = await maybeRunSubtaskOrchestration({
        runId: "negated-fallback",
        goal,
        provider,
        tools: new AgentToolRegistry([
          planChangesTool,
          applyPatchTool,
          ...["workspace.createFile", "workspace.deleteFile"].map((name): AgentTool => ({
            name,
            description: "Unexpected mutation",
            inputSchema: { type: "object" },
            risk: "write",
            async execute() {
              unexpectedMutations.push(name);
              return { content: "Unexpected mutation", isError: true };
            },
          })),
        ]),
        recentMessages: [],
        autonomy: "autoEdit",
        signal: new AbortController().signal,
        verifierPolicy: {
          includeGitDiff: false,
          includeDiagnostics: false,
          includePreview: false,
          includeTests: false,
        },
        onActivity: async () => undefined,
        requestApproval: async () => "approved",
      });

      assert.ok(result, "An affirmative edit request still supports fallback");
      assert.ok(result.state, "An executed subtask graph must return its state");
      assert.deepStrictEqual(
        result.state.graph.changeSet.operations.map(({ kind, path }) => ({ kind, path })),
        paths.map((path) => ({ kind: "edit", path })),
      );
      assert.strictEqual(result.state.status, "completed");
      assert.deepStrictEqual(unexpectedMutations, []);
      assert.deepStrictEqual(
        result.result.steps.flatMap((step) =>
          step.decision.type === "tool" ? [step.decision.name] : []),
        ["workspace.planChanges", "workspace.applyPatch", "workspace.planChanges", "workspace.applyPatch"],
      );
    });
  }

  for (const [language, goal] of [
    ["Portuguese", "Corrija o contador. Altere somente index.html e/ou src/app.js, conforme necessario. Nao crie arquivos."],
    ["English", "Fix the counter. Edit only index.html and/or src/app.js as needed. Do not create files."],
  ]) {
    for (const rootHasPlan of [false, true]) {
      test(`does not require every alternative file in ${language} when root ${rootHasPlan ? "plans one edit" : "omits the plan"}`, async () => {
        const provider = new QueueProvider([
          ...(rootHasPlan ? [createPlanChangeDecision("index.html")] : []),
          createFinalDecision("Only index.html needs the text correction."),
        ]);
        const result = await maybeRunSubtaskOrchestration({
          runId: "alternative-targets",
          goal,
          provider,
          tools: new AgentToolRegistry([planChangesTool, applyPatchTool, createFileTool]),
          recentMessages: [],
          autonomy: "autoEdit",
          signal: new AbortController().signal,
          onActivity: async () => undefined,
          requestApproval: async () => "approved",
        });

        assert.strictEqual(result, undefined, "An optional file must not become a required child mutation");
        assert.strictEqual(provider.requests.length, rootHasPlan ? 2 : 1);
      });
    }
  }

  test("keeps explicit multi-file plans within alternative file scope", async () => {
    const provider = new QueueProvider([
      { content: JSON.stringify({ type: "tool", name: "workspace.planChanges", input: {
        summary: "Both files require coordinated edits.",
        operations: [
          { kind: "edit", path: "index.html", reason: "Update the markup contract." },
          { kind: "edit", path: "src/app.js", reason: "Adapt the corresponding selector." },
        ],
      } }) },
      createFinalDecision("Both edits are necessary."),
      ...["index.html", "src/app.js"].flatMap((path) => [
        createPlanChangeDecision(path), createPatchDecision(path), createFinalDecision(`Edited ${path}.`),
      ]),
    ]);
    const result = await maybeRunSubtaskOrchestration({
      runId: "alternative-targets-both-needed",
      goal: "Edit index.html and/or src/app.js as needed to update the markup contract.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, applyPatchTool]),
      recentMessages: [],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      verifierPolicy: { includeGitDiff: false, includeDiagnostics: false, includePreview: false, includeTests: false },
      onActivity: async () => undefined,
      requestApproval: async () => "approved",
    });
    assert.ok(result?.state, "An executed subtask graph must return its state");
    assert.strictEqual(result?.state.status, "completed");
    assert.deepStrictEqual(result.state.graph.changeSet.operations.map(({ kind, path }) => ({ kind, path })), [
      { kind: "edit", path: "index.html" }, { kind: "edit", path: "src/app.js" },
    ]);
  });

  for (const outcome of ["fixed", "pending", "missing"] as const) {
    test(`reassesses declared subtask issues after bounded correction: ${outcome}`, async () => {
      const issue = "Remove the duplicate textContent assignment.";
      const provider = new QueueProvider([
        { content: JSON.stringify({ type: "tool", name: "workspace.planChanges", input: {
          summary: "Edit the counter and stylesheet.",
          operations: [
            { kind: "edit", path: "src/app.js", reason: "Fix counter logic." },
            { kind: "edit", path: "styles.css", reason: "Style the counter." },
          ],
        } }) },
        createFinalDecision("Root plan ready."),
        createPlanChangeDecision("src/app.js"), createPatchDecision("src/app.js"),
        createFinalDecision("The edit duplicated textContent and did not achieve the goal.", [issue]),
        ...(outcome === "fixed" ? [
          createPlanChangeDecision("src/app.js"), createPatchDecision("src/app.js"), createFinalDecision("Duplicate removed."),
          createPlanChangeDecision("styles.css"), createPatchDecision("styles.css"), createFinalDecision("Styles updated."),
        ] : [outcome === "pending"
          ? createFinalDecision("Could not remove the duplicate within this attempt.", [issue])
          : { content: JSON.stringify({ type: "final", content: "Correction ended without a report." }) }]),
      ]);
      const activities: string[] = [];
      const result = await maybeRunSubtaskOrchestration({
        runId: "declared-issues", goal: "Edit src/app.js and styles.css.", provider,
        tools: new AgentToolRegistry([planChangesTool, applyPatchTool]),
        recentMessages: [], autonomy: "autoEdit", signal: new AbortController().signal,
        verifierPolicy: { includeGitDiff: false, includeDiagnostics: false, includePreview: false, includeTests: false },
        onActivity: async activity => { activities.push(activity.label); }, requestApproval: async () => "approved",
      });
      assert.ok(result);
      assert.ok(result.state, "An executed subtask graph must return its state");
      assert.strictEqual(activities.filter(label => label.startsWith("Corrigindo")).length, 1);
      const correctionRequest = provider.requests.find(request => request.messages.some(message => message.content.includes("Correction attempt 1 of 1.")));
      assert.ok(correctionRequest);
      assert.ok(correctionRequest.messages.some(message => message.content.includes(issue) && message.content.includes("unresolvedIssues")));
      const receipt = result.state.receipts[0];
      if (outcome === "fixed") {
        assert.strictEqual(result.state.status, "completed");
        assert.strictEqual(result.state.receipts.length, 2);
        assert.deepStrictEqual(receipt.unresolvedIssues, []);
        assert.ok(receipt.exportedContracts.length > 0);
      } else {
        assert.strictEqual(result.result.status, "failed");
        assert.strictEqual(receipt.status, "failed");
        assert.ok(receipt.unresolvedIssues.some(value => value.includes(issue)));
        assert.deepStrictEqual(receipt.exportedContracts, []);
        assert.strictEqual(result.state.receipts.length, 1, "Future child must not execute after unresolved failure");
      }
    });
  }

  test("keeps the correction objective and mutation scope in subtask continuations", async () => {
    const issue = "Remove the duplicate textContent assignment.";
    const provider = new QueueProvider([
      { content: JSON.stringify({ type: "tool", name: "workspace.planChanges", input: {
        summary: "Edit the counter and stylesheet.",
        operations: [
          { kind: "edit", path: "src/app.js", reason: "Fix counter logic." },
          { kind: "edit", path: "styles.css", reason: "Style the counter." },
        ],
      } }) },
      createFinalDecision("Root plan ready."),
      createPlanChangeDecision("src/app.js"), createPatchDecision("src/app.js"),
      createFinalDecision("The edit duplicated textContent.", [issue]),
      createPlanChangeDecision("src/app.js"), createPatchDecision("src/app.js"),
      createPlanChangeDecision("index.html"),
      createPlanChangeDecision("src/app.js"),
      createFinalDecision("Duplicate removed after the bounded correction continuation."),
      createPlanChangeDecision("styles.css"), createPatchDecision("styles.css"),
      createFinalDecision("Styles updated."),
    ]);

    const result = await maybeRunSubtaskOrchestration({
      runId: "declared-issues-continuation",
      goal: "Edit src/app.js and styles.css.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, applyPatchTool]),
      recentMessages: [],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.ok(result);
    assert.ok(result.state, "An executed subtask graph must return its state");
    assert.strictEqual(result.state.status, "completed");
    const continuationRequest = provider.requests.find(request =>
      request.messages.some(message =>
        message.content.includes("Automatic subtask correction continuation state:")
      )
    );
    assert.ok(continuationRequest, "The scope violation must enter the bounded correction continuation");
    const continuationPrompt = continuationRequest.messages.map(message => message.content).join("\n");
    assert.match(continuationPrompt, /Correction attempt 1 of 1\./);
    assert.ok(continuationPrompt.includes(issue));
    assert.ok(continuationPrompt.includes("Allowed mutation path(s):\\n- src/app.js\\n\\n"));
  });

  test("does not invent mutation subtasks from prohibitions alone", async () => {
    const provider = new QueueProvider([createFinalDecision("No changes requested.")]);
    const result = await maybeRunSubtaskOrchestration({
      runId: "prohibition-only-fallback",
      goal: "Nao crie nem edite index.html e src/app.js.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, createFileTool, applyPatchTool]),
      recentMessages: [],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      onActivity: async () => undefined,
      requestApproval: async () => "approved",
    });
    assert.strictEqual(result, undefined);
    assert.strictEqual(provider.requests.length, 1);
  });

  test("uses deterministic subtask change set when root planning is not executable", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Inspect before deciding.",
            operations: [
              {
                kind: "inspect",
                path: "index.html",
                reason: "Look at the page first.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Only inspection was planned.",
        }),
      },
      createPlanChangeDecision("index.html", "edit"),
      createPatchDecision("index.html"),
      createFinalDecision("Updated index.html."),
      createPlanChangeDecision("styles.css", "edit"),
      createPatchDecision("styles.css"),
      createFinalDecision("Updated styles.css."),
      createPlanChangeDecision("script.js", "edit"),
      createPatchDecision("script.js"),
      createFinalDecision("Updated script.js."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-subtasks-deterministic-after-vague-root",
      goal: "Update exactly these files: index.html, styles.css, and script.js.",
      provider,
      tools: new AgentToolRegistry([planChangesTool, applyPatchTool]),
      recentMessages: [{
        role: "user",
        content: "Update exactly these files: index.html, styles.css, and script.js.",
      }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-subtasks-deterministic-after-vague-root",
      ),
      promptBudget: {
        contextWindow: 8_192,
        maxOutputTokens: 2_048,
      },
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.match(result.responseContent, /Completed 3 bounded subtask/);
    assert.deepStrictEqual(
      result.result.workingSet.changeSet?.operations.map((operation) => ({
        kind: operation.kind,
        path: operation.path,
      })),
      [
        { kind: "edit", path: "index.html" },
        { kind: "edit", path: "styles.css" },
        { kind: "edit", path: "script.js" },
      ],
    );
  });

  test("corrects once after verifier failure and keeps the final verification", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create the first draft file.",
            operations: [
              {
                kind: "create",
                path: "broken.txt",
                reason: "Initial implementation.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.createFile",
          input: {
            path: "broken.txt",
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Created the first draft.",
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create the corrected file.",
            operations: [
              {
                kind: "create",
                path: "fixed.txt",
                reason: "Fix verifier failure.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.createFile",
          input: {
            path: "fixed.txt",
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Fixed the validation failure.",
        }),
      },
      {
        content: JSON.stringify({
          summary: "No concrete issues found after correction.",
          findings: [],
        }),
      },
    ]);
    const activities: string[] = [];
    const result = await new AgentConversationRunner().run({
      runId: "runner-correction",
      goal: "Create a file and fix verifier failures.",
      provider,
      tools: new AgentToolRegistry([
        planChangesTool,
        createFileTool,
        ...createVerificationTools([false, true]),
      ]),
      recentMessages: [{ role: "user", content: "Create a file" }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-correction"),
      verifierPolicy: {
        includeGitDiff: true,
        includeDiagnostics: true,
        includePreview: false,
        includeTests: true,
        packagePath: "fixture/package.json",
        testScript: "test",
      },
      onActivity: (activity) => {
        activities.push(activity.kind);
      },
      startActivity: async (kind) => {
        activities.push(kind);
      },
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.verification?.status, "passed");
    assert.strictEqual(result.review?.status, "clean");
    assert.match(result.responseContent, /Fixed the validation failure/);
    assert.ok(
      result.result.workingSet.files.some((file) => file.path === "fixed.txt"),
    );
    assert.ok(activities.includes("validation"));
    assert.ok(activities.includes("review"));
  });

  test("corrects Vite index.html created inside src", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create a Vite app with a misplaced index.",
            operations: [
              {
                kind: "create",
                path: "package.json",
                reason: "Create package metadata.",
              },
              {
                kind: "create",
                path: "vite.config.ts",
                reason: "Create Vite config.",
              },
              {
                kind: "create",
                path: "src/main.tsx",
                reason: "Create React entry.",
              },
              {
                kind: "create",
                path: "src/index.html",
                reason: "Create HTML entry in the wrong location.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.createFile",
          input: {
            files: [
              { path: "package.json", content: "{}" },
              { path: "vite.config.ts", content: "export default {};" },
              { path: "src/main.tsx", content: "import './App';" },
              { path: "src/index.html", content: "<div id=\"root\"></div>" },
            ],
          },
        }),
      },
      createFinalDecision("Created the first Vite draft."),
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Move Vite index to the root.",
            operations: [
              {
                kind: "rename",
                from: "src/index.html",
                to: "index.html",
                reason: "Vite expects index.html at the project root.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.renameFile",
          input: {
            files: [
              {
                from: "src/index.html",
                to: "index.html",
              },
            ],
          },
        }),
      },
      createFinalDecision("Moved index.html to the Vite root."),
      {
        content: JSON.stringify({
          summary: "No concrete issues found after correction.",
          findings: [],
        }),
      },
    ]);

    const result = await new AgentConversationRunner().run({
      runId: "runner-vite-structure-correction",
      goal: "Create a Vite React app.",
      provider,
      tools: new AgentToolRegistry([
        planChangesTool,
        createMultiFileTool,
        renameFileTool,
      ]),
      recentMessages: [{ role: "user", content: "Create a Vite React app." }],
      autonomy: "autoEdit",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace(
        "runner-vite-structure-correction",
      ),
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: false,
        includePreview: false,
        includeTests: false,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => "approved",
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.verification?.status, "passed");
    assert.match(result.responseContent, /Moved index\.html to the Vite root/);
    assert.ok(
      result.result.workingSet.files.some((file) =>
        file.operation === "renamed" &&
        file.from === "src/index.html" &&
        file.to === "index.html"
      ),
    );
  });

  test("finishes gracefully when a write approval is denied", async () => {
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          summary: "Try the write and report denial if it is blocked.",
          steps: ["Request the write tool", "Report the result"],
          risks: ["The user may deny the write"],
          verification: ["No verification when no files change"],
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "approval.write",
          input: {},
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "I could not edit because the approval was denied.",
        }),
      },
    ]);
    let approvalCount = 0;
    const result = await new AgentConversationRunner().run({
      runId: "runner-denied",
      goal: "Try a write that will be denied.",
      provider,
      tools: new AgentToolRegistry([approvalWriteTool]),
      recentMessages: [{ role: "user", content: "Edit a file" }],
      autonomy: "ask",
      signal: new AbortController().signal,
      performanceTrace: new ConversationPerformanceTrace("runner-denied"),
      verifierPolicy: {
        includeGitDiff: true,
        includeDiagnostics: true,
        includePreview: false,
        includeTests: true,
      },
      onActivity: async () => undefined,
      startActivity: async () => undefined,
      finishActivity: async () => undefined,
      requestApproval: async () => {
        approvalCount += 1;
        return "denied";
      },
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(approvalCount, 1);
    assert.match(result.responseContent, /approval was denied/);
    assert.strictEqual(result.verification, undefined);
    assert.strictEqual(result.review, undefined);
    assert.strictEqual(result.result.workingSet.files.length, 0);
  });

  test("honors cancellation after verification tool output", async () => {
    const abortController = new AbortController();
    const provider = new QueueProvider([
      {
        content: JSON.stringify({
          summary: "Create the requested file.",
          steps: ["Declare the file", "Create the file"],
          risks: [],
          verification: ["Read git diff"],
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Create the requested file.",
            operations: [
              {
                kind: "create",
                path: "created.txt",
                reason: "User asked for a file.",
              },
            ],
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "tool",
          name: "workspace.createFile",
          input: {
            path: "created.txt",
          },
        }),
      },
      {
        content: JSON.stringify({
          type: "final",
          content: "Created the file.",
        }),
      },
    ]);

    await assert.rejects(
      () => new AgentConversationRunner().run({
        runId: "runner-cancel-after-verification",
        goal: "Create a file",
        provider,
        tools: new AgentToolRegistry([
          planChangesTool,
          createFileTool,
          createCancelingDiffTool(abortController),
        ]),
        recentMessages: [{ role: "user", content: "Create a file" }],
        autonomy: "autoEdit",
        signal: abortController.signal,
        performanceTrace: new ConversationPerformanceTrace(
          "runner-cancel-after-verification",
        ),
        verifierPolicy: {
          includeGitDiff: true,
          includeDiagnostics: false,
          includePreview: false,
          includeTests: false,
        },
        onActivity: async () => undefined,
        startActivity: async () => undefined,
        finishActivity: async () => undefined,
        requestApproval: async () => "approved",
      }),
      /Request canceled\./,
    );
  });

  test("preserves failed agent result when provider rate limits", async () => {
    const provider = new QueueProvider([
      createAIProviderError({
        category: "rate_limit",
        message: "Cloud model hit a provider rate limit. Retry after 1ms.",
        provider: "nvidia",
        model: "model-id",
        statusCode: 429,
        retryAfterMs: 1,
      }),
      createAIProviderError({
        category: "rate_limit",
        message: "Cloud model hit a provider rate limit. Retry after 1ms.",
        provider: "nvidia",
        model: "model-id",
        statusCode: 429,
        retryAfterMs: 1,
      }),
    ]);

    await assert.rejects(
      () => new AgentConversationRunner().run({
        runId: "runner-rate-limit",
        goal: "Create a file",
        provider,
        tools: new AgentToolRegistry(),
        recentMessages: [{ role: "user", content: "Create a file" }],
        autonomy: "autoEdit",
        signal: new AbortController().signal,
        performanceTrace: new ConversationPerformanceTrace("runner-rate-limit"),
        verifierPolicy: {
          includeGitDiff: false,
          includeDiagnostics: false,
          includePreview: false,
          includeTests: false,
        },
        onActivity: async () => undefined,
        startActivity: async () => undefined,
        finishActivity: async () => undefined,
        requestApproval: async () => "approved",
      }),
      (error: unknown) => {
        assert.ok(error instanceof AgentConversationRunFailedError);
        assert.strictEqual(error.result.status, "failed");
        assert.strictEqual(error.result.failure?.source, "provider");
        assert.strictEqual(
          error.result.failure?.providerCategory,
          "rate_limit",
        );
        assert.strictEqual(error.result.metrics?.providerErrorStatusCode, 429);
        return true;
      },
    );
  });
});

class QueueProvider implements AIProvider {
  private index = 0;
  readonly requests: AIChatRequest[] = [];

  constructor(private readonly responses: Array<AIChatResponse | Error>) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    this.requests.push(request);
    const response = this.responses[this.index];
    this.index += 1;

    if (!response) {
      throw new Error("No queued provider response.");
    }

    if (response instanceof Error) {
      throw response;
    }

    return response;
  }
}

const createFileTool: AgentTool = {
  name: "workspace.createFile",
  description: "Create a file.",
  inputSchema: {
    type: "object",
  },
  risk: "write",
  async execute(input) {
    const files = Array.isArray((input as { files?: unknown }).files)
      ? (input as { files: Array<{ path?: unknown }> }).files
      : [];
    const path = typeof (input as { path?: unknown }).path === "string"
      ? (input as { path: string }).path
      : typeof files[0]?.path === "string"
        ? files[0].path
        : "created.txt";

    return {
      content: `Created ${path}.`,
      metadata: {
        files: [path],
      },
    };
  },
};

const createMultiFileTool: AgentTool = {
  name: "workspace.createFile",
  description: "Create one or more files.",
  inputSchema: {
    type: "object",
  },
  risk: "write",
  async execute(input) {
    const files = Array.isArray((input as { files?: unknown }).files)
      ? (input as { files: Array<{ path?: unknown }> }).files
      : [];
    const paths = files
      .map((file) => typeof file.path === "string" ? file.path : undefined)
      .filter((path): path is string => Boolean(path));

    return {
      content: `Created ${paths.length} file(s).`,
      metadata: {
        files: paths,
      },
    };
  },
};

const applyPatchTool: AgentTool = {
  name: "workspace.applyPatch",
  description: "Patch a file.",
  inputSchema: {
    type: "object",
  },
  risk: "write",
  async execute(input) {
    const path =
      Array.isArray((input as { changes?: unknown }).changes) &&
      typeof ((input as { changes: Array<{ path?: unknown }> }).changes[0]?.path) ===
        "string"
        ? (input as { changes: Array<{ path: string }> }).changes[0].path
        : "patched.txt";

    return {
      content: `Patched ${path}.`,
      metadata: {
        files: [path],
      },
    };
  },
};

const renameFileTool: AgentTool = {
  name: "workspace.renameFile",
  description: "Rename a file.",
  inputSchema: {
    type: "object",
  },
  risk: "write",
  async execute(input) {
    const files = Array.isArray((input as { files?: unknown }).files)
      ? (input as { files: Array<{ from?: unknown; to?: unknown }> }).files
      : [];
    const renamed = files
      .map((file) => ({
        from: typeof file.from === "string" ? file.from : undefined,
        to: typeof file.to === "string" ? file.to : undefined,
      }))
      .filter((file): file is { from: string; to: string } =>
        Boolean(file.from && file.to)
      );

    return {
      content: `Renamed ${renamed.length} file(s).`,
      metadata: {
        files: renamed,
      },
    };
  },
};

const planChangesTool: AgentTool = {
  name: "workspace.planChanges",
  description: "Plan workspace changes.",
  inputSchema: {
    type: "object",
  },
  risk: "read",
  async execute(input) {
    return {
      content: "Change set planned.",
      metadata: {
        changeSet: input,
      },
    };
  },
};

const navBrainTool: AgentTool = {
  name: "navbrain.search",
  description: "Search NavBrain references.",
  inputSchema: {
    type: "object",
  },
  risk: "read",
  async execute() {
    return {
      content: "No NavBrain references found.",
      metadata: {
        found: false,
      },
    };
  },
};

function createProbeTool(executions: number[]): AgentTool {
  return {
    name: "workspace.probe",
    description: "Record a probe call.",
    inputSchema: {
      type: "object",
    },
    risk: "read",
    async execute(input) {
      const index = typeof (input as { index?: unknown }).index === "number"
        ? (input as { index: number }).index
        : -1;
      executions.push(index);

      return {
        content: `Probe ${index}.`,
      };
    },
  };
}

const approvalWriteTool: AgentTool = {
  name: "approval.write",
  description: "Write after approval.",
  inputSchema: {
    type: "object",
  },
  risk: "write",
  async execute(_input, context) {
    const approval = await context.requestApproval?.({
      title: "Editar arquivo?",
      description: "Editar arquivo de teste",
      risk: "write",
      details: "approval.write",
    });

    if (approval !== "approved") {
      return {
        content: "User denied the proposed workspace edit.",
        isError: true,
        metadata: {
          denied: true,
        },
      };
    }

    return {
      content: "Write executed.",
      metadata: {
        files: ["approved.txt"],
      },
    };
  },
};

function createCancelingDiffTool(
  abortController: AbortController,
): AgentTool {
  return {
    name: "git.diff",
    description: "Read diff and cancel.",
    inputSchema: {
      type: "object",
    },
    risk: "read",
    async execute() {
      abortController.abort();

      return {
        content: "DIFF:\n+created",
      };
    },
  };
}

function createVerificationTools(testPasses: boolean[]): AgentTool[] {
  let testIndex = 0;

  return [
    {
      name: "git.diff",
      description: "Read diff.",
      inputSchema: {
        type: "object",
      },
      risk: "read",
      async execute() {
        return {
          content: "DIFF:\n+changed",
        };
      },
    },
    {
      name: "diagnostics.get",
      description: "Read diagnostics.",
      inputSchema: {
        type: "object",
      },
      risk: "read",
      async execute() {
        return {
          content: "No diagnostics.",
          metadata: {
            count: 0,
          },
        };
      },
    },
    {
      name: "tests.run",
      description: "Run tests.",
      inputSchema: {
        type: "object",
      },
      risk: "execute",
      async execute(input) {
        const passed = testPasses[
          Math.min(testIndex, testPasses.length - 1)
        ];
        testIndex += 1;

        return {
          content: passed
            ? "Command: npm test\n\nExit code: 0"
            : "Command: npm test\n\nExit code: 1\n\nSTDERR:\nfailing fixture",
          isError: !passed,
          metadata: {
            script: (input as { script?: string }).script,
            packagePath: (input as { packagePath?: string }).packagePath,
            exitCode: passed ? 0 : 1,
          },
        };
      },
    },
  ];
}

function createPlanChangeDecision(
  path: string,
  kind: "edit" | "create" = "edit",
): AIChatResponse {
  return {
    content: JSON.stringify({
      type: "tool",
      name: "workspace.planChanges",
      input: {
        summary: `${kind === "create" ? "Create" : "Edit"} ${path}.`,
        operations: [
          {
            kind,
            path,
            reason: `${kind === "create" ? "Create" : "Update"} ${path}.`,
          },
        ],
      },
    }),
  };
}

function createCreateFileDecision(path: string): AIChatResponse {
  return {
    content: JSON.stringify({
      type: "tool",
      name: "workspace.createFile",
      input: {
        files: [
          {
            path,
            content: `${path} content`,
          },
        ],
      },
    }),
  };
}

function createPatchDecision(path: string): AIChatResponse {
  return {
    content: JSON.stringify({
      type: "tool",
      name: "workspace.applyPatch",
      input: {
        changes: [
          {
            path,
            expectedSha256:
              "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            edits: [
              {
                oldText: "before",
                newText: "after",
              },
            ],
          },
        ],
      },
    }),
  };
}

function createFinalDecision(content: string, unresolvedIssues: string[] = []): AIChatResponse {
  return {
    content: JSON.stringify({
      type: "final",
      content,
      unresolvedIssues,
    }),
  };
}
