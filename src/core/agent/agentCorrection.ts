import { AgentVerificationReport } from "./agentVerifier";
import {
  AgentRunMetrics,
  AgentRunResult,
  AgentStep,
  AgentWorkingSet,
  AgentWorkingSetFile,
} from "./agentTypes";

const MAX_CORRECTION_GOAL_CHARS = 18_000;
const MAX_STEP_CONTENT_CHARS = 2_000;

export interface AgentCorrectionGoalOptions {
  originalGoal: string;
  attempt: number;
  maxAttempts: number;
  result: AgentRunResult;
  verification: AgentVerificationReport;
}

export function buildAgentCorrectionGoal(
  options: AgentCorrectionGoalOptions,
): string {
  return truncate(
    [
      "The previous agent run changed the workspace, but verification failed.",
      `Correction attempt ${options.attempt} of ${options.maxAttempts}.`,
      "",
      "Original user goal:",
      options.originalGoal,
      "",
      "Previous final response:",
      options.result.content,
      "",
      "Verification report:",
      formatVerificationReport(options.verification),
      "",
      "Changed files:",
      formatChangedFiles(options.result),
      "",
      "Relevant previous tool steps:",
      formatRecentToolSteps(options.result),
      "",
      "Fix only the problems indicated by verification. Read files before editing. Re-run only useful validation tools. If you cannot fix it within this attempt, explain exactly what remains failing.",
    ].join("\n"),
    MAX_CORRECTION_GOAL_CHARS,
  );
}

export function mergeAgentRunResults(
  previous: AgentRunResult,
  correction: AgentRunResult,
): AgentRunResult {
  const steps = reindexSteps([...previous.steps, ...correction.steps]);
  const changeSet = correction.changeSet ??
    correction.workingSet.changeSet ??
    previous.changeSet ??
    previous.workingSet.changeSet;

  return {
    runId: previous.runId,
    status: correction.status,
    content: correction.content,
    steps,
    workingSet: mergeWorkingSets(
      previous.workingSet,
      correction.workingSet,
      changeSet,
    ),
    undoPlan: [...correction.undoPlan, ...previous.undoPlan],
    changeSet,
    failure: correction.status === "completed"
      ? undefined
      : correction.failure ?? previous.failure,
    metrics: mergeMetrics(previous.metrics, correction.metrics),
  };
}

export function formatAgentResponseWithVerification(
  content: string,
  report: AgentVerificationReport | undefined,
): string {
  if (!report || report.status !== "failed") {
    return content;
  }

  return `${content}\n\nVerification did not pass: ${report.summary}`;
}

