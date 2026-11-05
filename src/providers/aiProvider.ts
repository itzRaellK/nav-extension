import { ModelLatencyPreference } from "../core/modelRequestPolicy";

export type AIMessageRole = "system" | "user" | "assistant" | "tool";

export interface AIToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface AIToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface AIMessage {
  role: AIMessageRole;
  content: string;
  reasoningContent?: string;
  name?: string;
  toolCallId?: string;
  toolCalls?: AIToolCall[];
}

export interface AIChatRequest {
  messages: AIMessage[];
  signal?: AbortSignal;
  allowEmptyResponse?: boolean;
  latencyPreference?: ModelLatencyPreference;
  tools?: AIToolDefinition[];
  toolChoice?: "auto" | "none" | "required";
  parallelToolCalls?: boolean;
}

export interface AIChatResponse {
  content: string;
  reasoningContent?: string;
  toolCalls?: AIToolCall[];
  usage?: AIChatUsage;
}

export interface AIChatUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  cacheMissInputTokens?: number;
  reasoningTokens?: number;
}

export interface AIProviderCapabilities {
  streaming: boolean;
  /** Streams requests that carry tools, not only plain chats. */
  toolStreaming?: boolean;
  nativeTools: boolean;
  structuredOutput: boolean;
  usageMetrics: boolean;
  warmup: boolean;
  cancellation: boolean;
}

export type AIProviderCapability = keyof AIProviderCapabilities;

export type AIChatStreamEvent =
  | {
      type: "text-delta";
      delta: string;
    }
  | {
      /** Output that is not visible text: reasoning or tool call arguments. */
      type: "progress";
      chars: number;
    }
  | {
      type: "completed";
      response: AIChatResponse;
    };

export interface AIProvider {
  readonly capabilities?: Partial<AIProviderCapabilities>;
  /** @deprecated Use capabilities.nativeTools. */
  readonly supportsNativeTools?: boolean;
  chat(request: AIChatRequest): Promise<AIChatResponse>;
  streamChat?(request: AIChatRequest): AsyncIterable<AIChatStreamEvent>;
  warmup?(signal?: AbortSignal): Promise<void>;
}

export type AIProviderErrorCategory =
  | "rate_limit"
  | "timeout"
  | "auth"
  | "network"
  | "overloaded"
  | "unsupported_tools"
  | "empty_response"
  | "invalid_tool_arguments"
  | "canceled"
  | "unknown";

export interface AIProviderErrorOptions {
  category: AIProviderErrorCategory;
  message: string;
  provider?: string;
  model?: string;
  statusCode?: number;
  retryAfterMs?: number;
  usage?: AIChatUsage;
  cause?: unknown;
}

export class AIProviderError extends Error {
  readonly category: AIProviderErrorCategory;
  readonly provider?: string;
  readonly model?: string;
  readonly statusCode?: number;
  readonly retryAfterMs?: number;
  readonly usage?: AIChatUsage;

  constructor(options: AIProviderErrorOptions) {
    super(options.message);
    this.name = "AIProviderError";
    this.category = options.category;
    this.provider = options.provider;
    this.model = options.model;
    this.statusCode = options.statusCode;
    this.retryAfterMs = options.retryAfterMs;
    this.usage = options.usage ? { ...options.usage } : undefined;
    this.cause = options.cause;
  }
}

export function providerSupports(
  provider: AIProvider,
  capability: AIProviderCapability,
): boolean {
  const declared = provider.capabilities?.[capability];

  if (declared !== undefined) {
    return declared;
  }

  if (capability === "nativeTools") {
    return Boolean(provider.supportsNativeTools);
  }

  return false;
}

export class NativeToolCallingUnsupportedError extends AIProviderError {
  constructor(
    message: string,
    options: Omit<
      AIProviderErrorOptions,
      "category" | "message"
    > = {},
  ) {
    super({
      ...options,
      category: "unsupported_tools",
      message,
    });
    this.name = "NativeToolCallingUnsupportedError";
  }
}

export function isAIProviderError(error: unknown): error is AIProviderError {
  return error instanceof AIProviderError;
}

export function createAIProviderError(
  options: AIProviderErrorOptions,
): AIProviderError {
  return new AIProviderError(options);
}

