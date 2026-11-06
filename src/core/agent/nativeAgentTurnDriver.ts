import { NAV_PRIVATE_FOLDER_GUIDANCE } from "../workspaceExclusions";
import {
  AIChatRequest,
  AIMessage,
  AIProvider,
  providerSupports,
  AIToolCall,
  NativeToolCallingUnsupportedError,
  isAIProviderError,
} from "../../providers/aiProvider";
import { chatWithStream } from "../../providers/chatWithStream";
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
  isCommitOnlyDecisionTurn,
  measureAgentEffectiveRequest,
  selectAgentWorkingMemory,
} from "./agentWorkingMemory";
import { buildToolShapeCardsForDescriptors } from "./agentToolShapeCards";
import { TEXT_PATCH_PROMPT_RULE } from "./agentActionDiscipline";

export class NativeAgentTurnDriver implements AgentTurnDriver {
  private fallbackOnly = false;
  private readonly pendingDecisions: AgentDecision[] = [];
  private readonly reasoningContentByCallId = new Map<string, string>();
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
      const commitOnlyTurn = isCommitOnlyDecisionTurn(request.contextProjection);
      const chatRequest: AIChatRequest = {
        messages: buildNativeAgentMessages(
          request,
          this.promptBudgetOptions,
          this.reasoningContentByCallId,
        ),
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
        toolChoice: "auto",
        parallelToolCalls: false,
        signal: request.signal,
        latencyPreference: commitOnlyTurn ? "fast" : undefined,
      };
      const response = request.onModelProgress
        ? await chatWithStream(
          this.provider,
          chatRequest,
          () => undefined,
          request.onModelProgress,
        )
        : await this.provider.chat(chatRequest);

      if (response.reasoningContent !== undefined) {
        for (const toolCall of response.toolCalls ?? []) {
          this.reasoningContentByCallId.set(
            getReasoningContentKey(request.runId, toolCall.id),
            response.reasoningContent,
          );
        }
      }

