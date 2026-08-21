import * as assert from "assert";
import OpenAI from "openai";
import {
  buildOpenAIChatParams,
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
});
