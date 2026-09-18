import {
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentChangeSetOperationKind,
  AgentRuntimeBudget,
  AgentRunStatus,
  AgentUndoAction,
  AgentWorkingSetFile,
} from "./agentTypes";
import { AgentVerificationReport } from "./agentVerifier";
import { AgentPromptBudgetOptions } from "./agentWorkingMemory";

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

const DEFAULT_MAX_CHILD_COUNT = 20;
const DEFAULT_MAX_ARTIFACTS_PER_TASK = 3;
const DEFAULT_MAX_ROOT_STEPS = 12;
const DEFAULT_MAX_CHILD_STEPS = 6;

const OPERATION_KINDS: AgentTaskGraphOperationKind[] = [
  "inspect",
  "create",
  "edit",
  "rename",
  "delete",
  "command",
  "verify",
];

export function buildAgentTaskGraphFromChangeSet(
  changeSet: AgentChangeSet,
  options: AgentTaskGraphBuildOptions,
): AgentTaskGraph {
  const contextBudget = options.contextBudget ?? {
    contextWindow: 8_192,
    maxOutputTokens: 2_048,
  };
  const budget: OrchestrationBudget = {
    maxChildCount: options.maxChildCount ?? DEFAULT_MAX_CHILD_COUNT,
    maxArtifactsPerTask: options.maxArtifactsPerTask ??
      DEFAULT_MAX_ARTIFACTS_PER_TASK,
    maxRootSteps: options.maxRootSteps ?? DEFAULT_MAX_ROOT_STEPS,
    maxChildSteps: options.maxChildSteps ?? DEFAULT_MAX_CHILD_STEPS,
    childRuntimeBudget: buildDefaultRuntimeBudget(
      options.maxChildSteps ?? DEFAULT_MAX_CHILD_STEPS,
    ),
    contextBudget,
  };
  const artifactHints = new Map(
    (options.artifactHints ?? []).map((hint) => [hint.path, hint]),
  );
  const operations = changeSet.operations.map((operation, index) =>
    toPlannedOperation(operation, index, artifactHints)
  );
  const tasks: AgentSubtask[] = [];
  const latestTaskByPath = new Map<string, string>();
  const mutationTaskIds: string[] = [];

  for (const operation of operations) {
    const touchedPaths = getPlannedOperationPaths(operation);
    const dependencyIds = new Set<string>();

    if (operation.kind === "command" || operation.kind === "verify") {
      for (const taskId of mutationTaskIds) {
        dependencyIds.add(taskId);
      }
    }

    for (const path of touchedPaths) {
      const previousTaskId = latestTaskByPath.get(path);

      if (previousTaskId) {
        dependencyIds.add(previousTaskId);
      }
    }

    const task = toSubtask(
      operation,
      [...dependencyIds],
      budget.maxChildSteps,
      budget.childRuntimeBudget,
      budget.contextBudget,
    );
    tasks.push(task);

    if (isWorkspaceMutationKind(operation.kind)) {
      mutationTaskIds.push(task.id);
    }

    for (const path of touchedPaths) {
      latestTaskByPath.set(path, task.id);
    }
  }

  const graph: AgentTaskGraph = {
    rootRunId: options.rootRunId ?? `task-graph-${Date.now()}`,
    rootGoal: options.rootGoal,
    rootGoalSummary: summarizeGoal(options.rootGoal, changeSet.summary),
    changeSet,
    operations,
    tasks: mergeRoleCompatibleTasks(tasks, operations, budget.maxArtifactsPerTask),
    globalVerification: changeSet.verification,
    budget,
  };
  const validation = validateAgentTaskGraph(graph);

  if (!validation.valid) {
    throw new Error(
      `Invalid agent task graph: ${validation.errors.join("; ")}`,
    );
  }

  return graph;
}

