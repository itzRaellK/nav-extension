import * as assert from "assert";
import {
  buildAvailableModelHealthResult,
  classifyModelHealthError,
  formatModelHealthResult,
  runModelHealthChecks,
  selectModelHealthProfiles,
  summarizeModelHealthResults,
} from "../core/modelHealth";
import type { ModelProfile } from "../core/modelRegistry";
import { createAIProviderError } from "../providers/aiProvider";

suite("Model onboarding health", () => {
  const ollama = profile({
    id: "qwen3.5:4b",
    label: "Qwen 3.5 4B",
    provider: "ollama",
  });
  const deepseek = profile({
    id: "deepseek-v4-flash",
    label: "DeepSeek V4 Flash",
    provider: "deepseek",
  });

  test("reports successful Ollama and DeepSeek checks", () => {
    const summary = summarizeModelHealthResults([
      buildAvailableModelHealthResult(ollama),
      buildAvailableModelHealthResult(deepseek),
    ]);

    assert.deepStrictEqual(summary, {
      available: 2,
      setupRequired: 0,
      failed: 0,
      message: "2 available, 0 setup required, 0 failed",
    });
  });

  test("classifies an unavailable local Ollama service as setup required", () => {
    const result = classifyModelHealthError(
      ollama,
      createAIProviderError({
        category: "network",
        message:
          "Ollama is not reachable at http://localhost:11434. Start Ollama and try again.",
      }),
    );

    assert.strictEqual(result.status, "setup_required");
    assert.strictEqual(result.category, "network");
  });

  test("classifies a missing or rejected DeepSeek key as setup required", () => {
    const missing = classifyModelHealthError(
      deepseek,
      new Error(
        "deepseek API key not found. Run Nav: Set Provider API Key.",
      ),
    );
    const rejected = classifyModelHealthError(
      deepseek,
      createAIProviderError({
        category: "auth",
        message:
          "DeepSeek V4 Flash authentication failed. Check the provider API key.",
      }),
    );

    assert.strictEqual(missing.status, "setup_required");
    assert.strictEqual(rejected.status, "setup_required");
  });

  test("keeps transient cloud failures distinct from setup errors", () => {
    const result = classifyModelHealthError(
      deepseek,
      createAIProviderError({
        category: "rate_limit",
        message: "DeepSeek V4 Flash hit a provider rate limit.",
        retryAfterMs: 3_000,
      }),
    );

    assert.strictEqual(result.status, "failed");
    assert.strictEqual(result.category, "rate_limit");
    assert.match(formatModelHealthResult(result), /FAILED: RATE LIMIT/);
    assert.match(formatModelHealthResult(result), /deepseek\/deepseek-v4-flash/);
  });

  test("summarizes mixed results without changing model configuration", () => {
    const results = [
      buildAvailableModelHealthResult(ollama),
      classifyModelHealthError(
        deepseek,
        createAIProviderError({
          category: "overloaded",
          message: "DeepSeek is temporarily overloaded.",
        }),
      ),
    ];

    assert.deepStrictEqual(summarizeModelHealthResults(results), {
      available: 1,
      setupRequired: 0,
      failed: 1,
      message: "1 available, 0 setup required, 1 failed",
    });
    assert.strictEqual(results[1]?.profile, deepseek);
  });

  test("checks every profile without mutating configured profiles", async () => {
    const configured: ModelProfile[] = [
      {
        ...ollama,
        capabilities: ["chat"],
        endpoint: "http://localhost:11434",
      },
      {
        ...deepseek,
        capabilities: ["chat", "agent"],
        endpoint: "https://example.invalid/v1",
        apiKeySecretKey: "provider.deepseek.apiKey",
      },
    ];
    const before = structuredClone(configured);
    const started: string[] = [];
    const results = await runModelHealthChecks(configured, {
      onStart: (candidate) => started.push(candidate.id),
      test: async (candidate) => {
        if (candidate.provider === "deepseek") {
          throw createAIProviderError({
            category: "rate_limit",
            message: "Temporary rate limit.",
          });
        }
      },
    });

    assert.deepStrictEqual(configured, before);
    assert.deepStrictEqual(started, [
      "qwen3.5:4b",
      "deepseek-v4-flash",
    ]);
    assert.deepStrictEqual(
      results.map((result) => result.status),
      ["available", "failed"],
    );
  });

  test("selects one requested profile without testing unrelated providers", () => {
    const configured: ModelProfile[] = [
      {
        ...ollama,
        capabilities: ["chat"],
        status: "available",
      },
      {
        ...deepseek,
        capabilities: ["chat"],
        status: "unavailable",
      },
      {
        id: "unrelated",
        label: "Unrelated",
        provider: "nvidia",
        capabilities: ["chat"],
        status: "available",
      },
    ];

    assert.deepStrictEqual(
      selectModelHealthProfiles(configured, {
        id: "deepseek-v4-flash",
        provider: "deepseek",
      }),
      [configured[1]],
    );
    assert.deepStrictEqual(
      selectModelHealthProfiles(configured).map((profile) => profile.id),
      ["qwen3.5:4b", "unrelated"],
    );
  });
});

function profile(
  value: Pick<ModelProfile, "id" | "label" | "provider">,
): Pick<ModelProfile, "id" | "label" | "provider"> {
  return value;
}
