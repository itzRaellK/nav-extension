import { formatTranslatedContext } from "./contextCondenser";
import { TranslatedContext } from "./contextTypes";

/**
 * How repository references (RepoMap, attachments, NavBrain, ProjectMemory)
 * reach the model.
 *
 * - `condense`: they go to the context condenser, and once a condensed
 *   context exists it replaces them.
 * - `passthrough`: the condenser sees the conversation only; the references
 *   reach the model literally, next to any condensed history.
 *
 * Agent turns always pass through: probes on gemma4:e2b at 4k, 8k and 12k
 * windows reduced a 120-file RepoMap to one generic sentence with no paths or
 * scripts, and the agent has tools to go further than the map. Chat and Shadow
 * have no such tools, so they condense only references too large to send.
 */
export type RepositoryContextPolicy = "condense" | "passthrough";

const CHARS_PER_TOKEN = 3;
const MAX_REFERENCE_WINDOW_SHARE = 0.4;

export function getRepositoryContextPolicy(
  workflow: "chat" | "agent" | "shadow",
  size?: { referenceChars: number; contextWindow: number },
): RepositoryContextPolicy {
  if (workflow === "agent") {
    return "passthrough";
  }
  const maxReferenceChars = (size?.contextWindow ?? 0) * CHARS_PER_TOKEN *
    MAX_REFERENCE_WINDOW_SHARE;
  return size && size.referenceChars <= maxReferenceChars
    ? "passthrough"
    : "condense";
}

/** The references the condenser may see under a policy. */
export function getCondenserRepositoryReferences(
  policy: RepositoryContextPolicy,
  repositoryReferences: string | undefined,
): string | undefined {
  return policy === "condense" ? repositoryReferences || undefined : undefined;
}

export function composeConversationModelContext(options: {
  policy: RepositoryContextPolicy;
  translatedContext?: TranslatedContext;
  repositoryReferences?: string;
  /** Whether this turn produced or reused a condensed context. */
  condensed: boolean;
}): string | undefined {
  const keepReferences = options.policy === "passthrough" ||
    !options.condensed;
  return [
    options.translatedContext
      ? formatTranslatedContext(options.translatedContext)
      : undefined,
    keepReferences ? options.repositoryReferences || undefined : undefined,
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n") || undefined;
}
