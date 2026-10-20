import { hasAttemptedMutation } from "./agentActionDiscipline";
import { mergeAgentRunResults } from "./agentCorrection";
import {
  addAgentRuntimeDecisionObservation,
  admitAgentRuntimeDecisionSupport,
  closeAgentRuntimeDecision,
  commitAgentRuntimeDecision,
  createAgentRuntimeDecisionCheckpoint,
  createAgentRuntimeDecisionObservationFromStep,
  createAgentRuntimeDecisionState,
  deriveAgentRuntimeRetentionLeases,
  projectAgentRuntimeDecisionCheckpoint,
} from "./agentDecisionLifecycle";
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
import { ModelLatencyPreference } from "../modelRequestPolicy";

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

export type AgentTaskContinuationProjectionStatus =
  | "disabled"
  | "admitted"
  | "denied"
  | "error";

export type AgentTaskContinuationProjectionDecisionKind =
  | "disabled"
  | "admitted"
  | "admitted_with_provider_preference"
  | "denied_epistemic"
  | "denied_economic"
  | "error";

export type AgentTaskContinuationProjectionReason =
  | "admitted"
  | "flag_disabled"
  | "not_recoverable"
  | "missing_builder"
  | "builder_error"
  | "empty_projection"
  | "projection_disabled"
  | "missing_checkpoint"
  | "checkpoint_not_sufficient"
  | "checkpoint_not_fresh"
  | "material_gaps_open"
  | "missing_provenance"
  | "invalid_provenance"
  | "missing_consumed_steps"
  | "invalid_consumed_steps"
  | "economic_policy_denied";

export interface AgentTaskContinuationProjectionEconomicPolicy {
  provider?: string;
  model?: string;
  policyId?: string;
  admit: boolean;
  reason: string;
  providerEffortPreference?: ModelLatencyPreference;
}

export interface AgentTaskContinuationProjectionEconomicDecision {
  provider?: string;
  model?: string;
  policyId?: string;
  action: "admit" | "deny" | "admit_with_provider_preference";
  reason: string;
  providerEffortPreference?: ModelLatencyPreference;
}

export interface AgentTaskContinuationProjectionDecision
  extends AgentTaskContinuationEvent {
  status: AgentTaskContinuationProjectionStatus;
  reason: AgentTaskContinuationProjectionReason;
  decisionKind: AgentTaskContinuationProjectionDecisionKind;
  contextProjection?: AgentRuntimeContextProjection;
  projectedReferenceCount: number;
  consumedStepCount: number;
  projectedPaths: string[];
  economics?: AgentTaskContinuationProjectionEconomicDecision;
  errorMessage?: string;
}

export type AgentTaskContinuationContextProjectionBuilder = (
  options: AgentTaskContinuationEvent,
) => AgentRuntimeContextProjection | undefined;

export type AgentTaskContinuationProjectionEconomicPolicyResolver = (
  options: AgentTaskContinuationEvent,
) => AgentTaskContinuationProjectionEconomicPolicy | undefined;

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
  enableContinuationContextProjection?: boolean;
  buildContinuationContextProjection?:
    AgentTaskContinuationContextProjectionBuilder;
  continuationProjectionEconomicPolicy?:
    | AgentTaskContinuationProjectionEconomicPolicy
    | AgentTaskContinuationProjectionEconomicPolicyResolver;
  onContinuationProjectionDecision?(
    decision: AgentTaskContinuationProjectionDecision,
  ): void | Promise<void>;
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
    const projectionDecision = resolveAgentTaskContinuationContextProjection(
      event,
      {
        enabled: options.enableContinuationContextProjection ??
          Boolean(options.buildContinuationContextProjection),
        buildContinuationContextProjection:
          options.buildContinuationContextProjection,
        economicPolicy: resolveContinuationProjectionEconomicPolicy(
          options.continuationProjectionEconomicPolicy,
          event,
        ),
      },
    );
    await options.onContinuationProjectionDecision?.(projectionDecision);
    const contextProjection = projectionDecision.status === "admitted"
      ? projectionDecision.contextProjection
      : undefined;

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
      userGoal: options.runRequest.userGoal ?? options.runRequest.goal,
      priorMutationAttempted: options.runRequest.priorMutationAttempted ||
        hasAttemptedMutation(result.steps, (name) =>
          options.runtime.isMutatingTool(name)
        ),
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

