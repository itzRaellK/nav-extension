import * as assert from "assert";
import { formatAgentFailureMessage } from "../core/agent/agentFailure";

suite("Agent failure presentation", () => {
  test("formats provider rate limits with retry-after details", () => {
    const message = formatAgentFailureMessage(
      {
        source: "provider",
        message: "Model hit a provider rate limit.",
        providerCategory: "rate_limit",
        provider: "nvidia",
        model: "model-id",
        statusCode: 429,
        retryAfterMs: 3_000,
      },
      "fallback",
    );

    assert.match(message, /Provider rate limit/);
    assert.match(message, /nvidia\/model-id/);
    assert.match(message, /Retry after 3s/);
  });

  test("does not duplicate retry-after text from provider messages", () => {
    const message = formatAgentFailureMessage(
      {
        source: "provider",
        message: "Model hit a provider rate limit. Retry after 3s.",
        providerCategory: "rate_limit",
        retryAfterMs: 3_000,
      },
      "fallback",
    );

    assert.strictEqual(
      message,
      "Provider rate limit. Model hit a provider rate limit. Retry after 3s.",
    );
  });

  test("formats overloaded provider failures", () => {
    const message = formatAgentFailureMessage(
      {
        source: "provider",
        message: "Model provider is temporarily overloaded or unavailable.",
        providerCategory: "overloaded",
        provider: "nvidia",
        model: "model-id",
        statusCode: 503,
      },
      "fallback",
    );

    assert.match(message, /Provider temporarily overloaded/);
    assert.match(message, /nvidia\/model-id/);
  });
});
