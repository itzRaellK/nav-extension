import * as assert from "assert";
import { isAIProviderError } from "../providers/aiProvider";
import OpenAI from "openai";
import {
  buildOpenAIChatParams,
  describeOpenAIChatCompletion,
  getOpenAIChatFinishReason,
  parseOpenAIChatResponse,
  toOpenAIToolName,
} from "../providers/openaiCompatible/openaiChatProtocol";

suite("OpenAI-compatible native tool protocol", () => {
  test("rejects malformed or truncated arguments with safe diagnostics and original tool names", () => {
    for (const [argumentsText, finishReason, reason] of [
      ['{"content":"private file text\n"}', "tool_calls", "invalid JSON"],
      ['{"path":"index.html"}', "length", "truncated"],
      ['{"content":"unfinished', "length", "truncated"],
      ['[]', "tool_calls", "non-object"],
    ]) {
      assert.throws(() => parseOpenAIChatResponse({ model: "test", choices: [{
        finish_reason: finishReason,
        message: { content: null, tool_calls: [{ id: "bad", type: "function", function: {
          name: toOpenAIToolName("workspace.createFile"), arguments: argumentsText,
        } }] },
      }], usage: {
        prompt_tokens: 20,
        completion_tokens: 5,
        total_tokens: 25,
        prompt_cache_hit_tokens: 8,
        prompt_cache_miss_tokens: 12,
        completion_tokens_details: { reasoning_tokens: 3 },
      } } as unknown as OpenAI.Chat.Completions.ChatCompletion, {
        messages: [], tools: [{ name: "workspace.createFile", description: "Create", inputSchema: {} }],
      }), (error: unknown) => {
        assert.ok(isAIProviderError(error));
        assert.strictEqual(error.category, "invalid_tool_arguments");
        assert.ok(error.message.startsWith("workspace.createFile returned " + reason));
        assert.ok(error.message.includes("finish_reason=" + finishReason));
        assert.ok(!error.message.includes("private file text"));
        assert.deepStrictEqual(error.usage, {
          inputTokens: 20,
          outputTokens: 5,
          totalTokens: 25,
          cachedInputTokens: 8,
          cacheMissInputTokens: 12,
          reasoningTokens: 3,
        });
        return true;
      });
    }
  });
  test("maps normalized tools and tool history to Chat Completions", () => {
    const params = buildOpenAIChatParams("agent-model", 512, {}, {
      messages: [
        { role: "user", content: "Read a file" },
        {
          role: "assistant",
          content: "",
          reasoningContent: "transport-only reasoning",
          toolCalls: [
            {
              id: "call-1",
              name: "workspace.readFile",
              input: { path: "src/extension.ts" },
            },
          ],
        },
        {
          role: "tool",
          content: "file contents",
          name: "workspace.readFile",
          toolCallId: "call-1",
        },
      ],
      tools: [
        {
          name: "workspace.readFile",
          description: "Read a file",
          inputSchema: { type: "object" },
        },
      ],
      toolChoice: "auto",
      parallelToolCalls: false,
    });

    assert.strictEqual(params.tool_choice, "auto");
    assert.strictEqual(params.parallel_tool_calls, false);
    assert.strictEqual(params.tools?.[0].type, "function");
    assert.strictEqual(params.messages[1].role, "assistant");
    assert.strictEqual(params.messages[2].role, "tool");
    const tool = params.tools?.[0];
    assert.ok(tool?.type === "function");
    assert.match(tool.function.name, /^[a-zA-Z0-9_-]{1,64}$/);
    assert.notStrictEqual(tool.function.name, "workspace.readFile");
    const history = params.messages[1] as OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam;
    assert.strictEqual(
      (history as OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam & {
        reasoning_content?: string;
      }).reasoning_content,
      "transport-only reasoning",
    );
    const call = history.tool_calls?.[0];
    assert.ok(call?.type === "function");
    assert.strictEqual(call.function.name, tool.function.name);
  });

  test("blocks incomplete DeepSeek thinking tool history before transport", () => {
    const request = {
      messages: [
        { role: "user" as const, content: "Read a file" },
        {
          role: "assistant" as const,
          content: "",
          toolCalls: [{
            id: "call-1",
            name: "workspace.readFile",
            input: { path: "src/extension.ts" },
          }],
        },
        {
          role: "tool" as const,
          content: "file contents",
          toolCallId: "call-1",
        },
      ],
      tools: [{
        name: "workspace.readFile",
        description: "Read a file",
        inputSchema: { type: "object" },
      }],
    };

    assert.throws(
      () => buildOpenAIChatParams(
        "deepseek-v4-flash",
        512,
        {},
        request,
        { provider: "deepseek" },
      ),
      /missing reasoning_content; the request was not sent/,
    );

    assert.doesNotThrow(() => buildOpenAIChatParams(
      "deepseek-v4-flash",
      512,
      { thinking: { type: "disabled" } },
      request,
      { provider: "deepseek" },
    ));
  });

  test("keeps transport aliases stable, distinct and reversible for tools and paged history", () => {
    const names = ["workspace.readFile", "workspace_readFile", "nav_reserved", "mcp." + "x".repeat(100)];
    const encoded = names.map(toOpenAIToolName);
    assert.strictEqual(new Set(encoded).size, names.length);
    for (const name of encoded) { assert.match(name, /^[a-zA-Z0-9_-]{1,64}$/); }
    assert.strictEqual(toOpenAIToolName("get_weather"), "get_weather");
    const response = parseOpenAIChatResponse({
      choices: [{ message: { content: null, tool_calls: names.map((name, i) => ({
        id: String(i), type: "function", function: { name: encoded[i], arguments: "{}" },
      })) } }],
    } as OpenAI.Chat.Completions.ChatCompletion, {
      tools: names.slice(0, 2).map((name) => ({ name, description: "test", inputSchema: {} })),
      messages: [{ role: "assistant", content: "", toolCalls: names.slice(2).map((name) => ({ id: name, name, input: {} })) }],
    });
    assert.deepStrictEqual(response.toolCalls?.map((call) => call.name), names);
  });

  test("applies fast DeepSeek thinking defaults without overriding user options", () => {
    const params = buildOpenAIChatParams("deepseek-v4-pro", 512, {
      temperature: 0.2,
    }, {
      messages: [{ role: "user", content: "Draft fast" }],
      latencyPreference: "fast",
    }, {
      provider: "deepseek",
    }) as unknown as Record<string, unknown>;

    assert.deepStrictEqual(params.thinking, {
      type: "disabled",
    });

    const overridden = buildOpenAIChatParams("deepseek-v4-pro", 512, {
      thinking: {
        type: "enabled",
      },
    }, {
      messages: [{ role: "user", content: "Think harder" }],
      latencyPreference: "fast",
    }, {
      provider: "deepseek",
    }) as unknown as Record<string, unknown>;

    assert.deepStrictEqual(overridden.thinking, {
      type: "enabled",
    });
  });

  test("applies fast GLM 5.3 reasoning effort without overriding user options", () => {
    const params = buildOpenAIChatParams("glm-5.3-flash", 512, {
      temperature: 0.2,
    }, {
      messages: [{ role: "user", content: "Commit quickly" }],
      latencyPreference: "fast",
    }, {
      provider: "openai",
    }) as unknown as Record<string, unknown>;

    assert.strictEqual(params.reasoning_effort, "low");

    const overridden = buildOpenAIChatParams("glm-5.3-flash", 512, {
      reasoning_effort: "high",
    }, {
      messages: [{ role: "user", content: "Think harder" }],
      latencyPreference: "fast",
    }, {
      provider: "openai",
    }) as unknown as Record<string, unknown>;

    assert.strictEqual(overridden.reasoning_effort, "high");
  });

  test("normalizes function calls returned by compatible providers", () => {
    const response = parseOpenAIChatResponse({
      id: "completion-1",
      object: "chat.completion",
      created: 1,
      model: "agent-model",
      choices: [
        {
          index: 0,
          finish_reason: "tool_calls",
          logprobs: null,
          message: {
            role: "assistant",
            content: null,
            refusal: null,
            annotations: [],
            reasoning_content: "transport-only reasoning",
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: {
                  name: "workspace.readFile",
                  arguments: '{"path":"src/extension.ts"}',
                },
              },
            ],
          },
        },
      ],
      usage: undefined,
    } as unknown as OpenAI.Chat.Completions.ChatCompletion);

    assert.strictEqual(response.content, "");
    assert.strictEqual(response.reasoningContent, "transport-only reasoning");
    assert.deepStrictEqual(response.toolCalls, [
      {
        id: "call-1",
        name: "workspace.readFile",
        input: { path: "src/extension.ts" },
      },
    ]);
  });

  test("normalizes standard and DeepSeek cache usage without inventing missing values", () => {
    const response = parseOpenAIChatResponse({
      model: "deepseek-v4-flash",
      choices: [{
        finish_reason: "stop",
        message: { content: "done" },
      }],
      usage: {
        prompt_tokens: 120,
        completion_tokens: 30,
        total_tokens: 150,
        prompt_cache_hit_tokens: 80,
        prompt_cache_miss_tokens: 40,
        completion_tokens_details: {
          reasoning_tokens: 12,
        },
      },
    } as unknown as OpenAI.Chat.Completions.ChatCompletion);

    assert.deepStrictEqual(response.usage, {
      inputTokens: 120,
      outputTokens: 30,
      totalTokens: 150,
      cachedInputTokens: 80,
      cacheMissInputTokens: 40,
      reasoningTokens: 12,
    });

    const unavailable = parseOpenAIChatResponse({
      model: "compatible-model",
      choices: [{
        finish_reason: "stop",
        message: { content: "done" },
      }],
    } as unknown as OpenAI.Chat.Completions.ChatCompletion);
    assert.strictEqual(unavailable.usage, undefined);
  });

  test("describes empty compatible provider responses", () => {
    const completion = {
      id: "completion-empty",
      object: "chat.completion",
      created: 1,
      model: "deepseek-v4-pro",
      choices: [
        {
          index: 0,
          finish_reason: "length",
          logprobs: null,
          message: {
            role: "assistant",
            content: null,
            refusal: null,
            annotations: [],
            reasoning_content: "internal reasoning tokens",
          },
        },
      ],
      usage: undefined,
    } as unknown as OpenAI.Chat.Completions.ChatCompletion;

    assert.strictEqual(getOpenAIChatFinishReason(completion), "length");
    assert.match(describeOpenAIChatCompletion(completion), /finish_reason=length/);
    assert.match(describeOpenAIChatCompletion(completion), /content_chars=0/);
    assert.match(
      describeOpenAIChatCompletion(completion),
      /reasoning_content_chars=25/,
    );
  });
});
