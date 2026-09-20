import * as assert from "assert";
import {
  AIChatRequest,
  AIProvider,
  createAIProviderError,
} from "../providers/aiProvider";
import {
  AIProviderTelemetryCollector,
  createInstrumentedAIProvider,
  measureAIChatRequest,
} from "../providers/providerTelemetry";

suite("Provider telemetry", () => {
  test("aggregates safe structural request metrics and normalized usage", async () => {
    const collector = new AIProviderTelemetryCollector();
    const provider: AIProvider = {
      capabilities: {
        nativeTools: true,
        usageMetrics: true,
      },
      async chat() {
        return {
          content: "done",
          usage: {
            inputTokens: 20,
            outputTokens: 5,
            totalTokens: 25,
            cachedInputTokens: 8,
          },
        };
      },
    };
    const instrumented = createInstrumentedAIProvider(
      provider,
      collector,
      "executor",
    );
    const request: AIChatRequest = {
      messages: [{ role: "user", content: "private prompt value" }],
      tools: [{
        name: "workspace.readFile",
        description: "Read",
        inputSchema: { type: "object" },
      }],
    };

    await instrumented.chat(request);
    await instrumented.chat({
      messages: [{ role: "user", content: "second private value" }],
    });

    const snapshot = collector.snapshot();
    assert.strictEqual(snapshot.totals.calls, 2);
    assert.strictEqual(snapshot.totals.completedCalls, 2);
    assert.strictEqual(snapshot.totals.failedCalls, 0);
    assert.strictEqual(snapshot.totals.usageAvailableCalls, 2);
    assert.strictEqual(snapshot.totals.usageUnavailableCalls, 0);
    assert.deepStrictEqual(snapshot.totals.usage, {
      inputTokens: 40,
      outputTokens: 10,
      totalTokens: 50,
      cachedInputTokens: 16,
    });
    assert.strictEqual(
      snapshot.calls[0].requestChars,
      measureAIChatRequest(request).requestChars,
    );
    assert.ok(snapshot.totals.requestChars > 0);
    assert.ok(snapshot.totals.responseChars > 0);
    assert.strictEqual(snapshot.calls[0].role, "executor");
    assert.strictEqual(instrumented.capabilities?.nativeTools, true);
    assert.doesNotMatch(JSON.stringify(snapshot), /private prompt value/);
    assert.doesNotMatch(JSON.stringify(snapshot), /second private value/);
  });

  test("records failed calls without swallowing categorized errors", async () => {
    const collector = new AIProviderTelemetryCollector();
    const expected = createAIProviderError({
      category: "rate_limit",
      message: "Try later.",
    });
    const provider: AIProvider = {
      async chat() {
        throw expected;
      },
    };
    const instrumented = createInstrumentedAIProvider(provider, collector);

    await assert.rejects(
      instrumented.chat({
        messages: [{ role: "user", content: "do work" }],
      }),
      (error: unknown) => error === expected,
    );

    const snapshot = collector.snapshot();
    assert.strictEqual(snapshot.totals.calls, 1);
    assert.strictEqual(snapshot.totals.completedCalls, 0);
    assert.strictEqual(snapshot.totals.failedCalls, 1);
    assert.strictEqual(snapshot.totals.usageAvailableCalls, 0);
    assert.strictEqual(snapshot.totals.usageUnavailableCalls, 1);
    assert.strictEqual(snapshot.calls[0].failureCategory, "rate_limit");
    assert.strictEqual(snapshot.totals.usage, undefined);
  });

  test("aggregates usage from a received response that fails after transport", async () => {
    const collector = new AIProviderTelemetryCollector();
    const expected = createAIProviderError({
      category: "invalid_tool_arguments",
      message: "Invalid tool arguments.",
      usage: {
        inputTokens: 20,
        outputTokens: 5,
        totalTokens: 25,
        cachedInputTokens: 8,
        cacheMissInputTokens: 12,
        reasoningTokens: 3,
      },
    });
    const provider: AIProvider = {
      async chat() {
        throw expected;
      },
    };
    const instrumented = createInstrumentedAIProvider(provider, collector);

    await assert.rejects(
      instrumented.chat({ messages: [{ role: "user", content: "do work" }] }),
      (error: unknown) => error === expected,
    );

    const snapshot = collector.snapshot();
    assert.strictEqual(snapshot.totals.calls, 1);
    assert.strictEqual(snapshot.totals.completedCalls, 0);
    assert.strictEqual(snapshot.totals.failedCalls, 1);
    assert.strictEqual(snapshot.totals.usageAvailableCalls, 1);
    assert.strictEqual(snapshot.totals.usageUnavailableCalls, 0);
    assert.deepStrictEqual(snapshot.calls[0].usage, expected.usage);
    assert.deepStrictEqual(snapshot.totals.usage, expected.usage);
  });

  test("marks completed calls without usage as unavailable instead of zero", async () => {
    const collector = new AIProviderTelemetryCollector();
    const provider: AIProvider = {
      async chat() {
        return { content: "done" };
      },
    };
    const instrumented = createInstrumentedAIProvider(provider, collector);

    await instrumented.chat({
      messages: [{ role: "user", content: "do work" }],
    });

    const snapshot = collector.snapshot();
    assert.strictEqual(snapshot.totals.usageAvailableCalls, 0);
    assert.strictEqual(snapshot.totals.usageUnavailableCalls, 1);
    assert.strictEqual(snapshot.totals.usage, undefined);
  });
});
