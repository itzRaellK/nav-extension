import * as vscode from "vscode";
import { AIMessage } from "../../providers/aiProvider";
import { createAIProvider } from "../../providers/providerFactory";
import { ModelProfile } from "../modelRegistry";
import { SecretStorage } from "../secretStorage";
import { getConfiguredModelProfiles } from "../userModelSettings";
import {
  buildContextCondenserMessages,
  parseTranslatedContext,
  selectRecentMessages,
} from "./contextCondenserText";
import {
  ContextCondenserInput,
  ContextCondenserOptions,
  PreparedContext,
} from "./contextTypes";

const DEFAULT_CONDENSER_MAX_TOKENS = 2_048;

export class ContextCondenser {
  constructor(private readonly secretStorage: SecretStorage) {}

  async prepare(input: ContextCondenserInput): Promise<PreparedContext | undefined> {
    const options = getContextCondenserOptions();

    if (!options.enabled) {
      return undefined;
    }

    const profile = getContextCondenserProfile(getConfiguredModelProfiles());

    if (!profile) {
      return undefined;
    }

    const condenserProfile: ModelProfile = {
      ...profile,
      maxTokens: Math.min(
        profile.maxTokens ?? DEFAULT_CONDENSER_MAX_TOKENS,
        DEFAULT_CONDENSER_MAX_TOKENS,
      ),
    };
    const provider = await createAIProvider(condenserProfile, this.secretStorage);
    const response = await provider.chat({
      messages: buildContextCondenserMessages(
        input.messages,
        input.repositoryReferences,
        input.previousContext,
        options.maxInputChars,
      ),
      signal: input.signal,
    });

    return {
      translatedContext: parseTranslatedContext(response.content),
      recentMessages: selectRecentMessages(
        input.messages,
        options.recentMessageCount,
      ),
      condenserProfile: profile,
    };
  }
}

export function getContextCondenserProfile(
  profiles: ModelProfile[],
): ModelProfile | undefined {
  return profiles.find(
    (profile) =>
      (profile.status ?? "available") === "available" &&
      profile.capabilities.includes("context"),
  );
}

export function getContextCondenserOptions(): ContextCondenserOptions {
  const config = vscode.workspace.getConfiguration("nextdev.context");

  return {
    enabled: config.get("enabled", true),
    recentMessageCount: normalizePositiveInteger(
      config.get("recentMessageCount", 6),
      6,
    ),
    maxInputChars: normalizePositiveInteger(
      config.get("maxInputChars", 30_000),
      30_000,
    ),
  };
}

export function formatTranslatedContext(
  context: PreparedContext["translatedContext"],
): string {
  return [
    "Nav translated context (derived, not a source of truth):",
    JSON.stringify(context, null, 2),
    "Use recent literal messages as the authority for user instructions. Use repository reference ids to verify details when tools become available.",
  ].join("\n");
}

function normalizePositiveInteger(value: number, fallback: number): number {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