export function resolveAgentTaskContinuationContextProjection(
  event: AgentTaskContinuationEvent,
  options: {
    enabled?: boolean;
    buildContinuationContextProjection?:
      AgentTaskContinuationContextProjectionBuilder;
    economicPolicy?: AgentTaskContinuationProjectionEconomicPolicy;
  },
): AgentTaskContinuationProjectionDecision {
  const baseDecision = (
    status: AgentTaskContinuationProjectionStatus,
    reason: AgentTaskContinuationProjectionReason,
    details: Partial<AgentTaskContinuationProjectionDecision> = {},
  ): AgentTaskContinuationProjectionDecision => ({
    ...event,
    status,
    reason,
    decisionKind: getContinuationProjectionDecisionKind(status, reason),
    projectedReferenceCount: 0,
    consumedStepCount: 0,
    projectedPaths: [],
    ...details,
  });

  if (!options.enabled) {
    return baseDecision("disabled", "flag_disabled");
  }

  if (!shouldContinueAgentTask(event.result)) {
    return baseDecision("denied", "not_recoverable");
  }

  if (!options.buildContinuationContextProjection) {
    return baseDecision("denied", "missing_builder");
  }

  let contextProjection: AgentRuntimeContextProjection | undefined;
  try {
    contextProjection = options.buildContinuationContextProjection(event);
  } catch (error) {
    return baseDecision("error", "builder_error", {
      errorMessage: error instanceof Error ? error.message : String(error),
    });
  }

  const admission = inspectContinuationContextProjection(
    event.result,
    contextProjection,
  );
  if (admission.reason) {
    return baseDecision("denied", admission.reason, admission.details);
  }

  const economics = inspectContinuationProjectionEconomics(
    options.economicPolicy,
  );
  if (economics?.action === "deny") {
    return baseDecision("denied", "economic_policy_denied", {
      ...admission.details,
      decisionKind: "denied_economic",
      economics,
    });
  }

  return baseDecision("admitted", "admitted", {
    contextProjection,
    ...(economics ? {
      decisionKind: economics.action === "admit_with_provider_preference"
        ? "admitted_with_provider_preference"
        : "admitted",
      economics,
    } : {}),
    ...admission.details,
  });
}

function resolveContinuationProjectionEconomicPolicy(
  policy:
    | AgentTaskContinuationProjectionEconomicPolicy
    | AgentTaskContinuationProjectionEconomicPolicyResolver
    | undefined,
  event: AgentTaskContinuationEvent,
): AgentTaskContinuationProjectionEconomicPolicy | undefined {
  if (!policy) {
    return undefined;
  }

  return typeof policy === "function" ? policy(event) : policy;
}

function getContinuationProjectionDecisionKind(
  status: AgentTaskContinuationProjectionStatus,
  reason: AgentTaskContinuationProjectionReason,
): AgentTaskContinuationProjectionDecisionKind {
  if (status === "disabled") {
    return "disabled";
  }

  if (status === "error") {
    return "error";
  }

  if (status === "admitted") {
    return "admitted";
  }

  return reason === "economic_policy_denied"
    ? "denied_economic"
    : "denied_epistemic";
}

