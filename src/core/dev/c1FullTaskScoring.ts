import * as path from "path";

export type C1FullTaskPhase = "planner" | "executor" | "correction" | "reviewer";

export const C1_FULL_TASK_PHASES: readonly C1FullTaskPhase[] = [
  "planner",
  "executor",
  "correction",
  "reviewer",
];

export interface C1FullTaskAssertion {
  id: string;
  kind: string;
  target?: string;
  pattern?: string;
  required: boolean;
}

export interface C1FullTaskScoringTask {
  id: string;
  successAssertions: C1FullTaskAssertion[];
  requiredProvenance: {
    paths: Array<{ path: string }>;
  };
  allowedMutations: {
    paths: string[];
    maxFilesChanged: number;
  };
}

export interface C1FullTaskObservedOutcome {
  runStatus: string;
  verificationStatus?: string;
  independentTest?: {
    passed: boolean;
  };
  fileContents: Record<string, string | undefined>;
  changedPaths: string[];
  readPaths: string[];
}

export interface C1FullTaskChecks {
  runCompleted: boolean;
  verifierPassed: boolean;
  independentTestPassed: boolean | "not_required";
  failedAssertionIds: string[];
  missingProvenancePaths: string[];
  unexpectedMutationPaths: string[];
  changedFileCount: number;
  withinMaxFilesChanged: boolean;
}

export interface C1FullTaskScore {
  verifiedCorrect: boolean;
  blockerReasons: string[];
}

export interface C1FullTaskCallSample {
  phase: C1FullTaskPhase;
  status: "completed" | "failed";
  durationMs: number;
  requestChars: number;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  failureCategory?: string;
}

export interface C1FullTaskCellSummaryInput {
  taskId: string;
  providerProfileId: string;
  armId?: string;
  correctionTriggered: boolean;
  elapsedMs: number;
  score: C1FullTaskScore;
  calls: C1FullTaskCallSample[];
}

