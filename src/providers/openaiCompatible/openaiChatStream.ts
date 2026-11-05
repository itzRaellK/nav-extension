import OpenAI from "openai";

import {
  AIChatRequest,
  AIChatStreamEvent,
  createAIProviderError,
} from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";
import {
  buildOpenAIChatParams,
  parseOpenAIChatResponse,
} from "./openaiChatProtocol";

/**
 * Rebuilds the completion from the chunks and hands it to the same parser as
 * the plain request, so tool names and arguments are normalized identically.
 */
export async function* streamOpenAIChat(
  client: OpenAI,
  profile: ModelProfile,
  request: AIChatRequest,
  timeoutMs: number,
  normalizeError: (error: unknown) => Error,
): AsyncGenerator<AIChatStreamEvent> {
  let content = "";
  let reasoningContent = "";
  let usage: unknown;
  let finishReason: string | undefined;
  const toolCalls = new Map<number, {
    id: string;
    name: string;
    arguments: string;
  }>();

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
      usage = chunk.usage ?? usage;
      const choice = chunk.choices[0];
      finishReason = choice?.finish_reason ?? finishReason;
      const delta = choice?.delta as
        | {
          content?: string | null;
          reasoning_content?: string | null;
          tool_calls?: StreamedToolCall[];
        }
        | undefined;
      if (delta?.reasoning_content) {
        reasoningContent += delta.reasoning_content;
        yield { type: "progress", chars: delta.reasoning_content.length };
      }
      if (delta?.content) {
        content += delta.content;
        yield { type: "text-delta", delta: delta.content };
      }
      for (const toolCall of delta?.tool_calls ?? []) {
        const slot = toolCalls.get(toolCall.index) ??
          { id: "", name: "", arguments: "" };
        slot.id ||= toolCall.id ?? "";
        slot.name ||= toolCall.function?.name ?? "";
        slot.arguments += toolCall.function?.arguments ?? "";
        toolCalls.set(toolCall.index, slot);
        yield {
          type: "progress",
          chars: toolCall.function?.arguments?.length ?? 0,
        };
      }
    }
  } catch (error) {
    throw normalizeError(error);
  }

  if (!content && !toolCalls.size) {
    throw createAIProviderError({
      category: "empty_response",
      message: `${profile.label} returned an empty visible response.`,
      provider: profile.provider,
      model: profile.id,
    });
  }

  yield {
    type: "completed",
    response: parseOpenAIChatResponse({
      choices: [{
        finish_reason: finishReason,
        message: {
          role: "assistant",
          content,
          ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
          ...(toolCalls.size
            ? {
              tool_calls: [...toolCalls.entries()]
                .sort(([left], [right]) => left - right)
                .map(([, call]) => ({
                  id: call.id,
                  type: "function",
                  function: { name: call.name, arguments: call.arguments },
                })),
            }
            : {}),
        },
      }],
      usage,
    } as unknown as OpenAI.Chat.Completions.ChatCompletion, request),
  };
}

interface StreamedToolCall {
  index: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}
