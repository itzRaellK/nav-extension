import {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  AIMessage,
  AIToolCall,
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
    streaming: false,
    structuredOutput: false,
    usageMetrics: false,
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
          );
        }

        throw new Error(
          payload.error ||
            `${this.modelProfile.label} returned HTTP ${response.status}.`,
        );
      }

      const content = payload.message?.content ?? payload.response;
      const toolCalls = normalizeOllamaToolCalls(payload.message?.tool_calls);

      if (!content && request.allowEmptyResponse && payload.done !== false) {
        return {
          content: "OK",
        };
      }

      if (!content && !toolCalls.length) {
        throw new Error(`${this.modelProfile.label} returned an empty response.`);
      }

      return {
        content: content ?? "",
        toolCalls: toolCalls.length ? toolCalls : undefined,
      };
    } catch (error) {
      throw this.normalizeProviderError(error, timeoutMs, timedOut);
    } finally {
      clearTimeout(timeout);
    }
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

    return {
      think,
      keepAlive,
      options: {
        ...options,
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

    if (timedOut) {
      return new Error(
        `${this.modelProfile.label} timed out after ${Math.round(
          timeoutMs / 1000,
        )}s.`,
      );
    }

    if (error instanceof Error) {
      if (/abort|cancel/i.test(error.name) || /abort|cancel/i.test(error.message)) {
        return new Error("Request canceled.");
      }

      if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(error.message)) {
        return new Error(
          `Ollama is not reachable at ${this.getEndpoint()}. Start Ollama and try again.`,
        );
      }

      if (/timeout|timed out/i.test(error.message)) {
        return new Error(
          `${this.modelProfile.label} timed out after ${Math.round(
            timeoutMs / 1000,
          )}s.`,
        );
      }

      return error;
    }

    return new Error(`${this.modelProfile.label} request failed.`);
  }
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
