import { AIProvider } from "../../providers/aiProvider";
import {
  buildAgentCorrectionGoal,
  mergeAgentRunResults,
} from "./agentCorrection";
import { AgentPlan } from "./agentPlanner";
import { AgentRuntime } from "./agentRuntime";
import {
  assessAgentSubtaskCompletion,
  buildSyntheticSubtaskVerification,
} from "./agentSubtaskCompletion";
import {
  buildChildContext,
  buildChildGoal,
  SUBTASK_FINAL_REPORT_INSTRUCTION,
} from "./agentSubtaskPrompts";
import { scopeToolsForSubtask } from "./agentSubtaskScope";
import {
  AgentSubtask,
  AgentSubtaskReceipt,
  AgentTaskGraph,
  PlannedOperation,
} from "./agentSubtasks";
import { verifyAgentSubtaskResult } from "./agentSubtaskVerifier";
import {
  formatAgentTaskContinuationState,
  runAgentTaskWithContinuations,
} from "./agentTaskController";
import { AgentToolRegistry } from "./agentToolRegistry";
import {
  AgentActivity,
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentAutonomyPreset,
  AgentRunResult,
} from "./agentTypes";
import {
  AgentVerificationReport,
  AgentVerifierOptions,
} from "./agentVerifier";
import { createAgentTurnDriver } from "./nativeAgentTurnDriver";

const MAX_CHILD_CONTINUATION_ATTEMPTS = 2;

export interface AgentSubtaskRunnerRequest {
  runId: string;
  provider: AIProvider;
  tools: AgentToolRegistry;
  modelContext?: string;
  autonomy: AgentAutonomyPreset;
  signal: AbortSignal;
  verifierPolicy?: Pick<
    AgentVerifierOptions,
    | "includeGitDiff"
    | "includeDiagnostics"
    | "includePreview"
    | "includeTests"
    | "packagePath"
    | "testScript"
  >;
  plan?: AgentPlan;
  onActivity(activity: AgentActivity): void | Promise<void>;
  requestApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
}

export interface AgentSubtaskRunOptions {
  request: AgentSubtaskRunnerRequest;
  graph: AgentTaskGraph;
  task: AgentSubtask;
  operationsById: Map<string, PlannedOperation>;
  receipts: AgentSubtaskReceipt[];
  maxCorrectionAttempts: number;
}

export async function runChildTaskWithVerification(
  options: AgentSubtaskRunOptions,
): Promise<{
  result: AgentRunResult;
  verification?: AgentVerificationReport;
}> {
  let result = await runChildTask(options);
  let verification = await verifyAgentSubtaskResult(options.request, result);
  const assessment = assessAgentSubtaskCompletion({
    task: options.task,
    operationsById: options.operationsById,
    result,
    verification,
  });

  if (assessment.status === "failed" && result.status === "completed") {
    const correction = await runChildCorrection({
      ...options,
      result,
      verification: verification?.status === "failed"
        ? verification
        : buildSyntheticSubtaskVerification({
            runId: result.runId,
            issues: assessment.issues,
          }),
    });

    if (correction) {
      result = correction.result;
      verification = correction.verification;
    }
  }

  return {
    result,
    verification,
  };
}

