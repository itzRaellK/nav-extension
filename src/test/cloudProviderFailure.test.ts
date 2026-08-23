import * as assert from "assert";
import { ModelProfile } from "../core/modelRegistry";
import { isAIProviderError } from "../providers/aiProvider";
import { NvidiaProvider } from "../providers/nvidia/nvidiaProvider";
import { OpenAICompatibleProvider } from "../providers/openaiCompatible/openaiCompatibleProvider";

suite("Cloud provider failure normalization", () => {
  test("normalizes NVIDIA rate limits from the provider client", async () => {
    const calls: string[] = [];

    await withMockFetch(
      async (input) => {
        calls.push(String(input));
        return createJsonResponse(
          429,
          {
            status: 429,
            title: "Too Many Requests",
          },
          {
            "retry-after": "2",
          },
        );
      },
      async () => {
        const provider = new NvidiaProvider("test-key", {
          id: "nvidia/test-model",
          label: "NVIDIA Test",
          provider: "nvidia",
          capabilities: ["chat"],
          timeoutMs: 1_000,
        });

        await assert.rejects(
          () => provider.chat({
            messages: [{ role: "user", content: "hello" }],
          }),
          (error: unknown) => {
            assert.ok(isAIProviderError(error));
            assert.strictEqual(error.category, "rate_limit");
            assert.strictEqual(error.provider, "nvidia");
            assert.strictEqual(error.model, "nvidia/test-model");
            assert.strictEqual(error.statusCode, 429);
            assert.strictEqual(error.retryAfterMs, 2_000);
            return true;
          },
        );
      },
    );

    assert.ok(
      calls.some((url) => url.includes("integrate.api.nvidia.com")),
      "NVIDIA provider did not call the expected base URL.",
    );
  });

  test("normalizes OpenAI-compatible auth failures from the provider client", async () => {
    const profile: ModelProfile = {
      id: "compatible-model",
      label: "Compatible Test",
      provider: "test-compatible",
      capabilities: ["chat"],
      endpoint: "https://compatible.test/v1",
      timeoutMs: 1_000,
    };

    await withMockFetch(
      async () =>
        createJsonResponse(401, {
          error: {
            message: "Invalid API key",
            type: "invalid_request_error",
          },
        }),
      async () => {
        const provider = new OpenAICompatibleProvider("test-key", profile);

        await assert.rejects(
          () => provider.chat({
            messages: [{ role: "user", content: "hello" }],
          }),
          (error: unknown) => {
            assert.ok(isAIProviderError(error));
            assert.strictEqual(error.category, "auth");
            assert.strictEqual(error.provider, "test-compatible");
            assert.strictEqual(error.model, "compatible-model");
            assert.strictEqual(error.statusCode, 401);
            assert.match(error.message, /authentication failed/i);
            return true;
          },
        );
      },
    );
  });
});

async function withMockFetch(
  fetchImplementation: typeof fetch,
  testBody: () => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = fetchImplementation;

  try {
    await testBody();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function createJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      ...headers,
    },
  });
}
