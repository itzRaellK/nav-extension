import * as assert from "assert";

import {
  asksForPermission,
  ERR_SCOPE_REVIEW,
  ERR_UNREQUESTED_TEST_MUTATION,
  getPrematureStopGuidance,
  getScopeReviewObservation,
  getUnrequestedTestMutationObservation,
  goalRequestsTestChanges,
  isExplicitMutationGoal,
  isTestFilePath,
} from "../core/agent/agentActionDiscipline";
import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentDecision,
  AgentStep,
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

function planTool(executions: unknown[]): AgentTool {
  return {
    name: "workspace.planChanges",
    description: "Plan changes.",
    risk: "read",
    inputSchema: { type: "object" },
    execute: async (input) => {
      executions.push(input);
      return { content: "Change set planned." };
    },
  };
}

function planDecision(paths: string[]): Extract<AgentDecision, { type: "tool" }> {
  return {
    type: "tool",
    name: "workspace.planChanges",
    input: {
      summary: "Change files.",
      operations: paths.map((path) => ({
        kind: "edit",
        path,
        reason: "Needed.",
      })),
    },
  };
}

const PRICE_GOAL =
  "Make formatPrice always render two decimal places, for example 500 cents becomes $5.00, and keep the project test script passing.";

suite("Agent action discipline", () => {
  test("recognizes explicit mutation goals and leaves questions alone", () => {
    for (const goal of [
      PRICE_GOAL,
      "Update the login flow so MFA-required auth results are rendered.",
      "Fix the cart count label for one item.",
      "Corrija o formato do preço para duas casas decimais.",
      "Adicione um botão de logout no cabeçalho.",
    ]) {
      assert.ok(isExplicitMutationGoal(goal), goal);
    }
    for (const goal of [
      "What does formatPrice return for negative amounts?",
      "Explain the auth flow.",
      "Quais alternativas existem para o cache?",
    ]) {
      assert.ok(!isExplicitMutationGoal(goal), goal);
    }
  });

  test("detects permission requests without flagging reports", () => {
    assert.ok(asksForPermission("Would you like me to apply this change?"));
    assert.ok(asksForPermission("I can update both files. Should I proceed with the edit."));
    assert.ok(asksForPermission("Quer que eu aplique a correção?"));
    assert.ok(
      !asksForPermission("Applied the fix. I confirm the tests pass."),
    );
  });

  test("guides a premature stop only before any mutation attempt", () => {
    const base = {
      goal: PRICE_GOAL,
      autonomy: "ask" as const,
      steps: [] as AgentStep[],
      finalContent: "The fix needs a sign check. Should I apply it?",
    };

    assert.match(
      getPrematureStopGuidance(base) ?? "",
      /already asked for this change/,
    );
    assert.strictEqual(
      getPrematureStopGuidance({ ...base, autonomy: "planOnly" }),
      undefined,
    );
    assert.strictEqual(
      getPrematureStopGuidance({
        ...base,
        goal: "What does formatPrice do?",
      }),
      undefined,
    );
    const plannedOnly: AgentStep = {
      index: 0,
      decision: planDecision(["src/priceFormat.mjs"]),
      observation: { content: "Change set planned." },
      startedAt: "",
      completedAt: "",
    };
    assert.match(
      getPrematureStopGuidance({ ...base, steps: [plannedOnly] }) ?? "",
      /already asked for this change/,
      "an accepted plan is not an edit",
    );
    assert.strictEqual(
      getPrematureStopGuidance({
        ...base,
        steps: [plannedOnly, {
          index: 1,
          decision: { type: "tool", name: "workspace.applyPatch", input: {} },
          observation: { content: "Patched." },
          startedAt: "",
          completedAt: "",
        }],
      }),
      undefined,
    );
  });

  test("catches a stop that explains the fix without applying it", () => {
    const explained = {
      goal: PRICE_GOAL,
      autonomy: "ask" as const,
      steps: [] as AgentStep[],
      finalContent:
        "formatPrice should use Math.abs and prefix the sign, then toFixed(2).",
    };

    assert.match(
      getPrematureStopGuidance(explained) ?? "",
      /describing a fix does not apply it/,
    );
    assert.match(
      getPrematureStopGuidance(explained) ?? "",
      /no change is needed/,
    );
    assert.strictEqual(
      getPrematureStopGuidance({
        ...explained,
        trigger: "permission_request",
      }),
      undefined,
    );
  });

  test("identifies test files by directory and suffix", () => {
    assert.ok(isTestFilePath("tests/priceFormat.refunds.test.mjs"));
    assert.ok(isTestFilePath("src\\auth\\userService.test.mjs"));
    assert.ok(isTestFilePath("__tests__/login.js"));
    assert.ok(isTestFilePath("src/app.spec.ts"));
    assert.ok(!isTestFilePath("src/testing/helpers.mjs"));
    assert.ok(!isTestFilePath("src/priceFormat.mjs"));
  });

  test("rejects unrequested test edits once and accepts an insisted resubmission", () => {
    const decision = planDecision([
      "src/priceFormat.mjs",
      "tests/priceFormat.refunds.test.mjs",
    ]);

    const rejection = getUnrequestedTestMutationObservation(
      decision,
      [],
      PRICE_GOAL,
    );
    assert.ok(rejection?.isError);
    assert.strictEqual(rejection.metadata?.code, ERR_UNREQUESTED_TEST_MUTATION);
    assert.deepStrictEqual(rejection.metadata?.testPaths, [
      "tests/priceFormat.refunds.test.mjs",
    ]);

    const priorStep: AgentStep = {
      index: 0,
      decision,
      observation: rejection,
      startedAt: "",
      completedAt: "",
    };
    assert.strictEqual(
      getUnrequestedTestMutationObservation(decision, [priorStep], PRICE_GOAL),
      undefined,
    );
  });

  test("treats tests named as a constraint as a reason to keep them", () => {
    assert.ok(!goalRequestsTestChanges(PRICE_GOAL));
    assert.ok(!goalRequestsTestChanges("Fix the bug without breaking the tests."));
    assert.ok(goalRequestsTestChanges("Add a unit test for the singular label."));
    assert.ok(goalRequestsTestChanges("Update tests/cartCount.test.mjs for the new copy."));
    assert.ok(goalRequestsTestChanges("Atualize os testes do login."));
  });

  test("allows test edits when the goal asks for them or touches no tests", () => {
    assert.strictEqual(
      getUnrequestedTestMutationObservation(
        planDecision(["tests/cartCount.test.mjs"]),
        [],
        "Add a unit test for the singular cart label.",
      ),
      undefined,
    );
    assert.strictEqual(
      getUnrequestedTestMutationObservation(
        planDecision(["src/cartCount.mjs"]),
        [],
        "Fix the cart count label for one item.",
      ),
      undefined,
    );
    assert.strictEqual(
      getUnrequestedTestMutationObservation(
        {
          type: "tool",
          name: "workspace.planChanges",
          input: {
            summary: "Verify.",
            operations: [{
              kind: "verify",
              path: "tests/cartCount.test.mjs",
              reason: "Run it.",
            }],
          },
        },
        [],
        "Fix the cart count label for one item.",
      ),
      undefined,
    );
  });

  test("runtime nudges a premature permission request once, then accepts the answer", async () => {
    const driver = new ScriptedDriver([
      { type: "final", content: "I found the fix. Should I apply it?" },
      { type: "final", content: "Still need your confirmation?" },
    ]);
    const runtime = new AgentRuntime(driver, new AgentToolRegistry([]));

    const result = await runtime.run({
      goal: PRICE_GOAL,
      autonomy: "ask",
      prematureStopTrigger: "before_mutation",
      maxSteps: 5,
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Still need your confirmation?");
    assert.strictEqual(driver.requests.length, 2);
    assert.match(
      driver.requests[1].context ?? "",
      /stopped to ask for permission/,
    );
    assert.strictEqual(result.metrics?.prematureStopNudges, 1);
  });

  test("runtime keeps the baseline behavior when action discipline is disabled", async () => {
    const executions: unknown[] = [];
    const driver = new ScriptedDriver([
      planDecision(["tests/priceFormat.refunds.test.mjs"]),
      { type: "final", content: "Should I also update the docs?" },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([planTool(executions)]),
    );

    const result = await runtime.run({
      goal: PRICE_GOAL,
      autonomy: "autoEdit",
      maxSteps: 4,
      enableActionDiscipline: false,
    });

    assert.strictEqual(executions.length, 1);
    assert.strictEqual(result.content, "Should I also update the docs?");
    assert.strictEqual(result.metrics?.unrequestedTestMutationBlocks, 0);
    assert.strictEqual(result.metrics?.prematureStopNudges, 0);
  });

  test("runtime nudges an explained-but-unapplied fix by default", async () => {
    const driver = new ScriptedDriver([
      { type: "final", content: "Use Math.abs and prefix the sign." },
      { type: "final", content: "No change is needed: formatPrice already handles it." },
    ]);
    const runtime = new AgentRuntime(driver, new AgentToolRegistry([]));

    const result = await runtime.run({
      goal: PRICE_GOAL,
      autonomy: "ask",
      prematureStopTrigger: "before_mutation",
      maxSteps: 4,
    });

    assert.strictEqual(
      result.content,
      "No change is needed: formatPrice already handles it.",
    );
    assert.match(
      driver.requests[1].context ?? "",
      /describing a fix does not apply it/,
    );
    assert.strictEqual(result.metrics?.prematureStopNudges, 1);
  });

  test("runtime does not nudge continuations, subtasks or custom write tools wrongly", async () => {
    const continuation = await new AgentRuntime(
      new ScriptedDriver([{ type: "final", content: "Finished the remaining checks." }]),
      new AgentToolRegistry([]),
    ).run({
      goal: "Continue the original task and update anything still pending.",
      userGoal: "Explain how formatPrice handles refunds.",
      autonomy: "ask",
      maxSteps: 3,
      prematureStopTrigger: "before_mutation",
    });
    assert.strictEqual(continuation.metrics?.prematureStopNudges, 0);

    const afterEarlierEdit = await new AgentRuntime(
      new ScriptedDriver([{ type: "final", content: "All pending work is done." }]),
      new AgentToolRegistry([]),
    ).run({
      goal: PRICE_GOAL,
      autonomy: "ask",
      maxSteps: 3,
      prematureStopTrigger: "before_mutation",
      priorMutationAttempted: true,
    });
    assert.strictEqual(afterEarlierEdit.metrics?.prematureStopNudges, 0);

    const subtask = await new AgentRuntime(
      new ScriptedDriver([{ type: "final", content: "Verified." }]),
      new AgentToolRegistry([]),
    ).run({ goal: PRICE_GOAL, autonomy: "ask", maxSteps: 3 });
    assert.strictEqual(subtask.metrics?.prematureStopNudges, 0);

    const customWrite: AgentTool = {
      name: "project.writeConfig",
      description: "Write config.",
      risk: "write",
      inputSchema: { type: "object" },
      execute: async () => ({ content: "Written." }),
    };
    const withCustomWrite = await new AgentRuntime(
      new ScriptedDriver([
        { type: "tool", name: "project.writeConfig", input: {} },
        { type: "final", content: "Updated the config." },
      ]),
      new AgentToolRegistry([customWrite]),
    ).run({
      goal: "Update the config to enable refunds.",
      autonomy: "autoEdit",
      maxSteps: 4,
      prematureStopTrigger: "before_mutation",
    });
    assert.strictEqual(withCustomWrite.metrics?.prematureStopNudges, 0);
    assert.strictEqual(withCustomWrite.content, "Updated the config.");
  });

  test("runtime nudges a run that gives up after its test edit was blocked", async () => {
    const executions: unknown[] = [];
    const driver = new ScriptedDriver([
      planDecision([
        "src/ui/LoginForm.mjs",
        "tests/loginFlow.test.mjs",
      ]),
      {
        type: "final",
        content: "The login copy needs the multi-factor wording in LoginForm.",
      },
      planDecision(["src/ui/LoginForm.mjs"]),
      { type: "final", content: "Updated LoginForm." },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([planTool(executions)]),
    );

    const result = await runtime.run({
      goal: "Update the login flow so MFA-required results show multi-factor copy.",
      autonomy: "autoEdit",
      maxSteps: 8,
      prematureStopTrigger: "before_mutation",
    });

    assert.strictEqual(result.metrics?.unrequestedTestMutationBlocks, 1);
    assert.strictEqual(result.metrics?.prematureStopNudges, 1);
    assert.match(
      driver.requests[2].context ?? "",
      /describing a fix does not apply it/,
    );
    assert.deepStrictEqual(executions.length, 1);
    assert.strictEqual(result.content, "Updated LoginForm.");
  });

  test("runtime respects a denied edit instead of nudging the agent to apply it", async () => {
    const deniedWrite: AgentTool = {
      name: "project.writeFile",
      description: "Apply a patch.",
      risk: "write",
      inputSchema: { type: "object" },
      execute: async () => ({
        content: "User denied the proposed workspace edit. Do not claim that files were changed.",
        isError: true,
        metadata: { denied: true, files: ["src/priceFormat.mjs"] },
      }),
    };
    const driver = new ScriptedDriver([
      { type: "tool", name: "project.writeFile", input: {} },
      { type: "final", content: "Understood, I left priceFormat unchanged." },
    ]);

    const result = await new AgentRuntime(
      driver,
      new AgentToolRegistry([deniedWrite]),
    ).run({
      goal: PRICE_GOAL,
      autonomy: "autoEdit",
      maxSteps: 4,
      prematureStopTrigger: "before_mutation",
    });

    assert.strictEqual(result.content, "Understood, I left priceFormat unchanged.");
    assert.strictEqual(result.metrics?.prematureStopNudges, 0);
    assert.strictEqual(driver.requests.length, 2);
  });

  test("runtime points a stalled agent back at its pending change set", async () => {
    const changeSet = {
      summary: "Render multi-factor copy.",
      operations: [{
        kind: "edit" as const,
        path: "src/ui/LoginForm.mjs",
        reason: "Consumer copy.",
      }],
      verification: [],
    };
    const tools: AgentTool[] = [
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
        name: "workspace.readFile",
        description: "Read a file.",
        risk: "read",
        inputSchema: { type: "object" },
        execute: async (input) => ({
          content: `contents of ${(input as { path: string }).path}`,
        }),
      },
    ];
    const read = (path: string): AgentDecision => ({
      type: "tool",
      name: "workspace.readFile",
      input: { path },
    });
    const script = (): AgentDecision[] => [
      { type: "tool", name: "workspace.planChanges", input: changeSet },
      read("src/ui/LoginForm.mjs"),
      read("src/auth/authService.mjs"),
      read("src/auth/authTypes.mjs"),
      { type: "final", content: "Done." },
    ];

    const guided = new ScriptedDriver(script());
    await new AgentRuntime(guided, new AgentToolRegistry(tools)).run({
      goal: "Update the login copy for MFA results.",
      autonomy: "autoEdit",
      maxSteps: 8,
    });
    assert.ok(
      !/accepted change set is waiting/.test(guided.requests[3].context ?? ""),
      "two tool calls after the plan are not yet a stall",
    );
    assert.match(
      guided.requests[4].context ?? "",
      /accepted change set is waiting to be applied: edit src\/ui\/LoginForm\.mjs/,
    );

    const baseline = new ScriptedDriver(script());
    await new AgentRuntime(baseline, new AgentToolRegistry(tools)).run({
      goal: "Update the login copy for MFA results.",
      autonomy: "autoEdit",
      maxSteps: 8,
      enableStalledChangeSetGuidance: false,
    });
    assert.ok(
      !/accepted change set is waiting/.test(baseline.requests[4].context ?? ""),
    );
  });

  test("runtime blocks an unrequested test edit before executing the plan", async () => {
    const executions: unknown[] = [];
    const testPlan = planDecision([
      "src/priceFormat.mjs",
      "tests/priceFormat.refunds.test.mjs",
    ]);
    const driver = new ScriptedDriver([
      testPlan,
      testPlan,
      { type: "final", content: "Done." },
    ]);
    const runtime = new AgentRuntime(
      driver,
      new AgentToolRegistry([planTool(executions)]),
    );

    const result = await runtime.run({
      goal: PRICE_GOAL,
      autonomy: "autoEdit",
      maxSteps: 6,
    });

    assert.strictEqual(executions.length, 1);
    assert.match(
      result.steps[0].observation?.content ?? "",
      new RegExp(ERR_UNREQUESTED_TEST_MUTATION),
    );
    assert.strictEqual(result.steps[0].observation?.isError, true);
    assert.strictEqual(result.metrics?.unrequestedTestMutationBlocks, 1);
  });

  suite("scope review", () => {
    const plan = (...paths: string[]) => ({
      type: "tool" as const,
      name: "workspace.planChanges",
      input: {
        operations: paths.map((path) => ({ kind: "edit", path })),
      },
    });
    const files = ["src/a.ts", "src/b.ts", "src/c.ts", "src/report.ts"];

    test("rejects a broad plan with unnamed files once", () => {
      const rejection = getScopeReviewObservation(plan(...files), [], "Add euros");

      assert.strictEqual(rejection?.metadata?.code, ERR_SCOPE_REVIEW);
      assert.match(rejection?.content ?? "", /src\/report\.ts/);
      assert.strictEqual(
        getScopeReviewObservation(plan(...files), [
          { observation: rejection } as never,
        ], "Add euros"),
        undefined,
      );
    });

    test("accepts small plans, named files and test-only breadth", () => {
      assert.strictEqual(
        getScopeReviewObservation(plan("src/a.ts", "src/b.ts", "src/c.ts"), [], "Add euros"),
        undefined,
      );
      assert.strictEqual(
        getScopeReviewObservation(plan(...files), [], "Change a.ts, b.ts, c.ts and report.ts"),
        undefined,
      );
      assert.strictEqual(
        getScopeReviewObservation(
          plan("src/a.ts", "tests/a.test.ts", "tests/b.test.ts", "tests/c.test.ts"),
          [],
          "Add euros",
        ),
        undefined,
      );
    });
  });
});
