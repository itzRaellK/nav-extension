import OpenAI from "openai";

import { streamOpenAIChat } from "../openaiCompatible/openaiChatStream";
import {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  AIChatStreamEvent,
  NativeToolCallingUnsupportedError,
  normalizeOpenAICompatibleError,
} from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";
import {
  buildOpenAIChatParams,
  parseOpenAIChatResponse,
} from "../openaiCompatible/openaiChatProtocol";

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

export class NvidiaProvider implements AIProvider {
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
    this.client = new OpenAI({
      apiKey,
      baseURL: "https://integrate.api.nvidia.com/v1",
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
            provider: "nvidia",
            model: this.modelProfile.id,
            statusCode: getErrorStatus(error),
            cause: error,
          },
        );
      }

      throw this.normalizeProviderError(error, timeoutMs);
    }

    const response = parseOpenAIChatResponse(completion, request);

    if (!response.content && !response.toolCalls?.length) {
      throw new Error(`${this.modelProfile.label} returned an empty response.`);
    }

    return response;
  }

  private normalizeProviderError(error: unknown, timeoutMs: number): Error {
    return normalizeOpenAICompatibleError(error, {
      provider: "nvidia",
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
