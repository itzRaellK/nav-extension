import type {
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentChangeSetOperationKind,
  AgentRuntimeBudget,
  AgentRunStatus,
  AgentUndoAction,
  AgentWorkingSetFile,
} from "./agentTypes";
import type { AgentVerificationReport } from "./agentVerifier";
import type { AgentPromptBudgetOptions } from "./agentWorkingMemory";

export {
  buildAgentTaskGraphFromChangeSet,
  getChangeSetOperationPaths,
  getPlannedOperationPaths,
  isWorkspaceMutationKind,
  isWorkspaceMutationOperation,
} from "./agentTaskGraphBuilder";
export { validateAgentTaskGraph } from "./agentTaskGraphValidator";

export type AgentSubtaskStatus =
  | "pending"
  | "ready"
  | "running"
  | "completed"
  | "failed"
  | "blocked"
  | "stale";

export type AgentTaskGraphOperationKind =
  | AgentChangeSetOperationKind
  | "inspect";

export interface ArtifactRef {
  path: string;
  kind?: string;
  role?: string;
}

export interface PlannedOperation {
  id: string;
  kind: AgentTaskGraphOperationKind;
  target?: ArtifactRef;
  command?: string;
  reason: string;
  source: AgentChangeSetOperation;
}

export interface AgentSubtask {
  id: string;
  title: string;
  goal: string;
  operationIds: string[];
  primaryArtifacts: ArtifactRef[];
  writeSet: string[];
  dependencyIds: string[];
  requiredContracts: string[];
  exportedContracts: string[];
  acceptanceCriteria: string[];
  allowedTools: string[];
  contextBudget: AgentPromptBudgetOptions;
  maxSteps: number;
  runtimeBudget: AgentRuntimeBudget;
  status: AgentSubtaskStatus;
}

export type AgentSubtaskReceiptStatus =
  | AgentRunStatus
  | "blocked"
  | "stale"
  | "skipped";

export type AgentSubtaskAcceptanceStatus = "passed" | "failed";

export interface AgentSubtaskAcceptanceResult {
  criterion: string;
  status: AgentSubtaskAcceptanceStatus;
  evidence?: string;
}

export interface AgentSubtaskFileSha {
  before?: string;
  after?: string;
  from?: string;
  to?: string;
}

export interface AgentSubtaskReceipt {
  taskId: string;
  status: AgentSubtaskReceiptStatus;
  summary: string;
  changedFiles: AgentWorkingSetFile[];
  fileShas: Record<string, AgentSubtaskFileSha>;
  resultingSha256: Record<string, string>;
  exportedContracts: string[];
  acceptance: AgentSubtaskAcceptanceResult[];
  unresolvedIssues: string[];
  undoActions: AgentUndoAction[];
  verification?: AgentVerificationReport;
  completedAt: string;
}

export interface AgentTaskGraphState {
  graph: AgentTaskGraph;
  receipts: AgentSubtaskReceipt[];
  status: "pending" | "running" | "completed" | "failed" | "blocked";
  activeTaskId?: string;
  updatedAt: string;
}

export interface OrchestrationBudget {
  maxChildCount: number;
  maxArtifactsPerTask: number;
  maxRootSteps: number;
  maxChildSteps: number;
  childRuntimeBudget: AgentRuntimeBudget;
  contextBudget: AgentPromptBudgetOptions;
}

export interface AgentTaskGraph {
  rootRunId: string;
  rootGoal: string;
  rootGoalSummary: string;
  changeSet: AgentChangeSet;
  operations: PlannedOperation[];
  tasks: AgentSubtask[];
  globalVerification: string[];
  budget: OrchestrationBudget;
}

export interface ArtifactHint {
  path: string;
  kind?: string;
  role?: string;
}

export interface AgentTaskGraphBuildOptions {
  rootRunId?: string;
  rootGoal: string;
  artifactHints?: ArtifactHint[];
  contextBudget?: AgentPromptBudgetOptions;
  maxChildCount?: number;
  maxArtifactsPerTask?: number;
  maxRootSteps?: number;
  maxChildSteps?: number;
}

export interface AgentTaskGraphValidationResult {
  valid: boolean;
  errors: string[];
}

export interface AgentRunnableSubtaskBatch {
  taskIds: string[];
  writeSet: string[];
}

export interface AgentTaskSizingPolicy {
  maxArtifactsPerTask: number;
  maxSteps: number;
  contextBudget: AgentPromptBudgetOptions;
  runtimeBudget: AgentRuntimeBudget;
}

export function createAgentTaskGraphState(
  graph: AgentTaskGraph,
): AgentTaskGraphState {
  return {
    graph,
    receipts: [],
    status: "pending",
    updatedAt: new Date().toISOString(),
  };
}

