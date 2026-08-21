import { ModelIntent } from "./modelRouter";

export type ComposerMode = "auto" | "chat" | "agent";
export type ConversationWorkflow = "chat" | "agent";

const AUTO_WORKFLOW_BY_INTENT: Record<
  ModelIntent,
  ConversationWorkflow
> = {
  chat: "chat",
  coder: "chat",
  review: "chat",
  agent: "agent",
};

export function resolveConversationWorkflow(
  requestedMode: ComposerMode,
  intent: ModelIntent,
): ConversationWorkflow {
  if (requestedMode === "agent") {
    return "agent";
  }

  if (requestedMode === "chat") {
    return "chat";
  }

  return AUTO_WORKFLOW_BY_INTENT[intent];
}

export function resolveRoutedIntent(
  requestedMode: ComposerMode,
  detectedIntent: ModelIntent,
): ModelIntent {
  if (requestedMode === "agent") {
    return "agent";
  }

  if (requestedMode === "chat" && detectedIntent === "agent") {
    return "chat";
  }

  return detectedIntent;
}
