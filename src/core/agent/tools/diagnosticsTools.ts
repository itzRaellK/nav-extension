import * as vscode from "vscode";
import { AgentTool } from "../agentTypes";
import { validateWorkspaceRelativePath } from "./workspaceReadTools";

const MAX_DIAGNOSTICS = 200;

export interface DiagnosticItem {
  path: string;
  line: number;
  character: number;
  severity: string;
  source?: string;
  code?: string;
  message: string;
}

export interface DiagnosticsHost {
  getDiagnostics(path?: string): DiagnosticItem[];
}

export function createDiagnosticsTools(
  host: DiagnosticsHost = createVsCodeDiagnosticsHost(),
): AgentTool[] {
  return [createDiagnosticsGetTool(host)];
}

function createDiagnosticsGetTool(host: DiagnosticsHost): AgentTool {
  return {
    name: "diagnostics.get",
    description:
      "Read current VS Code diagnostics for the workspace, optionally filtered to a file and severity. Use this after edits or terminal validation to find TypeScript, lint, and language errors.",
    risk: "read",
    effects: {
      verification: true,
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "diagnostics",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Optional workspace-relative file path.",
        },
        severity: {
          type: "string",
          enum: ["error", "warning", "information", "hint"],
        },
        limit: {
          type: "number",
          minimum: 1,
          maximum: MAX_DIAGNOSTICS,
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const parsed = getObjectInput(input);
      const path = getOptionalString(parsed, "path");
      return {
        kind: "validation",
        label: path
          ? `Lendo diagnósticos de ${path}...`
          : "Lendo diagnósticos do workspace...",
      };
    },
    execute: async (input) => {
      const options = parseDiagnosticsInput(input);
      const diagnostics = host
        .getDiagnostics(options.path)
        .filter((item) => !options.severity || item.severity === options.severity)
        .slice(0, options.limit);

      return {
        content: diagnostics.length
          ? formatDiagnostics(diagnostics)
          : getEmptyDiagnosticsMessage(options),
        metadata: {
          count: diagnostics.length,
          path: options.path,
          severity: options.severity,
          truncated: diagnostics.length >= options.limit,
        },
      };
    },
  };
}

function createVsCodeDiagnosticsHost(): DiagnosticsHost {
  return {
    getDiagnostics: (path) => {
      const targetPath = path ? validateWorkspaceRelativePath(path) : undefined;
      const allDiagnostics = vscode.languages.getDiagnostics();
      const items: DiagnosticItem[] = [];

      for (const [uri, diagnostics] of allDiagnostics) {
        const relativePath = vscode.workspace.asRelativePath(uri, false)
          .replace(/\\/g, "/");

        if (targetPath && relativePath !== targetPath) {
          continue;
        }

        for (const diagnostic of diagnostics) {
          items.push({
            path: relativePath,
            line: diagnostic.range.start.line + 1,
            character: diagnostic.range.start.character + 1,
            severity: formatSeverity(diagnostic.severity),
            source: diagnostic.source,
            code: formatDiagnosticCode(diagnostic.code),
            message: diagnostic.message,
          });
        }
      }

      return items.sort(compareDiagnostics);
    },
  };
}

function parseDiagnosticsInput(input: unknown): {
  path?: string;
  severity?: string;
  limit: number;
} {
  const parsed = getObjectInput(input);
  const rawPath = getOptionalString(parsed, "path");
  const severity = getOptionalSeverity(parsed, "severity");
  const limit = getBoundedInteger(parsed, "limit", 50, 1, MAX_DIAGNOSTICS);

  return {
    path: rawPath ? validateWorkspaceRelativePath(rawPath) : undefined,
    severity,
    limit,
  };
}

function formatDiagnostics(diagnostics: DiagnosticItem[]): string {
  return [
    `Found ${diagnostics.length} diagnostic(s):`,
    ...diagnostics.map((item) => {
      const source = item.source ? ` ${item.source}` : "";
      const code = item.code ? ` ${item.code}` : "";
      return `${item.path}:${item.line}:${item.character} [${item.severity}${source}${code}] ${item.message}`;
    }),
  ].join("\n");
}

function getEmptyDiagnosticsMessage(options: {
  path?: string;
  severity?: string;
}): string {
  const scope = options.path ? ` for ${options.path}` : "";
  const severity = options.severity ? ` with severity ${options.severity}` : "";
  return `No VS Code diagnostics found${scope}${severity}.`;
}

function formatSeverity(severity: vscode.DiagnosticSeverity): string {
  switch (severity) {
    case vscode.DiagnosticSeverity.Error:
      return "error";
    case vscode.DiagnosticSeverity.Warning:
      return "warning";
    case vscode.DiagnosticSeverity.Information:
      return "information";
    case vscode.DiagnosticSeverity.Hint:
      return "hint";
  }
}

function formatDiagnosticCode(
  code: vscode.Diagnostic["code"],
): string | undefined {
  if (code === undefined) {
    return undefined;
  }

  if (typeof code === "object") {
    return String(code.value);
  }

  return String(code);
}

function compareDiagnostics(
  left: DiagnosticItem,
  right: DiagnosticItem,
): number {
  return (
    left.path.localeCompare(right.path) ||
    left.line - right.line ||
    left.character - right.character
  );
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (input === undefined) {
    return {};
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("diagnostics.get input must be an object.");
  }

  return input as Record<string, unknown>;
}

function getOptionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = input[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`diagnostics.get ${key} must be a string.`);
  }

  return value.trim() || undefined;
}

function getOptionalSeverity(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = getOptionalString(input, key);

  if (
    value &&
    !["error", "warning", "information", "hint"].includes(value)
  ) {
    throw new Error(`diagnostics.get ${key} has an invalid severity.`);
  }

  return value;
}

function getBoundedInteger(
  input: Record<string, unknown>,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const value = input[key];

  if (value === undefined) {
    return fallback;
  }

  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`diagnostics.get ${key} must be an integer.`);
  }

  if (value < minimum || value > maximum) {
    throw new Error(`diagnostics.get ${key} must be between ${minimum} and ${maximum}.`);
  }

  return value;
}
