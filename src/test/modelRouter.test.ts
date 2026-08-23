import * as assert from "assert";
import {
  getModelRuntimeKind,
  ModelRouter,
} from "../core/modelRouter";
import { ModelProfile } from "../core/modelRegistry";

suite("Model router", () => {
  const models: ModelProfile[] = [
    {
      id: "local-coder",
      label: "Local Coder",
      provider: "ollama",
      capabilities: ["chat", "coder", "agent"],
    },
    {
      id: "cloud-coder",
      label: "Cloud Coder",
      provider: "nvidia",
      capabilities: ["chat", "coder", "agent", "tool-use"],
    },
    {
      id: "cloud-chat",
      label: "Cloud Chat",
      provider: "openai",
      capabilities: ["chat"],
    },
  ];

  test("classifies Ollama as local and other providers as cloud", () => {
    assert.strictEqual(getModelRuntimeKind(models[0]), "local");
    assert.strictEqual(getModelRuntimeKind(models[1]), "cloud");
    assert.strictEqual(getModelRuntimeKind(models[2]), "cloud");
  });

  test("prefers cloud models when automatic routing is set to cloud", () => {
    const route = new ModelRouter().route(
      "coder",
      models,
      undefined,
      "cloud",
    );

    assert.strictEqual(route.intent, "coder");
    assert.strictEqual(route.profile.id, "cloud-coder");
  });

  test("prefers local models when automatic routing is set to local", () => {
    const route = new ModelRouter().route(
      "coder",
      models,
      undefined,
      "local",
    );

    assert.strictEqual(route.intent, "coder");
    assert.strictEqual(route.profile.id, "local-coder");
  });

  test("does not silently cross runtime preference boundaries", () => {
    assert.throws(
      () => new ModelRouter().route(
        "review",
        [
          {
            id: "local-chat",
            label: "Local Chat",
            provider: "ollama",
            capabilities: ["chat"],
          },
        ],
        undefined,
        "cloud",
      ),
      /No configured available cloud model/,
    );
  });
});
