import * as assert from "assert";
import {
  AIChatRequest,
  AIChatResponse,
  AIChatStreamEvent,
  AIProvider,
  createAIProviderError,
} from "../providers/aiProvider";
import { chatWithStream } from "../providers/chatWithStream";
import { OllamaProvider } from "../providers/ollama/ollamaProvider";
import { ModelProfile } from "../core/modelRegistry";
import { streamOpenAIChat } from "../providers/openaiCompatible/openaiChatStream";
import {
  AIProviderTelemetryCollector,
  createInstrumentedAIProvider,
} from "../providers/providerTelemetry";

const REQUEST: AIChatRequest = {
  messages: [{ role: "user", content: "Hi" }],
};

function provider(
  stream: () => AsyncGenerator<AIChatStreamEvent>,
  chat: () => Promise<AIChatResponse> = async () => ({ content: "plain" }),
): AIProvider {
  return {
    capabilities: { streaming: true },
    chat,
    streamChat: stream,
  };
}

suite("Chat streaming", () => {
  test("reports the accumulated text and returns the final response", async () => {
    const seen: string[] = [];
    const response = await chatWithStream(provider(async function* () {
      yield { type: "text-delta", delta: "Hel" };
      yield { type: "text-delta", delta: "lo" };
      yield {
        type: "completed",
        response: { content: "Hello", usage: { outputTokens: 2 } },
      };
    }), REQUEST, (text) => seen.push(text));

    assert.deepStrictEqual(seen, ["Hel", "Hello"]);
    assert.deepStrictEqual(response, {
      content: "Hello",
      usage: { outputTokens: 2 },
    });
  });

  test("uses the plain request without streaming support", async () => {
    const seen: string[] = [];
    const response = await chatWithStream({
      chat: async () => ({ content: "plain" }),
    }, REQUEST, (text) => seen.push(text));

    assert.strictEqual(response.content, "plain");
    assert.deepStrictEqual(seen, []);
  });

  test("falls back when the endpoint rejects streaming", async () => {
    const response = await chatWithStream(provider(async function* () {
      throw new Error("stream_options is not supported");
    }), REQUEST, () => undefined);

    assert.strictEqual(response.content, "plain");
  });

  test("does not restart an answer the user already sees", async () => {
    let plainCalls = 0;
    await assert.rejects(chatWithStream(provider(
      async function* () {
        yield { type: "text-delta", delta: "Partial" };
        throw new Error("connection lost");
      },
      async () => {
        plainCalls += 1;
        return { content: "plain" };
      },
    ), REQUEST, () => undefined), /connection lost/);

    assert.strictEqual(plainCalls, 0);
  });

  test("does not repeat a timeout or a rate limit", async () => {
    let plainCalls = 0;
    await assert.rejects(chatWithStream(provider(
      async function* () {
        throw createAIProviderError({
          category: "rate_limit",
          message: "Slow down",
        });
      },
      async () => {
        plainCalls += 1;
        return { content: "plain" };
      },
    ), REQUEST, () => undefined), /Slow down/);

    assert.strictEqual(plainCalls, 0);
  });

  test("Ollama reads newline-delimited chunks split across reads", async () => {
    const originalFetch = globalThis.fetch;
    let body: { stream?: boolean } = {};
    globalThis.fetch = (async (_input, init) => {
      body = JSON.parse(String(init?.body));
      const encoder = new TextEncoder();
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('{"message":{"content":"Ol"},"done":'));
          controller.enqueue(encoder.encode('false}\n{"message":{"content":"a"},"done":false}\n'));
          controller.enqueue(encoder.encode('{"message":{"content":""},"done":true,"prompt_eval_count":3,"eval_count":2}\n'));
          controller.close();
        },
      }), { status: 200 });
    }) as typeof fetch;

    try {
      const ollama = new OllamaProvider({
        id: "model",
        label: "Model",
        provider: "ollama",
      } as ModelProfile);
      const seen: string[] = [];
      const response = await chatWithStream(ollama, REQUEST, (text) => seen.push(text));

      assert.strictEqual(body.stream, true);
      assert.deepStrictEqual(seen, ["Ol", "Ola"]);
      assert.strictEqual(response.content, "Ola");
      assert.strictEqual(response.usage?.outputTokens, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("skips streaming for tools when the provider cannot stream them", async () => {
    const response = await chatWithStream(provider(async function* () {
      throw new Error("must not stream");
    }), {
      ...REQUEST,
      tools: [{ name: "x", description: "", inputSchema: {} }],
    }, () => undefined);

    assert.strictEqual(response.content, "plain");
  });

  test("rebuilds tool calls split across chunks and counts hidden output", async () => {
    const chunks = [
      { choices: [{ delta: { reasoning_content: "think" } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "nav_read", arguments: '{"pa' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'th":"a.ts"}' } }] }, finish_reason: "tool_calls" }] },
      { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
    ];
    const client = {
      chat: {
        completions: {
          create: async () => (async function* () {
            yield* chunks;
          })(),
        },
      },
    };
    const progress: number[] = [];
    const response = await chatWithStream({
      capabilities: { streaming: true, toolStreaming: true },
      chat: async () => assert.fail("plain request"),
      streamChat: (request) =>
        streamOpenAIChat(
          client as never,
          { id: "m", label: "M", provider: "deepseek" } as ModelProfile,
          request,
          1_000,
          (error) => error as Error,
        ),
    }, {
      ...REQUEST,
      tools: [{ name: "nav_read", description: "", inputSchema: {} }],
    }, () => undefined, (chars) => progress.push(chars));

    assert.deepStrictEqual(response.toolCalls, [
      { id: "c1", name: "nav_read", input: { path: "a.ts" } },
    ]);
    assert.strictEqual(response.reasoningContent, "think");
    assert.strictEqual(response.usage?.inputTokens, 7);
    assert.strictEqual(progress[progress.length - 1], 5 + 15);
  });

  test("records streamed calls in the provider telemetry", async () => {
    const collector = new AIProviderTelemetryCollector();
    const instrumented = createInstrumentedAIProvider(
      provider(async function* () {
        yield { type: "text-delta", delta: "Hi" };
        yield {
          type: "completed",
          response: { content: "Hi", usage: { inputTokens: 4 } },
        };
      }),
      collector,
      "executor",
    );

    await chatWithStream(instrumented, REQUEST, () => undefined);

    const [call] = collector.snapshot().calls;
    assert.strictEqual(call.status, "completed");
    assert.strictEqual(call.role, "executor");
    assert.strictEqual(call.usage?.inputTokens, 4);
  });
});