export function validateAgentTaskGraph(
  graph: AgentTaskGraph,
): AgentTaskGraphValidationResult {
  const errors: string[] = [];
  const operationIds = new Set<string>();
  const taskIds = new Set<string>();
  const assignedOperationIds = new Set<string>();
  const executableOperationIds = new Set(graph.operations.map((op) => op.id));
  const rootOwnedPaths = new Set(graph.operations.flatMap(getPlannedOperationPaths));

  for (const operation of graph.operations) {
    if (operationIds.has(operation.id)) {
      errors.push(`Duplicate operation id: ${operation.id}.`);
    }

    operationIds.add(operation.id);

    if (!OPERATION_KINDS.includes(operation.kind)) {
      errors.push(`Unsupported operation kind: ${operation.kind}.`);
    }

    if (operation.target) {
      validateArtifactRef(operation.target, `operation ${operation.id}`, errors);
    }
  }

  for (const task of graph.tasks) {
    if (taskIds.has(task.id)) {
      errors.push(`Duplicate task id: ${task.id}.`);
    }

    taskIds.add(task.id);

    if (!task.operationIds.length) {
      errors.push(`Task ${task.id} has no operation ids.`);
    }

    for (const operationId of task.operationIds) {
      if (!executableOperationIds.has(operationId)) {
        errors.push(`Task ${task.id} references unknown operation ${operationId}.`);
      }

      if (assignedOperationIds.has(operationId)) {
        errors.push(`Operation ${operationId} is assigned to more than one task.`);
      }

      assignedOperationIds.add(operationId);
    }

    for (const dependencyId of task.dependencyIds) {
      if (!taskIds.has(dependencyId)) {
        errors.push(`Task ${task.id} depends on unknown task ${dependencyId}.`);
      }

      if (dependencyId === task.id) {
        errors.push(`Task ${task.id} cannot depend on itself.`);
      }
    }

    if (task.maxSteps < 1) {
      errors.push(`Task ${task.id} must allow at least one step.`);
    }

    for (const artifact of task.primaryArtifacts) {
      validateArtifactRef(artifact, `task ${task.id}`, errors);

      if (!rootOwnedPaths.has(artifact.path)) {
        errors.push(
          `Task ${task.id} owns ${artifact.path}, which is outside the root change set.`,
        );
      }
    }

    for (const path of task.writeSet) {
      if (!rootOwnedPaths.has(path)) {
        errors.push(
          `Task ${task.id} writes ${path}, which is outside the root change set.`,
        );
      }
    }
  }

  for (const operation of graph.operations) {
    if (!assignedOperationIds.has(operation.id)) {
      errors.push(`Operation ${operation.id} is not assigned to a task.`);
    }
  }

  for (const cycle of findDependencyCycles(graph.tasks)) {
    errors.push(`Task dependency cycle: ${cycle.join(" -> ")}.`);
  }

  if (graph.tasks.length > graph.budget.maxChildCount) {
    errors.push(
      `Task graph has ${graph.tasks.length} children, above the ${graph.budget.maxChildCount} limit.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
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

function toPlannedOperation(
  operation: AgentChangeSetOperation,
  index: number,
  artifactHints: Map<string, ArtifactHint>,
): PlannedOperation {
  const target = getOperationTarget(operation, artifactHints);
  const id = [
    "op",
    String(index + 1).padStart(2, "0"),
    operation.kind,
    slugify(target?.path ?? operation.command ?? operation.kind),
  ].join(".");

  return {
    id,
    kind: operation.kind,
    target,
    command: operation.command,
    reason: operation.reason,
    source: operation,
  };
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

function getOperationTarget(
  operation: AgentChangeSetOperation,
  artifactHints: Map<string, ArtifactHint>,
): ArtifactRef | undefined {
  const path = operation.kind === "rename"
    ? operation.to ?? operation.from
    : operation.path;

  if (!path) {
    return undefined;
  }

  const hint = artifactHints.get(path);

  return {
    path,
    kind: normalizeOpenLabel(hint?.kind ?? operation.artifact?.kind),
    role: normalizeOpenLabel(hint?.role ?? operation.artifact?.role),
  };
}

function toSubtask(
  operation: PlannedOperation,
  dependencyIds: string[],
  maxSteps: number,
  runtimeBudget: AgentRuntimeBudget,
  contextBudget: AgentPromptBudgetOptions,
): AgentSubtask {
  const targetPath = operation.target?.path;
  const title = targetPath
    ? `${formatOperationKind(operation.kind)} ${targetPath}`
    : `${formatOperationKind(operation.kind)} ${operation.command ?? operation.id}`;
  const primaryArtifacts = operation.target ? [operation.target] : [];
  const taskId = operation.id.replace(/^op\./, "task.");

  return {
    id: taskId,
    title,
    goal: `${title}: ${operation.reason}`,
    operationIds: [operation.id],
    primaryArtifacts,
    writeSet: getPlannedOperationPaths(operation),
    dependencyIds,
    requiredContracts: dependencyIds.map((id) => `${id}.result`),
    exportedContracts: [`${taskId}.result`, `${operation.id}.result`],
    acceptanceCriteria: buildAcceptanceCriteria(operation),
    allowedTools: getAllowedTools(operation),
    contextBudget,
    maxSteps,
    runtimeBudget,
    status: dependencyIds.length ? "pending" : "ready",
  };
}

function mergeRoleCompatibleTasks(
  tasks: AgentSubtask[],
  operations: PlannedOperation[],
  maxArtifactsPerTask: number,
): AgentSubtask[] {
  const operationsById = new Map(operations.map((operation) => [
    operation.id,
    operation,
  ]));
  const groups = new Map<string, AgentSubtask[]>();

  for (const task of tasks) {
    const role = getTaskMergeRole(task, operationsById);

    if (!role) {
      continue;
    }

    const group = groups.get(role) ?? [];
    group.push(task);
    groups.set(role, group);
  }

  const mergeInto = new Map<string, string>();
  const mergedById = new Map<string, AgentSubtask>();

  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }

    const artifacts = uniqueArtifacts(group.flatMap((task) => task.primaryArtifacts));

    if (artifacts.length > maxArtifactsPerTask) {
      continue;
    }

    const primary = group[0];

    if (!primary) {
      continue;
    }

    const rest = group.slice(1);
    const merged = mergeTaskGroup(primary, rest, artifacts);
    mergedById.set(primary.id, merged);

    for (const task of rest) {
      mergeInto.set(task.id, primary.id);
    }
  }

  if (!mergeInto.size) {
    return tasks;
  }

  return tasks
    .filter((task) => !mergeInto.has(task.id))
    .map((task) =>
      rewriteTaskDependencies(mergedById.get(task.id) ?? task, mergeInto)
    );
}

function getTaskMergeRole(
  task: AgentSubtask,
  operationsById: Map<string, PlannedOperation>,
): string | undefined {
  const operations = task.operationIds
    .map((id) => operationsById.get(id))
    .filter((operation): operation is PlannedOperation => Boolean(operation));

  if (!operations.length || !operations.every((operation) =>
    isWorkspaceMutationKind(operation.kind)
  )) {
    return undefined;
  }

  const roles = new Set(
    task.primaryArtifacts
      .map((artifact) => artifact.role)
      .filter((role): role is string => Boolean(role)),
  );

  return roles.size === 1 ? [...roles][0] : undefined;
}

function mergeTaskGroup(
  primary: AgentSubtask,
  rest: AgentSubtask[],
  artifacts: ArtifactRef[],
): AgentSubtask {
  const group = [primary, ...rest];
  const role = artifacts[0]?.role ?? primary.title;
  const operationIds = group.flatMap((task) => task.operationIds);
  const dependencyIds = uniqueStrings(
    group.flatMap((task) => task.dependencyIds)
      .filter((id) => !group.some((groupTask) => groupTask.id === id)),
  );
  const allowedTools = uniqueStrings(group.flatMap((task) => task.allowedTools));

  return {
    ...primary,
    title: `Update ${role}`,
    goal: `Update ${role}: ${group.map((task) => task.goal).join(" ")}`,
    operationIds,
    primaryArtifacts: artifacts,
    writeSet: uniqueStrings(group.flatMap((task) => task.writeSet)),
    dependencyIds,
    requiredContracts: dependencyIds.map((id) => `${id}.result`),
    exportedContracts: uniqueStrings([
      `${primary.id}.result`,
      ...group.flatMap((task) => task.exportedContracts),
    ]),
    acceptanceCriteria: uniqueStrings(
      group.flatMap((task) => task.acceptanceCriteria),
    ),
    allowedTools,
    maxSteps: Math.max(...group.map((task) => task.maxSteps)),
    runtimeBudget: mergeRuntimeBudgets(group.map((task) => task.runtimeBudget)),
    status: dependencyIds.length ? "pending" : "ready",
  };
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

function buildDefaultRuntimeBudget(maxSteps: number): AgentRuntimeBudget {
  return {
    maxModelTurns: maxSteps,
    maxReadOps: Math.max(12, maxSteps * 3),
    maxMutations: Math.max(1, Math.ceil(maxSteps / 2)),
    maxVerificationCycles: 3,
    maxRecoveries: 2,
    maxRepeatedEquivalentActions: 2,
  };
}

function mergeRuntimeBudgets(budgets: AgentRuntimeBudget[]): AgentRuntimeBudget {
  return {
    maxModelTurns: maxOf(budgets, "maxModelTurns"),
    maxReadOps: sumOf(budgets, "maxReadOps"),
    maxMutations: sumOf(budgets, "maxMutations"),
    maxVerificationCycles: sumOf(budgets, "maxVerificationCycles"),
    maxRecoveries: maxOf(budgets, "maxRecoveries"),
    maxRepeatedEquivalentActions: maxOf(budgets, "maxRepeatedEquivalentActions"),
  };
}

function maxOf(
  budgets: AgentRuntimeBudget[],
  key: keyof AgentRuntimeBudget,
): number | undefined {
  const values = budgets
    .map((budget) => budget[key])
    .filter((value): value is number => typeof value === "number");

  return values.length ? Math.max(...values) : undefined;
}

function sumOf(
  budgets: AgentRuntimeBudget[],
  key: keyof AgentRuntimeBudget,
): number | undefined {
  const values = budgets
    .map((budget) => budget[key])
    .filter((value): value is number => typeof value === "number");

  return values.length
    ? values.reduce((sum, value) => sum + value, 0)
    : undefined;
}

function rewriteTaskDependencies(
  task: AgentSubtask,
  mergeInto: Map<string, string>,
): AgentSubtask {
  const dependencyIds = uniqueStrings(
    task.dependencyIds.map((id) => mergeInto.get(id) ?? id)
      .filter((id) => id !== task.id),
  );

  return {
    ...task,
    dependencyIds,
    requiredContracts: dependencyIds.map((id) => `${id}.result`),
    status: dependencyIds.length ? task.status : "ready",
  };
}

function uniqueArtifacts(artifacts: ArtifactRef[]): ArtifactRef[] {
  const byPath = new Map<string, ArtifactRef>();

  for (const artifact of artifacts) {
    if (!byPath.has(artifact.path)) {
      byPath.set(artifact.path, artifact);
    }
  }

  return [...byPath.values()];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function buildAcceptanceCriteria(operation: PlannedOperation): string[] {
  const target = operation.target?.path ?? operation.command ?? operation.kind;

  if (operation.kind === "verify") {
    return [`Verification evidence is recorded for ${target}.`];
  }

  if (operation.kind === "command") {
    return [`The declared command runs or returns an actionable failure: ${target}.`];
  }

  return [
    `The ${operation.kind} operation is completed for ${target}.`,
    "The child result includes changed paths, SHA metadata when available, and unresolved issues.",
  ];
}

function getAllowedTools(operation: PlannedOperation): string[] {
  const readTools = [
    "workspace.readFile",
    "workspace.readRange",
    "workspace.searchText",
    "navbrain.search",
  ];

  switch (operation.kind) {
    case "create":
      return [
        "workspace.readFile",
        "workspace.readRange",
        "workspace.planChanges",
        "workspace.createFile",
      ];
    case "edit":
      return [...readTools, "workspace.planChanges", "workspace.applyPatch"];
    case "rename":
      return [...readTools, "workspace.planChanges", "workspace.renameFile"];
    case "delete":
      return [...readTools, "workspace.planChanges", "workspace.deleteFile"];
    case "command":
      return ["terminal.run"];
    case "verify":
      return [
        "tests.run",
        "git.status",
        "git.diff",
        "diagnostics.get",
        "browser.preview",
      ];
    case "inspect":
      return readTools;
  }
}

export function getPlannedOperationPaths(operation: PlannedOperation): string[] {
  if (operation.kind === "rename") {
    return [
      operation.source.from,
      operation.source.to,
    ].filter((path): path is string => Boolean(path));
  }

  return operation.target?.path ? [operation.target.path] : [];
}

export function getChangeSetOperationPaths(
  operation: Partial<AgentChangeSetOperation>,
): string[] {
  if (operation.kind === "rename") {
    return [operation.from, operation.to]
      .filter((path): path is string => Boolean(path));
  }

  return operation.path ? [operation.path] : [];
}

export function isWorkspaceMutationKind(
  kind: AgentTaskGraphOperationKind,
): boolean {
  return kind === "create" ||
    kind === "edit" ||
    kind === "rename" ||
    kind === "delete";
}

export function isWorkspaceMutationOperation(
  operation: Partial<AgentChangeSetOperation>,
): boolean {
  return operation.kind === "create" ||
    operation.kind === "edit" ||
    operation.kind === "rename" ||
    operation.kind === "delete";
}

function validateArtifactRef(
  artifact: ArtifactRef,
  owner: string,
  errors: string[],
): void {
  if (!artifact.path.trim()) {
    errors.push(`${owner} has an artifact without a path.`);
  }

  validateOpenLabel(artifact.kind, `${owner} artifact kind`, errors);
  validateOpenLabel(artifact.role, `${owner} artifact role`, errors);
}

function validateOpenLabel(
  value: string | undefined,
  label: string,
  errors: string[],
): void {
  if (value === undefined) {
    return;
  }

  if (!value.trim()) {
    errors.push(`${label} cannot be empty when provided.`);
  }

  if (value.length > 120) {
    errors.push(`${label} must stay concise.`);
  }
}

function normalizeOpenLabel(value: string | undefined): string | undefined {
  const normalized = value?.trim();

  return normalized || undefined;
}

function findDependencyCycles(tasks: AgentSubtask[]): string[][] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cycles: string[][] = [];

  function visit(task: AgentSubtask, path: string[]): void {
    if (visiting.has(task.id)) {
      const cycleStart = path.indexOf(task.id);
      cycles.push([...path.slice(cycleStart), task.id]);
      return;
    }

    if (visited.has(task.id)) {
      return;
    }

    visiting.add(task.id);

    for (const dependencyId of task.dependencyIds) {
      const dependency = byId.get(dependencyId);

      if (dependency) {
        visit(dependency, [...path, dependency.id]);
      }
    }

    visiting.delete(task.id);
    visited.add(task.id);
  }

  for (const task of tasks) {
    visit(task, [task.id]);
  }

  return cycles;
}

function summarizeGoal(rootGoal: string, changeSetSummary: string): string {
  const preferred = changeSetSummary.trim() || rootGoal.trim();

  return preferred.length <= 240
    ? preferred
    : `${preferred.slice(0, 237)}...`;
}

function formatOperationKind(kind: AgentTaskGraphOperationKind): string {
  switch (kind) {
    case "create":
      return "Create";
    case "edit":
      return "Edit";
    case "rename":
      return "Rename";
    case "delete":
      return "Delete";
    case "command":
      return "Run";
    case "verify":
      return "Verify";
    case "inspect":
      return "Inspect";
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "operation";
}
