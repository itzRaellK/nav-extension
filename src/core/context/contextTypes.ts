import { AIMessage } from "../../providers/aiProvider";
import { ModelProfile } from "../modelRegistry";
import type { ContextCondenserFailure } from "./contextCondenserFailure";

export interface TranslatedContextReference {
  sourceId: string;
  summary: string;
}

export interface TranslatedContext {
  schemaVersion: 1;
  currentGoal: string;
  userInstructions: string[];
  assistantCommitments: string[];
  constraints: string[];
  confirmedFacts: string[];
  decisions: string[];
  references: TranslatedContextReference[];
  recentChanges: string[];
  openQuestions: string[];
  suggestedNextStep?: string;
}

export interface ContextCondenserInput {
  messages: AIMessage[];
  repositoryReferences?: string;
  previousContext?: TranslatedContext;
  previousContextMessageCount?: number;
  /**
   * The window of the model that answers. With it, the history condenses by
   * size; without it, by message count.
   */
  contextWindow?: number;
  signal?: AbortSignal;
}

export interface PreparedContext {
  translatedContext: TranslatedContext;
  recentMessages: AIMessage[];
  condenserProfile: ModelProfile;
}

export interface ContextPreparationResult {
  failure?: ContextCondenserFailure;
  preparedContext?: PreparedContext;
  recentMessages: AIMessage[];
  strategy: "condensed" | "literal";
  cacheHit?: boolean;
  reason:
    | "disabled"
    | "model-unavailable"
    | "history-overflow"
    | "previous-context"
    | "repository-evidence"
    | "literal-history-sufficient"
    | "background-rollup"
    | "fallback-error";
}

export interface ContextCondenserOptions {
  enabled: boolean;
  model?: ContextCondenserModelSelection;
  recentMessageCount: number;
  maxInputChars: number;
  maxOutputTokens: number;
  temperature: number;
  keepAlive: string;
}

export interface ContextCondenserModelSelection {
  id: string;
  provider: string;
}