export function normalizeC1WorkspacePath(value: string): string {
  return path.posix.normalize(value.replace(/\\/g, "/")).replace(/^\.\//, "");
}

export function evaluateC1FullTaskOutcome(
  task: C1FullTaskScoringTask,
  outcome: C1FullTaskObservedOutcome,
): { checks: C1FullTaskChecks; score: C1FullTaskScore } {
  const requiresCommand = task.successAssertions.some((assertion) =>
    assertion.required && assertion.kind === "command_passed"
  );
  const readPaths = new Set(outcome.readPaths.map(normalizeC1WorkspacePath));
  const changedPaths = Array.from(
    new Set(outcome.changedPaths.map(normalizeC1WorkspacePath)),
  ).sort();
  const allowedPaths = new Set(
    task.allowedMutations.paths.map(normalizeC1WorkspacePath),
  );
  const runCompleted = outcome.runStatus === "completed";
  const independentTestPassed = requiresCommand
    ? outcome.independentTest?.passed === true
    : "not_required" as const;

  const failedAssertionIds = task.successAssertions
    .filter((assertion) => assertion.required)
    .filter((assertion) =>
      !assertionHolds(assertion, outcome, runCompleted, readPaths)
    )
    .map((assertion) => assertion.id);

  const checks: C1FullTaskChecks = {
    runCompleted,
    verifierPassed: outcome.verificationStatus === "passed",
    independentTestPassed,
    failedAssertionIds,
    missingProvenancePaths: task.requiredProvenance.paths
      .map((entry) => normalizeC1WorkspacePath(entry.path))
      .filter((entryPath) => !readPaths.has(entryPath)),
    unexpectedMutationPaths: changedPaths.filter((changed) =>
      !allowedPaths.has(changed)
    ),
    changedFileCount: changedPaths.length,
    withinMaxFilesChanged:
      changedPaths.length <= task.allowedMutations.maxFilesChanged,
  };

  const blockerReasons = [
    checks.runCompleted ? undefined : `run_${outcome.runStatus}`,
    checks.verifierPassed
      ? undefined
      : `verifier_${outcome.verificationStatus ?? "missing"}`,
    checks.independentTestPassed === false
      ? "independent_test_failed"
      : undefined,
    ...checks.failedAssertionIds.map((id) => `assertion_failed:${id}`),
    ...checks.missingProvenancePaths.map((entry) => `provenance_unread:${entry}`),
    ...checks.unexpectedMutationPaths.map((entry) =>
      `unexpected_mutation:${entry}`
    ),
    checks.withinMaxFilesChanged ? undefined : "too_many_files_changed",
  ].filter((reason): reason is string => Boolean(reason));

  return {
    checks,
    score: {
      verifiedCorrect: blockerReasons.length === 0,
      blockerReasons,
    },
  };
}

function assertionHolds(
  assertion: C1FullTaskAssertion,
  outcome: C1FullTaskObservedOutcome,
  runCompleted: boolean,
  readPaths: Set<string>,
): boolean {
  const target = assertion.target
    ? normalizeC1WorkspacePath(assertion.target)
    : undefined;
  const content = target === undefined ? undefined : outcome.fileContents[target];
  switch (assertion.kind) {
    case "final_status":
      return runCompleted;
    case "file_contains":
      return content !== undefined && content.includes(assertion.pattern ?? "");
    case "file_not_contains":
      return content === undefined || !content.includes(assertion.pattern ?? "");
    case "command_passed":
      return outcome.independentTest?.passed === true;
    case "provenance_contains":
      return target !== undefined && readPaths.has(target);
    default:
      return false;
  }
}

export function summarizeC1FullTaskCells(cells: C1FullTaskCellSummaryInput[]) {
  const groups = new Map<string, C1FullTaskCellSummaryInput[]>();
  for (const cell of cells) {
    const key = `${cell.providerProfileId}::${cell.taskId}::${cell.armId ?? ""}`;
    const group = groups.get(key) ?? [];
    group.push(cell);
    groups.set(key, group);
  }

  return Array.from(groups.values()).map((group) => {
    const [first] = group;
    const calls = group.flatMap((cell) => cell.calls);
    const verifiedCorrect = group.filter((cell) => cell.score.verifiedCorrect)
      .length;
    const totals = summarizeC1Calls(calls);
    return {
      taskId: first.taskId,
      providerProfileId: first.providerProfileId,
      armId: first.armId,
      runs: group.length,
      verifiedCorrect,
      correctionTriggered: group.filter((cell) => cell.correctionTriggered)
        .length,
      blockerReasons: countValues(
        group.flatMap((cell) => cell.score.blockerReasons),
      ),
      totals,
      costPerVerifiedCorrect: verifiedCorrect
        ? {
          knownModelTokens: round(totals.knownModelTokens / verifiedCorrect),
          providerCalls: round(totals.calls / verifiedCorrect),
          providerDurationMs: round(totals.providerDurationMs / verifiedCorrect),
          wallClockMs: round(
            sum(group.map((cell) => cell.elapsedMs)) / verifiedCorrect,
          ),
        }
        : "no_verified_correct_runs",
      perCell: {
        elapsedMs: c1FullTaskStats(group.map((cell) => cell.elapsedMs)),
        providerCalls: c1FullTaskStats(group.map((cell) => cell.calls.length)),
      },
      perCall: summarizeC1CallDistributions(calls),
      phaseAttribution: attributeC1CallsByPhase(calls),
    };
  }).sort((left, right) =>
    left.providerProfileId.localeCompare(right.providerProfileId) ||
    left.taskId.localeCompare(right.taskId) ||
    (left.armId ?? "").localeCompare(right.armId ?? "")
  );
}

export function summarizeC1Calls(calls: C1FullTaskCallSample[]) {
  const inputTokens = sum(calls.map((call) => call.inputTokens ?? 0));
  const outputTokens = sum(calls.map((call) => call.outputTokens ?? 0));
  const reasoningTokens = sum(calls.map((call) => call.reasoningTokens ?? 0));
  return {
    calls: calls.length,
    failedCalls: calls.filter((call) => call.status === "failed").length,
    usageUnavailableCalls: calls.filter((call) =>
      call.inputTokens === undefined || call.outputTokens === undefined
    ).length,
    inputTokens,
    outputTokens,
    reasoningTokens,
    knownModelTokens: inputTokens + outputTokens + reasoningTokens,
    requestChars: sum(calls.map((call) => call.requestChars)),
    providerDurationMs: sum(calls.map((call) => call.durationMs)),
  };
}

export function summarizeC1CallDistributions(calls: C1FullTaskCallSample[]) {
  return {
    durationMs: c1FullTaskStats(calls.map((call) => call.durationMs)),
    inputTokens: c1FullTaskStats(definedValues(calls, "inputTokens")),
    outputTokens: c1FullTaskStats(definedValues(calls, "outputTokens")),
    reasoningTokens: c1FullTaskStats(definedValues(calls, "reasoningTokens")),
  };
}

export function attributeC1CallsByPhase(calls: C1FullTaskCallSample[]) {
  const totals = summarizeC1Calls(calls);
  return C1_FULL_TASK_PHASES.map((phase) => {
    const phaseTotals = summarizeC1Calls(
      calls.filter((call) => call.phase === phase),
    );
    return {
      phase,
      ...phaseTotals,
      shareOfProviderDuration: share(
        phaseTotals.providerDurationMs,
        totals.providerDurationMs,
      ),
      shareOfKnownModelTokens: share(
        phaseTotals.knownModelTokens,
        totals.knownModelTokens,
      ),
    };
  }).filter((entry) => entry.calls > 0);
}

export function c1FullTaskStats(values: number[]) {
  const numeric = values.filter((value) => Number.isFinite(value))
    .sort((left, right) => left - right);
  if (!numeric.length) {
    return { count: 0 };
  }
  return {
    count: numeric.length,
    min: numeric[0],
    median: percentile(numeric, 0.5),
    p90: percentile(numeric, 0.9),
    max: numeric[numeric.length - 1],
    mean: round(sum(numeric) / numeric.length),
  };
}

function percentile(sortedValues: number[], fraction: number): number {
  if (sortedValues.length === 1) {
    return sortedValues[0];
  }
  const position = (sortedValues.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const weight = position - lower;
  return round(
    sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight,
  );
}

function definedValues(
  calls: C1FullTaskCallSample[],
  key: "inputTokens" | "outputTokens" | "reasoningTokens",
): number[] {
  return calls.map((call) => call[key])
    .filter((value): value is number => value !== undefined);
}

function countValues(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) {
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

function share(part: number, total: number): number {
  return total > 0 ? round(part / total) : 0;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function round(value: number): number {
  return Number(value.toFixed(3));
}

export interface C1FileDelta {
  path: string;
  added: number;
  removed: number;
  testFile: boolean;
  assertionLinesAdded?: number;
  assertionLinesRemoved?: number;
}

const C1_TEST_FILE_PATTERN = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[^/]+$/;
const C1_ASSERTION_LINE_PATTERN = /\bassert\b|\bexpect\(/;

export function isC1TestFile(filePath: string): boolean {
  return C1_TEST_FILE_PATTERN.test(normalizeC1WorkspacePath(filePath));
}

export function parseC1NumstatDeltas(numstat: string): C1FileDelta[] {
  return numstat.split(/\r?\n/)
    .map((line) => line.split("\t"))
    .filter((parts) => parts.length >= 3)
    .map(([added, removed, ...rest]) => {
      const filePath = normalizeC1WorkspacePath(rest.join("\t"));
      return {
        path: filePath,
        added: Number(added) || 0,
        removed: Number(removed) || 0,
        testFile: isC1TestFile(filePath),
      };
    });
}

export function countC1AssertionLineChanges(unifiedDiff: string): {
  assertionLinesAdded: number;
  assertionLinesRemoved: number;
} {
  let assertionLinesAdded = 0;
  let assertionLinesRemoved = 0;
  for (const line of unifiedDiff.split(/\r?\n/)) {
    if (line.startsWith("+++") || line.startsWith("---")) {
      continue;
    }
    if (line.startsWith("+") && C1_ASSERTION_LINE_PATTERN.test(line)) {
      assertionLinesAdded += 1;
    } else if (line.startsWith("-") && C1_ASSERTION_LINE_PATTERN.test(line)) {
      assertionLinesRemoved += 1;
    }
  }
  return { assertionLinesAdded, assertionLinesRemoved };
}

export interface C1FullTaskCellIdentity {
  repetition: number;
  taskId: string;
  providerProfileId: string;
  armId: string;
}

export function c1FullTaskCellKey(cell: C1FullTaskCellIdentity): string {
  return [
    cell.repetition,
    cell.taskId,
    cell.providerProfileId,
    cell.armId,
  ].join("::");
}

export function selectC1ResumedCells<T extends C1FullTaskCellIdentity>(
  previousCells: T[],
  plannedKeys: Set<string>,
): T[] {
  const resumed = new Map<string, T>();
  for (const cell of previousCells) {
    const key = c1FullTaskCellKey(cell);
    if (!plannedKeys.has(key)) {
      throw new Error(
        `Resumed cell ${key} is not part of this run plan; resume with the same tasks, targets, arms and repetitions.`,
      );
    }
    resumed.set(key, cell);
  }
  return Array.from(resumed.values());
}
