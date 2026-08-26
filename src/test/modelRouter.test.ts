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

  test("returns ordered fallback candidates for automatic routing", () => {
    const routes = new ModelRouter().routes(
      "agent",
      [
        {
          id: "rate-limited",
          label: "Rate Limited",
          provider: "nvidia",
          capabilities: ["chat", "agent"],
        },
        {
          id: "fallback-super",
          label: "Fallback Super",
          provider: "nvidia",
          capabilities: ["chat", "agent", "tool-use"],
        },
        {
          id: "chat-only",
          label: "Chat Only",
          provider: "nvidia",
          capabilities: ["chat"],
        },
      ],
      undefined,
      "cloud",
    );

    assert.deepStrictEqual(
      routes.map((route) => route.profile.id),
      ["rate-limited", "fallback-super"],
    );
  });

  test("skips unavailable models during routing", () => {
    const route = new ModelRouter().route(
      "agent",
      [
        {
          id: "disabled-agent",
          label: "Disabled Agent",
          provider: "openai",
          capabilities: ["chat", "agent", "tool-use"],
          status: "unavailable",
        },
        {
          id: "enabled-agent",
          label: "Enabled Agent",
          provider: "openai",
          capabilities: ["chat", "agent", "tool-use"],
        },
      ],
      undefined,
      "cloud",
    );

    assert.strictEqual(route.profile.id, "enabled-agent");
    assert.throws(
      () => new ModelRouter().route(
        "agent",
        [
          {
            id: "disabled-agent",
            label: "Disabled Agent",
            provider: "openai",
            capabilities: ["chat", "agent", "tool-use"],
            status: "unavailable",
          },
        ],
        { id: "disabled-agent", provider: "openai" },
      ),
      /unavailable for agent/,
    );
  });

  test("expands explicitly selected models only to same-provider fallbacks", () => {
    const routes = new ModelRouter().routes(
      "agent",
      [
        {
          id: "selected",
          label: "Selected",
          provider: "nvidia",
          capabilities: ["chat", "agent"],
        },
        {
          id: "same-provider",
          label: "Same Provider",
          provider: "nvidia",
          capabilities: ["chat", "agent", "tool-use"],
        },
        {
          id: "other-provider",
          label: "Other Provider",
          provider: "openai",
          capabilities: ["chat", "agent"],
        },
      ],
      {
        id: "selected",
        provider: "nvidia",
      },
      "any",
    );

    assert.deepStrictEqual(
      routes.map((route) => route.profile.id),
      ["selected", "same-provider"],
    );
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

  test("prefers dedicated shadow models before coder/chat fallbacks", () => {
    const routes = new ModelRouter().routes(
      "shadow",
      [
        {
          id: "general-chat",
          label: "General Chat",
          provider: "ollama",
          capabilities: ["chat"],
        },
        {
          id: "plain-coder",
          label: "Plain Coder",
          provider: "ollama",
          capabilities: ["chat", "coder"],
        },
        {
          id: "shadow-tutor",
          label: "Shadow Tutor",
          provider: "ollama",
          capabilities: ["chat", "coder", "shadow"],
        },
      ],
      undefined,
      "local",
    );

    assert.deepStrictEqual(
      routes.map((route) => route.profile.id),
      ["shadow-tutor", "plain-coder", "general-chat"],
    );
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

  test("builds agent role routes from existing capabilities", () => {
    const routes = new ModelRouter().agentRoleRoutes(
      [
        {
          id: "fast-agent",
          label: "Fast Agent",
          provider: "ollama",
          capabilities: ["agent", "coder"],
        },
        {
          id: "smart-reviewer",
          label: "Smart Reviewer",
          provider: "ollama",
          capabilities: ["chat", "review", "reasoning"],
          contextWindow: 65_536,
          maxTokens: 8192,
        },
        {
          id: "cloud-reviewer",
          label: "Cloud Reviewer",
          provider: "nvidia",
          capabilities: ["review", "reasoning"],
          contextWindow: 131_072,
          maxTokens: 8192,
        },
      ],
      undefined,
      "local",
    );

    assert.strictEqual(routes.executorRoutes[0].profile.id, "fast-agent");
    assert.strictEqual(routes.plannerRoute.profile.id, "smart-reviewer");
    assert.strictEqual(routes.reviewerRoute.profile.id, "smart-reviewer");
  });

  test("keeps automatic agent role routing in the executor runtime", () => {
    const routes = new ModelRouter().agentRoleRoutes(
      [
        {
          id: "local-agent",
          label: "Local Agent",
          provider: "ollama",
          capabilities: ["agent"],
        },
        {
          id: "cloud-reviewer",
          label: "Cloud Reviewer",
          provider: "nvidia",
          capabilities: ["review", "reasoning"],
          contextWindow: 131_072,
          maxTokens: 8192,
        },
      ],
      undefined,
      "any",
    );

    assert.strictEqual(routes.executorRoutes[0].profile.id, "local-agent");
    assert.strictEqual(routes.plannerRoute.profile.id, "local-agent");
    assert.strictEqual(routes.reviewerRoute.profile.id, "local-agent");
  });

  test("does not switch away from a capable local executor for role passes", () => {
    const routes = new ModelRouter().agentRoleRoutes(
      [
        {
          id: "qwen-coder-7b",
          label: "Qwen Coder 7B",
          provider: "ollama",
          capabilities: [
            "chat",
            "coder",
            "agent",
            "review",
            "reasoning",
            "tool-use",
          ],
          contextWindow: 8_192,
          maxTokens: 2_048,
        },
        {
          id: "experimental-4b",
          label: "Experimental 4B",
          provider: "ollama",
          capabilities: ["chat", "agent", "review", "reasoning", "tool-use"],
          contextWindow: 8_192,
          maxTokens: 2_048,
        },
      ],
      { id: "qwen-coder-7b", provider: "ollama" },
      "local",
    );

    assert.strictEqual(routes.plannerRoute.profile.id, "qwen-coder-7b");
    assert.strictEqual(routes.reviewerRoute.profile.id, "qwen-coder-7b");
  });
});
