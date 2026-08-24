import * as vscode from "vscode";
import {
  AgentTool,
  AgentToolApprovalPolicy,
  AgentToolResult,
  AgentToolRisk,
} from "../agentTypes";

const MAX_VSCODE_LM_TOOL_OBSERVATION_CHARS = 30_000;
const DEFAULT_VSCODE_LM_TOOL_TIMEOUT_MS = 60_000;

export interface VscodeLanguageModelToolAdapterOptions {
  timeoutMs?: number;
  includeTool?: (tool: vscode.LanguageModelToolInformation) => boolean;
}

export function createVscodeLanguageModelTools(
  options: VscodeLanguageModelToolAdapterOptions = {},
): AgentTool[] {
  const includeTool = options.includeTool ?? isLikelyExternalTool;

  return vscode.lm.tools
    .filter(includeTool)
    .map((tool) => createVscodeLanguageModelTool(tool, options));
}

export function createVscodeLanguageModelTool(
  tool: vscode.LanguageModelToolInformation,
  options: VscodeLanguageModelToolAdapterOptions = {},
): AgentTool {
  const risk = inferRiskFromTags(tool.tags);
  const timeoutMs = Math.max(
    1_000,
    options.timeoutMs ?? DEFAULT_VSCODE_LM_TOOL_TIMEOUT_MS,
  );

  return {
    name: getVscodeLanguageModelAgentToolName(tool.name),
    description: tool.description || `Call VS Code language model tool ${tool.name}.`,
    inputSchema: normalizeInputSchema(tool.inputSchema),
    risk,
    effects: {
      files: getFileEffect(tool.tags, risk),
      command: risk === "execute",
      network: true,
      workspaceMutation: risk === "write" || risk === "destructive",
    },
    approvalPolicy: getApprovalPolicy(risk),
    timeoutMs,
    concurrency: risk === "read" ? "parallel" : "exclusive",
    idempotent: risk === "read",
    observationKind: "metadata",
    getActivity: () => ({
      kind: risk === "read" ? "tool" : "validation",
      label: `Chamando ferramenta VS Code: ${tool.name}...`,
    }),
    execute: async (input, context) => {
      if (risk !== "read") {
        const approval = await context.requestApproval?.({
          title: `Executar ferramenta ${tool.name}?`,
          description: "Ferramenta registrada no VS Code Language Model API.",
          risk: risk === "destructive" ? "destructive" : risk,
          details: JSON.stringify(input, undefined, 2),
        });

        if (approval !== "approved") {
          return {
            content:
              "User denied the VS Code language model tool call. Do not claim that it was executed.",
            isError: true,
            metadata: {
              denied: true,
              vscodeLanguageModelTool: true,
              toolName: tool.name,
            },
          };
        }
      }

      const result = await withTimeout(
        timeoutMs,
        context.signal,
        (token) =>
          vscode.lm.invokeTool(
            tool.name,
            {
              input: input as object,
              toolInvocationToken: undefined,
            },
            token,
          ),
      );

      return limitObservation({
        content: stringifyLanguageModelToolResult(result),
        metadata: {
          vscodeLanguageModelTool: true,
          toolName: tool.name,
          tags: [...tool.tags],
          provenanceId: `vscode.lm.${sanitizeToolPart(tool.name)}`,
        },
      });
    },
  };
}

export function getVscodeLanguageModelAgentToolName(name: string): string {
  return `vscode.lm.${sanitizeToolPart(name)}`;
}

function isLikelyExternalTool(tool: vscode.LanguageModelToolInformation): boolean {
  return hasAnyTag(tool.tags, ["mcp", "external", "remote", "context"]);
}

function inferRiskFromTags(tags: readonly string[]): AgentToolRisk {
  if (hasAnyTag(tags, ["destructive", "delete", "remove"])) {
    return "destructive";
  }

  if (hasAnyTag(tags, ["write", "edit", "mutate", "workspace-write"])) {
    return "write";
  }

  if (hasAnyTag(tags, ["execute", "run", "command", "terminal"])) {
    return "execute";
  }

  if (hasAnyTag(tags, ["read", "readonly", "search", "lookup"])) {
    return "read";
  }

  return "execute";
}

function getApprovalPolicy(risk: AgentToolRisk): AgentToolApprovalPolicy {
  if (risk === "destructive") {
    return "destructive";
  }

  return risk === "read" ? "auto" : "ask";
}

function normalizeInputSchema(
  inputSchema: object | undefined,
): Record<string, unknown> {
  return inputSchema && !Array.isArray(inputSchema)
    ? inputSchema as Record<string, unknown>
    : {
        type: "object",
        additionalProperties: true,
      };
}

function hasAnyTag(tags: readonly string[], candidates: string[]): boolean {
  const normalized = new Set(tags.map((tag) => tag.toLowerCase()));
  return candidates.some((candidate) => normalized.has(candidate));
}

function getFileEffect(
  tags: readonly string[],
  risk: AgentToolRisk,
): "none" | "read" | "write" | "delete" | "rename" {
  if (!hasAnyTag(tags, ["file", "files", "workspace", "repo"])) {
    return "none";
  }

  if (risk === "destructive") {
    return "delete";
  }

  return risk === "write" ? "write" : "read";
}

function stringifyLanguageModelToolResult(
  result: vscode.LanguageModelToolResult,
): string {
  const parts = result.content.map((part) => stringifyResultPart(part));
  const content = parts.filter(Boolean).join("\n").trim();

  return content || "[VS Code language model tool returned no textual content.]";
}

function stringifyResultPart(part: unknown): string {
  if (part instanceof vscode.LanguageModelTextPart) {
    return part.value;
  }

  if (isRecord(part) && typeof part.value === "string") {
    return part.value;
  }

  try {
    return JSON.stringify(part);
  } catch {
    return String(part);
  }
}

async function withTimeout<T>(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  task: (token: vscode.CancellationToken) => Thenable<T>,
): Promise<T> {
  const cancellation = new vscode.CancellationTokenSource();
  const timeout = setTimeout(() => cancellation.cancel(), timeoutMs);
  const abort = () => cancellation.cancel();

  if (signal?.aborted) {
    cancellation.cancel();
  }

  signal?.addEventListener("abort", abort, { once: true });

  try {
    return await task(cancellation.token);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    cancellation.dispose();
  }
}

function limitObservation(result: AgentToolResult): AgentToolResult {
  if (result.content.length <= MAX_VSCODE_LM_TOOL_OBSERVATION_CHARS) {
    return result;
  }

  return {
    ...result,
    content: `${result.content.slice(0, MAX_VSCODE_LM_TOOL_OBSERVATION_CHARS)}\n[VS Code language model tool observation truncated.]`,
    metadata: {
      ...(result.metadata ?? {}),
      truncated: true,
    },
  };
}

function sanitizeToolPart(value: string): string {
  const sanitized = value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return sanitized || "tool";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
