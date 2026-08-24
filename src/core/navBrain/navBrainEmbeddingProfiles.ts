import * as vscode from "vscode";
import { ModelProfile } from "../modelRegistry";
import { getConfiguredModelProfiles } from "../userModelSettings";
import {
  NavBrainEmbeddingRequestOptions,
  NavBrainOllamaEmbeddingProvider,
} from "./navBrainEmbeddings";

export interface NavBrainEmbeddingModelSelection {
  id: string;
  provider: string;
}

export interface NavBrainEmbeddingProvider {
  embed(
    texts: string[],
    options?: NavBrainEmbeddingRequestOptions,
  ): Promise<number[][]>;
}

export function getNavBrainEmbeddingSelection():
  | NavBrainEmbeddingModelSelection
  | undefined {
  const config = vscode.workspace.getConfiguration("nav.navBrain");

  return normalizeEmbeddingSelection(
    config.get<NavBrainEmbeddingModelSelection>("embeddingProfile"),
  );
}

export function getNavBrainEmbeddingProfile(
  profiles: ModelProfile[] = getConfiguredModelProfiles(),
  selection = getNavBrainEmbeddingSelection(),
): ModelProfile | undefined {
  if (selection) {
    return profiles.find(
      (profile) =>
        profile.id === selection.id &&
        profile.provider === selection.provider &&
        isAvailableEmbeddingProfile(profile),
    );
  }

  return profiles.find(isAvailableEmbeddingProfile);
}

export function getNavBrainEmbeddingProfileForManifest(
  profiles: ModelProfile[],
  manifest: { embeddingModel: string; embeddingProvider: string },
): ModelProfile | undefined {
  return getNavBrainEmbeddingProfile(profiles, {
    id: manifest.embeddingModel,
    provider: manifest.embeddingProvider,
  });
}

export function createNavBrainEmbeddingProvider(
  profile: ModelProfile,
): NavBrainEmbeddingProvider {
  if (profile.provider === "ollama") {
    return new NavBrainOllamaEmbeddingProvider(
      profile.id,
      profile.endpoint ?? "http://localhost:11434",
    );
  }

  throw new Error(
    `NavBrain embedding provider "${profile.provider}" is not supported yet. Configure an Ollama model with the embedding capability.`,
  );
}

export function formatNavBrainEmbeddingProfile(profile?: ModelProfile): string {
  return profile ? `${profile.label} (${profile.provider})` : "not configured";
}

export function isAvailableEmbeddingProfile(profile: ModelProfile): boolean {
  return (
    (profile.status ?? "available") === "available" &&
    profile.capabilities.includes("embedding")
  );
}

export function getMissingEmbeddingProfileMessage(): string {
  return "NavBrain needs a configured embedding model. Run Nav: Add Model and add or mark an Ollama model with the embedding capability.";
}

function normalizeEmbeddingSelection(
  value: unknown,
): NavBrainEmbeddingModelSelection | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  const selection = value as Partial<NavBrainEmbeddingModelSelection>;

  if (!selection.id?.trim() || !selection.provider?.trim()) {
    return undefined;
  }

  return {
    id: selection.id.trim(),
    provider: selection.provider.trim(),
  };
}