export function normalizeOpenAICompatibleError(
  error: unknown,
  options: {
    provider: string;
    model: string;
    label: string;
    timeoutMs: number;
  },
): AIProviderError {
  if (isAIProviderError(error)) {
    return error;
  }

  const message = getErrorMessage(error);
  const statusCode = getErrorStatusCode(error, message);
  const retryAfterMs = getRetryAfterMs(error);

  if (isCanceledError(error, message)) {
    return createAIProviderError({
      category: "canceled",
      message: "Request canceled.",
      provider: options.provider,
      model: options.model,
      statusCode,
      cause: error,
    });
  }

  if (statusCode === 429 || /too many requests|rate limit/i.test(message)) {
    return createAIProviderError({
      category: "rate_limit",
      message: retryAfterMs
        ? `${options.label} hit a provider rate limit. Retry after ${Math.ceil(
            retryAfterMs / 1000,
          )}s.`
        : `${options.label} hit a provider rate limit.`,
      provider: options.provider,
      model: options.model,
      statusCode: statusCode ?? 429,
      retryAfterMs,
      cause: error,
    });
  }

  if (statusCode === 401 || statusCode === 403) {
    return createAIProviderError({
      category: "auth",
      message: `${options.label} authentication failed. Check the provider API key and access for this model.`,
      provider: options.provider,
      model: options.model,
      statusCode,
      cause: error,
    });
  }

  if (/timeout|timed out/i.test(message)) {
    return createAIProviderError({
      category: "timeout",
      message: `${options.label} timed out after ${Math.round(
        options.timeoutMs / 1000,
      )}s.`,
      provider: options.provider,
      model: options.model,
      statusCode,
      cause: error,
    });
  }

  if (
    /fetch failed|connection error|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|network/i
      .test(message)
  ) {
    return createAIProviderError({
      category: "network",
      message: `${options.label} provider endpoint is not reachable.`,
      provider: options.provider,
      model: options.model,
      statusCode,
      cause: error,
    });
  }

  if (
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    /temporarily overloaded|overloaded|temporarily unavailable|service unavailable/i
      .test(message)
  ) {
    return createAIProviderError({
      category: "overloaded",
      message: `${options.label} provider is temporarily overloaded or unavailable.`,
      provider: options.provider,
      model: options.model,
      statusCode,
      cause: error,
    });
  }

  return createAIProviderError({
    category: "unknown",
    message,
    provider: options.provider,
    model: options.model,
    statusCode,
    cause: error,
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return typeof error === "string" && error
    ? error
    : "Provider request failed.";
}

function isCanceledError(error: unknown, message: string): boolean {
  return (
    (error instanceof Error && /abort|cancel/i.test(error.name)) ||
    /abort|cancel/i.test(message)
  );
}

function getErrorStatusCode(
  error: unknown,
  message: string,
): number | undefined {
  const directStatus = getNumberProperty(error, "status") ??
    getNumberProperty(error, "statusCode");

  if (directStatus) {
    return directStatus;
  }

  const match = message.match(/\b([1-5]\d{2})\b/);
  return match ? Number(match[1]) : undefined;
}

function getRetryAfterMs(error: unknown): number | undefined {
  const headers = getObjectProperty(error, "headers");
  const retryAfter = getHeaderValue(headers, "retry-after");
  const retryAfterMs = getNumberProperty(error, "retryAfterMs");

  if (retryAfterMs) {
    return retryAfterMs;
  }

  if (!retryAfter) {
    return undefined;
  }

  const seconds = Number(retryAfter);

  if (Number.isFinite(seconds) && seconds > 0) {
    return seconds * 1000;
  }

  const dateMs = Date.parse(retryAfter);
  return Number.isFinite(dateMs)
    ? Math.max(0, dateMs - Date.now())
    : undefined;
}

function getNumberProperty(object: unknown, key: string): number | undefined {
  if (!object || typeof object !== "object") {
    return undefined;
  }

  const value = (object as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function getObjectProperty(
  object: unknown,
  key: string,
): Record<string, unknown> | undefined {
  if (!object || typeof object !== "object") {
    return undefined;
  }

  const value = (object as Record<string, unknown>)[key];
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getHeaderValue(
  headers: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }

  const getter = headers.get;

  if (typeof getter === "function") {
    const value = getter.call(headers, key);
    return typeof value === "string" && value ? value : undefined;
  }

  const value = headers[key] ?? headers[key.toLowerCase()] ??
    headers[key.toUpperCase()];
  return typeof value === "string" && value ? value : undefined;
}
