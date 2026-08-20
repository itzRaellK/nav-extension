export type AIMessageRole = "system" | "user" | "assistant";

export interface AIMessage {
  role: AIMessageRole;
  content: string;
}

export interface AIChatRequest {
  messages: AIMessage[];
  signal?: AbortSignal;
  allowEmptyResponse?: boolean;
}

export interface AIChatResponse {
  content: string;
}

export interface AIProvider {
  chat(request: AIChatRequest): Promise<AIChatResponse>;
}
