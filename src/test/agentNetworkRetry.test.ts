import * as assert from "assert";

import {
  AgentRuntime,
  getMaxProviderDecisionRetries,
  getProviderRetryDelayMs,
} from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentDecision,
  AgentTurnDriver,
  AgentTurnRequest,
} from "../core/agent/agentTypes";
import { createAIProviderError } from "../providers/aiProvider";

class FlakyDriver implements AgentTurnDriver {
  calls = 0;

  constructor(
    private readonly failuresBeforeSuccess: number,
    private readonly category: "network" | "timeout" = "network",
  ) {}

  async decide(_request: AgentTurnRequest): Promise<AgentDecision> {
    this.calls += 1;
    if (this.calls <= this.failuresBeforeSuccess) {
      throw createAIProviderError({
        category: this.category,
        message: "Connection dropped.",
        provider: "test",
        model: "test",
      });
    }
    return { type: "final", content: "Answered." };
  }
}

function networkError(retryAfterMs?: number) {
  return createAIProviderError({
    category: "network",
    message: "Connection dropped.",
    provider: "test",
    model: "test",
    retryAfterMs,
  });
}

suite("Agent provider network retry", () => {
  test("backs off exponentially on network errors under the default policy", () => {
    assert.strictEqual(getMaxProviderDecisionRetries(networkError(), "backoff"), 4);
    assert.deepStrictEqual(
      [1, 2, 3, 4, 5].map((attempt) =>
        getProviderRetryDelayMs(networkError(), attempt, "backoff")
      ),
      [1_000, 2_000, 4_000, 8_000, 8_000],
    );
    assert.strictEqual(
      getProviderRetryDelayMs(networkError(12_000), 1, "backoff"),
      12_000,
    );
  });

  test("keeps the single quick retry for the baseline policy and other errors", () => {
    assert.strictEqual(getMaxProviderDecisionRetries(networkError(), "single"), 1);
    assert.strictEqual(getProviderRetryDelayMs(networkError(), 3, "single"), 250);

    const timeout = createAIProviderError({
      category: "timeout",
      message: "Timed out.",
      provider: "test",
      model: "test",
    });
    assert.strictEqual(getMaxProviderDecisionRetries(timeout, "backoff"), 1);
    assert.strictEqual(getProviderRetryDelayMs(timeout, 2, "backoff"), 250);
  });

  test("the baseline policy fails the run on a two-call connectivity drop", async () => {
    const driver = new FlakyDriver(2);

    const result = await new AgentRuntime(
      driver,
      new AgentToolRegistry([]),
    ).run({
      goal: "Explain the cart count.",
      maxSteps: 3,
      providerNetworkRetry: "single",
    });

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(result.failure?.source, "provider");
    assert.strictEqual(result.failure?.providerCategory, "network");
    assert.strictEqual(driver.calls, 2);
  });

  test("the default policy recovers from a connectivity drop", async function () {
    this.timeout(10_000);
    const driver = new FlakyDriver(1);

    const result = await new AgentRuntime(
      driver,
      new AgentToolRegistry([]),
    ).run({
      goal: "Explain the cart count.",
      maxSteps: 3,
    });

    assert.strictEqual(result.status, "completed");
    assert.strictEqual(result.content, "Answered.");
    assert.strictEqual(result.metrics?.providerRetryCount, 1);
  });
});
