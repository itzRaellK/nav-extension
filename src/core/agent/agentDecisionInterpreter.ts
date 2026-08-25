import {
  AIChatResponse,
  AIToolCall,
  createAIProviderError,
} from "../../providers/aiProvider";
import {
  AgentDecision,
  AgentToolDescriptor,
} from "./agentTypes";
import {
  normalizeToolInput,
  parsePossiblyEscapedJson,
} from "./toolInputNormalizer";

export const AGENT_DECISION_FORMAT_ERROR_MESSAGES = new Set([
  "Agent response does not contain a JSON object.",
  "Agent response contains invalid JSON.",
  "Agent decision must be a JSON object.",
  "A final decision requires non-empty content.",
  "A tool decision requires a tool name.",
  "A tool decision requires an input object.",
  'Agent decision type must be "tool" or "final".',
]);

export function interpretAgentTextDecision(
  content: string,
  tools: AgentToolDescriptor[] = [],
): AgentDecision {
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

  if (parsed.type === "tool" || parsed.type === undefined) {
    const toolName = getToolName(parsed);

    if (parsed.type === undefined && !toolName) {
      throw new Error('Agent decision type must be "tool" or "final".');
    }

    if (!toolName) {
      throw new Error("A tool decision requires a tool name.");
    }

    const input = getToolInputEnvelope(parsed);

    return {
      type: "tool",
      name: toolName,
      input: tryNormalizeToolInput(toolName, input, tools),
    };
  }

  throw new Error('Agent decision type must be "tool" or "final".');
}

export function interpretAgentTextDecisionOrFinal(
  content: string,
  tools: AgentToolDescriptor[] = [],
): AgentDecision {
  try {
    return interpretAgentTextDecision(content, tools);
  } catch {
    const trimmed = content.trim();

    if (!trimmed) {
      throw createAIProviderError({
        category: "empty_response",
        message: "The model returned an empty response.",
      });
    }

    return {
      type: "final",
      content: trimmed,
    };
  }
}

export function interpretAgentTextDecisions(
  content: string,
  tools: AgentToolDescriptor[] = [],
): AgentDecision[] {
  const jsonObjects = extractTopLevelJsonObjects(content);

  if (!jsonObjects.length) {
    throw new Error("Agent response does not contain a JSON object.");
  }

  return jsonObjects.map((jsonObject) =>
    interpretAgentTextDecision(jsonObject, tools),
  );
}

export function interpretNativeAgentResponse(
  response: AIChatResponse,
  tools: AgentToolDescriptor[] = [],
): {
  decision: AgentDecision;
  pendingDecisions: AgentDecision[];
} {
  const toolCall = response.toolCalls?.[0];

  if (toolCall) {
    const decision = interpretNativeToolCall(toolCall, tools);
    const pendingDecisions = (response.toolCalls ?? [])
      .slice(1)
      .map((pending) => interpretNativeToolCall(pending, tools));

    return { decision, pendingDecisions };
  }

  const content = response.content.trim();

  if (!content) {
    throw createAIProviderError({
      category: "empty_response",
      message: "The model returned neither a native tool call nor text.",
    });
  }

  try {
    const decisions = interpretAgentTextDecisions(content, tools);

    return {
      decision: decisions[0],
      pendingDecisions: decisions.slice(1),
    };
  } catch {
    return {
      decision: interpretAgentTextDecisionOrFinal(content, tools),
      pendingDecisions: [],
    };
  }
}

export function interpretNativeToolCall(
  toolCall: AIToolCall,
  tools: AgentToolDescriptor[] = [],
): Extract<AgentDecision, { type: "tool" }> {
  return {
    type: "tool",
    name: toolCall.name,
    input: tryNormalizeToolInput(toolCall.name, toolCall.input, tools),
    callId: toolCall.id,
  };
}

function tryNormalizeToolInput(
  toolName: string,
  input: unknown,
  tools: AgentToolDescriptor[],
): unknown {
  try {
    return normalizeToolInput({ toolName, input, tools });
  } catch {
    return input;
  }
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

  const jsonText = withoutFence.slice(firstBrace, lastBrace + 1);
  const parsed = parsePossiblyEscapedJson(jsonText);

  if (parsed === undefined) {
    throw new Error("Agent response contains invalid JSON.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Agent decision must be a JSON object.");
  }

  return parsed as Record<string, unknown>;
}

function extractTopLevelJsonObjects(content: string): string[] {
  const objects: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];

    if (start === -1) {
      if (character === "{") {
        start = index;
        depth = 1;
      }
      continue;
    }

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
    } else if (character === "{") {
      depth += 1;
    } else if (character === "}") {
      depth -= 1;

      if (depth === 0) {
        objects.push(content.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return objects;
}

function getToolName(parsed: Record<string, unknown>): string | undefined {
  const functionRecord = getFunctionRecord(parsed);
  const name = functionRecord?.name ?? parsed.name;

  return typeof name === "string" && name.trim() ? name.trim() : undefined;
}

function getToolInputEnvelope(parsed: Record<string, unknown>): unknown {
  const functionRecord = getFunctionRecord(parsed);
  return parsed.input ?? functionRecord?.arguments ?? parsed.arguments;
}

function getFunctionRecord(
  parsed: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const value = parsed.function;

  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
