import OpenAI from "openai";

import {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  NativeToolCallingUnsupportedError,
} from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";
import {
  buildOpenAIChatParams,
  parseOpenAIChatResponse,
} from "./openaiChatProtocol";

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

export class OpenAICompatibleProvider implements AIProvider {
  readonly capabilities = {
    nativeTools: true,
    streaming: false,
    structuredOutput: false,
    usageMetrics: false,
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
        );
      }

      throw this.normalizeProviderError(error, timeoutMs);
    }

    const response = parseOpenAIChatResponse(completion);

    if (
      !response.content &&
      !response.toolCalls?.length &&
      request.allowEmptyResponse
    ) {
      return {
        content: "OK",
      };
    }

    if (!response.content && !response.toolCalls?.length) {
      throw new Error(`${this.modelProfile.label} returned an empty response.`);
    }

    return response;
  }

  private normalizeProviderError(error: unknown, timeoutMs: number): Error {
    if (error instanceof Error) {
      if (/abort|cancel/i.test(error.name) || /abort|cancel/i.test(error.message)) {
        return new Error("Request canceled.");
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

function isUnsupportedToolRequest(error: unknown): boolean {
  const status = (error as { status?: unknown } | undefined)?.status;
  const message = error instanceof Error ? error.message : String(error);
  return (
    (status === 400 || status === 404 || status === 422) &&
    /tool|function|parallel_tool_calls|tool_choice/i.test(message)
  );
}