function inspectContinuationProjectionEconomics(
  policy: AgentTaskContinuationProjectionEconomicPolicy | undefined,
): AgentTaskContinuationProjectionEconomicDecision | undefined {
  if (!policy) {
    return undefined;
  }

  const base = {
    ...(policy.provider ? { provider: policy.provider } : {}),
    ...(policy.model ? { model: policy.model } : {}),
    ...(policy.policyId ? { policyId: policy.policyId } : {}),
    reason: policy.reason,
    ...(policy.providerEffortPreference
      ? { providerEffortPreference: policy.providerEffortPreference }
      : {}),
  };

  if (!policy.admit) {
    return {
      ...base,
      action: "deny",
    };
  }

  return {
    ...base,
    action: policy.providerEffortPreference
      ? "admit_with_provider_preference"
      : "admit",
  };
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

function inspectContinuationContextProjection(
  result: AgentRunResult,
  contextProjection: AgentRuntimeContextProjection | undefined,
): {
  reason?: AgentTaskContinuationProjectionReason;
  details: Partial<AgentTaskContinuationProjectionDecision>;
} {
  if (!contextProjection) {
    return {
      reason: "empty_projection",
      details: {},
    };
  }

  if (!contextProjection.enabled) {
    return {
      reason: "projection_disabled",
      details: {},
    };
  }

  const checkpoint = contextProjection.checkpoint;
  if (!checkpoint) {
    return {
      reason: "missing_checkpoint",
      details: {},
    };
  }

  const references = checkpoint.provenance;
  const consumedStepIndexes = checkpoint.consumedStepIndexes;
  const projectedPaths = references
    .map((reference) => reference.path)
    .filter((pathValue, index, values) => values.indexOf(pathValue) === index);
  const details = {
    projectedReferenceCount: references.length,
    consumedStepCount: consumedStepIndexes.length,
    projectedPaths,
  };

  if (checkpoint.status !== "sufficient") {
    return {
      reason: "checkpoint_not_sufficient",
      details,
    };
  }

  if (checkpoint.freshness !== "fresh") {
    return {
      reason: "checkpoint_not_fresh",
      details,
    };
  }

  if (checkpoint.materialGaps?.length) {
    return {
      reason: "material_gaps_open",
      details,
    };
  }

  if (!references.length) {
    return {
      reason: "missing_provenance",
      details,
    };
  }

  if (
    references.some((reference) =>
      !reference.path.trim() || !reference.sourceVersion.trim()
    )
  ) {
    return {
      reason: "invalid_provenance",
      details,
    };
  }

  if (!consumedStepIndexes.length) {
    return {
      reason: "missing_consumed_steps",
      details,
    };
  }

  const knownStepIndexes = new Set(result.steps.map((step) => step.index));
  if (
    consumedStepIndexes.some((stepIndex) =>
      !Number.isInteger(stepIndex) ||
      stepIndex < 0 ||
      !knownStepIndexes.has(stepIndex)
    )
  ) {
    return {
      reason: "invalid_consumed_steps",
      details,
    };
  }

  return {
    details,
  };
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

export function buildAgentTaskContinuationDecisionLifecycleProjection(
  result: AgentRunResult,
  options: {
    maxReferences?: number;
    maxSummaryChars?: number;
    maxProjectionChars?: number;
  } = {},
): AgentRuntimeContextProjection | undefined {
  const maxReferences = Math.max(1, options.maxReferences ?? 8);
  const maxSummaryChars = Math.max(80, options.maxSummaryChars ?? 220);
  const observations = result.steps
    .map((step) =>
      createAgentRuntimeDecisionObservationFromStep(step, {
        id: `continuation-observation-${step.index}`,
        acquiredForDecisionId: `${result.runId}-continuation-decision`,
        maxSummaryChars,
      })
    )
    .filter((observation): observation is NonNullable<typeof observation> =>
      Boolean(observation)
    )
    .slice(-maxReferences);

  if (!observations.length) {
    return undefined;
  }

  const decisionId = `${result.runId}-continuation-decision`;
  let decision = createAgentRuntimeDecisionState({
    id: decisionId,
    objective: "Compact current runtime evidence for the next continuation.",
    requirements: [{
      id: "continuation-evidence",
      description:
        "Current versioned runtime observations must support continuation projection.",
    }],
  });

  for (const observation of observations) {
    decision = addAgentRuntimeDecisionObservation(decision, observation);
  }

  decision = admitAgentRuntimeDecisionSupport(decision, {
    id: "continuation-support",
    claim:
      "Previous runtime evidence has current sourceVersion provenance and can be treated as compact continuation support.",
    observationIds: observations.map((observation) => observation.id),
    requirementIds: ["continuation-evidence"],
  });
  decision = commitAgentRuntimeDecision(decision, {
    outcome:
      "Previous runtime evidence has current sourceVersion provenance and can be treated as compact continuation support.",
    supportIds: ["continuation-support"],
  });
  const activeLeasesBeforeClose = deriveAgentRuntimeRetentionLeases(decision);
  decision = closeAgentRuntimeDecision(decision);
  const activeLeasesAfterClose = deriveAgentRuntimeRetentionLeases(decision);
  const releasedLeaseIdsOnClose = activeLeasesBeforeClose
    .filter((lease) =>
      !activeLeasesAfterClose.some((activeLease) =>
        activeLease.id === lease.id
      )
    )
    .map((lease) => lease.id);
  const checkpoint = createAgentRuntimeDecisionCheckpoint(decision);

  return {
    ...projectAgentRuntimeDecisionCheckpoint(checkpoint, {
      consumedStepIndexes: observations.map((observation) =>
        observation.stepIndex
      ),
      maxProjectionChars: options.maxProjectionChars,
    }),
    retention: {
      decisionId,
      activeLeaseCountBeforeClose: activeLeasesBeforeClose.length,
      activeLeaseCountAfterClose: activeLeasesAfterClose.length,
      releasedLeaseCountOnClose: releasedLeaseIdsOnClose.length,
      activeLeaseIdsBeforeClose: activeLeasesBeforeClose.map((lease) =>
        lease.id
      ),
      releasedLeaseIdsOnClose,
      recoverableReferenceCount: checkpoint.provenance.length,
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
