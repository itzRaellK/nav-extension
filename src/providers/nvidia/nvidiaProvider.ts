import OpenAI from "openai";

import { AIProvider, AIChatRequest, AIChatResponse } from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

export class NvidiaProvider implements AIProvider {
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

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    const timeoutMs =
      this.modelProfile.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

    let completion: OpenAI.Chat.Completions.ChatCompletion;

    try {
      completion = await this.client.chat.completions.create(
        {
          model: this.modelProfile.id,
          messages: request.messages,
          max_tokens: this.modelProfile.maxTokens,
          stream: false,
          ...(this.modelProfile.requestOptions ?? {}),
        } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
        {
          signal: request.signal,
          timeout: timeoutMs,
        },
      );
    } catch (error) {
      throw this.normalizeProviderError(error, timeoutMs);
    }

    const content = completion.choices[0]?.message?.content;

    if (!content) {
      throw new Error(`${this.modelProfile.label} returned an empty response.`);
    }

    return {
      content,
    };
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
