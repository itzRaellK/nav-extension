import {
  ModelCapability,
  ModelProfile,
} from "./modelRegistry";

export type ModelIntent = "chat" | "coder" | "agent" | "review";
export type ModelRuntimePreference = "any" | "cloud" | "local";

export interface ModelRoute {
  intent: ModelIntent;
  profile: ModelProfile;
}

export interface ModelSelection {
  id: string;
  provider: string;
}

const RESPONSE_CAPABILITIES: ModelCapability[] = [
  "chat",
  "coder",
  "agent",
  "review",
];

export class ModelRouter {
  route(
    intent: ModelIntent,
    candidates: ModelProfile[],
    selection?: ModelSelection,
    runtimePreference: ModelRuntimePreference = "any",
  ): ModelRoute {
    const profile = selection
      ? this.pickSelectedProfile(selection, candidates, intent)
      : this.pickProfile(intent, candidates, runtimePreference);

    return {
      intent,
      profile,
    };
  }

  private pickSelectedProfile(
    selection: ModelSelection,
    candidates: ModelProfile[],
    intent: ModelIntent,
  ): ModelProfile {
    const selected = candidates.find(
      (candidate) =>
        candidate.id === selection.id &&
        candidate.provider === selection.provider &&
        (candidate.status ?? "available") === "available" &&
        candidate.capabilities.some((capability) =>
          RESPONSE_CAPABILITIES.includes(capability),
        ) &&
        (intent !== "agent" ||
          candidate.capabilities.includes("agent") ||
          candidate.capabilities.includes("tool-use")),
    );

    if (selected) {
      return selected;
    }

    throw new Error(
      `Selected model is unavailable for ${intent}: ${selection.provider}/${selection.id}.`,
    );
  }

  private pickProfile(
    intent: ModelIntent,
    candidates: ModelProfile[],
    runtimePreference: ModelRuntimePreference,
  ): ModelProfile {
    const preferredCandidates = filterByRuntimePreference(
      candidates,
      runtimePreference,
    );
    const searchCandidates = preferredCandidates;
    const profile = searchCandidates.find(
      (candidate) =>
        (candidate.status ?? "available") === "available" &&
        candidate.capabilities.includes(intent as ModelCapability),
    );

    if (profile) {
      return profile;
    }

    const chatFallback = searchCandidates.find(
      (candidate) =>
        (candidate.status ?? "available") === "available" &&
        candidate.capabilities.includes("chat"),
    );

    if (chatFallback) {
      return chatFallback;
    }

    throw new Error(
      `No configured available ${runtimePreference} model can handle intent: ${intent}. Run Nav: Add Model or update nav.models.`,
    );
  }
}

export function getModelRuntimeKind(
  profile: Pick<ModelProfile, "provider">,
): Exclude<ModelRuntimePreference, "any"> {
  return profile.provider === "ollama" ? "local" : "cloud";
}

function filterByRuntimePreference(
  candidates: ModelProfile[],
  runtimePreference: ModelRuntimePreference,
): ModelProfile[] {
  if (runtimePreference === "any") {
    return candidates;
  }

  return candidates.filter(
    (candidate) => getModelRuntimeKind(candidate) === runtimePreference,
  );
}
