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
 * Every conversation passes through: probes on gemma4:e2b at 4k, 8k and 12k
 * windows reduced a 120-file RepoMap to one generic sentence, and the live chat
 * probe answered 2/24 attachment questions from a condensed context against
 * 18/18 literal. `condense` remains for benchmark comparisons.
 */
export type RepositoryContextPolicy = "condense" | "passthrough";

const CHARS_PER_TOKEN = 3;
const MAX_REFERENCE_WINDOW_SHARE = 0.4;

export function getRepositoryContextPolicy(
  _workflow: "chat" | "agent" | "shadow",
): RepositoryContextPolicy {
  return "passthrough";
}

/**
 * Chat and Shadow have no tools to read further, so references that do not
 * fit are cut rather than summarized: an excerpt can still hold the answer,
 * and the model is told the rest is missing.
 */
export function clipRepositoryReferences(
  references: string | undefined,
  contextWindow: number,
): string | undefined {
  const maxChars = Math.floor(
    contextWindow * CHARS_PER_TOKEN * MAX_REFERENCE_WINDOW_SHARE,
  );
  if (!references || references.length <= maxChars) {
    return references;
  }
  const omitted = references.length - maxChars;
  return `${references.slice(0, maxChars)}\n\n[Repository references cut to fit the model window: ${omitted} characters omitted. Say so if the answer may be in the missing part.]`;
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
