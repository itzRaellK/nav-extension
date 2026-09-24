import { mergeAgentRunResults } from "./agentCorrection";
import {
  AgentRuntime,
  getPendingWorkspaceChangeSetOperations,
} from "./agentRuntime";
import {
  AgentChangeSetOperation,
  AgentRunRequest,
  AgentRunResult,
  AgentRuntimeDecisionCheckpointReference,
  AgentRuntimeContextProjection,
  AgentStep,
  AgentWorkingSetCommand,
  AgentWorkingSetFile,
} from "./agentTypes";

export interface AgentTaskContinuationEvent {
  attempt: number;
  maxAttempts: number;
  result: AgentRunResult;
}

export interface AgentTaskContinuationCompleteEvent
  extends AgentTaskContinuationEvent {
  continuation: AgentRunResult;
}

export interface AgentTaskContinuationPromptOptions
  extends AgentTaskContinuationEvent {
  contextProjection?: AgentRuntimeContextProjection;
}

export interface AgentTaskControllerOptions {
  runtime: AgentRuntime;
  runRequest: AgentRunRequest;
  signal: AbortSignal;
  maxContinuationAttempts: number;
  continuationRunIdPrefix?: string;
  buildContinuationGoal(
    options: AgentTaskContinuationPromptOptions,
  ): string;
  buildContinuationContext(
    options: AgentTaskContinuationPromptOptions,
  ): string | undefined;
  buildContinuationContextProjection?(
    options: AgentTaskContinuationEvent,
  ): AgentRuntimeContextProjection | undefined;
  onContinuationStart?(
    event: AgentTaskContinuationEvent,
  ): void | Promise<void>;
  onContinuationComplete?(
    event: AgentTaskContinuationCompleteEvent,
  ): void | Promise<void>;
}

export async function runAgentTaskWithContinuations(
  options: AgentTaskControllerOptions,
): Promise<AgentRunResult> {
  let result = await options.runtime.run(options.runRequest);

  for (
    let attempt = 1;
    shouldContinueAgentTask(result) &&
      attempt <= options.maxContinuationAttempts;
    attempt += 1
  ) {
    throwIfCanceled(options.signal);
    const event = {
      attempt,
      maxAttempts: options.maxContinuationAttempts,
      result,
    };
    await options.onContinuationStart?.(event);
    const contextProjection = options.buildContinuationContextProjection?.(
      event,
    );

    const continuation = await options.runtime.run({
      ...options.runRequest,
      runId: `${options.continuationRunIdPrefix ?? options.runRequest.runId ?? "agent"}-continue-${attempt}`,
      goal: options.buildContinuationGoal({
        ...event,
        contextProjection,
      }),
      context: options.buildContinuationContext({
        ...event,
        contextProjection,
      }),
      contextProjection,
    });

    result = mergeAgentRunResults(result, continuation);
    await options.onContinuationComplete?.({
      ...event,
      continuation,
      result,
    });

    if (!shouldContinueAgentTask(continuation)) {
      break;
    }
  }

  return result;
}

export function shouldContinueAgentTask(result: AgentRunResult): boolean {
  if (result.status === "max_steps") {
    return true;
  }

  if (result.status !== "failed" || result.failure?.source !== "runtime") {
    return false;
  }

  return isRecoverableRuntimeFailureMessage(result.failure.message);
}

export function isRecoverableRuntimeFailureMessage(message: string): boolean {
  return /repeated identical tool-call guidance was ignored/i.test(message) ||
    /^ERR_BUDGET_EXCEEDED: Runtime budget exceeded for (?:recovery attempts|repeated equivalent actions|read operations)\./i
      .test(message);
}

