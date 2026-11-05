import {
  AIChatRequest,
  AIChatResponse,
  AIProvider,
  AIProviderErrorCategory,
  isAIProviderError,
} from "./aiProvider";

/** Failures a second, non-streaming request would only repeat. */
const NO_FALLBACK_CATEGORIES: ReadonlySet<AIProviderErrorCategory> = new Set([
  "auth",
  "canceled",
  "rate_limit",
  "timeout",
]);

/**
 * Sends the accumulated text to `onText` as it arrives. Endpoints that reject
 * streaming fall back to a plain request, but only before any text is shown,
 * so a user never sees an answer restart.
 */
export async function chatWithStream(
  provider: AIProvider,
  request: AIChatRequest,
  onText: (text: string) => void,
  onProgress?: (chars: number) => void,
): Promise<AIChatResponse> {
  const capabilities = provider.capabilities;
  if (
    !provider.streamChat || !capabilities?.streaming ||
    (request.tools?.length && !capabilities.toolStreaming)
  ) {
    return provider.chat(request);
  }

  let text = "";
  let hiddenChars = 0;
  try {
    for await (const event of provider.streamChat(request)) {
      if (event.type === "completed") {
        return event.response;
      }
      if (event.type === "progress") {
        hiddenChars += event.chars;
        onProgress?.(text.length + hiddenChars);
        continue;
      }
      text += event.delta;
      onText(text);
      onProgress?.(text.length + hiddenChars);
    }
  } catch (error) {
    if (text || request.signal?.aborted || !canRetryWithoutStream(error)) {
      throw error;
    }
    return provider.chat(request);
  }

  if (text) {
    return { content: text };
  }
  return provider.chat(request);
}

function canRetryWithoutStream(error: unknown): boolean {
  return !isAIProviderError(error) || !NO_FALLBACK_CATEGORIES.has(error.category);
}
