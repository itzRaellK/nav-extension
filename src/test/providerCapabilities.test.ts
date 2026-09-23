import * as assert from "assert";
import {
  isAIProviderError,
  AIProvider,
  NativeToolCallingUnsupportedError,
  normalizeOpenAICompatibleError,
  providerSupports,
} from "../providers/aiProvider";

suite("Provider capabilities", () => {
  const chat = async () => ({ content: "ok" });

  test("uses normalized capabilities without provider-name checks", () => {
    const provider: AIProvider = {
      capabilities: {
        nativeTools: true,
        streaming: true,
      },
      chat,
    };

    assert.strictEqual(providerSupports(provider, "nativeTools"), true);
    assert.strictEqual(providerSupports(provider, "streaming"), true);
    assert.strictEqual(providerSupports(provider, "warmup"), false);
  });

  test("keeps the legacy native-tools declaration as a fallback", () => {
    const provider: AIProvider = {
      supportsNativeTools: true,
      chat,
    };

    assert.strictEqual(providerSupports(provider, "nativeTools"), true);
  });

  test("prefers an explicit normalized capability", () => {
    const provider: AIProvider = {
      capabilities: {
        nativeTools: false,
      },
      supportsNativeTools: true,
      chat,
    };

    assert.strictEqual(providerSupports(provider, "nativeTools"), false);
  });

  test("normalizes OpenAI-compatible rate limits", () => {
    const error = Object.assign(
      new Error('429 {"status":429,"title":"Too Many Requests"}'),
      {
        status: 429,
        headers: {
          "retry-after": "3",
        },
      },
    );
    const normalized = normalizeOpenAICompatibleError(error, {
      provider: "nvidia",
      model: "model-id",
      label: "Model",
      timeoutMs: 60_000,
    });

    assert.strictEqual(normalized.category, "rate_limit");
    assert.strictEqual(normalized.statusCode, 429);
    assert.strictEqual(normalized.retryAfterMs, 3_000);
    assert.match(normalized.message, /rate limit/i);
  });

  test("normalizes OpenAI-compatible overloaded providers", () => {
    const error = Object.assign(
      new Error('503 {"status":503,"title":"Service temporarily overloaded"}'),
      {
        status: 503,
      },
    );
    const normalized = normalizeOpenAICompatibleError(error, {
      provider: "nvidia",
      model: "model-id",
      label: "Model",
      timeoutMs: 60_000,
    });

    assert.strictEqual(normalized.category, "overloaded");
    assert.strictEqual(normalized.statusCode, 503);
    assert.match(normalized.message, /temporarily overloaded/i);
  });

  test("normalizes bridge connection errors as network failures", () => {
    const normalized = normalizeOpenAICompatibleError(
      new Error("Connection error."),
      {
        provider: "openai",
        model: "glm-5.3-flash",
        label: "Model",
        timeoutMs: 120_000,
      },
    );

    assert.strictEqual(normalized.category, "network");
    assert.match(normalized.message, /not reachable/i);
  });

  test("keeps unsupported native tool errors categorizable", () => {
    const error = new NativeToolCallingUnsupportedError(
      "Tool calls are unsupported.",
      {
        provider: "cloud",
        model: "model-id",
        statusCode: 400,
      },
    );

    assert.ok(isAIProviderError(error));
    assert.strictEqual(error.category, "unsupported_tools");
    assert.strictEqual(error.provider, "cloud");
    assert.strictEqual(error.statusCode, 400);
  });
});

