import type {
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentRuntimeBudget,
} from "./agentTypes";
import type { AgentPromptBudgetOptions } from "./agentWorkingMemory";
import type {
  AgentSubtask,
  AgentTaskGraph,
  AgentTaskGraphBuildOptions,
  AgentTaskGraphOperationKind,
  ArtifactHint,
  ArtifactRef,
  OrchestrationBudget,
  PlannedOperation,
} from "./agentSubtasks";
import { validateAgentTaskGraph } from "./agentTaskGraphValidator";
import { LOCAL_DEFAULT_CONTEXT_WINDOW } from "../modelContextWindow";

const DEFAULT_MAX_CHILD_COUNT = 20;
const DEFAULT_MAX_ARTIFACTS_PER_TASK = 3;
const DEFAULT_MAX_ROOT_STEPS = 12;
const DEFAULT_MAX_CHILD_STEPS = 6;

export function buildAgentTaskGraphFromChangeSet(
  changeSet: AgentChangeSet,
  options: AgentTaskGraphBuildOptions,
): AgentTaskGraph {
  const contextBudget = options.contextBudget ?? {
    contextWindow: LOCAL_DEFAULT_CONTEXT_WINDOW,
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
    throw new Error(`Invalid agent task graph: ${validation.errors.join("; ")}`);
  }
  return graph;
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
    mergedById.set(primary.id, mergeTaskGroup(primary, rest, artifacts));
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
    return [operation.source.from, operation.source.to]
      .filter((path): path is string => Boolean(path));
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
  return kind === "create" || kind === "edit" || kind === "rename" ||
    kind === "delete";
}

export function isWorkspaceMutationOperation(
  operation: Partial<AgentChangeSetOperation>,
): boolean {
  return operation.kind === "create" || operation.kind === "edit" ||
    operation.kind === "rename" || operation.kind === "delete";
}

function normalizeOpenLabel(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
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
