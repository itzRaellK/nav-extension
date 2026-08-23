import {
  AIMessage,
  AIProvider,
  providerSupports,
  AIToolCall,
  NativeToolCallingUnsupportedError,
} from "../../providers/aiProvider";
import {
  AgentDecision,
  AgentStep,
  AgentTurnDriver,
  AgentTurnRequest,
} from "./agentTypes";
import {
  JsonAgentTurnDriver,
  parseAgentDecision,
} from "./jsonAgentTurnDriver";
import { getCurrentDatePrompt } from "./agentPromptTime";

const MAX_CONTEXT_CHARS = 40_000;
const MAX_OBSERVATION_CHARS = 30_000;

export class NativeAgentTurnDriver implements AgentTurnDriver {
  private fallbackOnly = false;
  private readonly pendingToolCalls: AIToolCall[] = [];

  constructor(
    private readonly provider: AIProvider,
    private readonly fallback: AgentTurnDriver = new JsonAgentTurnDriver(
      provider,
    ),
  ) {}

  async decide(request: AgentTurnRequest): Promise<AgentDecision> {
    const pendingToolCall = this.pendingToolCalls.shift();

    if (pendingToolCall) {
      return {
        type: "tool",
        name: pendingToolCall.name,
        input: pendingToolCall.input,
        callId: pendingToolCall.id,
      };
    }

    if (this.fallbackOnly || !providerSupports(this.provider, "nativeTools")) {
      return this.fallback.decide(request);
    }

    try {
      const response = await this.provider.chat({
        messages: buildNativeAgentMessages(request),
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
        toolChoice: "auto",
        parallelToolCalls: false,
        signal: request.signal,
      });

      const toolCall = response.toolCalls?.[0];

      if (toolCall) {
        this.pendingToolCalls.push(...(response.toolCalls ?? []).slice(1));
        return {
          type: "tool",
          name: toolCall.name,
          input: toolCall.input,
          callId: toolCall.id,
        };
      }

      const content = response.content.trim();

      if (!content) {
        throw new Error(
          "The model returned neither a native tool call nor a final response.",
        );
      }

      return parseTextDecisionOrFinal(content);
    } catch (error) {
      if (error instanceof NativeToolCallingUnsupportedError) {
        this.fallbackOnly = true;
        return this.fallback.decide(request);
      }

      throw error;
    }
  }
}

export function createAgentTurnDriver(provider: AIProvider): AgentTurnDriver {
  return providerSupports(provider, "nativeTools")
    ? new NativeAgentTurnDriver(provider)
    : new JsonAgentTurnDriver(provider);
}

export function buildNativeAgentMessages(
  request: AgentTurnRequest,
): AIMessage[] {
  const hasWriteTool = request.tools.some((tool) => tool.risk === "write");
  const context = truncateText(request.context ?? "", MAX_CONTEXT_CHARS);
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

  for (const step of request.steps) {
    appendNativeStep(messages, request.runId, step);
  }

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
        MAX_OBSERVATION_CHARS,
      ),
    });
  }
}

function parseTextDecisionOrFinal(content: string): AgentDecision {
  try {
    return parseAgentDecision(content);
  } catch {
    const compatibilityToolCall = parseTextToolCall(content);

    if (compatibilityToolCall) {
      return compatibilityToolCall;
    }
  }

  return {
    type: "final",
    content,
  };
}

function parseTextToolCall(content: string): AgentDecision | undefined {
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return undefined;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
  } catch {
    return undefined;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return undefined;
  }

  const record = parsed as Record<string, unknown>;
  const functionRecord =
    record.function &&
    typeof record.function === "object" &&
    !Array.isArray(record.function)
      ? (record.function as Record<string, unknown>)
      : record;
  const name = functionRecord.name;
  let input = functionRecord.arguments ?? functionRecord.input;

  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      return undefined;
    }
  }

  if (
    typeof name !== "string" ||
    !name.trim() ||
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    return undefined;
  }

  return {
    type: "tool",
    name: name.trim(),
    input,
    callId: `compat-tool-${Date.now()}`,
  };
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