async function runChildTask(
  options: AgentSubtaskRunOptions,
): Promise<AgentRunResult> {
  const { request, task, operationsById } = options;
  const childTools = scopeToolsForSubtask(
    request.tools,
    task,
    operationsById,
  );
  const runtime = new AgentRuntime(
    createAgentTurnDriver(request.provider, task.contextBudget),
    childTools,
  );
  const childContext = buildChildContext({
    prompt: {
      modelContext: request.modelContext,
      plan: request.plan,
    },
    graph: options.graph,
    task,
    receipts: options.receipts,
  });

  return runAgentTaskWithContinuations({
    runtime,
    runRequest: {
      runId: `${request.runId}-${task.id}`,
      goal: buildChildGoal(options),
      context: childContext,
      signal: request.signal,
      autonomy: request.autonomy,
      maxSteps: task.maxSteps,
      budget: task.runtimeBudget,
      onActivity: request.onActivity,
      requestApproval: request.requestApproval,
    },
    signal: request.signal,
    maxContinuationAttempts: MAX_CHILD_CONTINUATION_ATTEMPTS,
    continuationRunIdPrefix: `${request.runId}-${task.id}`,
    buildContinuationGoal: ({ attempt, maxAttempts, result }) =>
      buildChildContinuationGoal({
        task,
        attempt,
        maxAttempts,
        result,
      }),
    buildContinuationContext: ({ result }) => [
      childContext,
      "Automatic subtask continuation state:",
      formatAgentTaskContinuationState(result, {
        maxFiles: 16,
        maxSteps: 6,
        maxObservationChars: 600,
      }),
    ].filter(Boolean).join("\n\n"),
    onContinuationStart: async ({ attempt, maxAttempts }) => {
      await publishSubtaskActivity(
        request,
        task,
        "running",
        `Continuando ${task.title}`,
        `A subtarefa atingiu um limite recuperável; retomando bloco ${attempt}/${maxAttempts}.`,
      );
    },
  });
}

async function runChildCorrection(options: AgentSubtaskRunOptions & {
  result: AgentRunResult;
  verification: AgentVerificationReport;
}): Promise<{
  result: AgentRunResult;
  verification?: AgentVerificationReport;
} | undefined> {
  const childTools = scopeToolsForSubtask(
    options.request.tools,
    options.task,
    options.operationsById,
  );
  const runtime = new AgentRuntime(
    createAgentTurnDriver(options.request.provider, options.task.contextBudget),
    childTools,
  );
  let currentResult = options.result;
  let currentVerification: AgentVerificationReport | undefined = options.verification;

  for (
    let attempt = 1;
    attempt <= options.maxCorrectionAttempts &&
      currentVerification?.status === "failed";
    attempt += 1
  ) {
    throwIfCanceled(options.request.signal);
    await publishSubtaskActivity(
      options.request,
      options.task,
      "running",
      `Corrigindo ${options.task.title}`,
      currentVerification.summary,
    );

    const correctionGoal = buildAgentCorrectionGoal({
        originalGoal: options.task.goal,
        attempt,
        maxAttempts: options.maxCorrectionAttempts,
        result: currentResult,
        verification: currentVerification,
    });
    const correctionContext = [
        SUBTASK_FINAL_REPORT_INSTRUCTION,
        "This correction belongs to one bounded subtask. Keep the same path scope and do not expand to future subtasks.",
        buildChildContext({
          prompt: {
            modelContext: options.request.modelContext,
            plan: options.request.plan,
          },
          graph: options.graph,
          task: options.task,
          receipts: options.receipts,
        }),
    ].join("\n\n");
    const correctionStepBudget = Math.max(2, Math.ceil(options.task.maxSteps / 2));
    const correctionRunRequest = {
      runId: `${options.request.runId}-${options.task.id}-correction-${attempt}`,
      goal: correctionGoal,
      context: correctionContext,
      signal: options.request.signal,
      autonomy: options.request.autonomy,
      maxSteps: correctionStepBudget,
      budget: {
        ...options.task.runtimeBudget,
        maxModelTurns: correctionStepBudget,
        maxRecoveries: 1,
      },
      onActivity: options.request.onActivity,
      requestApproval: options.request.requestApproval,
    };

    const correctionResult = await runAgentTaskWithContinuations({
      runtime,
      runRequest: correctionRunRequest,
      signal: options.request.signal,
      maxContinuationAttempts: 1,
      continuationRunIdPrefix: correctionRunRequest.runId,
      buildContinuationGoal: ({ attempt: continuationAttempt, maxAttempts, result }) =>
        buildChildCorrectionContinuationGoal({
          task: options.task,
          correctionGoal,
          attempt: continuationAttempt,
          maxAttempts,
          result,
        }),
      buildContinuationContext: ({ result }) => [
        correctionContext,
        "Automatic subtask correction continuation state:",
        formatAgentTaskContinuationState(result, {
          maxFiles: 16,
          maxSteps: 6,
          maxObservationChars: 600,
        }),
      ].filter(Boolean).join("\n\n"),
      onContinuationStart: async ({ attempt: continuationAttempt, maxAttempts }) => {
        await publishSubtaskActivity(
          options.request,
          options.task,
          "running",
          `Continuando correção de ${options.task.title}`,
          `A correção atingiu um limite recuperável; retomando bloco ${continuationAttempt}/${maxAttempts}.`,
        );
      },
    });

    currentResult = mergeAgentRunResults(currentResult, correctionResult);
    const toolVerification = await verifyAgentSubtaskResult(
      options.request,
      currentResult,
    );
    const assessment = assessAgentSubtaskCompletion({
      task: options.task,
      operationsById: options.operationsById,
      result: currentResult,
      verification: toolVerification,
    });
    currentVerification = assessment.status === "failed"
      ? toolVerification?.status === "failed"
        ? toolVerification
        : buildSyntheticSubtaskVerification({ runId: currentResult.runId, issues: assessment.issues })
      : toolVerification;

    if (correctionResult.status !== "completed") {
      break;
    }
  }

  return currentResult === options.result
    ? undefined
    : {
        result: currentResult,
        verification: currentVerification,
      };
}

