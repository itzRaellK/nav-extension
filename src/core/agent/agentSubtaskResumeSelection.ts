import { AgentTaskGraphState } from "./agentSubtasks";

export type AgentSubtaskResumeSelection =
  | {
    kind: "none";
    candidates: [];
  }
  | {
    kind: "selected";
    candidates: AgentTaskGraphState[];
    state: AgentTaskGraphState;
    reason: "explicit-run-id" | "goal-match" | "recent-goal-match" | "single";
  }
  | {
    kind: "ambiguous";
    candidates: AgentTaskGraphState[];
  };

const GENERIC_RESUME_TERMS = new Set([
  "again",
  "anterior",
  "anteriores",
  "continue",
  "continuar",
  "continuacao",
  "continuation",
  "comecamos",
  "comecar",
  "desta",
  "deste",
  "from",
  "grafo",
  "graph",
  "here",
  "incompleto",
  "incomplete",
  "last",
  "latest",
  "onde",
  "paramos",
  "previous",
  "resume",
  "retomar",
  "retome",
  "run",
  "stopped",
  "task",
  "tarefa",
  "that",
  "the",
  "there",
  "this",
  "trabalho",
  "ultimo",
  "vamos",
  "were",
  "where",
  "with",
  "work",
]);

const COMMON_GOAL_TERMS = new Set([
  "add",
  "altere",
  "alterar",
  "change",
  "changes",
  "code",
  "criar",
  "create",
  "edit",
  "editar",
  "file",
  "files",
  "implementar",
  "implement",
  "make",
  "modificar",
  "project",
  "projeto",
  "repo",
  "repository",
  "update",
]);

export function hasAgentSubtaskResumeSignal(goal: string): boolean {
  return /\b(resume|continue|retomar|continuar|onde paramos|where were we)\b/i
    .test(goal);
}

export function selectAgentSubtaskResumeState(
  states: AgentTaskGraphState[],
  goal: string,
): AgentSubtaskResumeSelection {
  const candidates = states
    .filter((state) => state.status !== "completed")
    .sort(compareStateRecency);

  if (!candidates.length) {
    return {
      kind: "none",
      candidates: [],
    };
  }

  const normalizedGoal = normalizeText(goal);
  const explicitMatches = candidates
    .filter((state) =>
      normalizedGoal.includes(normalizeText(state.graph.rootRunId))
    )
    .sort((left, right) =>
      right.graph.rootRunId.length - left.graph.rootRunId.length
    );

  if (explicitMatches.length) {
    const longestLength = explicitMatches[0].graph.rootRunId.length;
    const longestMatches = explicitMatches.filter(
      (state) => state.graph.rootRunId.length === longestLength,
    );

    if (longestMatches.length === 1) {
      return {
        kind: "selected",
        candidates,
        state: longestMatches[0],
        reason: "explicit-run-id",
      };
    }
  }

  if (candidates.length === 1) {
    return {
      kind: "selected",
      candidates,
      state: candidates[0],
      reason: "single",
    };
  }

  const queryTerms = getMeaningfulTerms(goal);
  const scored = candidates.map((state) => ({
    state,
    score: scoreStateMatch(state, normalizedGoal, queryTerms),
  }));
  const highestScore = Math.max(...scored.map((candidate) => candidate.score));

  if (highestScore <= 0) {
    return {
      kind: "ambiguous",
      candidates,
    };
  }

  const bestMatches = scored
    .filter((candidate) => candidate.score === highestScore)
    .map((candidate) => candidate.state)
    .sort(compareStateRecency);

  if (bestMatches.length === 1) {
    return {
      kind: "selected",
      candidates,
      state: bestMatches[0],
      reason: "goal-match",
    };
  }

  const latestTimestamp = toTimestamp(bestMatches[0].updatedAt);
  const equallyRecent = bestMatches.filter(
    (state) => toTimestamp(state.updatedAt) === latestTimestamp,
  );

  if (latestTimestamp > 0 && equallyRecent.length === 1) {
    return {
      kind: "selected",
      candidates,
      state: bestMatches[0],
      reason: "recent-goal-match",
    };
  }

  return {
    kind: "ambiguous",
    candidates: bestMatches,
  };
}

function scoreStateMatch(
  state: AgentTaskGraphState,
  normalizedGoal: string,
  queryTerms: Set<string>,
): number {
  const paths = getStatePaths(state);
  const pathMatches = paths.filter((path) =>
    normalizedGoal.includes(normalizeText(path))
  ).length;
  const searchableText = getStateSearchableText(state);
  const searchableTerms = new Set(tokenize(searchableText));
  const termMatches = [...queryTerms].filter((term) =>
    searchableTerms.has(term)
  ).length;
  const normalizedQuery = [...queryTerms].join(" ");
  const phraseMatch = normalizedQuery.length >= 5 &&
    normalizeText(searchableText).includes(normalizedQuery);

  return pathMatches * 1_000 + termMatches * 10 + (phraseMatch ? 50 : 0);
}

function getStatePaths(state: AgentTaskGraphState): string[] {
  return [
    ...state.graph.changeSet.operations.flatMap((operation) => [
      operation.path,
      operation.from,
      operation.to,
    ]),
    ...state.graph.tasks.flatMap((task) => [
      ...task.writeSet,
      ...task.primaryArtifacts.map((artifact) => artifact.path),
    ]),
  ].filter((value): value is string => Boolean(value));
}

function getStateSearchableText(state: AgentTaskGraphState): string {
  return [
    state.graph.rootGoal,
    state.graph.rootGoalSummary,
    state.graph.changeSet.summary,
    ...state.graph.changeSet.operations.flatMap((operation) => [
      operation.path,
      operation.from,
      operation.to,
      operation.reason,
    ]),
  ].filter((value): value is string => Boolean(value)).join(" ");
}

function getMeaningfulTerms(value: string): Set<string> {
  return new Set(
    tokenize(value).filter((term) =>
      !GENERIC_RESUME_TERMS.has(term) &&
      !COMMON_GOAL_TERMS.has(term)
    ),
  );
}

function tokenize(value: string): string[] {
  return normalizeText(value)
    .match(/[a-z0-9][a-z0-9_.-]{2,}/g) ?? [];
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\\/g, "/")
    .toLowerCase();
}

function compareStateRecency(
  left: AgentTaskGraphState,
  right: AgentTaskGraphState,
): number {
  return toTimestamp(right.updatedAt) - toTimestamp(left.updatedAt);
}

function toTimestamp(value: string): number {
  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp) ? timestamp : 0;
}
