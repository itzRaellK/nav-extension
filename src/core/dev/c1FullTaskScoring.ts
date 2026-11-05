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
  /** Evaluator-only tests copied in after the run; absent when the task has none. */
  hiddenTest?: {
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
  hiddenTestPassed: boolean | "not_required";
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
  cachedInputTokens?: number;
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
    hiddenTestPassed: outcome.hiddenTest
      ? outcome.hiddenTest.passed
      : "not_required",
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
    checks.hiddenTestPassed === false ? "hidden_test_failed" : undefined,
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
  const cacheReported = calls.filter((call) =>
    call.cachedInputTokens !== undefined && call.inputTokens !== undefined
  );
  const cacheReportedInput = sum(
    cacheReported.map((call) => call.inputTokens ?? 0),
  );
  const cachedInputTokens = sum(
    cacheReported.map((call) => call.cachedInputTokens ?? 0),
  );
  return {
    calls: calls.length,
    failedCalls: calls.filter((call) => call.status === "failed").length,
    usageUnavailableCalls: calls.filter((call) =>
      call.inputTokens === undefined || call.outputTokens === undefined
    ).length,
    inputTokens,
    cacheReportedCalls: cacheReported.length,
    cachedInputTokens,
    cacheHitRate: cacheReportedInput > 0
      ? cachedInputTokens / cacheReportedInput
      : undefined,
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

/**
 * Sanitized step trajectory: what the model chose, what tools ran and what
 * the runtime reported, with times relative to the cell start. No file
 * contents, prompts or model text.
 */
export type C1TrajectoryEntry =
  | {
    t: number;
    kind: "model";
    phase: C1FullTaskPhase;
    tools: string[];
    finalChars?: number;
    finalShape?: C1FinalTextShape;
    ms: number;
    failed?: string;
  }
  | {
    t: number;
    kind: "tool";
    name: string;
    path?: string;
    ops?: string[];
    ok: boolean;
    code?: string;
    denied?: boolean;
    errorClass?: C1ToolErrorClass;
    patch?: C1PatchShape;
  }
  | {
    t: number;
    kind: "activity";
    activity: string;
    status: string;
    label: string;
  };

/**
 * Structural signals of a text answer, without its content: whether it
 * carries tool-call markup (Hermes JSON, GLM arg_key pairs), names a tool,
 * or contains code or diff lines. Used to tell a real final answer from a
 * tool call the parser did not recognize.
 */
export interface C1FinalTextShape {
  toolCallTag: boolean;
  argKeyMarkup: boolean;
  functionCallTag: boolean;
  mentionsTool: boolean;
  codeFence: boolean;
  diffLines: number;
  endsWithQuestion: boolean;
}

export function describeC1FinalTextShape(content: string): C1FinalTextShape {
  return {
    toolCallTag: /<tool_call>/i.test(content),
    argKeyMarkup: /<arg_key>/i.test(content),
    functionCallTag: /<function_call>/i.test(content),
    mentionsTool:
      /\b(workspace\.[a-zA-Z]+|applyPatch|planChanges|tests\.run)\b/.test(
        content,
      ),
    codeFence: content.includes("```"),
    diffLines: (content.match(/^(?:\+(?!\+\+)|-(?!--)).*\S/gm) ?? []).length,
    endsWithQuestion: content.trim().endsWith("?"),
  };
}

const C1_READ_TOOL_NAMES = new Set(["workspace.readFile", "workspace.readRange"]);
const C1_WRITE_TOOL_NAMES = new Set([
  "workspace.applyPatch",
  "workspace.createFile",
  "workspace.renameFile",
  "workspace.deleteFile",
]);

export function summarizeC1Trajectory(entries: C1TrajectoryEntry[]) {
  const models = entries.filter((entry) => entry.kind === "model");
  const tools = entries.filter((entry) => entry.kind === "tool");
  const readsByPath: Record<string, number> = {};
  for (const entry of tools) {
    if (C1_READ_TOOL_NAMES.has(entry.name) && entry.ok && entry.path) {
      const key = normalizeC1WorkspacePath(entry.path);
      readsByPath[key] = (readsByPath[key] ?? 0) + 1;
    }
  }

  let longestRepeatedChoice = 0;
  let streak = 0;
  let previous: string | undefined;
  for (const entry of models) {
    const choice = entry.failed
      ? undefined
      : entry.tools.length
      ? [...entry.tools].sort().join("+")
      : "final";
    streak = choice !== undefined && choice === previous ? streak + 1 : 1;
    previous = choice;
    longestRepeatedChoice = Math.max(longestRepeatedChoice, streak);
  }

  // Planner and reviewer calls answer without tools by design; only the
  // executor (and its correction) ends the task with a final answer.
  const finals = models.filter((entry) =>
    !entry.failed && !entry.tools.length &&
    (entry.phase === "executor" || entry.phase === "correction")
  );
  const plans = tools.filter((entry) => entry.name === "workspace.planChanges");
  const writes = tools.filter((entry) => C1_WRITE_TOOL_NAMES.has(entry.name));
  const runtimeFailures = entries.filter((entry) =>
    entry.kind === "activity" && entry.status === "failed"
  );
  const runtimeFailureLabels: Record<string, number> = {};
  for (const entry of runtimeFailures) {
    if (entry.kind === "activity") {
      runtimeFailureLabels[entry.label] =
        (runtimeFailureLabels[entry.label] ?? 0) + 1;
    }
  }

  return {
    modelDecisions: models.length,
    failedModelCalls: models.filter((entry) => entry.failed).length,
    finalAnswers: finals.length,
    rejectedFinalAnswers: Math.max(0, finals.length - 1),
    finalsWithToolMarkup: finals.filter((entry) =>
      entry.finalShape?.toolCallTag || entry.finalShape?.argKeyMarkup ||
      entry.finalShape?.functionCallTag
    ).length,
    readsByPath,
    maxReadsOfOnePath: Math.max(0, ...Object.values(readsByPath)),
    plans: {
      accepted: plans.filter((entry) => entry.ok).length,
      rejected: plans.filter((entry) => !entry.ok).length,
    },
    writes: {
      ok: writes.filter((entry) => entry.ok).length,
      failed: writes.filter((entry) => !entry.ok).length,
      denied: writes.filter((entry) => entry.denied).length,
    },
    longestRepeatedChoice,
    runtimeFailureLabels,
  };
}

/** Whether a process exists; used to stop a run whose launcher has exited. */
export function isC1ProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Structural shape of a workspace.applyPatch input, without its text:
 * how many edits, how many replace text with identical text, and whether
 * the same input was already sent earlier in the run.
 */
export interface C1PatchShape {
  edits: number;
  identicalEdits: number;
  repeatsEarlierPatch: boolean;
}

export function describeC1PatchShape(
  input: unknown,
  earlierPatchKeys: Set<string>,
): C1PatchShape {
  const changes = (input as { changes?: unknown } | undefined)?.changes;
  const edits = Array.isArray(changes)
    ? changes.flatMap((change) => {
      const list = (change as { edits?: unknown } | undefined)?.edits;
      return Array.isArray(list) ? list : [];
    })
    : [];
  // Same edits re-sent with a fresh sha256 still count as a repeat.
  const key = JSON.stringify(
    Array.isArray(changes)
      ? changes.map((change) => {
        const record = (change ?? {}) as Record<string, unknown>;
        return { path: record.path, edits: record.edits };
      })
      : input ?? null,
  );
  const repeatsEarlierPatch = earlierPatchKeys.has(key);
  earlierPatchKeys.add(key);
  return {
    edits: edits.length,
    identicalEdits: edits.filter((entry) => {
      const record = (entry ?? {}) as Record<string, unknown>;
      return typeof record.oldText === "string" &&
        record.oldText === record.newText;
    }).length,
    repeatsEarlierPatch,
  };
}

export type C1ToolErrorClass =
  | "stale_sha"
  | "text_not_found"
  | "ambiguous_text"
  | "no_change"
  | "changeset"
  | "denied"
  | "other";

/** Classifies a tool error message without keeping it. */
export function classifyC1ToolError(message: string): C1ToolErrorClass {
  if (/has changed since it was read|ERR_STALE_SHA/i.test(message)) {
    return "stale_sha";
  }
  if (/Exact text was not found/i.test(message)) {
    return "text_not_found";
  }
  if (/Exact text is ambiguous/i.test(message)) {
    return "ambiguous_text";
  }
  if (/produced no change/i.test(message)) {
    return "no_change";
  }
  if (/ERR_CHANGESET|ERR_PATH_NOT_DECLARED/i.test(message)) {
    return "changeset";
  }
  if (/User denied/i.test(message)) {
    return "denied";
  }
  return "other";
}
