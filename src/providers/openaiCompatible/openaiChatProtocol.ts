import OpenAI from "openai";
import { createHash } from "crypto";
import {
  AIChatRequest,
  AIChatResponse,
  AIMessage,
  AIToolCall,
  createAIProviderError,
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
              name: toOpenAIToolName(tool.name),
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

export function describeOpenAIChatCompletion(
  completion: OpenAI.Chat.Completions.ChatCompletion,
): string {
  const choice = completion.choices[0];
  const message = choice?.message;
  const content = typeof message?.content === "string" ? message.content : "";
  const reasoningContent = getReasoningContent(message);
  const parts = [
    choice?.finish_reason ? "finish_reason=" + choice.finish_reason : undefined,
    message ? "message=yes" : "message=no",
    "content_chars=" + content.length,
    reasoningContent !== undefined
      ? "reasoning_content_chars=" + reasoningContent.length
      : undefined,
    message?.tool_calls?.length
      ? "tool_calls=" + message.tool_calls.length
      : undefined,
  ].filter((part): part is string => Boolean(part));

  return parts.join(", ") || "no completion details";
}

export function getOpenAIChatFinishReason(
  completion: OpenAI.Chat.Completions.ChatCompletion,
): string | undefined {
  return completion.choices[0]?.finish_reason ?? undefined;
}

export function parseOpenAIChatResponse(
  completion: OpenAI.Chat.Completions.ChatCompletion,
  request?: AIChatRequest,
): AIChatResponse {
  const knownNames = [
    ...(request?.tools?.map((tool) => tool.name) ?? []),
    ...(request?.messages.flatMap((message) => message.toolCalls?.map((call) => call.name) ?? []) ?? []),
  ];
  const originalNames = new Map(knownNames.map((name) => [toOpenAIToolName(name), name]));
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
      name: originalNames.get(toolCall.function.name) ?? toolCall.function.name,
      input: parseToolInput(
        toolCall.function.arguments,
        originalNames.get(toolCall.function.name) ?? toolCall.function.name,
        completion,
      ),
    }));

  return {
    content: message?.content ?? "",
    toolCalls: toolCalls?.length ? toolCalls : undefined,
  };
}

function getReasoningContent(
  message: OpenAI.Chat.Completions.ChatCompletionMessage | undefined,
): string | undefined {
  const value = (message as { reasoning_content?: unknown } | undefined)
    ?.reasoning_content;

  return typeof value === "string" ? value : undefined;
}

// Wire names must satisfy compatible endpoints' function-name grammar. Keep
// runtime names unchanged; hash suffixes distinguish punctuation collisions.
export function toOpenAIToolName(name: string): string {
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(name) && !name.startsWith("nav_")) { return name; }
  return "nav_" + name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 38) + "_" +
    createHash("sha256").update(name).digest("hex").slice(0, 16);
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
          name: toOpenAIToolName(toolCall.name),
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

function parseToolInput(
  value: string,
  toolName: string,
  completion: OpenAI.Chat.Completions.ChatCompletion,
): AIToolCall["input"] {
  let parsed: unknown;
  const fail = (reason: string): never => {
    throw createAIProviderError({
      category: "invalid_tool_arguments",
      model: completion.model,
      retryAfterMs: 0,
      message: `${toolName} returned ${reason} (finish_reason=${getOpenAIChatFinishReason(completion) ?? "unknown"}; argument_chars=${value.length}). No tool calls from this response were executed.`,
    });
  };

  if (getOpenAIChatFinishReason(completion) === "length") {
    fail("truncated tool arguments: model output limit reached");
  }

  try {
    parsed = JSON.parse(value);
  } catch {
    fail("invalid JSON tool arguments");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    fail("non-object tool arguments");
  }

  return parsed as Record<string, unknown>;
}
