import OpenAI from "openai";
import {
  AIChatRequest,
  AIChatResponse,
  AIMessage,
  AIToolCall,
} from "../aiProvider";
import { applyProviderRequestPolicy } from "../../core/modelRequestPolicy";

export function buildOpenAIChatParams(
  model: string,
  maxTokens: number | undefined,
  requestOptions: Record<string, unknown>,
  request: AIChatRequest,
  options: {
    provider?: string;
  } = {},
): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const effectiveRequestOptions = applyProviderRequestPolicy({
    model,
    requestOptions,
    provider: options.provider,
    latencyPreference: request.latencyPreference,
  });

  return {
    model,
    ...effectiveRequestOptions,
    messages: request.messages.map(toOpenAIMessage),
    max_tokens: maxTokens,
    stream: false,
    ...(request.tools?.length
      ? {
          tools: request.tools.map((tool) => ({
            type: "function" as const,
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.inputSchema,
            },
          })),
          tool_choice: request.toolChoice ?? "auto",
          parallel_tool_calls: request.parallelToolCalls ?? false,
        }
      : {}),
  } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming;
}

export function parseOpenAIChatResponse(
  completion: OpenAI.Chat.Completions.ChatCompletion,
): AIChatResponse {
  const message = completion.choices[0]?.message;
  const toolCalls = message?.tool_calls
    ?.filter(
      (
        toolCall,
      ): toolCall is OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall =>
        toolCall.type === "function",
    )
    .map((toolCall) => ({
      id: toolCall.id,
      name: toolCall.function.name,
      input: parseToolInput(
        toolCall.function.arguments,
        toolCall.function.name,
      ),
    }));

  return {
    content: message?.content ?? "",
    toolCalls: toolCalls?.length ? toolCalls : undefined,
  };
}

function toOpenAIMessage(
  message: AIMessage,
): OpenAI.Chat.Completions.ChatCompletionMessageParam {
  if (message.role === "tool") {
    if (!message.toolCallId) {
      throw new Error("Tool result messages require toolCallId.");
    }

    return {
      role: "tool",
      content: message.content,
      tool_call_id: message.toolCallId,
    };
  }

  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content: message.content || null,
      tool_calls: message.toolCalls.map((toolCall) => ({
        id: toolCall.id,
        type: "function",
        function: {
          name: toolCall.name,
          arguments: JSON.stringify(toolCall.input),
        },
      })),
    };
  }

  return {
    role: message.role,
    content: message.content,
  } as OpenAI.Chat.Completions.ChatCompletionMessageParam;
}

function parseToolInput(value: string, toolName: string): AIToolCall["input"] {
  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`${toolName} returned invalid JSON tool arguments.`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${toolName} returned non-object tool arguments.`);
  }

  return parsed as Record<string, unknown>;
}
