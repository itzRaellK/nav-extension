import * as assert from "assert";

import { createAgentPromptBudget } from "../core/agent/agentWorkingMemory";
import {
  CLOUD_DEFAULT_CONTEXT_WINDOW,
  isLocalModelProfile,
  LOCAL_DEFAULT_CONTEXT_WINDOW,
  resolveModelContextWindow,
} from "../core/modelContextWindow";

suite("Model context window resolution", () => {
  test("keeps an explicitly configured window", () => {
    assert.deepStrictEqual(
      resolveModelContextWindow({
        id: "deepseek-v4-flash",
        provider: "deepseek",
        contextWindow: 64_000,
      }),
      { contextWindow: 64_000, source: "profile" },
    );
  });

  test("uses the published window for known model families", () => {
    for (const id of ["glm-5.3-flash", "glm-5.3", "zai-org/GLM-5.3-Flash"]) {
      assert.deepStrictEqual(
        resolveModelContextWindow({
          id,
          provider: "openai",
          endpoint: "https://api.z.ai/api/paas/v4",
        }),
        { contextWindow: 1_048_576, source: "known-model" },
        id,
      );
    }
    assert.strictEqual(
      resolveModelContextWindow({ id: "glm-5.30-preview", provider: "openai" })
        .source,
      "cloud-default",
    );
  });

  test("gives unknown cloud models a realistic default instead of 8k", () => {
    assert.deepStrictEqual(
      resolveModelContextWindow({
        id: "some-new-model",
        provider: "openai",
        endpoint: "https://api.example.com/v1",
      }),
      { contextWindow: CLOUD_DEFAULT_CONTEXT_WINDOW, source: "cloud-default" },
    );
  });

  test("keeps local endpoints at the local default", () => {
    assert.deepStrictEqual(
      resolveModelContextWindow({ id: "qwen3:8b", provider: "ollama" }),
      { contextWindow: LOCAL_DEFAULT_CONTEXT_WINDOW, source: "local-default" },
    );
    for (const endpoint of [
      "http://localhost:1234/v1",
      "http://127.0.0.1:8080/v1",
      "http://[::1]:8000/v1",
      "http://gpu-box.local:11434",
    ]) {
      assert.ok(isLocalModelProfile({ provider: "openai", endpoint }), endpoint);
    }
    assert.ok(!isLocalModelProfile({ provider: "openai", endpoint: "not a url" }));
  });

  test("a resolved cloud window leaves room for step history", () => {
    // C1.15/C1.16: at 8,192 tokens the prompt budget left the agent's step
    // history at the 1,200-char floor once tool definitions were counted.
    const starved = createAgentPromptBudget({ contextWindow: 8_192 });
    const resolved = createAgentPromptBudget({
      contextWindow: resolveModelContextWindow({
        id: "glm-5.3-flash",
        provider: "openai",
      }).contextWindow,
      maxOutputTokens: 131_072,
    });
    const typicalFixedChars = 20_000;

    assert.ok(starved.maxPromptChars - typicalFixedChars < 5_000);
    assert.ok(
      resolved.maxPromptChars - typicalFixedChars > resolved.maxHistoryChars,
    );
  });
});
