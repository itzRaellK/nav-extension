import * as assert from "assert";
import {
  createAgentPromptBudget,
  estimateAgentPromptChars,
  measureAgentEffectiveRequest,
  measureAgentProviderRequestShape,
  selectAgentWorkingMemory,
} from "../core/agent/agentWorkingMemory";
import { selectAgentTurnTools } from "../core/agent/agentRuntime";
import {
  AgentChangeSet,
  AgentStep,
  AgentToolDescriptor,
} from "../core/agent/agentTypes";

suite("Agent working memory", () => {
  test("keeps recent observations and replaces older steps with receipts", () => {
    const budget = createAgentPromptBudget({
      contextWindow: 8_192,
      maxOutputTokens: 2_048,
    });
    const steps = Array.from({ length: 6 }, (_, index) =>
      createStep(index, "x".repeat(4_000))
    );

    const memory = selectAgentWorkingMemory(steps, budget);

    assert.ok(memory.recentSteps.length < steps.length);
    assert.strictEqual(memory.recentSteps.at(-1)?.index, 5);
    assert.match(memory.receipts ?? "", /Earlier tool receipts/);
    assert.match(memory.receipts ?? "", /workspace\.readFile/);
  });

  test("clips a large latest observation without losing its metadata", () => {
    const budget = createAgentPromptBudget({ contextWindow: 8_192 });
    const memory = selectAgentWorkingMemory(
      [createStep(0, "x".repeat(24_000))],
      budget,
    );
    const observation = memory.recentSteps[0]?.observation;

    assert.ok(observation);
    assert.ok(observation.content.length <= budget.maxObservationChars);
    assert.strictEqual(observation.metadata?.path, "src/file-0.ts");
    assert.strictEqual(observation.metadata?.workingMemoryTruncated, true);
  });

  test("never replays an old plan after summarizing a newer large file write", () => {
    const plan = createPlanStep({ summary: "Create CSS", operations: [{ kind: "create", path: "styles.css", reason: "Style page" }], verification: [] });
    const write: AgentStep = {
      ...createStep(1, "Created styles.css"),
      decision: { type: "tool", name: "workspace.createFile", input: { files: [{ path: "styles.css", content: "a".repeat(30_000) }] } },
      observation: { content: "Created styles.css", metadata: { created: ["styles.css"] } },
    };
    const budget = createAgentPromptBudget({ contextWindow: 64_000 });
    const afterWrite = selectAgentWorkingMemory([plan, write], budget);
    assert.deepStrictEqual(afterWrite.recentSteps, []);
    assert.match(afterWrite.receipts ?? "", /workspace\.createFile ok/);
    const afterRead = selectAgentWorkingMemory([plan, write, createStep(2, "Latest read")], budget);
    assert.deepStrictEqual(afterRead.recentSteps.map((step) => step.index), [2]);
    assert.match(afterRead.receipts ?? "", /workspace\.createFile ok/);
  });

  test("omits consumed raw evidence when an experimental checkpoint is sufficient", () => {
    const budget = createAgentPromptBudget({ contextWindow: 8_192 });
    const consumed = createStep(0, "literal auth source that should not replay");
    const latest = createStep(1, "latest unrelated observation");

    const memory = selectAgentWorkingMemory(
      [consumed, latest],
      budget,
      undefined,
      {
        enabled: true,
        checkpoint: {
          id: "decision-auth-contract",
          status: "sufficient",
          freshness: "fresh",
          summary: "AuthResult contains requiresMfa.",
          provenance: [{
            path: "src/auth.ts",
            range: "1-32",
            sourceVersion: "sha-auth",
            summary: "AuthResult contract.",
          }],
          consumedStepIndexes: [0],
        },
      },
    );

    assert.deepStrictEqual(memory.recentSteps.map((step) => step.index), [1]);
    assert.ok(memory.projection);
    assert.match(memory.projection, /AuthResult contains requiresMfa/);
    assert.match(memory.projection, /current confirmed evidence; not a new task/);
    assert.match(memory.projection, /do not reacquire or re-explain/);
    assert.match(memory.projection, /return the final answer directly and concisely/);
    assert.doesNotMatch(
      JSON.stringify(memory),
      /literal auth source that should not replay/,
    );
    assert.strictEqual(memory.telemetry.checkpointConsumedSteps, 1);
    assert.strictEqual(memory.telemetry.replayedSteps, 1);
  });

  test("rejects stale or unsupported experimental checkpoints without replacing history", () => {
    const budget = createAgentPromptBudget({ contextWindow: 8_192 });
    const stale = selectAgentWorkingMemory(
      [createStep(0, "must stay active")],
      budget,
      undefined,
      {
        enabled: true,
        checkpoint: {
          id: "stale-decision",
          status: "sufficient",
          freshness: "needs_revalidation",
          summary: "Old fact.",
          provenance: [{
            path: "src/auth.ts",
            sourceVersion: "sha-old",
          }],
          consumedStepIndexes: [0],
        },
      },
    );
    const unsupported = selectAgentWorkingMemory(
      [createStep(0, "must stay active")],
      budget,
      undefined,
      {
        enabled: true,
        checkpoint: {
          id: "unsupported-decision",
          status: "sufficient",
          freshness: "fresh",
          summary: "Unsupported fact.",
          provenance: [{
            path: "src/auth.ts",
            sourceVersion: "",
          }],
          consumedStepIndexes: [0],
        },
      },
    );

    assert.strictEqual(stale.projection, undefined);
    assert.deepStrictEqual(stale.recentSteps.map((step) => step.index), [0]);
    assert.strictEqual(stale.telemetry.checkpointConsumedSteps, 0);
    assert.strictEqual(unsupported.projection, undefined);
    assert.deepStrictEqual(
      unsupported.recentSteps.map((step) => step.index),
      [0],
    );
  });

  test("keeps evidence active when a public material gap remains", () => {
    const budget = createAgentPromptBudget({ contextWindow: 8_192 });
    const memory = selectAgentWorkingMemory(
      [createStep(0, "requiresSecondFactor literal behavior")],
      budget,
      undefined,
      {
        enabled: true,
        checkpoint: {
          id: "method-gap",
          status: "sufficient",
          freshness: "fresh",
          summary: "Partial auth checkpoint.",
          provenance: [{
            path: "src/auth.ts",
            sourceVersion: "sha-auth",
          }],
          consumedStepIndexes: [0],
          materialGaps: ["requiresSecondFactor"],
        },
      },
    );

    assert.strictEqual(memory.projection, undefined);
    assert.deepStrictEqual(memory.recentSteps.map((step) => step.index), [0]);
    assert.match(JSON.stringify(memory.recentSteps), /requiresSecondFactor/);
  });

  test("measures provider-bound request shape and replay duplication without content", () => {
    const messages = [
      { role: "system", content: "system" },
      {
        role: "assistant",
        content: "same assistant answer",
        reasoningContent: "same hidden reasoning",
      },
      {
        role: "assistant",
        content: "same assistant answer",
        reasoningContent: "same hidden reasoning",
        toolCalls: [{
          id: "call-read",
          name: "workspace.readFile",
          input: { path: "src/auth.ts" },
        }],
      },
      {
        role: "tool",
        content: "literal observation",
      },
    ];
    const tools = [{
      name: "workspace.readFile",
      description: "Read a file.",
      inputSchema: { type: "object" },
    }];
    const shape = measureAgentProviderRequestShape(messages, tools);

    assert.strictEqual(
      shape.providerPromptChars,
      estimateAgentPromptChars(messages, tools),
    );
    assert.strictEqual(shape.messageCount, 4);
    assert.strictEqual(shape.assistantToolCallMessages, 1);
    assert.strictEqual(shape.toolObservationMessages, 1);
    assert.strictEqual(shape.reasoningContentMessages, 2);
    assert.strictEqual(
      shape.reasoningContentChars,
      "same hidden reasoning".length * 2,
    );
    assert.strictEqual(
      shape.duplicatedReasoningContentChars,
      "same hidden reasoning".length,
    );
    assert.strictEqual(
      shape.duplicatedAssistantContentChars,
      "same assistant answer".length,
    );
    assert.strictEqual(shape.toolDefinitionChars, JSON.stringify(tools).length);
  });

  test("compares effective provider request size against the prompt budget", () => {
    const budget = createAgentPromptBudget({ contextWindow: 8_192 });
    const memoryTelemetry = {
      storedSteps: 3,
      replayedSteps: 1,
      receiptSteps: 1,
      checkpointConsumedSteps: 1,
      projectedChars: 120,
    };
    const messages = [
      { role: "system", content: "system" },
      { role: "user", content: "user" },
    ];
    const effective = measureAgentEffectiveRequest(
      budget,
      memoryTelemetry,
      messages,
    );

    assert.deepStrictEqual(effective.workingMemory, memoryTelemetry);
    assert.strictEqual(
      effective.promptBudgetDeltaChars,
      effective.requestShape.providerPromptChars - budget.maxPromptChars,
    );
  });

  test("exposes only discovery tools before a change set", () => {
    const selected = selectAgentTurnTools(TOOLS, [], "ask");

    assert.deepStrictEqual(
      selected.map((tool) => tool.name),
      ["navbrain.search", "workspace.readFile", "workspace.planChanges"],
    );
  });

  test("pages in only tools required by the latest change set", () => {
    const changeSet: AgentChangeSet = {
      summary: "Edit and verify",
      operations: [
        { kind: "edit", path: "src/app.ts", reason: "Apply the fix." },
        { kind: "verify", reason: "Validate the change." },
      ],
      verification: [],
    };
    const selected = selectAgentTurnTools(
      TOOLS,
      [createPlanStep(changeSet)],
      "ask",
    );
    const names = selected.map((tool) => tool.name);

    assert.ok(names.includes("workspace.applyPatch"));
    assert.ok(names.includes("tests.run"));
    assert.ok(!names.includes("workspace.createFile"));
    assert.ok(!names.includes("terminal.run"));
  });
});

