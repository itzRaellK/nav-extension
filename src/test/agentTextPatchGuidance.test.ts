import * as assert from "assert";

import {
  looksLikeTextPatch,
  TEXT_PATCH_PROMPT_RULE,
  withTextPatchCorrection,
} from "../core/agent/agentActionDiscipline";
import { buildAgentDecisionMessages } from "../core/agent/jsonAgentTurnDriver";
import { buildNativeAgentMessages } from "../core/agent/nativeAgentTurnDriver";
import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentDecision,
  AgentToolDescriptor,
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

const TEXT_PATCH = [
  "Here is the fix:",
  "```diff",
  "-  return `$${cents / 100}`;",
  "+  const sign = cents < 0 ? \"-\" : \"\";",
  "+  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;",
  "```",
].join("\n");

const writeTool: AgentToolDescriptor = {
  name: "workspace.applyPatch",
  description: "Apply a patch.",
  risk: "write",
  inputSchema: { type: "object" },
};

function turn(overrides: Partial<AgentTurnRequest> = {}): AgentTurnRequest {
  return {
    runId: "text-patch",
    goal: "Make formatPrice render two decimals.",
    tools: [writeTool],
    steps: [],
    ...overrides,
  };
}

function systemPrompt(messages: Array<{ role: string; content: string }>) {
  return messages.find((message) => message.role === "system")?.content ?? "";
}

suite("Agent text patch guidance", () => {
  test("recognizes changes written as text", () => {
    assert.ok(looksLikeTextPatch(TEXT_PATCH));
    assert.ok(looksLikeTextPatch("-  old line\n+  new line"));
    assert.ok(looksLikeTextPatch("Use this:\n```js\nconst a = 1;\n```"));
    assert.ok(!looksLikeTextPatch("Updated formatPrice; tests pass."));
    assert.ok(!looksLikeTextPatch("- first point\nSecond paragraph."));
  });

  test("prefixes rejection guidance only for text patches when enabled", () => {
    const guidance = "Call the matching workspace tool.";

    assert.match(
      withTextPatchCorrection(guidance, TEXT_PATCH, true),
      /^Your answer contained a diff or code block as text.*Call the matching workspace tool\.$/,
    );
    assert.strictEqual(
      withTextPatchCorrection(guidance, TEXT_PATCH, false),
      guidance,
    );
    assert.strictEqual(
      withTextPatchCorrection(guidance, "Planned the change.", true),
      guidance,
    );
  });

  test("both drivers state the rule when writes are available", () => {
    assert.ok(
      systemPrompt(buildNativeAgentMessages(turn())).includes(
        TEXT_PATCH_PROMPT_RULE,
      ),
    );
    assert.ok(
      systemPrompt(buildAgentDecisionMessages(turn())).includes(
        TEXT_PATCH_PROMPT_RULE,
      ),
    );
    assert.ok(
      !systemPrompt(buildNativeAgentMessages(turn({ textPatchGuidance: false })))
        .includes(TEXT_PATCH_PROMPT_RULE),
    );
    assert.ok(
      !systemPrompt(buildNativeAgentMessages(turn({ tools: [] }))).includes(
        TEXT_PATCH_PROMPT_RULE,
      ),
      "read-only runs do not get the rule",
    );
  });

  test("runtime tells the agent its rejected answer was a text patch", async () => {
    const changeSet = {
      summary: "Two decimals.",
      operations: [{
        kind: "edit" as const,
        path: "src/priceFormat.mjs",
        reason: "Format.",
      }],
      verification: [],
    };
    const plan = {
      name: "workspace.planChanges",
      description: "Plan changes.",
      risk: "read" as const,
      inputSchema: { type: "object" },
      execute: async () => ({
        content: "Change set planned.",
        metadata: { changeSet },
      }),
    };
    const script = (): AgentDecision[] => [
      { type: "tool", name: "workspace.planChanges", input: changeSet },
      { type: "final", content: TEXT_PATCH },
      { type: "final", content: "Done." },
    ];

    const guided = new ScriptedDriver(script());
    await new AgentRuntime(guided, new AgentToolRegistry([plan])).run({
      goal: "Make formatPrice render two decimals.",
      autonomy: "autoEdit",
      maxSteps: 4,
    });
    assert.match(
      guided.requests[2].context ?? "",
      /Your answer contained a diff or code block as text/,
    );
    assert.strictEqual(guided.requests[0].textPatchGuidance, true);

    const baseline = new ScriptedDriver(script());
    await new AgentRuntime(baseline, new AgentToolRegistry([plan])).run({
      goal: "Make formatPrice render two decimals.",
      autonomy: "autoEdit",
      maxSteps: 4,
      enableTextPatchGuidance: false,
    });
    assert.ok(
      !/contained a diff or code block/.test(baseline.requests[2].context ?? ""),
    );
    assert.match(baseline.requests[2].context ?? "", /not a file edit/);
    assert.strictEqual(baseline.requests[0].textPatchGuidance, false);
  });
});
