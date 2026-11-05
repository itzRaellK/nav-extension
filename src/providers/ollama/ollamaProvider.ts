import {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  AIChatStreamEvent,
  AIMessage,
  AIToolCall,
  createAIProviderError,
  NativeToolCallingUnsupportedError,
} from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";

const DEFAULT_OLLAMA_ENDPOINT = "http://localhost:11434";
const DEFAULT_REQUEST_TIMEOUT_MS = 180_000;

interface OllamaChatResponse {
  message?: {
    content?: string;
    thinking?: string;
    tool_calls?: Array<{
      id?: string;
      function?: {
        name?: string;
        arguments?: unknown;
      };
    }>;
  };
  response?: string;
  error?: string;
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
}

type OllamaToolCall = NonNullable<
  NonNullable<OllamaChatResponse["message"]>["tool_calls"]
>[number];

type OllamaRequestOptions = Record<string, unknown> & {
  keep_alive?: string | number;
  think?: boolean | "low" | "medium" | "high" | "max";
};

export class OllamaProvider implements AIProvider {
  readonly capabilities = {
    nativeTools: true,
    streaming: true,
    structuredOutput: false,
    usageMetrics: true,
    warmup: false,
    cancellation: true,
  } as const;
  readonly supportsNativeTools = true;

  constructor(private readonly modelProfile: ModelProfile) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    const timeoutMs = Math.max(
      this.modelProfile.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      DEFAULT_REQUEST_TIMEOUT_MS,
    );
    const abortController = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, timeoutMs);

    if (request.signal) {
      request.signal.addEventListener("abort", () => abortController.abort(), {
        once: true,
      });
    }

    try {
      const requestOptions = this.getRequestOptions();
      const response = await fetch(
        `${this.getEndpoint().replace(/\/$/, "")}/api/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: this.modelProfile.id,
            messages: request.messages.map(toOllamaMessage),
            stream: false,
            think: requestOptions.think,
            keep_alive: requestOptions.keepAlive,
            options: requestOptions.options,
            ...(request.tools?.length
              ? {
                  tools: request.tools.map((tool) => ({
                    type: "function",
                    function: {
                      name: tool.name,
                      description: tool.description,
                      parameters: tool.inputSchema,
                    },
                  })),
                }
              : {}),
          }),
          signal: abortController.signal,
        },
      );

      const payload = (await response.json()) as OllamaChatResponse;

      if (!response.ok) {
        if (
          request.tools?.length &&
          /does not support tools|tool(?:s| calling)? (?:are |is )?not supported/i.test(
            payload.error ?? "",
          )
        ) {
          throw new NativeToolCallingUnsupportedError(
            `${this.modelProfile.label} does not support native tool calling.`,
            {
              provider: "ollama",
              model: this.modelProfile.id,
              statusCode: response.status,
            },
          );
        }

        throw createAIProviderError({
          category: response.status === 429 ? "rate_limit" : "unknown",
          message:
            payload.error ||
            `${this.modelProfile.label} returned HTTP ${response.status}.`,
          provider: "ollama",
          model: this.modelProfile.id,
          statusCode: response.status,
        });
      }

      const content = payload.message?.content ?? payload.response;
      const toolCalls = normalizeOllamaToolCalls(payload.message?.tool_calls);

      if (!content && request.allowEmptyResponse && payload.done !== false) {
        return {
          content: "OK",
          usage: normalizeOllamaUsage(payload),
        };
      }

      if (!content && !toolCalls.length) {
        throw createAIProviderError({
          category: "empty_response",
          message: `${this.modelProfile.label} returned an empty response.`,
          provider: "ollama",
          model: this.modelProfile.id,
        });
      }

      return {
        content: content ?? "",
        toolCalls: toolCalls.length ? toolCalls : undefined,
        usage: normalizeOllamaUsage(payload),
      };
    } catch (error) {
      throw this.normalizeProviderError(error, timeoutMs, timedOut);
    } finally {
      clearTimeout(timeout);
    }
  }

  async *streamChat(request: AIChatRequest): AsyncGenerator<AIChatStreamEvent> {
    const timeoutMs = Math.max(
      this.modelProfile.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      DEFAULT_REQUEST_TIMEOUT_MS,
    );
    const abortController = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, timeoutMs);
    request.signal?.addEventListener("abort", () => abortController.abort(), {
      once: true,
    });

    let content = "";
    let finalPayload: OllamaChatResponse | undefined;
    try {
      const requestOptions = this.getRequestOptions();
      const response = await fetch(
        `${this.getEndpoint().replace(/\/$/, "")}/api/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: this.modelProfile.id,
            messages: request.messages.map(toOllamaMessage),
            stream: true,
            think: requestOptions.think,
            keep_alive: requestOptions.keepAlive,
            options: requestOptions.options,
          }),
          signal: abortController.signal,
        },
      );

      if (!response.ok || !response.body) {
        throw createAIProviderError({
          category: response.status === 429 ? "rate_limit" : "unknown",
          message:
            `${this.modelProfile.label} returned HTTP ${response.status}.`,
          provider: "ollama",
          model: this.modelProfile.id,
          statusCode: response.status,
        });
      }

      for await (const payload of readOllamaStream(response.body)) {
        if (payload.error) {
          throw createAIProviderError({
            category: "unknown",
            message: payload.error,
            provider: "ollama",
            model: this.modelProfile.id,
          });
        }
        const delta = payload.message?.content;
        if (delta) {
          content += delta;
          yield { type: "text-delta", delta };
        }
        if (payload.done) {
          finalPayload = payload;
        }
      }
    } catch (error) {
      throw this.normalizeProviderError(error, timeoutMs, timedOut);
    } finally {
      clearTimeout(timeout);
    }

    if (!content) {
      throw createAIProviderError({
        category: "empty_response",
        message: `${this.modelProfile.label} returned an empty response.`,
        provider: "ollama",
        model: this.modelProfile.id,
      });
    }

    yield {
      type: "completed",
      response: {
        content,
        usage: finalPayload ? normalizeOllamaUsage(finalPayload) : undefined,
      },
    };
  }

  private getEndpoint(): string {
    return this.modelProfile.endpoint || DEFAULT_OLLAMA_ENDPOINT;
  }

  private getRequestOptions(): {
    think: boolean | "low" | "medium" | "high" | "max";
    keepAlive: string | number;
    options: Record<string, unknown>;
  } {
    const {
      think = false,
      keep_alive: keepAlive = "10m",
      ...options
    } = (this.modelProfile.requestOptions ?? {}) as OllamaRequestOptions;
    const numCtx = getPositiveInteger(options.num_ctx) ??
      getPositiveInteger(this.modelProfile.contextWindow);

    return {
      think,
      keepAlive,
      options: {
        ...options,
        num_ctx: numCtx,
        num_predict:
          options.num_predict ?? this.modelProfile.maxTokens ?? undefined,
      },
    };
  }

  private normalizeProviderError(
    error: unknown,
    timeoutMs: number,
    timedOut: boolean,
  ): Error {
    if (error instanceof NativeToolCallingUnsupportedError) {
      return error;
    }

    if (error instanceof Error && "category" in error) {
      return error;
    }

    if (timedOut) {
      return createAIProviderError({
        category: "timeout",
        message: `${this.modelProfile.label} timed out after ${Math.round(
          timeoutMs / 1000,
        )}s.`,
        provider: "ollama",
        model: this.modelProfile.id,
        cause: error,
      });
    }

    if (error instanceof Error) {
      if (/abort|cancel/i.test(error.name) || /abort|cancel/i.test(error.message)) {
        return createAIProviderError({
          category: "canceled",
          message: "Request canceled.",
          provider: "ollama",
          model: this.modelProfile.id,
          cause: error,
        });
      }

      if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(error.message)) {
        return createAIProviderError({
          category: "network",
          message: `Ollama is not reachable at ${this.getEndpoint()}. Start Ollama and try again.`,
          provider: "ollama",
          model: this.modelProfile.id,
          cause: error,
        });
      }

      if (/timeout|timed out/i.test(error.message)) {
        return createAIProviderError({
          category: "timeout",
          message: `${this.modelProfile.label} timed out after ${Math.round(
            timeoutMs / 1000,
          )}s.`,
          provider: "ollama",
          model: this.modelProfile.id,
          cause: error,
        });
      }

      return createAIProviderError({
        category: "unknown",
        message: error.message,
        provider: "ollama",
        model: this.modelProfile.id,
        cause: error,
      });
    }

    return createAIProviderError({
      category: "unknown",
      message: `${this.modelProfile.label} request failed.`,
      provider: "ollama",
      model: this.modelProfile.id,
      cause: error,
    });
  }
}

