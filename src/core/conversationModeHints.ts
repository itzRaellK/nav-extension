import { ComposerMode } from "./conversationWorkflow";

export interface ConversationModeHint {
  mode?: Exclude<ComposerMode, "auto">;
  content: string;
}

const SHADOW_DELIVERY_PATTERN =
  /\b(?:modo\s+sha(?:dow|dwo)|shadow\s+mode|no\s+sha(?:dow|dwo)|em\s+sha(?:dow|dwo)|aba\s+sha(?:dow|dwo))\b/gi;

export function parseConversationModeHint(content: string): ConversationModeHint {
  const normalized = normalizeModeHintText(content);
  const mode = SHADOW_DELIVERY_PATTERN.test(normalized) ? "shadow" : undefined;
  SHADOW_DELIVERY_PATTERN.lastIndex = 0;

  return {
    mode,
    content: stripModeHints(content),
  };
}

export function stripModeHints(content: string): string {
  SHADOW_DELIVERY_PATTERN.lastIndex = 0;

  return content
    .replace(SHADOW_DELIVERY_PATTERN, "")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function normalizeModeHintText(content: string): string {
  return content
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}
