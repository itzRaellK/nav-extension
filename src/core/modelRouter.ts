import {
  ModelCapability,
  ModelProfile,
} from "./modelRegistry";

export type ModelIntent = "chat" | "coder" | "agent" | "review";

export interface ModelRoute {
  intent: ModelIntent;
  profile: ModelProfile;
}

const AGENT_PATTERNS = [
  /\bagent(e)?\b/i,
  /\btool(s)?\b/i,
  /\bterminal\b/i,
  /\bexecut(ar|e|a)\b/i,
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
  route(prompt: string, candidates: ModelProfile[]): ModelRoute {
    const intent = this.detectIntent(prompt);
    const profile = this.pickProfile(intent, candidates);

    return {
      intent,
      profile,
    };
  }

  private detectIntent(prompt: string): ModelIntent {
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
