import { AIMessage, AIProvider } from "../../providers/aiProvider";
import {
  AgentDecision,
  AgentStep,
  AgentToolDescriptor,
  AgentTurnDriver,
  AgentTurnRequest,
} from "./agentTypes";
import { getCurrentDatePrompt } from "./agentPromptTime";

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

    try {
      return parseAgentDecision(firstResponse.content);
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

      return parseAgentDecision(repairedResponse.content);
    }
  }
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

export function parseAgentDecision(content: string): AgentDecision {
  const parsed = parseJsonObject(content);

  if (parsed.type === "final") {
    if (typeof parsed.content !== "string" || !parsed.content.trim()) {
      throw new Error("A final decision requires non-empty content.");
    }

    return {
      type: "final",
      content: parsed.content.trim(),
    };
  }

  if (parsed.type === "tool") {
    if (typeof parsed.name !== "string" || !parsed.name.trim()) {
      throw new Error("A tool decision requires a tool name.");
    }

    if (
      parsed.input === undefined ||
      parsed.input === null ||
      typeof parsed.input !== "object" ||
      Array.isArray(parsed.input)
    ) {
      throw new Error("A tool decision requires an input object.");
    }

    return {
      type: "tool",
      name: parsed.name.trim(),
      input: parsed.input,
    };
  }

  throw new Error('Agent decision type must be "tool" or "final".');
}

function parseJsonObject(content: string): Record<string, unknown> {
  const trimmed = content.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const firstBrace = withoutFence.indexOf("{");
  const lastBrace = withoutFence.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Agent response does not contain a JSON object.");
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(withoutFence.slice(firstBrace, lastBrace + 1));
  } catch {
    throw new Error("Agent response contains invalid JSON.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Agent decision must be a JSON object.");
  }

  return parsed as Record<string, unknown>;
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
