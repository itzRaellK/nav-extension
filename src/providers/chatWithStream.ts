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
): Promise<AIChatResponse> {
  if (!provider.streamChat || !provider.capabilities?.streaming) {
    return provider.chat(request);
  }

  let text = "";
  try {
    for await (const event of provider.streamChat(request)) {
      if (event.type === "completed") {
        return event.response;
      }
      text += event.delta;
      onText(text);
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
