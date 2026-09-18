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
  "Final unresolvedIssues must be an array of non-empty strings.",
  "A tool decision requires a tool name.",
  "A tool decision requires an input object.",
  'Agent decision type must be "tool" or "final".',
]);

export function interpretAgentTextDecision(
  content: string,
  tools: AgentToolDescriptor[] = [],
): AgentDecision {
  const dialectDecision = interpretToolDialectDecisions(content, tools)[0];

  if (dialectDecision) {
    return dialectDecision;
  }

  const parsed = parseJsonObject(content);

  if (parsed.type === "final") {
    if (typeof parsed.content !== "string" || !parsed.content.trim()) {
      throw new Error("A final decision requires non-empty content.");
    }

    const unresolvedIssues = parsed.unresolvedIssues;
    if (unresolvedIssues !== undefined &&
      (!Array.isArray(unresolvedIssues) ||
        !unresolvedIssues.every(issue => typeof issue === "string" && issue.trim()))) {
      throw new Error("Final unresolvedIssues must be an array of non-empty strings.");
    }
    return {
      type: "final",
      content: parsed.content.trim(),
      ...(unresolvedIssues !== undefined
        ? { unresolvedIssues: (unresolvedIssues as string[]).map(issue => issue.trim()) }
        : {}),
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
  const dialectDecisions = interpretToolDialectDecisions(content, tools);

  if (dialectDecisions.length) {
    return dialectDecisions;
  }

  const jsonObjects = extractTopLevelJsonObjects(content);

  if (!jsonObjects.length) {
    throw new Error("Agent response does not contain a JSON object.");
  }

  return jsonObjects.map((jsonObject) =>
    interpretAgentTextDecision(jsonObject, tools),
  );
}

function interpretToolDialectDecisions(
  content: string,
  tools: AgentToolDescriptor[],
): Array<Extract<AgentDecision, { type: "tool" }>> {
  return [
    ...extractHermesToolCalls(content),
    ...extractXmlFunctionCalls(content),
  ].map((call) => ({
    type: "tool" as const,
    name: call.name,
    input: tryNormalizeToolInput(call.name, call.input, tools),
  }));
}

function extractHermesToolCalls(
  content: string,
): Array<{ name: string; input: unknown }> {
  return [...content.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi)]
    .flatMap((match) => {
      const parsed = parsePossiblyEscapedJson(match[1]?.trim() ?? "");

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return [];
      }

      const record = parsed as Record<string, unknown>;
      const name = typeof record.name === "string"
        ? record.name
        : getFunctionRecord(record)?.name;

      if (typeof name !== "string" || !name.trim()) {
        return [];
      }

      return [{
        name: name.trim(),
        input: record.arguments ?? record.input ??
          getFunctionRecord(record)?.arguments ?? {},
      }];
    });
}

function extractXmlFunctionCalls(
  content: string,
): Array<{ name: string; input: unknown }> {
  return [...content.matchAll(/<function_call>\s*([\s\S]*?)\s*<\/function_call>/gi)]
    .flatMap((match) => {
      const body = match[1] ?? "";
      const name = body.match(/<name>\s*([\s\S]*?)\s*<\/name>/i)?.[1]?.trim();

      if (!name) {
        return [];
      }

      const rawArguments = body.match(
        /<arguments>\s*([\s\S]*?)\s*<\/arguments>/i,
      )?.[1]?.trim();
      const input = rawArguments
        ? parsePossiblyEscapedJson(rawArguments) ?? {}
        : {};

      return [{ name, input }];
    });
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
