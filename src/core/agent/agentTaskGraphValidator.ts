import type {
  AgentSubtask,
  AgentTaskGraph,
  AgentTaskGraphOperationKind,
  AgentTaskGraphValidationResult,
  ArtifactRef,
  PlannedOperation,
} from "./agentSubtasks";

const OPERATION_KINDS: AgentTaskGraphOperationKind[] = [
  "inspect", "create", "edit", "rename", "delete", "command", "verify",
];

export function validateAgentTaskGraph(
  graph: AgentTaskGraph,
): AgentTaskGraphValidationResult {
  const errors: string[] = [];
  const operationIds = new Set<string>();
  const taskIds = new Set<string>();
  const assignedOperationIds = new Set<string>();
  const executableOperationIds = new Set(graph.operations.map((op) => op.id));
  const rootOwnedPaths = new Set(
    graph.operations.flatMap(getPlannedOperationPaths),
  );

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

  return { valid: errors.length === 0, errors };
}

function getPlannedOperationPaths(operation: PlannedOperation): string[] {
  if (operation.kind === "rename") {
    return [operation.source.from, operation.source.to]
      .filter((path): path is string => Boolean(path));
  }
  return operation.target?.path ? [operation.target.path] : [];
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
