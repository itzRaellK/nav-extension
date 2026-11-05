import OpenAI from "openai";

import {
  AIChatRequest,
  AIChatStreamEvent,
  AIChatUsage,
  createAIProviderError,
} from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";
import {
  buildOpenAIChatParams,
  parseOpenAIChatUsage,
} from "./openaiChatProtocol";

/** Streams a tool-free chat. Agent turns keep the non-streaming request. */
export async function* streamOpenAIChat(
  client: OpenAI,
  profile: ModelProfile,
  request: AIChatRequest,
  timeoutMs: number,
  normalizeError: (error: unknown) => Error,
): AsyncGenerator<AIChatStreamEvent> {
  let content = "";
  let reasoningContent = "";
  let usage: AIChatUsage | undefined;

  try {
    const stream = await client.chat.completions.create(
      {
        ...buildOpenAIChatParams(
          profile.id,
          profile.maxTokens,
          profile.requestOptions ?? {},
          request,
          { provider: profile.provider },
        ),
        stream: true,
        stream_options: { include_usage: true },
      } as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming,
      { signal: request.signal, timeout: timeoutMs },
    );

    for await (const chunk of stream) {
      usage = parseOpenAIChatUsage(chunk) ?? usage;
      const delta = chunk.choices[0]?.delta as
        | { content?: string | null; reasoning_content?: string | null }
        | undefined;
      reasoningContent += delta?.reasoning_content ?? "";
      if (delta?.content) {
        content += delta.content;
        yield { type: "text-delta", delta: delta.content };
      }
    }
  } catch (error) {
    throw normalizeError(error);
  }

  if (!content) {
    throw createAIProviderError({
      category: "empty_response",
      message: `${profile.label} returned an empty visible response.`,
      provider: profile.provider,
      model: profile.id,
    });
  }

  yield {
    type: "completed",
    response: {
      content,
      reasoningContent: reasoningContent || undefined,
      usage,
    },
  };
}
