import { spawn } from "child_process";
import * as path from "path";
import * as vscode from "vscode";
import {
  AgentCommandPolicy,
  getAgentCommandPolicy,
  isPackageScriptAutoApproved,
} from "../agentCommandPolicy";
import { AgentTool } from "../agentTypes";
import { validateWorkspaceRelativePath } from "./workspaceReadTools";

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 10 * 60_000;
const MAX_OUTPUT_CHARS = 30_000;

export interface TestRunRequest {
  script: string;
  packagePath?: string;
  timeoutMs: number;
}

export interface TestRunResult {
  exitCode: number | null;
  signal?: string;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface TestsHost {
  getScripts(packagePath?: string, signal?: AbortSignal): Promise<Record<string, string>>;
  runScript(
    request: TestRunRequest,
    signal?: AbortSignal,
  ): Promise<TestRunResult>;
}

export function createTestTools(
  host: TestsHost = createVsCodeTestsHost(),
  policy: AgentCommandPolicy = getAgentCommandPolicy(),
): AgentTool[] {
  return [createTestsRunTool(host, policy)];
}

function createTestsRunTool(
  host: TestsHost,
  policy: AgentCommandPolicy,
): AgentTool {
  return {
    name: "tests.run",
    description:
      "Run a validation script from package.json after explicit user approval. Prefer this over terminal.run for test, lint, typecheck, and build scripts.",
    risk: "execute",
    effects: {
      command: true,
      verification: true,
      packageInstall: "none",
    },
    approvalPolicy: "ask",
    idempotent: false,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    concurrency: "exclusive",
    observationKind: "stdout",
    inputSchema: {
      type: "object",
      properties: {
        script: {
          type: "string",
          description:
            "package.json script name to run, for example test, lint, check-types, build, or compile.",
        },
        packagePath: {
          type: "string",
          description:
            "Optional workspace-relative package.json path. Defaults to package.json.",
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
      const script = getOptionalString(parsed, "script");
      return {
        kind: "validation",
        label: script
          ? `Preparando validação: ${script}...`
          : "Preparando validação...",
      };
    },
    execute: async (input, context) => {
      const request = parseTestRunRequest(input);
      const scripts = await host.getScripts(request.packagePath, context.signal);
      const script = request.script || pickDefaultScript(scripts);

      if (!script) {
        throw new Error(
          "No package.json script was provided and no default test script was found.",
        );
      }

      validateScriptName(script);

      if (!scripts[script]) {
        throw new Error(
          `package.json does not define script "${script}". Available scripts: ${Object.keys(
            scripts,
          ).join(", ") || "(none)"}.`,
        );
      }

      const resolvedRequest = {
        ...request,
        script,
      };
      const renderedCommand = renderNpmScriptCommand(script);
      const autoApproved = isPackageScriptAutoApproved(script, policy);
      const approval = autoApproved
        ? "approved"
        : policy.requireApprovalForUnlistedCommands
          ? await context.requestApproval?.({
              title: `Executar validação ${script}?`,
              description: request.packagePath
                ? `Rodar script em ${request.packagePath}`
                : "Rodar script do package.json",
              risk: "execute",
              details: renderedCommand,
            })
          : undefined;

      if (approval !== "approved") {
        if (!policy.requireApprovalForUnlistedCommands) {
          return {
            content:
              `tests.run blocked ${script} because it is not in nav.agent.commands.autoApprovePackageScripts.`,
            isError: true,
            metadata: {
              blockedByPolicy: true,
              script,
              packagePath: request.packagePath,
              autoApproved,
            },
          };
        }

        return {
          content:
            "User denied the validation script. Do not claim that it was executed.",
          isError: true,
          metadata: {
            denied: true,
            script,
            packagePath: request.packagePath,
          },
        };
      }

      const result = await host.runScript(resolvedRequest, context.signal);
      const stdout = truncateOutput(result.stdout);
      const stderr = truncateOutput(result.stderr);
      const content = [
        `Command: ${renderedCommand}`,
        `Script: ${script}`,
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
          script,
          packagePath: request.packagePath,
          exitCode: result.exitCode,
          signal: result.signal,
          timedOut: result.timedOut,
          stdoutTruncated: stdout.length < result.stdout.length,
          stderrTruncated: stderr.length < result.stderr.length,
          autoApproved,
        },
      };
    },
  };
}

function createVsCodeTestsHost(): TestsHost {
  return {
    getScripts: async (packagePath, signal) => {
      throwIfCanceled(signal);
      const uri = resolvePackageJsonUri(packagePath);
      const bytes = await vscode.workspace.fs.readFile(uri);
      throwIfCanceled(signal);
      const parsed = JSON.parse(Buffer.from(bytes).toString("utf8")) as {
        scripts?: unknown;
      };

      if (!parsed.scripts || typeof parsed.scripts !== "object") {
        return {};
      }

      return Object.fromEntries(
        Object.entries(parsed.scripts as Record<string, unknown>)
          .filter((entry): entry is [string, string] => typeof entry[1] === "string"),
      );
    },
    runScript: async (request, signal) => {
      const packageUri = resolvePackageJsonUri(request.packagePath);
      const cwd = path.dirname(packageUri.fsPath);
      const spawnRequest = getNpmScriptSpawnRequest(request.script);

      return new Promise<TestRunResult>((resolve, reject) => {
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        let settled = false;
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

function parseTestRunRequest(input: unknown): TestRunRequest {
  const parsed = getObjectInput(input);
  const script = getOptionalString(parsed, "script") ?? "";
  const packagePath = getOptionalString(parsed, "packagePath");
  const timeoutMs = getBoundedInteger(
    parsed,
    "timeoutMs",
    DEFAULT_TIMEOUT_MS,
    1_000,
    MAX_TIMEOUT_MS,
  );

  if (packagePath) {
    validateWorkspaceRelativePath(packagePath);

    if (!packagePath.replace(/\\/g, "/").endsWith("package.json")) {
      throw new Error("tests.run packagePath must point to package.json.");
    }
  }

  return {
    script,
    packagePath,
    timeoutMs,
  };
}

function resolvePackageJsonUri(packagePath: string | undefined): vscode.Uri {
  const folders = vscode.workspace.workspaceFolders ?? [];

  if (!folders.length) {
    throw new Error("Open a workspace before using test tools.");
  }

  const normalized = packagePath
    ? validateWorkspaceRelativePath(packagePath)
    : "package.json";
  let folder: vscode.WorkspaceFolder | undefined;
  let relativePath = normalized;

  for (const candidate of folders) {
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

  return vscode.Uri.joinPath(folder.uri, ...relativePath.split("/").filter(Boolean));
}

function pickDefaultScript(scripts: Record<string, string>): string | undefined {
  for (const candidate of ["test", "check-types", "lint", "build"]) {
    if (scripts[candidate]) {
      return candidate;
    }
  }

  return undefined;
}

function renderNpmScriptCommand(script: string): string {
  return script === "test" ? "npm test" : `npm run ${script}`;
}

function validateScriptName(script: string): void {
  if (!/^[\w:.-]+$/.test(script)) {
    throw new Error(
      "tests.run script must be a package.json script name containing only letters, numbers, colon, dot, underscore, or hyphen.",
    );
  }
}

function getNpmScriptSpawnRequest(script: string): {
  command: string;
  args: string[];
} {
  const npmArgs = script === "test"
    ? ["test"]
    : ["run", script];

  if (process.platform !== "win32") {
    return {
      command: "npm",
      args: npmArgs,
    };
  }

  return {
    command: process.env.ComSpec || "cmd.exe",
    args: ["/d", "/s", "/c", ["npm", ...npmArgs].join(" ")],
  };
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
  if (input === undefined) {
    return {};
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("tests.run input must be an object.");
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
    throw new Error(`tests.run ${key} must be a string.`);
  }

  return value.trim() || undefined;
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
    throw new Error(`tests.run ${key} must be an integer.`);
  }

  if (value < minimum || value > maximum) {
    throw new Error(`tests.run ${key} must be between ${minimum} and ${maximum}.`);
  }

  return value;
}

function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new Error("Agent run canceled.");
  }
}
