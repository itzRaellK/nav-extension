import {
  AgentChangeSetOperation,
  AgentTool,
  AgentToolResult,
} from "./agentTypes";
import { AgentToolRegistry } from "./agentToolRegistry";
import {
  AgentSubtask,
  getChangeSetOperationPaths,
  PlannedOperation,
} from "./agentSubtasks";

export function scopeToolsForSubtask(
  tools: AgentToolRegistry,
  task: AgentSubtask,
  operationsById: Map<string, PlannedOperation>,
): AgentToolRegistry {
  const allowedToolNames = new Set(task.allowedTools);
  const allowedPaths = new Set(
    task.operationIds
      .map((id) => operationsById.get(id))
      .filter((operation): operation is PlannedOperation => Boolean(operation))
      .flatMap((operation) => getChangeSetOperationPaths(operation.source)),
  );

  return tools
    .filter((tool) => allowedToolNames.has(tool.name))
    .map((tool) => wrapScopedTool(tool, allowedPaths));
}

function wrapScopedTool(
  tool: AgentTool,
  allowedPaths: Set<string>,
): AgentTool {
  if (!isScopedTool(tool.name)) {
    return tool;
  }

  return {
    ...tool,
    execute: async (input, context) => {
      const violation = getPathScopeViolation(tool.name, input, allowedPaths);

      if (violation) {
        return violation;
      }

      return tool.execute(input, context);
    },
  };
}

function getPathScopeViolation(
  toolName: string,
  input: unknown,
  allowedPaths: Set<string>,
): AgentToolResult | undefined {
  const requestedPaths = getRequestedPaths(toolName, input);
  const outside = requestedPaths.filter((path) => !allowedPaths.has(path));

  if (!outside.length) {
    return undefined;
  }

  return {
    content: [
      `${toolName} requested path(s) outside this subtask scope: ${outside.join(", ")}.`,
      `Allowed path(s): ${[...allowedPaths].join(", ") || "(none)"}.`,
      "Revise the subtask plan or request root replanning instead of changing unrelated files.",
    ].join(" "),
    isError: true,
    metadata: {
      subtaskScopeViolation: true,
      requestedPaths,
      allowedPaths: [...allowedPaths],
    },
  };
}

function getRequestedPaths(toolName: string, input: unknown): string[] {
  const parsed = getObject(input);

  if (!parsed) {
    return [];
  }

  if (toolName === "workspace.planChanges") {
    return getObjectArray(parsed.operations).flatMap((operation) =>
      getChangeSetOperationPaths(operation as Partial<AgentChangeSetOperation>)
    );
  }

  if (toolName === "workspace.applyPatch") {
    return getObjectArray(parsed.changes)
      .map((change) => getString(change.path))
      .filter((path): path is string => Boolean(path));
  }

  if (toolName === "workspace.createFile" || toolName === "workspace.deleteFile") {
    return getObjectArray(parsed.files)
      .map((file) => getString(file.path))
      .filter((path): path is string => Boolean(path));
  }

  if (toolName === "workspace.renameFile") {
    return getObjectArray(parsed.files).flatMap((file) =>
      [getString(file.from), getString(file.to)]
        .filter((path): path is string => Boolean(path))
    );
  }

  return [];
}

function isScopedTool(name: string): boolean {
  return name === "workspace.planChanges" ||
    name === "workspace.applyPatch" ||
    name === "workspace.createFile" ||
    name === "workspace.renameFile" ||
    name === "workspace.deleteFile";
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getObjectArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) &&
        typeof item === "object" &&
        !Array.isArray(item),
    )
    : [];
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}
