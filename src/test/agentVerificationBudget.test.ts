import * as assert from "assert";

import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentDecision,
  AgentRunRequest,
  AgentTool,
  AgentTurnDriver,
  AgentTurnRequest,
} from "../core/agent/agentTypes";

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

const changeSet = {
  summary: "Create the probe file.",
  operations: [{ kind: "create" as const, path: "created.txt", reason: "Asked." }],
  verification: [],
};

function tools(): AgentTool[] {
  const simple = (name: string): AgentTool => ({
    name,
    description: name,
    risk: "read",
    inputSchema: { type: "object" },
    execute: async () => ({ content: `${name} ok` }),
  });
  return [
    simple("git.status"),
    simple("tests.run"),
    {
      name: "workspace.planChanges",
      description: "Plan changes.",
      risk: "read",
      inputSchema: { type: "object" },
      execute: async () => ({
        content: "Change set planned.",
        metadata: { changeSet },
      }),
    },
    {
      name: "workspace.createFile",
      description: "Create files.",
      risk: "write",
      requiresChangeSet: true,
      inputSchema: { type: "object" },
      execute: async () => ({
        content: "Created file.",
        metadata: { files: ["created.txt"] },
      }),
    },
  ];
}

const status: AgentDecision = { type: "tool", name: "git.status", input: {} };
const testRun = (run: number): AgentDecision => ({
  type: "tool",
  name: "tests.run",
  input: { script: "test", run },
});
const editSequence: AgentDecision[] = [
  { type: "tool", name: "workspace.planChanges", input: changeSet },
  {
    type: "tool",
    name: "workspace.createFile",
    input: { files: [{ path: "created.txt", content: "ok" }] },
  },
];

async function run(
  decisions: AgentDecision[],
  overrides: Partial<AgentRunRequest>,
) {
  const driver = new ScriptedDriver(decisions);
  const result = await new AgentRuntime(
    driver,
    new AgentToolRegistry(tools()),
  ).run({
    goal: "Create created.txt",
    autonomy: "autoEdit",
    maxSteps: 12,
    budget: { maxModelTurns: 12, maxVerificationCycles: 3 },
    ...overrides,
  });
  return { result, driver };
}

suite("Agent verification budget", () => {
  test("strict policy spends the budget on pre-edit status checks and fails", async () => {
    const { result } = await run(
      [status, status, status, ...editSequence, testRun(1), {
        type: "final",
        content: "Created the file.",
      }],
      { verificationBudgetPolicy: "strict" },
    );

    assert.strictEqual(result.status, "failed");
    assert.match(result.failure?.message ?? "", /verification cycles/);
  });

  test("post-edit policy counts pre-edit checks as exploration", async () => {
    const { result } = await run(
      [status, status, status, ...editSequence, testRun(1), testRun(2), {
        type: "final",
        content: "Created the file.",
      }],
      {},
    );

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Created the file.");
    assert.strictEqual(result.metrics?.budgetExhaustions, 0);
  });

  test("running out of checks after an applied edit lets the agent finish", async () => {
    const { result, driver } = await run(
      [...editSequence, testRun(1), testRun(2), {
        type: "final",
        content: "Created the file; tests passed once.",
      }],
      { budget: { maxModelTurns: 12, maxVerificationCycles: 1 } },
    );

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Created the file; tests passed once.");
    assert.strictEqual(result.metrics?.budgetExhaustions, 1);
    const limited = result.steps.find((step) =>
      step.observation?.metadata?.code === "ERR_BUDGET_EXCEEDED"
    );
    assert.match(limited?.observation?.content ?? "", /Finish now/);
    assert.strictEqual(driver.requests.length, 5);
  });

  test("before any edit the verification limit still fails the run", async () => {
    const { result } = await run(
      [status, status, testRun(1), testRun(2), {
        type: "final",
        content: "Nothing changed.",
      }],
      { budget: { maxModelTurns: 12, maxVerificationCycles: 1, maxReadOps: 3 } },
    );

    assert.strictEqual(result.status, "failed");
    assert.match(result.failure?.message ?? "", /read operations/);
  });
});
