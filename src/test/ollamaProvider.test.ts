import * as assert from "assert";
import { ModelProfile } from "../core/modelRegistry";
import { isAIProviderError } from "../providers/aiProvider";
import { OllamaProvider } from "../providers/ollama/ollamaProvider";

suite("Ollama provider", () => {
  test("sends native tools and normalizes Ollama tool calls", async () => {
    const originalFetch = globalThis.fetch;
    let requestBody: Record<string, unknown> | undefined;

    globalThis.fetch = (async (_input, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          message: {
            content: "",
            tool_calls: [
              {
                function: {
                  name: "workspace.readFile",
                  arguments: { path: "src/extension.ts" },
                },
              },
            ],
          },
          done: true,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }) as typeof fetch;

    const profile: ModelProfile = {
      id: "tool-probe",
      label: "Tool Probe",
      provider: "ollama",
      capabilities: ["agent", "tool-use"],
    };

    try {
      const response = await new OllamaProvider(profile).chat({
        messages: [{ role: "user", content: "Read the extension." }],
        tools: [
          {
            name: "workspace.readFile",
            description: "Read a workspace file.",
            inputSchema: {
              type: "object",
              required: ["path"],
              properties: { path: { type: "string" } },
            },
          },
        ],
        toolChoice: "auto",
      });

      assert.strictEqual(response.content, "");
      assert.strictEqual(response.toolCalls?.[0].name, "workspace.readFile");
      assert.deepStrictEqual(response.toolCalls?.[0].input, {
        path: "src/extension.ts",
      });
      assert.strictEqual(
        ((requestBody?.tools as Array<Record<string, unknown>>)[0].type),
        "function",
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("distinguishes its request timeout from user cancellation", async () => {
    const originalFetch = globalThis.fetch;
    const originalSetTimeout = globalThis.setTimeout;

    globalThis.setTimeout = ((callback: (...args: unknown[]) => void) => {
      callback();
      return {} as NodeJS.Timeout;
    }) as typeof setTimeout;
    globalThis.fetch = (async (_input, init) => {
      if (init?.signal?.aborted) {
        const error = new Error("This operation was aborted.");
        error.name = "AbortError";
        throw error;
      }

      throw new Error("Expected the provider signal to be aborted.");
    }) as typeof fetch;

    const profile: ModelProfile = {
      id: "timeout-probe",
      label: "Timeout Probe",
      provider: "ollama",
      capabilities: ["chat"],
      timeoutMs: 180_000,
    };

    try {
      await assert.rejects(
        new OllamaProvider(profile).chat({
          messages: [{ role: "user", content: "probe" }],
        }),
        (error: unknown) => {
          assert.ok(isAIProviderError(error));
          assert.strictEqual(error.category, "timeout");
          assert.match(error.message, /Timeout Probe timed out after 180s/);
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.setTimeout = originalSetTimeout;
    }
  });
});