export function markAgentTaskGraphActiveTask(
  state: AgentTaskGraphState,
  taskId: string,
): AgentTaskGraphState {
  return updateGraphState(state, {
    status: "running",
    activeTaskId: taskId,
    graph: updateTaskStatus(state.graph, taskId, "running"),
  });
}

export function recordAgentSubtaskReceipt(
  state: AgentTaskGraphState,
  receipt: AgentSubtaskReceipt,
): AgentTaskGraphState {
  const status = toTaskStatus(receipt.status);
  const graph = updateTaskStatus(state.graph, receipt.taskId, status);
  const nextReceipts = [
    ...state.receipts.filter((item) => item.taskId !== receipt.taskId),
    receipt,
  ];
  const hasFailure = nextReceipts.some((item) => item.status !== "completed");
  const hasBlocked = nextReceipts.some((item) =>
    item.status === "blocked" || item.status === "stale"
  );
  const completedTaskIds = new Set(
    nextReceipts
      .filter((item) => item.status === "completed")
      .map((item) => item.taskId),
  );
  const allExecutableTasksCompleted = graph.tasks
    .filter(isReceiptProducingTask)
    .every((task) => completedTaskIds.has(task.id));

  return updateGraphState(state, {
    graph: unlockReadyTasks(graph, nextReceipts),
    receipts: nextReceipts,
    status: hasBlocked
      ? "blocked"
      : hasFailure ? "failed" : allExecutableTasksCompleted ? "completed" : "running",
    activeTaskId: undefined,
  });
}

export function getRunnableSubtaskBatches(
  graph: AgentTaskGraph,
  receipts: AgentSubtaskReceipt[] = [],
): AgentRunnableSubtaskBatch[] {
  const completedTaskIds = new Set(
    receipts
      .filter((receipt) => receipt.status === "completed")
      .map((receipt) => receipt.taskId),
  );
  const unresolvedTaskIds = new Set(
    receipts
      .filter((receipt) => receipt.status !== "completed")
      .map((receipt) => receipt.taskId),
  );
  const runnable = graph.tasks.filter((task) =>
    !completedTaskIds.has(task.id) &&
    !unresolvedTaskIds.has(task.id) &&
    task.dependencyIds.every((id) => completedTaskIds.has(id))
  );
  const batches: AgentRunnableSubtaskBatch[] = [];

  for (const task of runnable) {
    const writeSet = task.writeSet;
    let batch = batches.find((candidate) =>
      areDisjoint(candidate.writeSet, writeSet)
    );

    if (!batch) {
      batch = {
        taskIds: [],
        writeSet: [],
      };
      batches.push(batch);
    }

    batch.taskIds.push(task.id);
    batch.writeSet = uniqueStrings([...batch.writeSet, ...writeSet]);
  }

  return batches;
}

function isReceiptProducingTask(task: AgentSubtask): boolean {
  return task.primaryArtifacts.length > 0 ||
    task.allowedTools.some((tool) =>
      tool === "terminal.run" ||
      tool === "tests.run" ||
      tool === "git.status" ||
      tool === "git.diff" ||
      tool === "diagnostics.get" ||
      tool === "browser.preview"
    );
}

function toTaskStatus(status: AgentSubtaskReceiptStatus): AgentSubtaskStatus {
  switch (status) {
    case "completed":
      return "completed";
    case "blocked":
      return "blocked";
    case "stale":
      return "stale";
    case "canceled":
    case "failed":
    case "max_steps":
    case "skipped":
      return "failed";
  }
}

function updateGraphState(
  state: AgentTaskGraphState,
  patch: Partial<AgentTaskGraphState>,
): AgentTaskGraphState {
  return {
    ...state,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
}

function updateTaskStatus(
  graph: AgentTaskGraph,
  taskId: string,
  status: AgentSubtaskStatus,
): AgentTaskGraph {
  return {
    ...graph,
    tasks: graph.tasks.map((task) =>
      task.id === taskId ? { ...task, status } : task
    ),
  };
}

function unlockReadyTasks(
  graph: AgentTaskGraph,
  receipts: AgentSubtaskReceipt[],
): AgentTaskGraph {
  const completedTaskIds = new Set(
    receipts
      .filter((receipt) => receipt.status === "completed")
      .map((receipt) => receipt.taskId),
  );

  return {
    ...graph,
    tasks: graph.tasks.map((task) => {
      if (task.status !== "pending") {
        return task;
      }
      return task.dependencyIds.every((id) => completedTaskIds.has(id))
        ? { ...task, status: "ready" }
        : task;
    }),
  };
}

function areDisjoint(left: string[], right: string[]): boolean {
  const leftSet = new Set(left);
  return right.every((item) => !leftSet.has(item));
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
