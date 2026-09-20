import * as assert from "assert";
import { resolveAgentSubtaskBudget } from "../core/agent/agentSubtaskBudget";

suite("Agent subtask budget", () => {
  test("preserves the existing adaptive defaults when the profile has no overrides", () => {
    assert.deepStrictEqual(
      resolveAgentSubtaskBudget(
        { contextWindow: 8_192, maxOutputTokens: 2_048 },
        undefined,
      ),
      {
        contextBudget: {
          contextWindow: 8_192,
          maxOutputTokens: 2_048,
        },
        maxSteps: 8,
        maxArtifactsPerTask: 1,
      },
    );
    assert.deepStrictEqual(
      resolveAgentSubtaskBudget(
        { contextWindow: 64_000, maxOutputTokens: 8_192 },
        undefined,
      ),
      {
        contextBudget: {
          contextWindow: 64_000,
          maxOutputTokens: 8_192,
        },
        maxSteps: 10,
        maxArtifactsPerTask: 4,
      },
    );
  });

  test("applies explicit per-model child overrides", () => {
    assert.deepStrictEqual(
      resolveAgentSubtaskBudget(
        { contextWindow: 64_000, maxOutputTokens: 8_192 },
        {
          contextWindow: 16_384,
          maxOutputTokens: 3_072,
          maxSteps: 14,
          maxArtifactsPerTask: 3,
        },
      ),
      {
        contextBudget: {
          contextWindow: 16_384,
          maxOutputTokens: 3_072,
        },
        maxSteps: 14,
        maxArtifactsPerTask: 3,
      },
    );
  });

  test("caps child overrides at executor and safety limits", () => {
    assert.deepStrictEqual(
      resolveAgentSubtaskBudget(
        { contextWindow: 32_768, maxOutputTokens: 4_096 },
        {
          contextWindow: 262_144,
          maxOutputTokens: 32_768,
          maxSteps: 500,
          maxArtifactsPerTask: 100,
        },
      ),
      {
        contextBudget: {
          contextWindow: 32_768,
          maxOutputTokens: 4_096,
        },
        maxSteps: 64,
        maxArtifactsPerTask: 12,
      },
    );
  });

  test("never raises a child budget above a smaller executor limit", () => {
    assert.deepStrictEqual(
      resolveAgentSubtaskBudget(
        { contextWindow: 1_024, maxOutputTokens: 128 },
        {
          contextWindow: 2_048,
          maxOutputTokens: 256,
        },
      ),
      {
        contextBudget: {
          contextWindow: 1_024,
          maxOutputTokens: 128,
        },
        maxSteps: 8,
        maxArtifactsPerTask: 1,
      },
    );
  });

  test("ignores invalid persisted values and falls back to adaptive sizing", () => {
    assert.deepStrictEqual(
      resolveAgentSubtaskBudget(
        { contextWindow: 32_768, maxOutputTokens: 4_096 },
        {
          contextWindow: Number.NaN,
          maxOutputTokens: 0,
          maxSteps: -1,
          maxArtifactsPerTask: Number.POSITIVE_INFINITY,
        },
      ),
      {
        contextBudget: {
          contextWindow: 32_768,
          maxOutputTokens: 4_096,
        },
        maxSteps: 8,
        maxArtifactsPerTask: 2,
      },
    );
  });
});
