import OpenAI from "openai";

import { streamOpenAIChat } from "./openaiChatStream";
import {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  AIChatStreamEvent,
  createAIProviderError,
  NativeToolCallingUnsupportedError,
  normalizeOpenAICompatibleError,
} from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";
import {
  buildOpenAIChatParams,
  describeOpenAIChatCompletion,
  getOpenAIChatFinishReason,
  parseOpenAIChatResponse,
} from "./openaiChatProtocol";

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

export class OpenAICompatibleProvider implements AIProvider {
  readonly capabilities = {
    nativeTools: true,
    streaming: true,
    toolStreaming: true,
    structuredOutput: false,
    usageMetrics: true,
    warmup: false,
    cancellation: true,
  } as const;
  readonly supportsNativeTools = true;
  private readonly client: OpenAI;

  constructor(
    apiKey: string,
    private readonly modelProfile: ModelProfile,
  ) {
    if (!modelProfile.endpoint) {
      throw new Error(
        `${modelProfile.label} needs an OpenAI-compatible base URL.`,
      );
    }

    this.client = new OpenAI({
      apiKey,
      baseURL: modelProfile.endpoint,
      maxRetries: 0,
    });
  }

  streamChat(request: AIChatRequest): AsyncGenerator<AIChatStreamEvent> {
    const timeoutMs =
      this.modelProfile.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

    return streamOpenAIChat(
      this.client,
      this.modelProfile,
      request,
      timeoutMs,
      (error) => this.normalizeProviderError(error, timeoutMs),
    );
  }

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    const timeoutMs =
      this.modelProfile.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

    let completion: OpenAI.Chat.Completions.ChatCompletion;

    try {
      completion = await this.client.chat.completions.create(
        buildOpenAIChatParams(
          this.modelProfile.id,
          this.modelProfile.maxTokens,
          this.modelProfile.requestOptions ?? {},
          request,
          {
            provider: this.modelProfile.provider,
          },
        ),
        {
          signal: request.signal,
          timeout: timeoutMs,
        },
      );
    } catch (error) {
      if (request.tools?.length && isUnsupportedToolRequest(error)) {
        throw new NativeToolCallingUnsupportedError(
          `${this.modelProfile.label} does not support native tool calling through this endpoint.`,
          {
            provider: this.modelProfile.provider,
            model: this.modelProfile.id,
            statusCode: getErrorStatus(error),
            cause: error,
          },
        );
      }

      throw this.normalizeProviderError(error, timeoutMs);
    }

    const response = parseOpenAIChatResponse(completion, request);

    if (
      !response.content &&
      !response.toolCalls?.length &&
      request.allowEmptyResponse
    ) {
      return {
        ...response,
        content: "OK",
      };
    }

    if (!response.content && !response.toolCalls?.length) {
      const finishReason = getOpenAIChatFinishReason(completion);
      const debugSummary = describeOpenAIChatCompletion(completion);

      if (finishReason === "insufficient_system_resource") {
        throw createAIProviderError({
          category: "overloaded",
          message:
            `${this.modelProfile.label} returned no visible content because the provider reported insufficient system resources (${debugSummary}).`,
          provider: this.modelProfile.provider,
          model: this.modelProfile.id,
        });
      }

      throw createAIProviderError({
        category: "empty_response",
        message:
          `${this.modelProfile.label} returned an empty visible response (${debugSummary}).`,
        provider: this.modelProfile.provider,
        model: this.modelProfile.id,
      });
    }

    return response;
  }

  private normalizeProviderError(error: unknown, timeoutMs: number): Error {
    return normalizeOpenAICompatibleError(error, {
      provider: this.modelProfile.provider,
      model: this.modelProfile.id,
      label: this.modelProfile.label,
      timeoutMs,
    });
  }
}

function isUnsupportedToolRequest(error: unknown): boolean {
  const status = getErrorStatus(error);
  const message = error instanceof Error ? error.message : String(error);
  return (
    (status === 400 || status === 404 || status === 422) &&
    /tool|function|parallel_tool_calls|tool_choice/i.test(message)
  );
}

function getErrorStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | undefined)?.status;
  return typeof status === "number" ? status : undefined;
}