export function formatAgentTaskContinuationState(
  result: AgentRunResult,
  options: {
    maxFiles?: number;
    maxCommands?: number;
    maxSteps?: number;
    maxObservationChars?: number;
    contextProjection?: AgentRuntimeContextProjection;
  } = {},
): string {
  const maxFiles = options.maxFiles ?? 24;
  const maxCommands = options.maxCommands ?? 12;
  const maxSteps = options.maxSteps ?? 8;
  const maxObservationChars = options.maxObservationChars ?? 700;

  return [
    formatContinuationChangeSet(result),
    formatContinuationCheckpoint(result),
    formatContinuationFiles(result.workingSet.files, maxFiles),
    formatContinuationCommands(result.workingSet.commands, maxCommands),
    formatContinuationSteps(
      result.steps,
      maxSteps,
      maxObservationChars,
      getProjectedContinuationStepIndexes(options.contextProjection),
    ),
  ].join("\n\n");
}

export function buildAgentTaskContinuationContextProjection(
  result: AgentRunResult,
  options: {
    maxReferences?: number;
    maxSummaryChars?: number;
  } = {},
): AgentRuntimeContextProjection | undefined {
  const maxReferences = Math.max(1, options.maxReferences ?? 8);
  const maxSummaryChars = Math.max(80, options.maxSummaryChars ?? 220);
  const references: Array<{
    stepIndex: number;
    reference: AgentRuntimeDecisionCheckpointReference;
  }> = [];

  for (const step of result.steps) {
    if (
      step.decision.type !== "tool" ||
      !step.observation ||
      step.observation.isError
    ) {
      continue;
    }

    const metadata = step.observation.metadata ?? {};
    const sourcePath = typeof metadata.path === "string"
      ? metadata.path
      : undefined;
    const sourceVersion = typeof metadata.sha256 === "string"
      ? metadata.sha256
      : typeof metadata.sourceVersion === "string"
      ? metadata.sourceVersion
      : undefined;
    if (!sourcePath || !sourceVersion) {
      continue;
    }

    const range = typeof metadata.range === "string"
      ? metadata.range
      : undefined;
    references.push({
      stepIndex: step.index,
      reference: {
        path: sourcePath,
        sourceVersion,
        ...(range ? { range } : {}),
        summary: summarizeContinuationObservation(
          step,
          sourcePath,
          maxSummaryChars,
        ),
      },
    });
  }

  const selectedReferences = references.slice(-maxReferences);

  if (!selectedReferences.length) {
    return undefined;
  }

  return {
    enabled: true,
    checkpoint: {
      id: `${result.runId}-continuation-checkpoint`,
      status: "sufficient",
      freshness: "fresh",
      summary:
        "Previous runtime evidence has current sourceVersion provenance and can be treated as compact continuation support.",
      provenance: selectedReferences.map((entry) => entry.reference),
      consumedStepIndexes: selectedReferences.map((entry) => entry.stepIndex),
    },
  };
}

function formatContinuationChangeSet(result: AgentRunResult): string {
  const changeSet = result.changeSet ?? result.workingSet.changeSet;

  if (!changeSet) {
    return [
      "Accepted change set:",
      "- No formal change set was recorded.",
      "Pending workspace operations:",
      "- Unknown; use the recorded mutations and recent observations below.",
    ].join("\n");
  }

  const pending = getPendingWorkspaceChangeSetOperations(result.steps);
  const operations = changeSet.operations.length
    ? changeSet.operations.map((operation) =>
      `- ${formatChangeSetOperation(operation)}`
    )
    : ["- No operations declared."];

  return [
    "Accepted change set:",
    `Summary: ${changeSet.summary}`,
    ...operations,
    "Pending workspace operations:",
    ...(pending.length
      ? pending.map((operation) => `- ${formatChangeSetOperation(operation)}`)
      : ["- None."]),
  ].join("\n");
}

