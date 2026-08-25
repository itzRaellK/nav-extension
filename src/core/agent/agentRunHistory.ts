import {
  AgentDecision,
  AgentChangeSet,
  AgentRunMetrics,
  AgentRunResult,
  AgentWorkingSet,
} from "./agentTypes";
import { AgentVerificationReport } from "./agentVerifier";
import { AgentReviewReport } from "./agentReviewer";
import { AgentTaskGraphState } from "./agentSubtasks";

const MAX_STEP_CONTENT_CHARS = 1_200;
const MAX_HISTORY_STEPS = 40;

export interface AgentRunHistorySnapshot {
  runId: string;
  goal: string;
  status: AgentRunResult["status"];
  finalResponse: string;
  files: AgentWorkingSet["files"];
  commands: AgentWorkingSet["commands"];
  repository: AgentWorkingSet["git"];
  diagnostics: AgentWorkingSet["diagnostics"];
  navBrainQueries: string[];
  changeSet?: AgentChangeSet;
  tools: AgentRunHistoryToolStep[];
  verification?: AgentVerificationReport;
  review?: AgentReviewReport;
  metrics?: AgentRunMetrics;
  failure?: AgentRunResult["failure"];
  undoAvailable: boolean;
  undoActionCount: number;
  subtasks?: AgentRunSubtaskHistory;
}

export interface AgentRunHistoryToolStep {
  index: number;
  name: string;
  input: unknown;
  status: "completed" | "failed";
  content: string;
  metadata?: Record<string, unknown>;
}

export interface AgentRunSubtaskHistory {
  status: AgentTaskGraphState["status"];
  activeTaskId?: string;
  updatedAt: string;
  tasks: Array<{
    id: string;
    title: string;
    status: string;
    artifacts: string[];
    dependencies: string[];
  }>;
  receipts: Array<{
    taskId: string;
    status: string;
    changedFiles: string[];
    fileShas: Record<string, {
      before?: string;
      after?: string;
      from?: string;
      to?: string;
    }>;
    acceptance: Array<{
      criterion: string;
      status: string;
      evidence?: string;
    }>;
    verification?: string;
    unresolvedIssues: string[];
    completedAt: string;
  }>;
}

export function buildAgentRunHistorySnapshot(
  goal: string,
  result: AgentRunResult,
  verification?: AgentVerificationReport,
  review?: AgentReviewReport,
  subtasks?: AgentTaskGraphState,
): AgentRunHistorySnapshot {
  return {
    runId: result.runId,
    goal,
    status: result.status,
    finalResponse: result.content,
    files: result.workingSet.files,
    commands: result.workingSet.commands,
    repository: result.workingSet.git,
    diagnostics: result.workingSet.diagnostics,
    navBrainQueries: result.workingSet.navBrainQueries,
    changeSet: result.changeSet ?? result.workingSet.changeSet,
    tools: result.steps
      .filter((step) => step.decision.type === "tool")
      .slice(-MAX_HISTORY_STEPS)
      .map((step) => {
        const decision = step.decision as Extract<AgentDecision, { type: "tool" }>;

        return {
          index: step.index,
          name: decision.name,
          input: decision.input,
          status: step.observation?.isError ? "failed" : "completed",
          content: limitText(step.observation?.content ?? "No observation."),
          metadata: step.observation?.metadata,
        };
    }),
    verification,
    review,
    metrics: result.metrics,
    failure: result.failure,
    undoAvailable: result.undoPlan.length > 0,
    undoActionCount: result.undoPlan.length,
    subtasks: subtasks ? formatSubtaskHistory(subtasks) : undefined,
  };
}

function limitText(value: string): string {
  if (value.length <= MAX_STEP_CONTENT_CHARS) {
    return value;
  }

  return `${value.slice(0, MAX_STEP_CONTENT_CHARS)}\n[History content truncated.]`;
}

function formatSubtaskHistory(
  state: AgentTaskGraphState,
): AgentRunSubtaskHistory {
  return {
    status: state.status,
    activeTaskId: state.activeTaskId,
    updatedAt: state.updatedAt,
    tasks: state.graph.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      artifacts: task.primaryArtifacts.map((artifact) => artifact.path),
      dependencies: task.dependencyIds,
    })),
    receipts: state.receipts.map((receipt) => ({
      taskId: receipt.taskId,
      status: receipt.status,
      changedFiles: receipt.changedFiles.map((file) => file.path),
      fileShas: receipt.fileShas,
      acceptance: receipt.acceptance,
      verification: receipt.verification
        ? `${receipt.verification.status}: ${receipt.verification.summary}`
        : undefined,
      unresolvedIssues: receipt.unresolvedIssues,
      completedAt: receipt.completedAt,
    })),
  };
}
