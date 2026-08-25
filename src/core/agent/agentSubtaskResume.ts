import {
  AgentSubtaskReceipt,
  AgentTaskGraphState,
  recordAgentSubtaskReceipt,
} from "./agentSubtasks";

export function buildStaleSubtaskReceipt(options: {
  taskId: string;
  issues: string[];
}): AgentSubtaskReceipt {
  return {
    taskId: options.taskId,
    status: "stale",
    summary: options.issues.join(" "),
    changedFiles: [],
    fileShas: {},
    resultingSha256: {},
    exportedContracts: [],
    acceptance: options.issues.map((issue) => ({
      criterion: "Receipt freshness",
      status: "failed",
      evidence: issue,
    })),
    unresolvedIssues: options.issues,
    undoActions: [],
    completedAt: new Date().toISOString(),
  };
}

export function markReceiptAndDependentsStale(
  state: AgentTaskGraphState,
  taskId: string,
  issues: string[],
): AgentTaskGraphState {
  let nextState = recordAgentSubtaskReceipt(
    state,
    buildStaleSubtaskReceipt({
      taskId,
      issues,
    }),
  );

  for (const dependentId of getDependentTaskIds(nextState, taskId)) {
    nextState = recordAgentSubtaskReceipt(
      nextState,
      buildStaleSubtaskReceipt({
        taskId: dependentId,
        issues: [
          `Dependency ${taskId} was invalidated; ${dependentId} must rerun.`,
        ],
      }),
    );
  }

  return nextState;
}

function getDependentTaskIds(
  state: AgentTaskGraphState,
  taskId: string,
): string[] {
  const result: string[] = [];
  const queue = [taskId];
  const seen = new Set<string>();

  while (queue.length) {
    const current = queue.shift();

    if (!current || seen.has(current)) {
      continue;
    }

    seen.add(current);

    for (const task of state.graph.tasks) {
      if (task.dependencyIds.includes(current) && !seen.has(task.id)) {
        result.push(task.id);
        queue.push(task.id);
      }
    }
  }

  return [...new Set(result)];
}
