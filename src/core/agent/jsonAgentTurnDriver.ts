import {
  AIChatResponse,
  AIMessage,
  AIProvider,
  createAIProviderError,
} from "../../providers/aiProvider";
import {
  AgentDecision,
  AgentStep,
  AgentToolDescriptor,
  AgentTurnDriver,
  AgentTurnRequest,
} from "./agentTypes";
import { getCurrentDatePrompt } from "./agentPromptTime";
import {
  AGENT_DECISION_FORMAT_ERROR_MESSAGES,
  interpretAgentTextDecision,
} from "./agentDecisionInterpreter";

const MAX_CONTEXT_CHARS = 40_000;
const MAX_STEP_HISTORY_CHARS = 70_000;

export class JsonAgentTurnDriver implements AgentTurnDriver {
  constructor(private readonly provider: AIProvider) {}

  async decide(request: AgentTurnRequest): Promise<AgentDecision> {
    const messages = buildAgentDecisionMessages(request);
    const firstResponse = await this.provider.chat({
      messages,
      signal: request.signal,
    });
    assertNonEmptyResponse(firstResponse);

    try {
      return parseAgentDecision(firstResponse.content, request.tools);
    } catch (firstError) {
      const repairMessages: AIMessage[] = [
        ...messages,
        {
          role: "assistant",
          content: firstResponse.content,
        },
        {
          role: "user",
          content:
            "Your previous response did not match the required decision contract. Return exactly one valid JSON object now, without Markdown or commentary. " +
            (firstError instanceof Error ? firstError.message : "Invalid decision."),
        },
      ];
      const repairedResponse = await this.provider.chat({
        messages: repairMessages,
        signal: request.signal,
      });
      assertNonEmptyResponse(repairedResponse);

      return parseAgentDecision(repairedResponse.content, request.tools);
    }
  }
}

function assertNonEmptyResponse(response: AIChatResponse): void {
  if (response.content.trim()) {
    return;
  }

  throw createAIProviderError({
    category: "empty_response",
    message: "The model returned an empty response.",
  });
}

export function buildAgentDecisionMessages(
  request: AgentTurnRequest,
): AIMessage[] {
  const tools = request.tools.map(formatToolForPrompt);
  const hasWriteTool = request.tools.some((tool) => tool.risk === "write");
  const history = selectStepHistory(request.steps, MAX_STEP_HISTORY_CHARS);
  const context = truncateText(request.context ?? "", MAX_CONTEXT_CHARS);
  const system = [
    "You are Nav's repository agent decision engine.",
    getCurrentDatePrompt(),
    "Choose exactly one next action. Return JSON only, without Markdown, commentary, or code fences.",
    'To call a tool: {"type":"tool","name":"workspace.readFile","input":{"path":"src/file.ts"}}',
    'To finish: {"type":"final","content":"Your answer to the user"}',
    "Use only a tool listed below. Tool input must follow its JSON schema.",
    "Repository references are discovery hints. Read real files before treating their content as confirmed.",
    hasWriteTool
      ? "Writing is available only through declared write tools and explicit user approval. Read the current file and use its sha256 before proposing a patch. Do not claim a change occurred unless the tool observation confirms it."
      : "This runtime is read-only. Do not claim that you edited, created, deleted, renamed, tested, or executed anything unless a corresponding tool observation exists.",
    hasWriteTool
      ? "Before the first workspace.applyPatch, workspace.createFile, workspace.renameFile, or workspace.deleteFile call, you must call workspace.planChanges with a concise change set. The change set must cover every file operation you will perform. If later observations require different files or operations, call workspace.planChanges again with the revised change set before writing."
      : undefined,
    hasWriteTool
      ? "When using workspace.applyPatch, the changes array must contain real file changes. For a small edit, use exact unique oldText snippets from the latest workspace.readFile observation. For a broad rewrite of any file type, use one edit where oldText is the entire current file content and newText is the complete replacement content. Never call workspace.applyPatch with empty changes or empty edits."
      : undefined,
    "If a tool observation is an error, treat it as corrective feedback. Fix the next tool input instead of repeating the same invalid call.",
    "Avoid repeating an identical tool call. Use observations from previous steps to make progress.",
    `Available tools:\n${JSON.stringify(tools)}`,
  ].join("\n\n");
  const payload = {
    goal: request.goal,
    context: context || undefined,
    previousSteps: history,
  };

  return [
    {
      role: "system",
      content: system,
    },
    {
      role: "user",
      content: `Decide the next action for this agent state:\n${JSON.stringify(payload)}`,
    },
  ];
}

export function parseAgentDecision(
  content: string,
  tools: AgentToolDescriptor[] = [],
): AgentDecision {
  return interpretAgentTextDecision(content, tools);
}

export function isAgentDecisionFormatErrorMessage(message: string): boolean {
  return AGENT_DECISION_FORMAT_ERROR_MESSAGES.has(message);
}

function formatToolForPrompt(tool: AgentToolDescriptor): Record<string, unknown> {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    risk: tool.risk,
  };
}

function selectStepHistory(
  steps: AgentStep[],
  maxChars: number,
): Array<Record<string, unknown>> {
  const selected: Array<Record<string, unknown>> = [];
  let usedChars = 0;

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    const item = {
      index: step.index,
      decision: step.decision,
      observation: step.observation
        ? {
            content: step.observation.content,
            isError: Boolean(step.observation.isError),
            metadata: step.observation.metadata,
          }
        : undefined,
    };
    const serializedLength = JSON.stringify(item).length;

    if (selected.length && usedChars + serializedLength > maxChars) {
      break;
    }

    selected.unshift(item);
    usedChars += serializedLength;
  }

  return selected;
}

function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars)}\n[Context truncated.]`;
}
