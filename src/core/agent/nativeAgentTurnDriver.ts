import {
  AIMessage,
  AIProvider,
  providerSupports,
  AIToolCall,
  NativeToolCallingUnsupportedError,
  isAIProviderError,
} from "../../providers/aiProvider";
import {
  AgentDecision,
  AgentStep,
  AgentTurnDriver,
  AgentTurnRequest,
} from "./agentTypes";
import {
  JsonAgentTurnDriver,
} from "./jsonAgentTurnDriver";
import { getCurrentDatePrompt } from "./agentPromptTime";
import {
  interpretAgentTextDecisionOrFinal,
  interpretNativeAgentResponse,
} from "./agentDecisionInterpreter";
import {
  AgentPromptBudgetOptions,
  createAgentPromptBudget,
  estimateAgentPromptChars,
  selectAgentWorkingMemory,
} from "./agentWorkingMemory";
import { buildToolShapeCardsForDescriptors } from "./agentToolShapeCards";

export class NativeAgentTurnDriver implements AgentTurnDriver {
  private fallbackOnly = false;
  private readonly pendingDecisions: AgentDecision[] = [];
  private readonly fallback: AgentTurnDriver;

  constructor(
    private readonly provider: AIProvider,
    private readonly promptBudgetOptions: AgentPromptBudgetOptions = {},
  ) {
    this.fallback = new JsonAgentTurnDriver(provider, promptBudgetOptions);
  }

  async decide(request: AgentTurnRequest): Promise<AgentDecision> {
    const latestStep = request.steps[request.steps.length - 1];

    if (latestStep?.observation?.isError) {
      this.pendingDecisions.length = 0;
    }

    const pendingDecision = this.pendingDecisions.shift();

    if (pendingDecision) {
      return pendingDecision;
    }

    if (this.fallbackOnly || !providerSupports(this.provider, "nativeTools")) {
      return this.fallback.decide(request);
    }

    try {
      const response = await this.provider.chat({
        messages: buildNativeAgentMessages(request, this.promptBudgetOptions),
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
        toolChoice: "auto",
        parallelToolCalls: false,
        signal: request.signal,
      });

      const interpreted = interpretNativeAgentResponse(response, request.tools);
      this.pendingDecisions.push(...interpreted.pendingDecisions);
      return interpreted.decision;
    } catch (error) {
      if (error instanceof NativeToolCallingUnsupportedError) {
        this.fallbackOnly = true;
        return this.fallback.decide(request);
      }

      if (isAIProviderError(error) && error.category === "empty_response") {
        return this.fallback.decide(request);
      }

      throw error;
    }
  }
}

export function createAgentTurnDriver(
  provider: AIProvider,
  promptBudgetOptions: AgentPromptBudgetOptions = {},
): AgentTurnDriver {
  return providerSupports(provider, "nativeTools")
    ? new NativeAgentTurnDriver(provider, promptBudgetOptions)
    : new JsonAgentTurnDriver(provider, promptBudgetOptions);
}

export function buildNativeAgentMessages(
  request: AgentTurnRequest,
  promptBudgetOptions: AgentPromptBudgetOptions = {},
): AIMessage[] {
  const budget = createAgentPromptBudget(promptBudgetOptions);
  const hasWriteTool = request.tools.some((tool) => tool.risk === "write");
  const toolShapeCards = buildToolShapeCardsForDescriptors(request.tools);
  const contextLimit = request.steps.length
    ? budget.maxFollowupContextChars
    : budget.maxInitialContextChars;
  const context = truncateText(request.context ?? "", contextLimit);
  const messages: AIMessage[] = [
    {
      role: "system",
      content: [
        "You are Nav's repository agent.",
        getCurrentDatePrompt(),
        "Choose exactly one next action: call one declared tool or return the final answer.",
        "Never describe a tool call instead of making it. Never invent tool observations.",
        "Repository references are discovery hints. Read real files before treating their content as confirmed.",
        hasWriteTool
          ? "Writing is available only through declared write tools and explicit user approval. Read the current file and use its sha256 before proposing a patch. Do not claim a change occurred unless the tool result confirms it."
          : "This runtime is read-only. Do not claim that you changed or executed anything without a corresponding tool result.",
        hasWriteTool
          ? "Before the first workspace.applyPatch, workspace.createFile, workspace.renameFile, or workspace.deleteFile call, you must call workspace.planChanges with a concise change set. The change set must cover every file operation you will perform. If later observations require different files or operations, call workspace.planChanges again with the revised change set before writing."
          : undefined,
        hasWriteTool
          ? "When using workspace.applyPatch, the changes array must contain real file changes. For a small edit, use exact unique oldText snippets from the latest workspace.readFile result. For a broad rewrite of any file type, use one edit where oldText is the entire current file content and newText is the complete replacement content. Never call workspace.applyPatch with empty changes or empty edits."
          : undefined,
        toolShapeCards,
        "If a tool result is an error, treat it as corrective feedback. Fix the next tool input instead of repeating the same invalid call.",
        "Avoid repeating an identical tool call. Use previous tool results to make progress.",
      ].filter(Boolean).join("\n\n"),
    },
    {
      role: "user",
      content: [
        `Goal:\n${request.goal}`,
        context ? `Context:\n${context}` : undefined,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
  const fixedChars = estimateAgentPromptChars(messages, request.tools);
  const availableHistoryChars = Math.max(
    1_200,
    budget.maxPromptChars - fixedChars - budget.maxReceiptChars,
  );
  const memory = selectAgentWorkingMemory(
    request.steps,
    budget,
    availableHistoryChars,
  );

  if (memory.receipts) {
    messages[1].content = `${messages[1].content}\n\n${memory.receipts}`;
  }

  for (const step of memory.recentSteps) {
    appendNativeStep(messages, request.runId, step);
  }

  console.info(
    `[Nav agent prompt] native chars=${estimateAgentPromptChars(messages, request.tools)} budget=${budget.maxPromptChars} recentSteps=${memory.recentSteps.length} totalSteps=${request.steps.length}`,
  );

  return messages;
}

function appendNativeStep(
  messages: AIMessage[],
  runId: string,
  step: AgentStep,
): void {
  if (step.decision.type !== "tool") {
    return;
  }

  const callId = step.decision.callId ?? `${runId}-tool-${step.index}`;
  const input = getObjectInput(step.decision.input);
  const toolCall: AIToolCall = {
    id: callId,
    name: step.decision.name,
    input,
  };
  messages.push({
    role: "assistant",
    content: "",
    toolCalls: [toolCall],
  });

  if (step.observation) {
    messages.push({
      role: "tool",
      name: step.decision.name,
      toolCallId: callId,
      content: truncateText(
        JSON.stringify({
          content: step.observation.content,
          isError: Boolean(step.observation.isError),
          metadata: step.observation.metadata,
        }),
        Number.MAX_SAFE_INTEGER,
      ),
    });
  }
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Native tool call input must be an object.");
  }

  return input as Record<string, unknown>;
}

function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars)}\n[Content truncated.]`;
}
