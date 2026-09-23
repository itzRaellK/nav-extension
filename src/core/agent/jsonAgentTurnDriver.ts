import {
  AIChatResponse,
  AIMessage,
  AIProvider,
  createAIProviderError,
} from "../../providers/aiProvider";
import {
  AgentDecision,
  AgentToolDescriptor,
  AgentTurnDriver,
  AgentTurnRequest,
} from "./agentTypes";
import { getCurrentDatePrompt } from "./agentPromptTime";
import {
  AGENT_DECISION_FORMAT_ERROR_MESSAGES,
  interpretAgentTextDecision,
  interpretAgentTextDecisionOrFinal,
} from "./agentDecisionInterpreter";
import {
  AgentPromptBudgetOptions,
  createAgentPromptBudget,
  estimateAgentPromptChars,
  isCommitOnlyDecisionTurn,
  selectAgentWorkingMemory,
} from "./agentWorkingMemory";
import { buildToolShapeCardsForDescriptors } from "./agentToolShapeCards";

export class JsonAgentTurnDriver implements AgentTurnDriver {
  constructor(
    private readonly provider: AIProvider,
    private readonly promptBudgetOptions: AgentPromptBudgetOptions = {},
  ) {}

  async decide(request: AgentTurnRequest): Promise<AgentDecision> {
    const messages = buildAgentDecisionMessages(
      request,
      this.promptBudgetOptions,
    );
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
          reasoningContent: firstResponse.reasoningContent,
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

      try {
        return parseAgentDecision(repairedResponse.content, request.tools);
      } catch {
        return interpretAgentTextDecisionOrFinal(
          repairedResponse.content,
          request.tools,
        );
      }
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
  promptBudgetOptions: AgentPromptBudgetOptions = {},
): AIMessage[] {
  const budget = createAgentPromptBudget(promptBudgetOptions);
  const tools = request.tools.map(formatToolForPrompt);
  const toolShapeCards = buildToolShapeCardsForDescriptors(request.tools);
  const commitOnlyTurn = isCommitOnlyDecisionTurn(request.contextProjection);
  const hasWriteTool = !commitOnlyTurn &&
    request.tools.some((tool) => tool.risk === "write");
  const contextLimit = request.steps.length
    ? budget.maxFollowupContextChars
    : budget.maxInitialContextChars;
  const context = truncateText(request.context ?? "", contextLimit);
  const system = [
    "You are Nav's repository agent decision engine.",
    getCurrentDatePrompt(),
    commitOnlyTurn
      ? "This is a BoundedDecisionTurn COMMIT phase. Investigation is complete; produce only the final grounded decision. Return JSON only, without Markdown, commentary, or code fences."
      : "Choose exactly one next action. Return JSON only, without Markdown, commentary, or code fences.",
    commitOnlyTurn
      ? undefined
      : 'To call a tool: {"type":"tool","name":"workspace.readFile","input":{"path":"src/file.ts"}}',
    'To finish: {"type":"final","content":"Your answer to the user"}',
    commitOnlyTurn
      ? "Allowed action: FINAL only. No tools are available in this turn."
      : "Use only a tool listed below. Tool input must follow its JSON schema.",
    commitOnlyTurn
      ? "Checkpoint references are already confirmed by the runtime for this turn; use only the supplied support and retained observations."
      : "Repository references are discovery hints. Read real files before treating their content as confirmed.",
    hasWriteTool
      ? "Writing is available only through declared write tools and explicit user approval. Read the current file and use its sha256 before proposing a patch. Do not claim a change occurred unless the tool observation confirms it."
      : "This runtime is read-only. Do not claim that you edited, created, deleted, renamed, tested, or executed anything unless a corresponding tool observation exists.",
    hasWriteTool
      ? "Before the first workspace.applyPatch, workspace.createFile, workspace.renameFile, or workspace.deleteFile call, you must call workspace.planChanges with a concise change set. The change set must cover every file operation you will perform. If later observations require different files or operations, call workspace.planChanges again with the revised change set before writing."
      : undefined,
    hasWriteTool
      ? "When using workspace.applyPatch, the changes array must contain real file changes. For a small edit, use exact unique oldText snippets from the latest workspace.readFile observation. For a broad rewrite of any file type, use one edit where oldText is the entire current file content and newText is the complete replacement content. Never call workspace.applyPatch with empty changes or empty edits."
      : undefined,
    commitOnlyTurn ? undefined : toolShapeCards,
    commitOnlyTurn
      ? "Do not search, read, recover, request files, run commands, edit files, verify, reopen resolved requirements, or reconsider whether more evidence is necessary."
      : "If a tool observation is an error, treat it as corrective feedback. Fix the next tool input instead of repeating the same invalid call.",
    commitOnlyTurn
      ? "Use the supplied checkpoint support and retained observations, emit the grounded decision, cite the supplied provenance, and stop."
      : "Avoid repeating an identical tool call. Use observations from previous steps to make progress.",
    commitOnlyTurn
      ? "Available tools: []"
      : `Available tools:\n${JSON.stringify(tools)}`,
  ].filter(Boolean).join("\n\n");
  const fixedMessages: AIMessage[] = [{ role: "system", content: system }];
  const fixedChars = estimateAgentPromptChars(fixedMessages);
  const availableHistoryChars = Math.max(
    1_200,
    budget.maxPromptChars - fixedChars - context.length -
      request.goal.length - budget.maxReceiptChars,
  );
  const memory = selectAgentWorkingMemory(
    request.steps,
    budget,
    availableHistoryChars,
    request.contextProjection,
  );
  const history = memory.recentSteps.map((step) => ({
    index: step.index,
    decision: step.decision,
    observation: step.observation
      ? {
          content: step.observation.content,
          isError: Boolean(step.observation.isError),
          metadata: step.observation.metadata,
        }
      : undefined,
  }));
  const payload = {
    goal: request.goal,
    context: context || undefined,
    earlierStepReceipts: memory.receipts,
    checkpointProjection: memory.projection,
    decisionTurn: commitOnlyTurn
      ? request.contextProjection?.decisionTurn
      : undefined,
    projectionTelemetry: memory.projection ? memory.telemetry : undefined,
    previousSteps: history,
  };
  const userInstruction = commitOnlyTurn
    ? "Produce the final grounded decision for this sufficient checkpoint state"
    : "Decide the next action for this agent state";

  const messages = [
    {
      role: "system",
      content: system,
    },
    {
      role: "user",
      content: `${userInstruction}:\n${JSON.stringify(payload)}`,
    },
  ] satisfies AIMessage[];

  console.info(
    `[Nav agent prompt] json chars=${estimateAgentPromptChars(messages)} budget=${budget.maxPromptChars} recentSteps=${memory.recentSteps.length} totalSteps=${request.steps.length}`,
  );

  return messages;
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

function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars)}\n[Context truncated.]`;
}
