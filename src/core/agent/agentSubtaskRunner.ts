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
} from "./agentSubtaskPrompts";
import { scopeToolsForSubtask } from "./agentSubtaskScope";
import {
  AgentSubtask,
  AgentSubtaskReceipt,
  AgentTaskGraph,
  PlannedOperation,
} from "./agentSubtasks";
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
  AgentVerifier,
  AgentVerifierOptions,
} from "./agentVerifier";
import { createAgentTurnDriver } from "./nativeAgentTurnDriver";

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
  let verification = await verifyChildResult(options.request, result);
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

  return runtime.run({
    runId: `${request.runId}-${task.id}`,
    goal: buildChildGoal(options),
    context: buildChildContext({
      prompt: {
        modelContext: request.modelContext,
        plan: request.plan,
      },
      graph: options.graph,
      task,
      receipts: options.receipts,
    }),
    signal: request.signal,
    autonomy: request.autonomy,
    maxSteps: task.maxSteps,
    budget: task.runtimeBudget,
    onActivity: request.onActivity,
    requestApproval: request.requestApproval,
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
  let currentVerification = options.verification;

  for (
    let attempt = 1;
    attempt <= options.maxCorrectionAttempts &&
      currentVerification.status === "failed";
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

    const correctionResult = await runtime.run({
      runId: `${options.request.runId}-${options.task.id}-correction-${attempt}`,
      goal: buildAgentCorrectionGoal({
        originalGoal: options.task.goal,
        attempt,
        maxAttempts: options.maxCorrectionAttempts,
        result: currentResult,
        verification: currentVerification,
      }),
      context: [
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
      ].join("\n\n"),
      signal: options.request.signal,
      autonomy: options.request.autonomy,
      maxSteps: Math.max(2, Math.ceil(options.task.maxSteps / 2)),
      budget: {
        ...options.task.runtimeBudget,
        maxModelTurns: Math.max(2, Math.ceil(options.task.maxSteps / 2)),
        maxRecoveries: 1,
      },
      onActivity: options.request.onActivity,
      requestApproval: options.request.requestApproval,
    });

    currentResult = mergeAgentRunResults(currentResult, correctionResult);
    currentVerification = await verifyChildResult(
      options.request,
      currentResult,
    ) ?? currentVerification;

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

async function verifyChildResult(
  request: AgentSubtaskRunnerRequest,
  result: AgentRunResult,
): Promise<AgentVerificationReport | undefined> {
  if (!result.workingSet.files.some((file) => file.operation !== "read")) {
    return undefined;
  }

  const policy = request.verifierPolicy;

  if (
    policy &&
    !policy.includeGitDiff &&
    !policy.includeDiagnostics &&
    !policy.includePreview &&
    !policy.includeTests
  ) {
    return undefined;
  }

  return new AgentVerifier(request.tools).verify(result, {
    includeGitDiff: policy?.includeGitDiff ?? true,
    includeDiagnostics: policy?.includeDiagnostics ?? true,
    includePreview: policy?.includePreview ?? false,
    includeTests: false,
    signal: request.signal,
    requestApproval: request.requestApproval,
  });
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
