import { mentionsNavPrivateDirectory } from "../../workspaceExclusions";
import { spawn } from "child_process";
import * as vscode from "vscode";
import {
  AgentCommandPolicy,
  getAgentCommandPolicy,
  isTerminalCommandAutoApproved,
} from "../agentCommandPolicy";
import { AgentTool } from "../agentTypes";
import { validateWorkspaceRelativePath } from "./workspaceReadTools";

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 10 * 60_000;
const MAX_OUTPUT_CHARS = 30_000;

export interface TerminalRunRequest {
  command: string;
  args: string[];
  cwd?: string;
  timeoutMs: number;
}

export interface TerminalRunResult {
  exitCode: number | null;
  signal?: string;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface TerminalHost {
  run(
    request: TerminalRunRequest,
    signal?: AbortSignal,
  ): Promise<TerminalRunResult>;
}

export function createTerminalTools(
  host: TerminalHost = createVsCodeTerminalHost(),
  policy: AgentCommandPolicy = getAgentCommandPolicy(),
): AgentTool[] {
  return [createTerminalRunTool(host, policy)];
}

function createTerminalRunTool(
  host: TerminalHost,
  policy: AgentCommandPolicy,
): AgentTool {
  return {
    name: "terminal.run",
    description:
      "Run a non-interactive terminal command in the workspace after explicit user approval. Provide command and args separately; do not use shell syntax, pipes, redirection, or chained commands.",
    risk: "execute",
    effects: {
      command: true,
      packageInstall: "possible",
    },
    approvalPolicy: "ask",
    idempotent: false,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    concurrency: "exclusive",
    observationKind: "stdout",
    inputSchema: {
      type: "object",
      required: ["command"],
      properties: {
        command: {
          type: "string",
          minLength: 1,
          description:
            "Executable name, for example npm, node, npx, git, or tsc.",
        },
        args: {
          type: "array",
          items: { type: "string" },
          description: "Command arguments as separate strings.",
        },
        cwd: {
          type: "string",
          description:
            "Optional workspace-relative directory. Defaults to the workspace root.",
        },
        timeoutMs: {
          type: "number",
          minimum: 1_000,
          maximum: MAX_TIMEOUT_MS,
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const parsed = getObjectInput(input);
      const command = getOptionalString(parsed, "command");
      return {
        kind: "validation",
        label: command
          ? `Preparando terminal: ${command}...`
          : "Preparando terminal...",
      };
    },
    execute: async (input, context) => {
      const request = parseTerminalRunRequest(input);
      const renderedCommand = renderCommand(request);
      if (mentionsNavPrivateDirectory(renderedCommand)) {
        return {
          content:
            "terminal.run blocked this command: the folder it names is private to Nav and off limits to tools.",
          isError: true,
          metadata: {
            blockedByPolicy: true,
            command: request.command,
            args: request.args,
            cwd: request.cwd,
          },
        };
      }
      const autoApproved = isTerminalCommandAutoApproved(renderedCommand, policy);
      const packageInstall = isPackageInstallCommand(request);
      const approval = autoApproved
        ? "approved"
        : policy.requireApprovalForUnlistedCommands
          ? await context.requestApproval?.({
              title: packageInstall
                ? `Instalar pacotes com ${request.command}?`
                : `Executar ${request.command}?`,
              description: packageInstall
                ? "Package installation may modify dependencies, lockfiles, and downloaded code."
                : request.cwd
                  ? `Rodar em ${request.cwd}`
                  : "Rodar no workspace",
              risk: "execute",
              details: renderedCommand,
            })
          : undefined;

      if (approval !== "approved") {
        if (!policy.requireApprovalForUnlistedCommands) {
          return {
            content:
              `terminal.run blocked ${renderedCommand} because it is not in nav.agent.commands.autoApproveTerminalCommands.`,
            isError: true,
            metadata: {
              blockedByPolicy: true,
              command: request.command,
              args: request.args,
              cwd: request.cwd,
              autoApproved,
              packageInstall,
            },
          };
        }

        return {
          content:
            "User denied the terminal command. Do not claim that it was executed.",
          isError: true,
          metadata: {
            denied: true,
            command: request.command,
            args: request.args,
            packageInstall,
          },
        };
      }

      const result = await host.run(request, context.signal);
      const stdout = truncateOutput(result.stdout);
      const stderr = truncateOutput(result.stderr);
      const content = [
        `Command: ${renderedCommand}`,
        `Exit code: ${result.exitCode ?? "null"}${
          result.signal ? ` (${result.signal})` : ""
        }`,
        result.timedOut ? "Timed out: true" : "Timed out: false",
        stdout ? `STDOUT:\n${stdout}` : undefined,
        stderr ? `STDERR:\n${stderr}` : undefined,
      ]
        .filter((value): value is string => Boolean(value))
        .join("\n\n");

      return {
        content,
        isError: result.timedOut || result.exitCode !== 0,
        metadata: {
          command: request.command,
          args: request.args,
          cwd: request.cwd,
          exitCode: result.exitCode,
          signal: result.signal,
          timedOut: result.timedOut,
          stdoutTruncated: stdout.length < result.stdout.length,
          stderrTruncated: stderr.length < result.stderr.length,
          autoApproved,
          packageInstall,
        },
      };
    },
  };
}

function createVsCodeTerminalHost(): TerminalHost {
  return {
    run: async (request, signal) => {
      const cwd = resolveWorkspaceDirectory(request.cwd);
      const spawnRequest = getTerminalSpawnRequest(request);

      return new Promise<TerminalRunResult>((resolve, reject) => {
        let stdout = "";
        let stderr = "";
        let settled = false;
        let timedOut = false;
        const child = spawn(spawnRequest.command, spawnRequest.args, {
          cwd,
          shell: false,
          windowsHide: true,
        });
        const timeout = setTimeout(() => {
          timedOut = true;
          child.kill();
        }, request.timeoutMs);
        const abort = () => {
          child.kill();
        };

        signal?.addEventListener("abort", abort, { once: true });

        child.stdout?.on("data", (chunk) => {
          stdout = appendLimitedOutput(stdout, String(chunk));
        });
        child.stderr?.on("data", (chunk) => {
          stderr = appendLimitedOutput(stderr, String(chunk));
        });
        child.on("error", (error) => {
          if (settled) {
            return;
          }

          settled = true;
          clearTimeout(timeout);
          signal?.removeEventListener("abort", abort);
          reject(error);
        });
        child.on("close", (exitCode, processSignal) => {
          if (settled) {
            return;
          }

          settled = true;
          clearTimeout(timeout);
          signal?.removeEventListener("abort", abort);
          resolve({
            exitCode,
            signal: processSignal ?? undefined,
            stdout,
            stderr,
            timedOut,
          });
        });
      });
    },
  };
}

function parseTerminalRunRequest(input: unknown): TerminalRunRequest {
  const parsed = getObjectInput(input);
  let command = getRequiredString(parsed, "command");
  let args = getStringArray(parsed, "args");
  const cwd = getOptionalString(parsed, "cwd");
  const timeoutMs = getBoundedInteger(
    parsed,
    "timeoutMs",
    DEFAULT_TIMEOUT_MS,
    1_000,
    MAX_TIMEOUT_MS,
  );

  if (/\s/.test(command)) {
    if (args.length) {
      throw new Error(
        "terminal.run command must be the executable name; move arguments into args.",
      );
    }

    const tokens = splitCommandLine(command);
    command = tokens[0];
    args = tokens.slice(1);
  }

  if (/[|&;<>()]/.test(command)) {
    throw new Error("terminal.run command must be an executable, not shell syntax.");
  }

  if (cwd) {
    validateWorkspaceRelativePath(cwd);
  }

  return {
    command,
    args,
    cwd,
    timeoutMs,
  };
}

function resolveWorkspaceDirectory(candidatePath: string | undefined): string {
  const folders = vscode.workspace.workspaceFolders ?? [];

  if (!folders.length) {
    throw new Error("Open a workspace before using terminal tools.");
  }

  if (!candidatePath) {
    return folders[0].uri.fsPath;
  }

  const normalized = validateWorkspaceRelativePath(candidatePath);
  let folder: vscode.WorkspaceFolder | undefined;
  let relativePath = normalized;

  for (const candidate of folders) {
    if (normalized === candidate.name) {
      folder = candidate;
      relativePath = "";
      break;
    }

    if (normalized.startsWith(`${candidate.name}/`)) {
      folder = candidate;
      relativePath = normalized.slice(candidate.name.length + 1);
      break;
    }
  }

  if (!folder && folders.length === 1) {
    folder = folders[0];
  }

  if (!folder) {
    throw new Error(
      "Use the workspace folder name as the first path segment in a multi-root workspace.",
    );
  }

  return vscode.Uri.joinPath(
    folder.uri,
    ...relativePath.split("/").filter(Boolean),
  ).fsPath;
}

function renderCommand(request: TerminalRunRequest): string {
  return [request.command, ...request.args.map(quoteArgument)].join(" ");
}

function getTerminalSpawnRequest(request: TerminalRunRequest): {
  command: string;
  args: string[];
} {
  if (
    process.platform === "win32" &&
    ["npm", "pnpm", "yarn", "npx"].includes(request.command.toLowerCase())
  ) {
    return {
      command: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/s", "/c", renderCommand(request)],
    };
  }

  return {
    command: request.command,
    args: request.args,
  };
}

function isPackageInstallCommand(request: TerminalRunRequest): boolean {
  const command = request.command.toLowerCase();
  const args = request.args.map((arg) => arg.toLowerCase());

  if (command === "npm") {
    return (
      args[0] === "install" ||
      args[0] === "i" ||
      args[0] === "add" ||
      args[0] === "create" ||
      args[0] === "init"
    );
  }

  if (command === "pnpm") {
    return (
      args[0] === "install" ||
      args[0] === "add" ||
      args[0] === "create" ||
      args[0] === "dlx"
    );
  }

  if (command === "yarn") {
    return args[0] === "install" || args[0] === "add" || args[0] === "create";
  }

  if (command === "npx") {
    return true;
  }

  return false;
}

function quoteArgument(value: string): string {
  return /[\s|&;<>()]/.test(value) ? JSON.stringify(value) : value;
}

function splitCommandLine(value: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | undefined;
  let escaping = false;

  for (const char of value.trim()) {
    if (escaping) {
      current += char;
      escaping = false;
      continue;
    }

    if (quote) {
      if (char === "\\") {
        escaping = true;
        continue;
      }

      if (char === quote) {
        quote = undefined;
        continue;
      }

      current += char;
      continue;
    }

    if (/[|&;<>()]/.test(char)) {
      throw new Error("terminal.run command must be an executable, not shell syntax.");
    }

    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += char;
  }

  if (escaping || quote) {
    throw new Error("terminal.run command has an unterminated quoted argument.");
  }

  if (current) {
    tokens.push(current);
  }

  if (!tokens.length) {
    throw new Error("terminal.run requires a non-empty command.");
  }

  return tokens;
}

function appendLimitedOutput(current: string, chunk: string): string {
  return truncateOutput(current + chunk);
}

function truncateOutput(value: string): string {
  if (value.length <= MAX_OUTPUT_CHARS) {
    return value;
  }

  return `${value.slice(0, MAX_OUTPUT_CHARS)}\n[Output truncated.]`;
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("terminal.run input must be an object.");
  }

  return input as Record<string, unknown>;
}

function getRequiredString(
  input: Record<string, unknown>,
  key: string,
): string {
  const value = getOptionalString(input, key);

  if (!value) {
    throw new Error(`terminal.run requires a non-empty ${key}.`);
  }

  return value;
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
    throw new Error(`terminal.run ${key} must be a string.`);
  }

  return value.trim() || undefined;
}

function getStringArray(
  input: Record<string, unknown>,
  key: string,
): string[] {
  const value = input[key];

  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(`terminal.run ${key} must be an array.`);
  }

  return value.map((item) => {
    if (typeof item !== "string") {
      throw new Error(`terminal.run ${key} items must be strings.`);
    }

    return item;
  });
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
    throw new Error(`terminal.run ${key} must be an integer.`);
  }

  if (value < minimum || value > maximum) {
    throw new Error(`terminal.run ${key} must be between ${minimum} and ${maximum}.`);
  }

  return value;
}
