import { ModelIntent } from "./modelRouter";

export type ComposerMode = "auto" | "chat" | "agent" | "shadow";
export type ConversationWorkflow = "chat" | "agent" | "shadow";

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

  if (requestedMode === "shadow") {
    return "shadow";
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

  if (requestedMode === "shadow") {
    return detectedIntent === "review" ? "review" : "coder";
  }

  if (requestedMode === "chat" && detectedIntent === "agent") {
    return "chat";
  }

  return detectedIntent;
}