const TOOLS: AgentToolDescriptor[] = [
  descriptor("navbrain.search", "read"),
  descriptor("workspace.readFile", "read"),
  descriptor("workspace.planChanges", "read"),
  descriptor("workspace.applyPatch", "write"),
  descriptor("workspace.createFile", "write"),
  descriptor("terminal.run", "execute", { command: true }),
  descriptor("tests.run", "execute", { command: true, verification: true }),
];

function descriptor(
  name: string,
  risk: AgentToolDescriptor["risk"],
  effects?: AgentToolDescriptor["effects"],
): AgentToolDescriptor {
  return {
    name,
    description: name,
    risk,
    effects,
    inputSchema: { type: "object" },
  };
}

function createStep(index: number, content: string): AgentStep {
  return {
    index,
    decision: {
      type: "tool",
      name: "workspace.readFile",
      input: { path: `src/file-${index}.ts` },
    },
    observation: {
      content,
      metadata: {
        path: `src/file-${index}.ts`,
        sha256: `sha-${index}`,
      },
    },
    startedAt: "2026-08-24T00:00:00.000Z",
    completedAt: "2026-08-24T00:00:01.000Z",
  };
}

function createPlanStep(changeSet: AgentChangeSet): AgentStep {
  return {
    index: 0,
    decision: {
      type: "tool",
      name: "workspace.planChanges",
      input: changeSet,
    },
    observation: {
      content: "Change set planned.",
      metadata: { changeSet },
    },
    startedAt: "2026-08-24T00:00:00.000Z",
    completedAt: "2026-08-24T00:00:01.000Z",
  };
}