function buildChildContinuationGoal(options: {
  task: AgentSubtask;
  attempt: number;
  maxAttempts: number;
  result: AgentRunResult;
}): string {
  return [
    "Continue the same bounded subtask after the previous child run reached a recoverable runtime limit.",
    SUBTASK_FINAL_REPORT_INSTRUCTION,
    `Continuation ${options.attempt} of ${options.maxAttempts}.`,
    "",
    `Subtask: ${options.task.goal}`,
    "",
    "Previous child result:",
    `${options.result.status}: ${options.result.content}`,
    "",
    "Stay inside this subtask scope. Do not restart completed work. If the last observation contains an error, inspect only the affected file or command output, apply the smallest focused fix, and validate locally. If the subtask write is already complete, return the receipt-style final answer.",
  ].join("\n");
}

function buildChildCorrectionContinuationGoal(options: {
  task: AgentSubtask;
  correctionGoal: string;
  attempt: number;
  maxAttempts: number;
  result: AgentRunResult;
}): string {
  return [
    "Continue the same bounded subtask correction after the previous correction block reached a recoverable runtime limit.",
    SUBTASK_FINAL_REPORT_INSTRUCTION,
    `Correction continuation ${options.attempt} of ${options.maxAttempts}.`,
    "",
    "Correction objective:",
    options.correctionGoal,
    "",
    "Allowed mutation path(s):",
    ...options.task.writeSet.map((path) => `- ${path}`),
    "",
    "Do not add, plan, or mutate any other path. Abandon any earlier request for an out-of-scope path; it was rejected and is not part of this correction.",
    "",
    "Previous correction block result:",
    `${options.result.status}: ${options.result.content}`,
    "",
    "Do not restart completed work. The prior block may already have applied the required fix. Inspect only an allowed target when needed, perform the smallest remaining in-scope action, and return the required final issue report as soon as the correction is resolved.",
  ].join("\n");
}

function throwIfCanceled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Request canceled.");
  }
}

async function publishSubtaskActivity(
  request: AgentSubtaskRunnerRequest,
  task: AgentSubtask,
  status: AgentActivity["status"],
  label: string,
  detail?: string,
): Promise<void> {
  const now = new Date().toISOString();

  await request.onActivity({
    id: `${request.runId}-${task.id}-${status}`,
    runId: request.runId,
    kind: "edit",
    status,
    label,
    detail,
    startedAt: now,
    completedAt: status === "running" ? undefined : now,
  });
}
