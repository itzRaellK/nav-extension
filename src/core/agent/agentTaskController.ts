import { mergeAgentRunResults } from "./agentCorrection";
import {
  AgentRuntime,
  getPendingWorkspaceChangeSetOperations,
} from "./agentRuntime";
import {
  AgentChangeSetOperation,
  AgentRunRequest,
  AgentRunResult,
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
  extends AgentTaskContinuationEvent {}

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

    const continuation = await options.runtime.run({
      ...options.runRequest,
      runId: `${options.continuationRunIdPrefix ?? options.runRequest.runId ?? "agent"}-continue-${attempt}`,
      goal: options.buildContinuationGoal(event),
      context: options.buildContinuationContext(event),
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
    formatContinuationSteps(result.steps, maxSteps, maxObservationChars),
  ].join("\n\n");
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
      const observation = step.observation?.content
        ? ` -> ${truncateText(step.observation.content, maxObservationChars)}`
        : "";

      return `- ${decision}${observation}`;
    })
    .join("\n")}`;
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