function formatContinuationCheckpoint(result: AgentRunResult): string {
  const changedFiles = result.workingSet.files.filter(
    (file) => file.operation !== "read",
  );
  const successfulCommands = result.workingSet.commands.filter(
    (command) => command.exitCode === 0 && !command.timedOut,
  );
  const failedCommands = result.workingSet.commands.filter(
    (command) => (
      command.exitCode !== undefined &&
      command.exitCode !== 0
    ) || command.timedOut,
  );

  return [
    "Completion checkpoint:",
    `- Accepted workspace mutations: ${changedFiles.length}.`,
    `- Successful command/verifier runs: ${successfulCommands.length}.`,
    `- Failed or timed-out command/verifier runs: ${failedCommands.length}.`,
    "- A rejected verification command does not invalidate an accepted workspace mutation.",
  ].join("\n");
}

function formatChangeSetOperation(operation: AgentChangeSetOperation): string {
  switch (operation.kind) {
    case "rename":
      return `rename ${operation.from ?? "?"} -> ${operation.to ?? "?"}`;
    case "command":
      return `command ${operation.command ?? "?"}`;
    case "verify":
      return `verify ${operation.command ?? operation.path ?? "?"}`;
    default:
      return `${operation.kind} ${operation.path ?? "?"}`;
  }
}

function formatContinuationFiles(
  files: AgentWorkingSetFile[],
  maxFiles: number,
): string {
  const content = files.length
    ? files
      .slice(0, maxFiles)
      .map((file) => `- ${file.operation}: ${file.path}`)
      .join("\n")
    : "- No files recorded yet.";

  return `Files touched/read:\n${content}`;
}

function formatContinuationCommands(
  commands: AgentWorkingSetCommand[],
  maxCommands: number,
): string {
  const content = commands.length
    ? commands.slice(-maxCommands).map(formatCommand).join("\n")
    : "- No commands recorded yet.";

  return `Commands run:\n${content}`;
}

function formatCommand(command: AgentWorkingSetCommand): string {
  if (command.tool === "tests.run") {
    return `- tests.run ${command.script ?? "test"} exit=${String(command.exitCode)} timedOut=${String(Boolean(command.timedOut))}`;
  }

  return `- terminal.run ${[
    command.command,
    ...(command.args ?? []),
  ].filter(Boolean).join(" ")} exit=${String(command.exitCode)} timedOut=${String(Boolean(command.timedOut))}`;
}

function formatContinuationSteps(
  steps: AgentStep[],
  maxSteps: number,
  maxObservationChars: number,
  projectedStepIndexes: ReadonlySet<number> = new Set(),
): string {
  if (!steps.length) {
    return "Recent steps:\n- No previous steps recorded.";
  }

  return `Recent steps:\n${steps
    .slice(-maxSteps)
    .map((step) => {
      const decision = step.decision.type === "tool"
        ? `${step.decision.name} ${JSON.stringify(step.decision.input)}`
        : `final: ${step.decision.content}`;
      if (projectedStepIndexes.has(step.index)) {
        return `- ${decision} -> covered by continuation checkpoint`;
      }
      const observation = step.observation?.content
        ? ` -> ${truncateText(step.observation.content, maxObservationChars)}`
        : "";

      return `- ${decision}${observation}`;
    })
    .join("\n")}`;
}

function getProjectedContinuationStepIndexes(
  contextProjection: AgentRuntimeContextProjection | undefined,
): ReadonlySet<number> {
  const indexes = contextProjection?.enabled
    ? contextProjection.checkpoint?.consumedStepIndexes ?? []
    : [];
  return new Set(indexes.filter((index) =>
    Number.isInteger(index) && index >= 0
  ));
}

function summarizeContinuationObservation(
  step: AgentStep,
  sourcePath: string,
  maxChars: number,
): string {
  const toolName = step.decision.type === "tool" ? step.decision.name : "step";
  const summary = `${toolName} observed current versioned evidence for ${sourcePath}; literal content remains recoverable by provenance if needed.`;
  return truncateText(summary, maxChars);
}

function truncateText(value: string, maxChars: number): string {
  return value.length <= maxChars
    ? value
    : `${value.slice(0, maxChars)} [truncated]`;
}

function throwIfCanceled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Request canceled.");
  }
}
