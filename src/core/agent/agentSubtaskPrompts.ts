import { AIMessage } from "../../providers/aiProvider";
import { AgentPlan } from "./agentPlanner";
import { buildToolShapeCards } from "./agentToolShapeCards";
import {
  AgentSubtask,
  AgentSubtaskReceipt,
  AgentTaskGraph,
  PlannedOperation,
} from "./agentSubtasks";

export interface AgentRootPlanningPromptContext {
  modelContext?: string;
  plan?: AgentPlan;
  recentMessages: AIMessage[];
}

export interface AgentChildPromptContext {
  modelContext?: string;
  plan?: AgentPlan;
}

export function buildChildGoal(options: {
  graph: AgentTaskGraph;
  task: AgentSubtask;
  operationsById: Map<string, PlannedOperation>;
}): string {
  const operations = options.task.operationIds
    .map((id) => options.operationsById.get(id))
    .filter((operation): operation is PlannedOperation => Boolean(operation));

  return [
    "Execute exactly one bounded repository subtask.",
    "Do not expand scope. Do not work on future subtasks.",
    "Read the current target file when it exists and use the latest sha256 before patching.",
    hasCreateOperation(operations)
      ? "Creation subtask: create only the target artifact for this subtask. If the file does not exist, do not keep searching for it; call workspace.planChanges, then workspace.createFile with complete content for this file only."
      : undefined,
    "Call workspace.planChanges for only this subtask before any write.",
    "A subtask is not complete until the required write tool confirms the target operation.",
    "After the write tool confirms the change, return a concise receipt-style final answer.",
    buildToolShapeCards(options.task.allowedTools),
    "",
    `Root goal summary: ${options.graph.rootGoalSummary}`,
    `Current subtask: ${options.task.goal}`,
    "Allowed operation(s):",
    ...operations.map(formatPlannedOperation),
  ].filter((value): value is string => Boolean(value)).join("\n");
}

export function buildChildContext(options: {
  prompt: AgentChildPromptContext;
  graph: AgentTaskGraph;
  task: AgentSubtask;
  receipts: AgentSubtaskReceipt[];
}): string {
  return [
    options.prompt.modelContext,
    options.prompt.plan ? formatPlanSummary(options.prompt.plan) : undefined,
    "Subtask context packet:",
    `Root goal: ${options.graph.rootGoalSummary}`,
    `Original root request:\n${truncateText(options.graph.rootGoal, 1_200)}`,
    `Task id: ${options.task.id}`,
    `Primary artifacts: ${options.task.primaryArtifacts.map(formatArtifact).join(", ") || "(none)"}`,
    options.task.dependencyIds.length
      ? `Dependencies: ${options.task.dependencyIds.join(", ")}`
      : "Dependencies: none",
    options.task.acceptanceCriteria.length
      ? `Acceptance criteria:\n${options.task.acceptanceCriteria.map((item) => `- ${item}`).join("\n")}`
      : undefined,
    options.receipts.length
      ? `Upstream receipts:\n${options.receipts.map(formatReceipt).join("\n")}`
      : undefined,
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n");
}

export function buildRootPlanningContext(
  request: AgentRootPlanningPromptContext,
): string | undefined {
  return [
    request.modelContext,
    request.plan ? formatPlanSummary(request.plan) : undefined,
    request.recentMessages.length
      ? `Recent conversation:\n${request.recentMessages
          .map((message) => `${message.role}: ${message.content}`)
          .join("\n\n")}`
      : undefined,
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n") || undefined;
}

export function formatReceipt(receipt: AgentSubtaskReceipt): string {
  return [
    `- ${receipt.taskId}: ${receipt.status}`,
    receipt.changedFiles.length
      ? `changed=${receipt.changedFiles.map((file) => file.path).join(",")}`
      : undefined,
    Object.keys(receipt.fileShas).length
      ? `sha=${Object.entries(receipt.fileShas)
          .map(([path, sha]) => {
            const before = sha.before ? sha.before.slice(0, 12) : "none";
            const after = sha.after ? sha.after.slice(0, 12) : "none";
            return `${path}@${before}->${after}`;
          })
          .join(",")}`
      : undefined,
    receipt.exportedContracts.length
      ? `exports=${receipt.exportedContracts.join(",")}`
      : undefined,
    receipt.acceptance.length
      ? `acceptance=${receipt.acceptance
          .map((item) => `${item.status}:${item.criterion}`)
          .join(";")}`
      : undefined,
    `summary=${receipt.summary}`,
  ].filter(Boolean).join(" ");
}

function hasCreateOperation(operations: PlannedOperation[]): boolean {
  return operations.some((operation) => operation.kind === "create");
}

function formatPlannedOperation(operation: PlannedOperation): string {
  const path = operation.target?.path;

  if (operation.kind === "rename") {
    return `- rename ${operation.source.from ?? "?"} -> ${operation.source.to ?? "?"}: ${operation.reason}`;
  }

  if (operation.kind === "command") {
    return `- command ${operation.command ?? "?"}: ${operation.reason}`;
  }

  return `- ${operation.kind} ${path ?? operation.kind}: ${operation.reason}`;
}

function formatArtifact(artifact: { path: string; kind?: string; role?: string }): string {
  return [
    artifact.path,
    artifact.kind ? `kind=${artifact.kind}` : undefined,
    artifact.role ? `role=${artifact.role}` : undefined,
  ].filter(Boolean).join(" ");
}

function formatPlanSummary(plan: AgentPlan): string {
  return [
    `Structured root plan: ${plan.summary}`,
    ...plan.steps.map((step, index) => `${index + 1}. ${step}`),
  ].join("\n");
}

function truncateText(value: string, maxChars: number): string {
  return value.length <= maxChars
    ? value
    : `${value.slice(0, maxChars)}\n[Text truncated.]`;
}
