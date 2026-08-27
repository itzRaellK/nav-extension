import * as assert from "assert";
import OpenAI from "openai";
import {
  buildOpenAIChatParams,
  describeOpenAIChatCompletion,
  getOpenAIChatFinishReason,
  parseOpenAIChatResponse,
} from "../providers/openaiCompatible/openaiChatProtocol";

suite("OpenAI-compatible native tool protocol", () => {
  test("maps normalized tools and tool history to Chat Completions", () => {
    const params = buildOpenAIChatParams("agent-model", 512, {}, {
      messages: [
        { role: "user", content: "Read a file" },
        {
          role: "assistant",
          content: "",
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
    } as OpenAI.Chat.Completions.ChatCompletion);

    assert.strictEqual(response.content, "");
    assert.deepStrictEqual(response.toolCalls, [
      {
        id: "call-1",
        name: "workspace.readFile",
        input: { path: "src/extension.ts" },
      },
    ]);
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
