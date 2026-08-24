import {
  AgentTool,
  AgentToolApprovalPolicy,
  AgentToolEffects,
  AgentToolObservationKind,
  AgentToolResult,
  AgentToolRisk,
} from "../agentTypes";

const MAX_MCP_OBSERVATION_CHARS = 30_000;
const DEFAULT_MCP_TIMEOUT_MS = 60_000;

export interface McpToolDefinition {
  serverId: string;
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  risk?: AgentToolRisk;
  effects?: AgentToolEffects;
  approvalPolicy?: AgentToolApprovalPolicy;
  timeoutMs?: number;
  observationKind?: AgentToolObservationKind;
}

export interface McpToolCallRequest {
  serverId: string;
  toolName: string;
  input: unknown;
  signal?: AbortSignal;
}

export interface McpToolCallResult {
  content: string;
  isError?: boolean;
  metadata?: Record<string, unknown>;
}

export interface McpToolHost {
  callTool(request: McpToolCallRequest): Promise<McpToolCallResult>;
}

export function createMcpTools(
  definitions: McpToolDefinition[],
  host: McpToolHost,
): AgentTool[] {
  return definitions.map((definition) => createMcpTool(definition, host));
}

export function createMcpTool(
  definition: McpToolDefinition,
  host: McpToolHost,
): AgentTool {
  const risk = definition.risk ?? "read";
  const agentToolName = getMcpAgentToolName(definition);
  const timeoutMs = Math.max(
    1_000,
    definition.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS,
  );

  return {
    name: agentToolName,
    description: definition.description ||
      `Call MCP tool ${definition.serverId}/${definition.name}.`,
    inputSchema: definition.inputSchema ?? {
      type: "object",
      additionalProperties: true,
    },
    risk,
    effects: definition.effects ?? {
      network: true,
    },
    approvalPolicy: definition.approvalPolicy ?? getApprovalPolicy(risk),
    timeoutMs,
    concurrency: risk === "read" ? "parallel" : "exclusive",
    idempotent: risk === "read",
    observationKind: definition.observationKind ?? "metadata",
    getActivity: () => ({
      kind: risk === "read" ? "tool" : "validation",
      label: `Chamando MCP: ${definition.serverId}/${definition.name}...`,
    }),
    execute: async (input, context) => {
      if (risk !== "read") {
        const approval = await context.requestApproval?.({
          title: `Executar MCP ${definition.name}?`,
          description: `Servidor MCP: ${definition.serverId}`,
          risk: risk === "destructive" ? "destructive" : risk,
          details: JSON.stringify(input, undefined, 2),
        });

        if (approval !== "approved") {
          return {
            content:
              "User denied the MCP tool call. Do not claim that it was executed.",
            isError: true,
            metadata: {
              denied: true,
              serverId: definition.serverId,
              toolName: definition.name,
              mcpTool: true,
            },
          };
        }
      }

      const result = await withTimeout(
        timeoutMs,
        context.signal,
        (signal) =>
          host.callTool({
            serverId: definition.serverId,
            toolName: definition.name,
            input,
            signal,
          }),
      );

      return limitObservation({
        ...result,
        metadata: {
          ...(result.metadata ?? {}),
          serverId: definition.serverId,
          toolName: definition.name,
          mcpTool: true,
          provenanceId: `mcp.${sanitizeToolPart(definition.serverId)}.${sanitizeToolPart(definition.name)}`,
        },
      });
    },
  };
}

export function getMcpAgentToolName(definition: Pick<McpToolDefinition, "serverId" | "name">): string {
  return `mcp.${sanitizeToolPart(definition.serverId)}.${sanitizeToolPart(definition.name)}`;
}

function getApprovalPolicy(risk: AgentToolRisk): AgentToolApprovalPolicy {
  if (risk === "destructive") {
    return "destructive";
  }

  return risk === "read" ? "auto" : "ask";
}

function sanitizeToolPart(value: string): string {
  const sanitized = value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return sanitized || "tool";
}

async function withTimeout<T>(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  task: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), timeoutMs);
  const abort = () => abortController.abort();

  if (signal?.aborted) {
    abortController.abort();
  }

  signal?.addEventListener("abort", abort, { once: true });

  try {
    return await task(abortController.signal);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

function limitObservation(result: AgentToolResult): AgentToolResult {
  if (result.content.length <= MAX_MCP_OBSERVATION_CHARS) {
    return result;
  }

  return {
    ...result,
    content: `${result.content.slice(0, MAX_MCP_OBSERVATION_CHARS)}\n[MCP observation truncated.]`,
    metadata: {
      ...(result.metadata ?? {}),
      truncated: true,
    },
  };
}