      const interpreted = interpretNativeAgentResponse(response, request.tools);
      if (response.toolCalls?.length) {
        preserveNativeReplay(interpreted.decision, response);
        for (const pendingDecision of interpreted.pendingDecisions) {
          preserveNativeReplay(pendingDecision, response);
        }
      }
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

interface NativeReplayMetadata {
  assistantContent: string;
  reasoningContent?: string;
}

const nativeReplayMetadata = Symbol("nav.nativeReplayMetadata");

type NativeReplayDecision = Extract<AgentDecision, { type: "tool" }> & {
  [nativeReplayMetadata]?: NativeReplayMetadata;
};

function preserveNativeReplay(
  decision: AgentDecision,
  response: { content: string; reasoningContent?: string },
): void {
  if (decision.type !== "tool") {
    return;
  }

  Object.defineProperty(decision, nativeReplayMetadata, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: {
      assistantContent: response.content,
      ...(response.reasoningContent !== undefined
        ? { reasoningContent: response.reasoningContent }
        : {}),
    },
  });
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
  reasoningContentByCallId: ReadonlyMap<string, string> = new Map(),
): AIMessage[] {
  const budget = createAgentPromptBudget(promptBudgetOptions);
  const commitOnlyTurn = isCommitOnlyDecisionTurn(request.contextProjection);
  const hasWriteTool = !commitOnlyTurn &&
    request.tools.some((tool) => tool.risk === "write");
  const toolShapeCards = buildToolShapeCardsForDescriptors(request.tools);
  const stablePrefix = promptBudgetOptions.stablePrefix === true;
  const contextLimit = request.steps.length && !stablePrefix
    ? budget.maxFollowupContextChars
    : budget.maxInitialContextChars;
  const context = truncateText(
    (stablePrefix ? request.stableContext : undefined) ?? request.context ?? "",
    contextLimit,
  );
  const messages: AIMessage[] = [
    {
      role: "system",
      content: [
        "You are Nav's repository agent.",
        getCurrentDatePrompt(),
        NAV_PRIVATE_FOLDER_GUIDANCE,
        commitOnlyTurn
          ? "BoundedDecisionTurn: COMMIT. Return the final grounded answer only."
          : "Choose exactly one next action: call one declared tool or return the final answer.",
        commitOnlyTurn
          ? "No tools. Use checkpoint support. Keep content concise."
          : "Never describe a tool call instead of making it. Never invent tool observations.",
        commitOnlyTurn
          ? "Do not investigate, request files, or recap the investigation."
          : "Repository references are discovery hints. Read real files before treating their content as confirmed.",
        commitOnlyTurn
          ? "Do not claim edits or tool results. Cite supplied provenance."
          : hasWriteTool
          ? "Writing is available only through declared write tools and explicit user approval. Read the current file and use its sha256 before proposing a patch. Do not claim a change occurred unless the tool result confirms it."
          : "This runtime is read-only. Do not claim that you changed or executed anything without a corresponding tool result.",
        hasWriteTool && !commitOnlyTurn && request.textPatchGuidance !== false
          ? TEXT_PATCH_PROMPT_RULE
          : undefined,
        hasWriteTool
          ? "Before the first workspace.applyPatch, workspace.createFile, workspace.renameFile, or workspace.deleteFile call, you must call workspace.planChanges with a concise change set. The change set must cover every file operation you will perform. If later observations require different files or operations, call workspace.planChanges again with the revised change set before writing."
          : undefined,
        hasWriteTool
          ? "When using workspace.applyPatch, the changes array must contain real file changes. For a small edit, use exact unique oldText snippets from the latest workspace.readFile result. For a broad rewrite of any file type, use one edit where oldText is the entire current file content and newText is the complete replacement content. Never call workspace.applyPatch with empty changes or empty edits."
          : undefined,
        commitOnlyTurn ? undefined : toolShapeCards,
        commitOnlyTurn
          ? undefined
          : "If a tool result is an error, treat it as corrective feedback. Fix the next tool input instead of repeating the same invalid call.",
        commitOnlyTurn
          ? undefined
          : "Avoid repeating an identical tool call. Use previous tool results to make progress.",
      ].filter(Boolean).join("\n\n"),
    },
    {
      role: "user",
      content: [
        `Goal:\n${request.goal}`,
        commitOnlyTurn
          ? "Decision turn: COMMIT; final only."
          : undefined,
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
    request.contextProjection,
    stablePrefix,
  );

  if (!stablePrefix) {
    if (memory.receipts) {
      messages[1].content = `${messages[1].content}\n\n${memory.receipts}`;
    }
    if (memory.projection) {
      messages[1].content = `${messages[1].content}\n\n${memory.projection}`;
    }
  }

  for (const step of memory.recentSteps) {
    appendNativeStep(
      messages,
      request.runId,
      step,
      reasoningContentByCallId,
    );
  }

  if (stablePrefix) {
    const turnState = [
      memory.receipts,
      memory.projection,
      request.runtimeGuidance && request.stableContext !== undefined
        ? `Runtime corrective feedback:\n${request.runtimeGuidance}`
        : undefined,
    ].filter(Boolean).join("\n\n");
    if (turnState) {
      messages.push({ role: "user", content: turnState });
    }
  }

  const effectiveRequest = measureAgentEffectiveRequest(
    budget,
    memory.telemetry,
    messages,
    request.tools,
  );
  const requestShape = effectiveRequest.requestShape;
  console.info(
    `[Nav agent prompt] native chars=${requestShape.providerPromptChars} budget=${budget.maxPromptChars} budgetDelta=${effectiveRequest.promptBudgetDeltaChars} recentSteps=${memory.recentSteps.length} totalSteps=${request.steps.length} reasoningChars=${requestShape.reasoningContentChars} duplicatedReasoningChars=${requestShape.duplicatedReasoningContentChars} duplicatedAssistantChars=${requestShape.duplicatedAssistantContentChars}`,
  );

  return messages;
}

function appendNativeStep(
  messages: AIMessage[],
  runId: string,
  step: AgentStep,
  reasoningContentByCallId: ReadonlyMap<string, string>,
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
  const replay = (step.decision as NativeReplayDecision)[nativeReplayMetadata];
  messages.push({
    role: "assistant",
    content: replay?.assistantContent ?? "",
    reasoningContent: replay?.reasoningContent ??
      reasoningContentByCallId.get(getReasoningContentKey(runId, callId)),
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

function getReasoningContentKey(runId: string, callId: string): string {
  return `${runId}:${callId}`;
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