function formatVerificationReport(report: AgentVerificationReport): string {
  const steps = report.steps.map((step) =>
    [
      `- ${step.tool}: ${step.status}`,
      `  input: ${JSON.stringify(step.input)}`,
      `  output: ${truncate(step.content, MAX_STEP_CONTENT_CHARS)}`,
      step.metadata ? `  metadata: ${JSON.stringify(step.metadata)}` : undefined,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  return [`status: ${report.status}`, `summary: ${report.summary}`, ...steps]
    .filter(Boolean)
    .join("\n");
}

function formatChangedFiles(result: AgentRunResult): string {
  const changed = result.workingSet.files.filter(
    (file) => file.operation !== "read",
  );

  return changed.length
    ? changed
        .map((file) => `- ${file.operation}: ${file.path}`)
        .join("\n")
    : "- No changed files were recorded.";
}

function formatRecentToolSteps(result: AgentRunResult): string {
  const toolSteps = result.steps
    .filter((step) => step.decision.type === "tool")
    .slice(-8);

  if (!toolSteps.length) {
    return "- No tool steps were recorded.";
  }

  return toolSteps
    .map((step) => {
      if (step.decision.type !== "tool") {
        return "";
      }

      return [
        `- step ${step.index}: ${step.decision.name}`,
        `  input: ${JSON.stringify(step.decision.input)}`,
        step.observation
          ? `  observation: ${truncate(
              step.observation.content,
              MAX_STEP_CONTENT_CHARS,
            )}`
          : undefined,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .filter(Boolean)
    .join("\n");
}

function reindexSteps(steps: AgentStep[]): AgentStep[] {
  return steps.map((step, index) => ({
    ...step,
    index,
  }));
}

function mergeWorkingSets(
  previous: AgentWorkingSet,
  correction: AgentWorkingSet,
  changeSet: AgentWorkingSet["changeSet"],
): AgentWorkingSet {
  const files = new Map<string, AgentWorkingSetFile>();

  for (const file of [...previous.files, ...correction.files]) {
    const existing = files.get(file.path);
    files.set(file.path, {
      ...existing,
      ...file,
      operation: file.operation === "read" && existing
        ? existing.operation
        : file.operation,
      sha256: file.sha256 ?? existing?.sha256,
    });
  }

  return {
    files: [...files.values()],
    navBrainQueries: [
      ...new Set([
        ...previous.navBrainQueries,
        ...correction.navBrainQueries,
      ]),
    ],
    git: {
      statusRead: previous.git.statusRead || correction.git.statusRead,
      diffRead: previous.git.diffRead || correction.git.diffRead,
    },
    diagnostics: {
      read: previous.diagnostics.read || correction.diagnostics.read,
      count: previous.diagnostics.count + correction.diagnostics.count,
    },
    commands: [...previous.commands, ...correction.commands],
    changeSet,
  };
}

function mergeMetrics(
  previous: AgentRunMetrics | undefined,
  correction: AgentRunMetrics | undefined,
): AgentRunMetrics | undefined {
  if (!previous) {
    return correction;
  }

  if (!correction) {
    return previous;
  }

  return {
    startedAt: previous.startedAt,
    completedAt: correction.completedAt,
    durationMs: previous.durationMs + correction.durationMs,
    maxSteps: previous.maxSteps + correction.maxSteps,
    modelDecisions: previous.modelDecisions + correction.modelDecisions,
    toolCalls: previous.toolCalls + correction.toolCalls,
    failedToolCalls: previous.failedToolCalls + correction.failedToolCalls,
    repeatedToolLoopStops:
      previous.repeatedToolLoopStops + correction.repeatedToolLoopStops,
    approvalRequests: previous.approvalRequests + correction.approvalRequests,
    approvedApprovals:
      previous.approvedApprovals + correction.approvedApprovals,
    deniedApprovals: previous.deniedApprovals + correction.deniedApprovals,
    autoApprovals: previous.autoApprovals + correction.autoApprovals,
    reusedReadObservations:
      previous.reusedReadObservations + correction.reusedReadObservations,
    repeatedToolRecoveries:
      previous.repeatedToolRecoveries + correction.repeatedToolRecoveries,
    budgetExhaustions:
      previous.budgetExhaustions + correction.budgetExhaustions,
    providerErrorCategory:
      correction.providerErrorCategory ?? previous.providerErrorCategory,
    providerErrorStatusCode:
      correction.providerErrorStatusCode ?? previous.providerErrorStatusCode,
    providerRetryAfterMs:
      correction.providerRetryAfterMs ?? previous.providerRetryAfterMs,
    providerRetryCount:
      (previous.providerRetryCount ?? 0) + (correction.providerRetryCount ?? 0),
    providerFallbackCount:
      (previous.providerFallbackCount ?? 0) +
      (correction.providerFallbackCount ?? 0),
    prematureConfirmationNudges:
      (previous.prematureConfirmationNudges ?? 0) +
      (correction.prematureConfirmationNudges ?? 0),
    unrequestedTestMutationBlocks:
      (previous.unrequestedTestMutationBlocks ?? 0) +
      (correction.unrequestedTestMutationBlocks ?? 0),
  };
}

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars)}\n[Content truncated.]`;
}
