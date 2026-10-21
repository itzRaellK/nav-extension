import type { ModelProfile } from "./modelRegistry";

/**
 * Where an effective context window came from: the user's profile, a known
 * model family, or a conservative default for cloud or local endpoints.
 */
export type ContextWindowSource =
  | "profile"
  | "known-model"
  | "cloud-default"
  | "local-default";

export interface ResolvedContextWindow {
  contextWindow: number;
  source: ContextWindowSource;
}

/**
 * Modern cloud chat models accept at least 128k tokens. Falling back to a
 * small window starved the agent's step history (C1.15/C1.16: a GLM profile
 * without `contextWindow` ran at 8,192 tokens, so file reads were reduced to
 * receipts and the model reread the same files without ever editing).
 */
export const CLOUD_DEFAULT_CONTEXT_WINDOW = 131_072;

/** Ollama's default `num_ctx`; local models are often run with small windows. */
export const LOCAL_DEFAULT_CONTEXT_WINDOW = 8_192;

/**
 * Only families with an authoritative published limit. Unknown cloud models
 * use the conservative cloud default instead of a guess.
 */
const KNOWN_MODEL_CONTEXT_WINDOWS: Array<{
  pattern: RegExp;
  contextWindow: number;
}> = [
  // zai-org/GLM-5.3-Flash checkpoint: max context 1,048,576.
  { pattern: /(^|[/:-])glm-5\.3(-flash)?($|[/:-])/i, contextWindow: 1_048_576 },
];

export function resolveModelContextWindow(
  profile: Pick<ModelProfile, "id" | "provider" | "endpoint" | "contextWindow">,
): ResolvedContextWindow {
  if (
    typeof profile.contextWindow === "number" &&
    Number.isInteger(profile.contextWindow) &&
    profile.contextWindow > 0
  ) {
    return { contextWindow: profile.contextWindow, source: "profile" };
  }

  const known = KNOWN_MODEL_CONTEXT_WINDOWS.find((entry) =>
    entry.pattern.test(profile.id)
  );
  if (known) {
    return { contextWindow: known.contextWindow, source: "known-model" };
  }

  return isLocalModelProfile(profile)
    ? { contextWindow: LOCAL_DEFAULT_CONTEXT_WINDOW, source: "local-default" }
    : { contextWindow: CLOUD_DEFAULT_CONTEXT_WINDOW, source: "cloud-default" };
}

export function isLocalModelProfile(
  profile: Pick<ModelProfile, "provider" | "endpoint">,
): boolean {
  if (profile.provider === "ollama") {
    return true;
  }
  if (!profile.endpoint) {
    return false;
  }
  try {
    const host = new URL(profile.endpoint).hostname.toLowerCase();
    return host === "localhost" || host === "::1" || host === "[::1]" ||
      host.startsWith("127.") || host.endsWith(".local") ||
      host === "0.0.0.0";
  } catch {
    return false;
  }
}
