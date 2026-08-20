import { AIMessage } from "../../providers/aiProvider";
import { ModelProfile } from "../modelRegistry";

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
  signal?: AbortSignal;
}

export interface PreparedContext {
  translatedContext: TranslatedContext;
  recentMessages: AIMessage[];
  condenserProfile: ModelProfile;
}

export interface ContextCondenserOptions {
  enabled: boolean;
  recentMessageCount: number;
  maxInputChars: number;
}
