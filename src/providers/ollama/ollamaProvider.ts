import { AIProvider, AIChatRequest, AIChatResponse } from "../aiProvider";
import { ModelProfile } from "../../core/modelRegistry";

const DEFAULT_OLLAMA_ENDPOINT = "http://localhost:11434";
const DEFAULT_REQUEST_TIMEOUT_MS = 180_000;

interface OllamaChatResponse {
  message?: {
    content?: string;
    thinking?: string;
  };
  response?: string;
  error?: string;
  done?: boolean;
  done_reason?: string;
}

type OllamaRequestOptions = Record<string, unknown> & {
  keep_alive?: string | number;
  think?: boolean | "low" | "medium" | "high" | "max";
};

export class OllamaProvider implements AIProvider {
  constructor(private readonly modelProfile: ModelProfile) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    const timeoutMs = Math.max(
      this.modelProfile.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      DEFAULT_REQUEST_TIMEOUT_MS,
    );
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), timeoutMs);

    if (request.signal) {
      request.signal.addEventListener("abort", () => abortController.abort(), {
        once: true,
      });
    }

    try {
      const requestOptions = this.getRequestOptions();
      const response = await fetch(
        `${this.getEndpoint().replace(/\/$/, "")}/api/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: this.modelProfile.id,
            messages: request.messages,
            stream: false,
            think: requestOptions.think,
            keep_alive: requestOptions.keepAlive,
            options: requestOptions.options,
          }),
          signal: abortController.signal,
        },
      );

      const payload = (await response.json()) as OllamaChatResponse;

      if (!response.ok) {
        throw new Error(
          payload.error ||
            `${this.modelProfile.label} returned HTTP ${response.status}.`,
        );
      }

      const content = payload.message?.content ?? payload.response;

      if (!content && request.allowEmptyResponse && payload.done !== false) {
        return {
          content: "OK",
        };
      }

      if (!content) {
        throw new Error(`${this.modelProfile.label} returned an empty response.`);
      }

      return {
        content,
      };
    } catch (error) {
      throw this.normalizeProviderError(error, timeoutMs);
    } finally {
      clearTimeout(timeout);
    }
  }

  private getEndpoint(): string {
    return this.modelProfile.endpoint || DEFAULT_OLLAMA_ENDPOINT;
  }

  private getRequestOptions(): {
    think: boolean | "low" | "medium" | "high" | "max";
    keepAlive: string | number;
    options: Record<string, unknown>;
  } {
    const {
      think = false,
      keep_alive: keepAlive = "10m",
      ...options
    } = (this.modelProfile.requestOptions ?? {}) as OllamaRequestOptions;

    return {
      think,
      keepAlive,
      options: {
        ...options,
        num_predict:
          options.num_predict ?? this.modelProfile.maxTokens ?? undefined,
      },
    };
  }

  private normalizeProviderError(error: unknown, timeoutMs: number): Error {
    if (error instanceof Error) {
      if (/abort|cancel/i.test(error.name) || /abort|cancel/i.test(error.message)) {
        return new Error("Request canceled.");
      }

      if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(error.message)) {
        return new Error(
          `Ollama is not reachable at ${this.getEndpoint()}. Start Ollama and try again.`,
        );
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
