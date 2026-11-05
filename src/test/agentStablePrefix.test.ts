import * as assert from "assert";
import { AgentStep, AgentTurnRequest } from "../core/agent/agentTypes";
import { buildNativeAgentMessages } from "../core/agent/nativeAgentTurnDriver";

const BUDGET = { contextWindow: 8_192, maxOutputTokens: 1_024 };
const STABLE = { ...BUDGET, stablePrefix: true };

function step(index: number, chars = 900): AgentStep {
  return {
    index,
    decision: {
      type: "tool",
      name: "workspace.readFile",
      input: { path: `src/file${index}.ts` },
      callId: `call-${index}`,
    },
    observation: { content: `${index}:`.padEnd(chars, "x") },
  } as AgentStep;
}

function request(
  stepCount: number,
  extra: Partial<AgentTurnRequest> = {},
): AgentTurnRequest {
  return {
    runId: "run",
    goal: "Fix the invoice",
    context: "Repository map",
    stableContext: "Repository map",
    tools: [],
    steps: Array.from({ length: stepCount }, (_, index) => step(index)),
    ...extra,
  };
}

function sharedMessages(left: unknown[], right: unknown[]): number {
  let shared = 0;
  while (
    shared < left.length && shared < right.length &&
    JSON.stringify(left[shared]) === JSON.stringify(right[shared])
  ) {
    shared += 1;
  }
  return shared;
}

suite("Agent stable prompt prefix", () => {
  test("keeps the first two messages identical while history overflows", () => {
    const first = buildNativeAgentMessages(request(2), STABLE);

    for (let turn = 3; turn <= 40; turn += 1) {
      const messages = buildNativeAgentMessages(request(turn), STABLE);
      assert.deepStrictEqual(messages.slice(0, 2), first.slice(0, 2));
    }
  });

  test("drops old steps in batches so most turns only append", () => {
    let previous = buildNativeAgentMessages(request(1), STABLE);
    let currentCuts = 0;
    let stableCuts = 0;
    let previousLegacy = buildNativeAgentMessages(request(1), BUDGET);

    for (let turn = 2; turn <= 40; turn += 1) {
      const messages = buildNativeAgentMessages(request(turn), STABLE);
      if (sharedMessages(previous, messages) <= 2) {
        stableCuts += 1;
      }
      previous = messages;

      const legacy = buildNativeAgentMessages(request(turn), BUDGET);
      if (sharedMessages(previousLegacy, legacy) <= 2) {
        currentCuts += 1;
      }
      previousLegacy = legacy;
    }

    assert.ok(stableCuts > 0, "history must overflow in this scenario");
    assert.ok(
      stableCuts * 3 < currentCuts,
      `stable ${stableCuts} vs current ${currentCuts}`,
    );
  });

  test("keeps omitted steps visible after the replayed history", () => {
    const messages = buildNativeAgentMessages(request(40), STABLE);
    const last = messages[messages.length - 1];

    assert.strictEqual(last.role, "user");
    assert.match(last.content, /file0\.ts|workspace\.readFile/);
    assert.doesNotMatch(messages[1].content, /workspace\.readFile/);
  });

  test("moves runtime guidance out of the prefix", () => {
    const guided = buildNativeAgentMessages(request(3, {
      context: "Runtime corrective feedback:\nRead first.\n\nRepository map",
      runtimeGuidance: "Read first.",
    }), STABLE);
    const plain = buildNativeAgentMessages(request(3), STABLE);

    assert.deepStrictEqual(guided[1], plain[1]);
    assert.match(guided[guided.length - 1].content, /Read first\./);
  });

  test("does not lose guidance when the caller has no stable context", () => {
    const messages = buildNativeAgentMessages(request(1, {
      context: "Runtime corrective feedback:\nRead first.",
      stableContext: undefined,
      runtimeGuidance: "Read first.",
    }), STABLE);
    const occurrences = JSON.stringify(messages).match(/Read first\./g) ?? [];

    assert.strictEqual(occurrences.length, 1);
  });

  test("leaves the default prompt shape unchanged", () => {
    const messages = buildNativeAgentMessages(request(40, {
      context: "Runtime corrective feedback:\nRead first.\n\nRepository map",
      runtimeGuidance: "Read first.",
    }), BUDGET);

    assert.match(messages[1].content, /Read first\./);
    assert.notStrictEqual(messages[messages.length - 1].role, "user");
  });
});
