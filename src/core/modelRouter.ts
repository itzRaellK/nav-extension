import {
  ModelCapability,
  ModelProfile,
} from "./modelRegistry";

export type ModelIntent = "chat" | "coder" | "agent" | "review";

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

const AGENT_PATTERNS = [
  /\bagent(e)?\b/i,
  /\btool(s)?\b/i,
  /\bferramentas?\b/i,
  /\bworkspace\b/i,
  /\bterminal\b/i,
  /\bexecut(ar|e|a)\b/i,
  /\b(leia|ler|abra|abrir|inspecione|investigue|busque|procure)\b.*\b(arquivo|repo|reposit[oó]rio|package\.json)\b/i,
  /\bcrie?\s+arquivos?\b/i,
  /\baltere?\s+arquivos?\b/i,
  /\bimplemente?\b/i,
  /\bfaça\b/i,
];

const REVIEW_PATTERNS = [
  /\breview\b/i,
  /\brevis(a|ar|ão)\b/i,
  /\bauditoria\b/i,
  /\bbug(s)?\b/i,
  /\bris(c|k)o(s)?\b/i,
  /\bregress(ão|ao|ion)\b/i,
];

const CODER_PATTERNS = [
  /\bc[oó]digo\b/i,
  /\bprograma(ç|c)[aã]o\b/i,
  /\btypescript\b/i,
  /\bjavascript\b/i,
  /\breact\b/i,
  /\bnode\b/i,
  /\bclasse\b/i,
  /\bfun[cç][aã]o\b/i,
  /\bprovider\b/i,
  /\brefator(ar|e|a)\b/i,
  /\bcorrig(ir|e|a)\b/i,
];

export class ModelRouter {
  route(
    prompt: string,
    candidates: ModelProfile[],
    selection?: ModelSelection,
    intentOverride?: ModelIntent,
  ): ModelRoute {
    const intent = intentOverride ?? this.detectIntent(prompt);
    const profile = selection
      ? this.pickSelectedProfile(selection, candidates, intent)
      : this.pickProfile(intent, candidates);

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

  detectIntent(prompt: string): ModelIntent {
    if (AGENT_PATTERNS.some((pattern) => pattern.test(prompt))) {
      return "agent";
    }

    if (REVIEW_PATTERNS.some((pattern) => pattern.test(prompt))) {
      return "review";
    }

    if (CODER_PATTERNS.some((pattern) => pattern.test(prompt))) {
      return "coder";
    }

    return "chat";
  }

  private pickProfile(
    intent: ModelIntent,
    candidates: ModelProfile[],
  ): ModelProfile {
    const profile = candidates.find(
      (candidate) =>
        (candidate.status ?? "available") === "available" &&
        candidate.capabilities.includes(intent as ModelCapability),
    );

    if (profile) {
      return profile;
    }

    const chatFallback = candidates.find(
      (candidate) =>
        (candidate.status ?? "available") === "available" &&
        candidate.capabilities.includes("chat"),
    );

    if (chatFallback) {
      return chatFallback;
    }

    throw new Error(
      `No configured available model can handle intent: ${intent}. Run Nav: Add Model or update nextdev.models.`,
    );
  }
}
