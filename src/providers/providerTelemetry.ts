import {
  AIChatRequest,
  AIChatResponse,
  AIChatUsage,
  AIProvider,
  AIProviderErrorCategory,
  isAIProviderError,
} from "./aiProvider";

export interface AIProviderCallTelemetry {
  sequence: number;
  role: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  status: "completed" | "failed";
  messageCount: number;
  toolDefinitionCount: number;
  requestChars: number;
  responseChars?: number;
  usage?: AIChatUsage;
  failureCategory?: AIProviderErrorCategory;
}

export interface AIProviderTelemetryTotals {
  calls: number;
  completedCalls: number;
  failedCalls: number;
  requestChars: number;
  responseChars: number;
  providerDurationMs: number;
  usageAvailableCalls: number;
  usageUnavailableCalls: number;
  usage?: AIChatUsage;
}

export interface AIProviderTelemetrySnapshot {
  calls: AIProviderCallTelemetry[];
  totals: AIProviderTelemetryTotals;
}

export class AIProviderTelemetryCollector {
  private readonly entries: AIProviderCallTelemetry[] = [];
  private sequence = 0;

  nextSequence(): number {
    this.sequence += 1;
    return this.sequence;
  }

  record(entry: AIProviderCallTelemetry): void {
    this.entries.push({
      ...entry,
      usage: entry.usage ? { ...entry.usage } : undefined,
    });
  }

  snapshot(): AIProviderTelemetrySnapshot {
    const calls = this.entries.map((entry) => ({
      ...entry,
      usage: entry.usage ? { ...entry.usage } : undefined,
    }));
    const completed = calls.filter((entry) => entry.status === "completed");
    const usages = calls
      .map((entry) => entry.usage)
      .filter((usage): usage is AIChatUsage => Boolean(usage));

    return {
      calls,
      totals: {
        calls: calls.length,
        completedCalls: completed.length,
        failedCalls: calls.length - completed.length,
        requestChars: sum(calls.map((entry) => entry.requestChars)),
        responseChars: sum(calls.map((entry) => entry.responseChars ?? 0)),
        providerDurationMs: sum(calls.map((entry) => entry.durationMs)),
        usageAvailableCalls: usages.length,
        usageUnavailableCalls: calls.length - usages.length,
        usage: mergeUsage(usages),
      },
    };
  }
}

export function createInstrumentedAIProvider(
  provider: AIProvider,
  collector: AIProviderTelemetryCollector,
  role = "provider",
): AIProvider {
  const instrumented: AIProvider = {
    capabilities: provider.capabilities,
    supportsNativeTools: provider.supportsNativeTools,
    chat: async (request) => {
      const sequence = collector.nextSequence();
      const startedAtMs = Date.now();
      const startedAt = new Date(startedAtMs).toISOString();
      const requestMeasurement = measureAIChatRequest(request);

      try {
        const response = await provider.chat(request);
        const completedAtMs = Date.now();
        collector.record({
          sequence,
          role,
          startedAt,
          completedAt: new Date(completedAtMs).toISOString(),
          durationMs: Math.max(0, completedAtMs - startedAtMs),
          status: "completed",
          ...requestMeasurement,
          responseChars: measureAIChatResponseChars(response),
          usage: response.usage,
        });
        return response;
      } catch (error) {
        const completedAtMs = Date.now();
        collector.record({
          sequence,
          role,
          startedAt,
          completedAt: new Date(completedAtMs).toISOString(),
          durationMs: Math.max(0, completedAtMs - startedAtMs),
          status: "failed",
          ...requestMeasurement,
          failureCategory: isAIProviderError(error)
            ? error.category
            : "unknown",
          usage: isAIProviderError(error) ? error.usage : undefined,
        });
        throw error;
      }
    },
  };

  if (provider.streamChat) {
    instrumented.streamChat = provider.streamChat.bind(provider);
  }

  if (provider.warmup) {
    instrumented.warmup = provider.warmup.bind(provider);
  }

  return instrumented;
}

export function measureAIChatRequest(request: AIChatRequest): {
  messageCount: number;
  toolDefinitionCount: number;
  requestChars: number;
} {
  const normalized = {
    messages: request.messages,
    tools: request.tools,
    toolChoice: request.toolChoice,
    parallelToolCalls: request.parallelToolCalls,
    allowEmptyResponse: request.allowEmptyResponse,
    latencyPreference: request.latencyPreference,
  };

  return {
    messageCount: request.messages.length,
    toolDefinitionCount: request.tools?.length ?? 0,
    requestChars: JSON.stringify(normalized).length,
  };
}

function measureAIChatResponseChars(response: AIChatResponse): number {
  return JSON.stringify({
    content: response.content,
    reasoningContent: response.reasoningContent,
    toolCalls: response.toolCalls,
  }).length;
}

function mergeUsage(usages: AIChatUsage[]): AIChatUsage | undefined {
  if (!usages.length) {
    return undefined;
  }

  const result: AIChatUsage = {};

  for (const key of [
    "inputTokens",
    "outputTokens",
    "totalTokens",
    "cachedInputTokens",
    "cacheMissInputTokens",
    "reasoningTokens",
  ] as const) {
    const values = usages
      .map((usage) => usage[key])
      .filter((value): value is number => value !== undefined);

    if (values.length) {
      result[key] = sum(values);
    }
  }

  return result;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
