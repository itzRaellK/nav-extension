export type AIMessageRole = "system" | "user" | "assistant";

export interface AIMessage {
  role: AIMessageRole;
  content: string;
}

export interface AIChatRequest {
  messages: AIMessage[];
}

export interface AIChatResponse {
  content: string;
}

export interface AIProvider {
  chat(request: AIChatRequest): Promise<AIChatResponse>;
}
