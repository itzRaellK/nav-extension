import { AIProvider } from "../../providers/aiProvider";
import { ConversationPerformanceTrace } from "../performance/conversationPerformance";
import { AgentRuntime } from "./agentRuntime";
import { AgentToolRegistry } from "./agentToolRegistry";
import {
  AgentActivity,
  AgentAutonomyPreset,
  AgentRunResult,
  AgentTool,
} from "./agentTypes";
import { createAgentTurnDriver } from "./nativeAgentTurnDriver";
import { getResponseLanguageInstruction } from "../responseLanguage";
import { AgentPromptBudgetOptions } from "./agentWorkingMemory";

const MAX_EXPLORER_STEPS = 4;
const MAX_EXPLORATION_CONTEXT_CHARS = 6_000;
const EXCLUDED_EXPLORER_TOOLS = new Set([
  "browser.preview",
  "workspace.planChanges",
]);

export interface AgentExplorationRequest {
  runId: string;
  goal: string;
  provider: AIProvider;
  tools: AgentToolRegistry;
  context?: string;
  autonomy: AgentAutonomyPreset;
  signal: AbortSignal;
  performanceTrace: ConversationPerformanceTrace;
  promptBudget?: AgentPromptBudgetOptions;
  onActivity(activity: AgentActivity): void | Promise<void>;
}

export interface AgentExplorationResult {
  result: AgentRunResult;
  context: string;
}

export async function createAgentExploration(
  request: AgentExplorationRequest,
): Promise<AgentExplorationResult | undefined> {
  const tools = request.tools.filter(isExplorerTool);

  if (!tools.list().length) {
    return undefined;
  }

  const runtime = new AgentRuntime(
    createAgentTurnDriver(request.provider, request.promptBudget),
    tools,
  );
  const result = await request.performanceTrace.measure(
    "retrieval",
    () => runtime.run({
      runId: `${request.runId}-explore`,
      goal: buildExplorerGoal(request.goal),
      context: buildExplorerContext(request.context, request.goal),
      autonomy: request.autonomy,
      maxSteps: MAX_EXPLORER_STEPS,
      signal: request.signal,
      onActivity: request.onActivity,
      requestApproval: async () => "denied",
    }),
  );

  if (result.status !== "completed") {
    return undefined;
  }

  return {
    result,
    context: formatExplorationContext(result),
  };
}

function isExplorerTool(tool: AgentTool): boolean {
  return (
    tool.risk === "read" &&
    tool.effects?.command !== true &&
    !tool.effects?.workspaceMutation &&
    !EXCLUDED_EXPLORER_TOOLS.has(tool.name)
  );
}

function buildExplorerGoal(goal: string): string {
  return [
    "Explore repository context for the next agent run.",
    "Use only read-only tools.",
    "Identify likely files, scripts, conventions, and risks relevant to the task.",
    "Return a concise final summary. Do not edit files, run commands, preview browsers, or claim validation passed.",
    `User task: ${goal}`,
  ].join(" ");
}

function buildExplorerContext(
  context: string | undefined,
  goal: string,
): string {
  return [
    "You are Nav's bounded read-only exploration agent.",
    getResponseLanguageInstruction(goal),
    context,
  ].filter((value): value is string => Boolean(value)).join("\n\n");
}

function formatExplorationContext(result: AgentRunResult): string {
  const toolLines = result.steps
    .filter((step) => step.decision.type === "tool")
    .map((step) =>
      `- ${step.decision.type === "tool" ? step.decision.name : "final"}${
        step.provenanceId ? ` id=${step.provenanceId}` : ""
      }`,
    );
  const files = result.workingSet.files
    .slice(0, 24)
    .map((file) => `- ${file.operation}: ${file.path}`);
  const context = [
    `[Context Source: Agent Explorer; id=ctx.agentExplorer.v1]`,
    `Run: ${result.runId}`,
    `Summary: ${result.content}`,
    toolLines.length ? `Read-only tools:\n${toolLines.join("\n")}` : undefined,
    files.length ? `Files observed:\n${files.join("\n")}` : undefined,
  ].filter((value): value is string => Boolean(value)).join("\n");

  return context.length > MAX_EXPLORATION_CONTEXT_CHARS
    ? `${context.slice(0, MAX_EXPLORATION_CONTEXT_CHARS)}\n[Agent exploration truncated.]`
    : context;
}
