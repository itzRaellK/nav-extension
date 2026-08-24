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
