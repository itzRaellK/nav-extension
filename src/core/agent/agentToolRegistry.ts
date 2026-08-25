import {
  AgentTool,
  AgentToolContext,
  AgentToolDescriptor,
  AgentToolResult,
} from "./agentTypes";
import { buildToolInputCorrection } from "./agentToolShapeCards";
import { normalizeToolInput } from "./toolInputNormalizer";

const MAX_TOOL_OBSERVATION_CHARS = 16_000;

export class AgentToolRegistry {
  private readonly tools = new Map<string, AgentTool>();

  constructor(tools: AgentTool[] = []) {
    tools.forEach((tool) => this.register(tool));
  }

  register(tool: AgentTool): void {
    if (!/^[a-z][a-zA-Z0-9_.-]*$/.test(tool.name)) {
      throw new Error(`Invalid agent tool name: ${tool.name}.`);
    }

    if (this.tools.has(tool.name)) {
      throw new Error(`Agent tool is already registered: ${tool.name}.`);
    }

    this.tools.set(tool.name, tool);
  }

  get(name: string): AgentTool | undefined {
    return this.tools.get(this.resolveName(name));
  }

  filter(predicate: (tool: AgentTool) => boolean): AgentToolRegistry {
    return new AgentToolRegistry([...this.tools.values()].filter(predicate));
  }

  map(transform: (tool: AgentTool) => AgentTool): AgentToolRegistry {
    return new AgentToolRegistry([...this.tools.values()].map(transform));
  }

  resolveName(name: string): string {
    if (this.tools.has(name)) {
      return name;
    }

    const matches = [...this.tools.keys()].filter(
      (toolName) => toolName.split(".").at(-1) === name,
    );

    return matches.length === 1 ? matches[0] : name;
  }

  list(): AgentToolDescriptor[] {
    return [...this.tools.values()].map(
      ({
        name,
        description,
        inputSchema,
        risk,
        effects,
        requiresChangeSet,
        approvalPolicy,
        idempotent,
        timeoutMs,
        concurrency,
        observationKind,
      }) => ({
        name,
        description,
        inputSchema,
        risk,
        effects,
        requiresChangeSet,
        approvalPolicy,
        idempotent,
        timeoutMs,
        concurrency,
        observationKind,
      }),
    );
  }

  async execute(
    name: string,
    input: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const resolvedName = this.resolveName(name);
    const tool = this.tools.get(resolvedName);

    if (!tool) {
      return {
        content: `Unknown tool: ${name}. Available tools: ${[
          ...this.tools.keys(),
        ].join(", ")}.`,
        isError: true,
        metadata: {
          code: "ERR_UNKNOWN_TOOL",
          unknownTool: true,
          requestedToolName: name,
          availableTools: [...this.tools.keys()],
        },
      };
    }

    if (context.signal?.aborted) {
      throw new AgentRunCanceledError();
    }

    let normalizedInput: Record<string, unknown>;

    try {
      normalizedInput = normalizeToolInput({
        toolName: resolvedName,
        input,
        tools: this.list(),
      });
    } catch (error) {
      return limitObservation({
        content: buildToolInputCorrection(
          resolvedName,
          error instanceof Error ? error.message : "Invalid agent tool input.",
        ),
        isError: true,
        metadata: {
          code: "ERR_TOOL_INPUT_INVALID",
          toolInputError: true,
          tool: resolvedName,
        },
      });
    }

    try {
      const result = await tool.execute(normalizedInput, context);
      const normalizedResult =
        resolvedName === name
          ? result
          : {
              ...result,
              metadata: {
                ...(result.metadata ?? {}),
                requestedToolName: name,
                resolvedToolName: resolvedName,
              },
            };

      if (context.signal?.aborted) {
        throw new AgentRunCanceledError();
      }

      return limitObservation(normalizedResult);
    } catch (error) {
      if (
        error instanceof AgentRunCanceledError ||
        context.signal?.aborted
      ) {
        throw new AgentRunCanceledError();
      }

      const message = error instanceof Error ? error.message : "Agent tool failed.";
      const code = getToolExecutionErrorCode(message);

      return limitObservation({
        content: message,
        isError: true,
        metadata: code ? { code } : undefined,
      });
    }
  }
}

function getToolExecutionErrorCode(message: string): string | undefined {
  if (/changed (?:after|since)|expected .*received|stale sha/i.test(message)) {
    return "ERR_STALE_SHA";
  }

  if (/unavailable in this host/i.test(message)) {
    return "ERR_TOOL_UNAVAILABLE";
  }

  return undefined;
}

function limitObservation(result: AgentToolResult): AgentToolResult {
  if (result.content.length <= MAX_TOOL_OBSERVATION_CHARS) {
    return result;
  }

  return {
    ...result,
    content: `${result.content.slice(
      0,
      MAX_TOOL_OBSERVATION_CHARS,
    )}\n[Tool observation truncated.]`,
    metadata: {
      ...(result.metadata ?? {}),
      truncated: true,
    },
  };
}

export class AgentRunCanceledError extends Error {
  constructor() {
    super("Agent run canceled.");
    this.name = "AgentRunCanceledError";
  }
}
