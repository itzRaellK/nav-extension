import { selectUncoveredMessages } from "./contextCondenserText";
import { ContextCondenserInput } from "./contextTypes";

export type ContextCondensationReason =
  | "history-overflow"
  | "previous-context"
  | "repository-evidence"
  | "literal-history-sufficient"
  | "background-rollup";

export interface ContextCondensationDecision {
  shouldCondense: boolean;
  reason: ContextCondensationReason;
}

/** Tools like Codex and Claude Code condense near 90% of the window. */
const CONDENSE_WINDOW_SHARE = 0.8;
/** Live cloud condensers were measured up to this input. */
const MAX_LITERAL_HISTORY_TOKENS = 60_000;
const HISTORY_CHARS_PER_TOKEN = 3;

export function getHistoryCondensationThreshold(contextWindow: number): number {
  return Math.min(
    Math.floor(contextWindow * CONDENSE_WINDOW_SHARE),
    MAX_LITERAL_HISTORY_TOKENS,
  );
}

export function decideContextCondensation(
  input: ContextCondenserInput,
  recentMessageCount: number,
  options: { ignoreRepositoryEvidence?: boolean } = {},
): ContextCondensationDecision {
  if (
    !options.ignoreRepositoryEvidence &&
    input.repositoryReferences?.trim()
  ) {
    return {
      shouldCondense: true,
      reason: "repository-evidence",
    };
  }

  if (
    input.previousContext &&
    input.previousContextMessageCount === undefined
  ) {
    return {
      shouldCondense: true,
      reason: "previous-context",
    };
  }

  const literalMessageLimit = Math.max(1, recentMessageCount);
  const conversationMessageCount = input.messages.filter(
    (message) => message.role !== "system",
  ).length;
  const coveredMessageCount = input.previousContext
    ? Math.min(
        conversationMessageCount,
        Math.max(0, input.previousContextMessageCount ?? 0),
      )
    : 0;
  const uncoveredMessageCount = conversationMessageCount - coveredMessageCount;

  if (input.contextWindow !== undefined) {
    const uncoveredChars = selectUncoveredMessages(
      input.messages,
      coveredMessageCount,
      recentMessageCount,
    ).reduce((total, message) => total + message.content.length, 0);

    return uncoveredChars / HISTORY_CHARS_PER_TOKEN >
        getHistoryCondensationThreshold(input.contextWindow)
      ? { shouldCondense: true, reason: "history-overflow" }
      : { shouldCondense: false, reason: "literal-history-sufficient" };
  }

  if (uncoveredMessageCount > literalMessageLimit) {
    return {
      shouldCondense: true,
      reason: "history-overflow",
    };
  }

  return {
    shouldCondense: false,
    reason: "literal-history-sufficient",
  };
}
