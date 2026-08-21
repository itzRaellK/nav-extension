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
  name?: string;
  toolCallId?: string;
  toolCalls?: AIToolCall[];
}

export interface AIChatRequest {
  messages: AIMessage[];
  signal?: AbortSignal;
  allowEmptyResponse?: boolean;
  tools?: AIToolDefinition[];
  toolChoice?: "auto" | "none" | "required";
  parallelToolCalls?: boolean;
}

export interface AIChatResponse {
  content: string;
  toolCalls?: AIToolCall[];
}

export interface AIProviderCapabilities {
  streaming: boolean;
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

export class NativeToolCallingUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NativeToolCallingUnsupportedError";
  }
}
