import {
  ModelCapability,
  ModelProfile,
} from "./modelRegistry";

export type ModelIntent = "chat" | "coder" | "shadow" | "agent" | "review";
export type ModelRuntimePreference = "any" | "cloud" | "local";

export interface ModelRoute {
  intent: ModelIntent;
  profile: ModelProfile;
}

export interface AgentRoleRoutes {
  executorRoutes: ModelRoute[];
  plannerRoute: ModelRoute;
  reviewerRoute: ModelRoute;
}

export interface ModelSelection {
  id: string;
  provider: string;
}

const RESPONSE_CAPABILITIES: ModelCapability[] = [
  "chat",
  "coder",
  "shadow",
  "agent",
  "review",
];

export class ModelRouter {
  agentRoleRoutes(
    candidates: ModelProfile[],
    selection?: ModelSelection,
    runtimePreference: ModelRuntimePreference = "any",
  ): AgentRoleRoutes {
    const executorRoutes = this.routes(
      "agent",
      candidates,
      selection,
      runtimePreference,
    );
    const executor = executorRoutes[0].profile;
    const roleRuntimePreference = runtimePreference === "any"
      ? getModelRuntimeKind(executor)
      : runtimePreference;

    return {
      executorRoutes,
      plannerRoute: {
        intent: "agent",
        profile: pickAgentRoleProfile(
          "planner",
          candidates,
          executor,
          roleRuntimePreference,
        ),
      },
      reviewerRoute: {
        intent: "review",
        profile: pickAgentRoleProfile(
          "reviewer",
          candidates,
          executor,
          roleRuntimePreference,
        ),
      },
    };
  }

  route(
    intent: ModelIntent,
    candidates: ModelProfile[],
    selection?: ModelSelection,
    runtimePreference: ModelRuntimePreference = "any",
  ): ModelRoute {
    const [route] = this.routes(
      intent,
      candidates,
      selection,
      runtimePreference,
    );

    return route;
  }

  routes(
    intent: ModelIntent,
    candidates: ModelProfile[],
    selection?: ModelSelection,
    runtimePreference: ModelRuntimePreference = "any",
  ): ModelRoute[] {
    const profiles = selection
      ? this.pickSelectedProfileWithFallbacks(selection, candidates, intent)
      : this.pickProfiles(intent, candidates, runtimePreference);

    return profiles.map((profile) => ({
      intent,
      profile,
    }));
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
    const [profile] = this.pickProfiles(intent, candidates, runtimePreference);

    return profile;
  }

  private pickSelectedProfileWithFallbacks(
    selection: ModelSelection,
    candidates: ModelProfile[],
    intent: ModelIntent,
  ): ModelProfile[] {
    const selected = this.pickSelectedProfile(selection, candidates, intent);
    const fallbacks = this.pickProfiles(intent, candidates, "any")
      .filter(
        (candidate) =>
          candidate.provider === selected.provider &&
          candidate.id !== selected.id,
      );

    return [selected, ...fallbacks];
  }

  private pickProfiles(
    intent: ModelIntent,
    candidates: ModelProfile[],
    runtimePreference: ModelRuntimePreference,
  ): ModelProfile[] {
    const preferredCandidates = filterByRuntimePreference(
      candidates,
      runtimePreference,
    );
    const searchCandidates = preferredCandidates;
    if (intent === "shadow") {
      return pickShadowProfiles(searchCandidates, runtimePreference);
    }

    const profiles = searchCandidates.filter(
      (candidate) => canHandleIntent(candidate, intent),
    );

    if (profiles.length) {
      return profiles;
    }

    const chatFallback = searchCandidates.find(
      (candidate) =>
        (candidate.status ?? "available") === "available" &&
        candidate.capabilities.includes("chat"),
    );

    if (chatFallback) {
      return [chatFallback];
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

function canHandleIntent(
  candidate: ModelProfile,
  intent: ModelIntent,
): boolean {
  if ((candidate.status ?? "available") !== "available") {
    return false;
  }

  if (candidate.capabilities.includes(intent as ModelCapability)) {
    return true;
  }

  return intent === "agent" && candidate.capabilities.includes("tool-use");
}

function pickShadowProfiles(
  candidates: ModelProfile[],
  runtimePreference: ModelRuntimePreference,
): ModelProfile[] {
  const available = candidates.filter(
    (candidate) => (candidate.status ?? "available") === "available",
  );
  const ranked = [
    ...available.filter((candidate) =>
      candidate.capabilities.includes("shadow")
    ),
    ...available.filter((candidate) =>
      !candidate.capabilities.includes("shadow") &&
      candidate.capabilities.includes("coder")
    ),
    ...available.filter((candidate) =>
      !candidate.capabilities.includes("shadow") &&
      !candidate.capabilities.includes("coder") &&
      candidate.capabilities.includes("chat")
    ),
  ];
  const unique = ranked.filter(
    (candidate, index) =>
      ranked.findIndex((other) => isSameModel(other, candidate)) === index,
  );

  if (unique.length) {
    return unique;
  }

  throw new Error(
    `No configured available ${runtimePreference} model can handle intent: shadow. Run Nav: Add Model or update nav.models.`,
  );
}

type AgentRole = "planner" | "reviewer";

const AGENT_ROLE_CAPABILITIES: Record<AgentRole, ModelCapability[]> = {
  planner: ["review", "reasoning", "agent", "coder", "chat"],
  reviewer: ["review", "reasoning", "agent", "coder", "chat"],
};

function pickAgentRoleProfile(
  role: AgentRole,
  candidates: ModelProfile[],
  executor: ModelProfile,
  runtimePreference: ModelRuntimePreference,
): ModelProfile {
  const profiles = filterByRuntimePreference(candidates, runtimePreference)
    .filter((candidate) => canHandleAgentRole(candidate, role))
    .sort((left, right) =>
      scoreAgentRoleProfile(right, role, executor) -
      scoreAgentRoleProfile(left, role, executor)
    );

  return profiles[0] ?? executor;
}

function canHandleAgentRole(
  candidate: ModelProfile,
  role: AgentRole,
): boolean {
  return (
    (candidate.status ?? "available") === "available" &&
    candidate.capabilities.some((capability) =>
      AGENT_ROLE_CAPABILITIES[role].includes(capability)
    )
  );
}

function scoreAgentRoleProfile(
  candidate: ModelProfile,
  role: AgentRole,
  executor: ModelProfile,
): number {
  const capabilityScore = AGENT_ROLE_CAPABILITIES[role].reduce(
    (score, capability, index) =>
      candidate.capabilities.includes(capability)
        ? score + (AGENT_ROLE_CAPABILITIES[role].length - index) * 10
        : score,
    0,
  );
  const contextBonus = Math.min(candidate.contextWindow ?? 0, 262_144) / 20_000;
  const outputBonus = Math.min(candidate.maxTokens ?? 0, 16_384) / 2_000;

  return capabilityScore + contextBonus + outputBonus;
}

function isSameModel(left: ModelProfile, right: ModelProfile): boolean {
  return left.id === right.id && left.provider === right.provider;
}
