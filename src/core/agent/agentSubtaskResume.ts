import {
  AgentTaskGraphState,
  recordAgentSubtaskReceipt,
} from "./agentSubtasks";
import { buildStaleSubtaskReceipt } from "./agentSubtaskReceipts";

export { buildStaleSubtaskReceipt } from "./agentSubtaskReceipts";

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