async function* readOllamaStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<OllamaChatResponse> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    buffer += value ? decoder.decode(value, { stream: true }) : "";
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) {
        yield JSON.parse(line) as OllamaChatResponse;
      }
    }
    if (done) {
      return;
    }
  }
}

function normalizeOllamaUsage(
  payload: OllamaChatResponse,
): AIChatResponse["usage"] {
  const inputTokens = getPositiveOrZeroInteger(payload.prompt_eval_count);
  const outputTokens = getPositiveOrZeroInteger(payload.eval_count);

  if (inputTokens === undefined && outputTokens === undefined) {
    return undefined;
  }

  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens !== undefined && outputTokens !== undefined
      ? inputTokens + outputTokens
      : undefined,
  };
}

function getPositiveOrZeroInteger(value: unknown): number | undefined {
  return typeof value === "number" &&
      Number.isFinite(value) &&
      Number.isInteger(value) &&
      value >= 0
    ? value
    : undefined;
}

function getPositiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}

function toOllamaMessage(message: AIMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      content: message.content,
      tool_name: message.name,
    };
  }

  return {
    role: message.role,
    content: message.content,
    ...(message.role === "assistant" && message.toolCalls?.length
      ? {
          tool_calls: message.toolCalls.map((toolCall) => ({
            type: "function",
            function: {
              name: toolCall.name,
              arguments: toolCall.input,
            },
          })),
        }
      : {}),
  };
}

function normalizeOllamaToolCalls(
  toolCalls: OllamaToolCall[] | undefined,
): AIToolCall[] {
  if (!Array.isArray(toolCalls)) {
    return [];
  }

  return toolCalls.map((toolCall, index) => {
    const name = toolCall.function?.name?.trim();

    if (!name) {
      throw new Error("Ollama returned a tool call without a function name.");
    }

    return {
      id: toolCall.id || `ollama-tool-${index + 1}-${Date.now()}`,
      name,
      input: parseOllamaToolInput(toolCall.function?.arguments, name),
    };
  });
}

function parseOllamaToolInput(
  value: unknown,
  toolName: string,
): Record<string, unknown> {
  let parsed = value;

  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error(`${toolName} returned invalid JSON tool arguments.`);
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${toolName} returned non-object tool arguments.`);
  }

  return parsed as Record<string, unknown>;
}
