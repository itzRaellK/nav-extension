import { isNavPrivatePath } from "../../workspaceExclusions";
import { spawn } from "child_process";
import * as vscode from "vscode";
import { AgentTool } from "../agentTypes";
import {
  validateWorkspaceRelativePath,
  resolveWorkspaceFile,
} from "./workspaceReadTools";

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 30_000;
const MAX_DIFF_CHARS = 30_000;
const MAX_PATHS = 20;
const MAX_UNTRACKED_FILE_CHARS = 20_000;

export interface GitRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface GitHost {
  isRepository?(signal?: AbortSignal): Promise<boolean>;
  run(args: string[], signal?: AbortSignal): Promise<GitRunResult>;
  readWorkspaceFile?(path: string, signal?: AbortSignal): Promise<string>;
}

export function createGitTools(
  host: GitHost = createVsCodeGitHost(),
): AgentTool[] {
  return [createGitStatusTool(host), createGitDiffTool(host)];
}

function createGitStatusTool(host: GitHost): AgentTool {
  return {
    name: "git.status",
    description:
      "Read the current Git working tree status. Use this after edits to see changed, staged, deleted, renamed, and untracked files.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    concurrency: "parallel",
    observationKind: "metadata",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    getActivity: () => ({
      kind: "retrieval",
      label: "Lendo status do Git...",
    }),
    execute: async (_input, context) => {
      if (host.isRepository && !(await host.isRepository(context.signal))) {
        return createGitRepositoryMissingObservation("git status --short --branch");
      }

      const result = await host.run(
        ["status", "--short", "--branch"],
        context.signal,
      );

      return {
        content: formatGitCommandResult("git status --short --branch", result),
        isError: result.exitCode !== 0,
        metadata: {
          exitCode: result.exitCode,
        },
      };
    },
  };
}

function createGitDiffTool(host: GitHost): AgentTool {
  return {
    name: "git.diff",
    description:
      "Read Git diff for changed files. For newly created untracked files, set includeUntracked to true so their content is included as a synthetic diff.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    concurrency: "parallel",
    observationKind: "diff",
    inputSchema: {
      type: "object",
      properties: {
        staged: {
          type: "boolean",
          default: false,
          description: "Read staged diff with git diff --cached.",
        },
        paths: {
          type: "array",
          maxItems: MAX_PATHS,
          items: { type: "string", minLength: 1 },
          description: "Optional workspace-relative paths to limit the diff.",
        },
        includeUntracked: {
          type: "boolean",
          default: true,
          description:
            "Include content for untracked files as synthetic new-file diffs.",
        },
      },
      additionalProperties: false,
    },
    getActivity: () => ({
      kind: "retrieval",
      label: "Lendo diff do Git...",
    }),
    execute: async (input, context) => {
      const options = parseGitDiffInput(input);
      const args = [
        "diff",
        "--no-ext-diff",
        "--",
        ...options.paths,
      ];

      if (options.staged) {
        args.splice(1, 0, "--cached");
      }

      const command = `git ${args.join(" ")}`;

      if (host.isRepository && !(await host.isRepository(context.signal))) {
        return createGitRepositoryMissingObservation(command, {
          staged: options.staged,
          paths: options.paths,
          includeUntracked: options.includeUntracked,
        });
      }

      const result = await host.run(args, context.signal);
      const untrackedDiff = options.includeUntracked && !options.staged
        ? await getUntrackedDiff(host, options.paths, context.signal)
        : "";
      const fallbackDiff = !result.stdout && result.exitCode !== 0
        ? await getWorkspaceSnapshotDiff(host, options.paths, context.signal)
        : "";
      const diff = [result.stdout, untrackedDiff, fallbackDiff]
        .filter(Boolean)
        .join("\n");
      const limitedDiff = truncate(diff, MAX_DIFF_CHARS);
      const usedWorkspaceSnapshot = Boolean(fallbackDiff);
      const content = [
        `Command: ${command}`,
        `Exit code: ${result.exitCode ?? "null"}`,
        usedWorkspaceSnapshot
          ? "Git diff was unavailable; showing a workspace file snapshot instead."
          : undefined,
        limitedDiff ? `DIFF:\n${limitedDiff}` : "No diff output.",
        result.stderr ? `STDERR:\n${truncate(result.stderr, MAX_OUTPUT_CHARS)}` : undefined,
      ]
        .filter((value): value is string => Boolean(value))
        .join("\n\n");

      return {
        content,
        isError: result.exitCode !== 0 && !usedWorkspaceSnapshot,
        metadata: {
          exitCode: result.exitCode,
          staged: options.staged,
          paths: options.paths,
          includeUntracked: options.includeUntracked,
          diffTruncated: limitedDiff.length < diff.length,
          workspaceSnapshotFallback: usedWorkspaceSnapshot,
        },
      };
    },
  };
}

function createVsCodeGitHost(): GitHost {
  return {
    isRepository: async (signal) => {
      throwIfCanceled(signal);
      const gitUri = vscode.Uri.joinPath(vscode.Uri.file(getWorkspaceRootPath()), ".git");

      try {
        await vscode.workspace.fs.stat(gitUri);
        return true;
      } catch {
        return false;
      }
    },
    run: async (args, signal) => {
      const cwd = getWorkspaceRootPath();

      return new Promise<GitRunResult>((resolve, reject) => {
        let stdout = "";
        let stderr = "";
        let settled = false;
        const child = spawn("git", args, {
          cwd,
          shell: false,
          windowsHide: true,
        });
        const timeout = setTimeout(() => {
          child.kill();
        }, DEFAULT_TIMEOUT_MS);
        const abort = () => {
          child.kill();
        };

        signal?.addEventListener("abort", abort, { once: true });

        child.stdout?.on("data", (chunk) => {
          stdout = appendLimited(stdout, String(chunk), MAX_OUTPUT_CHARS);
        });
        child.stderr?.on("data", (chunk) => {
          stderr = appendLimited(stderr, String(chunk), MAX_OUTPUT_CHARS);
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
        child.on("close", (exitCode) => {
          if (settled) {
            return;
          }

          settled = true;
          clearTimeout(timeout);
          signal?.removeEventListener("abort", abort);
          resolve({
            exitCode,
            stdout,
            stderr,
          });
        });
      });
    },
    readWorkspaceFile: async (path, signal) => {
      throwIfCanceled(signal);
      const uri = await resolveWorkspaceFile(path);
      throwIfCanceled(signal);
      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = Buffer.from(bytes).toString("utf8");

      if (text.includes("\u0000")) {
        throw new Error(`Cannot read binary file as text: ${path}.`);
      }

      return text;
    },
  };
}

function createGitRepositoryMissingObservation(
  command: string,
  metadata: Record<string, unknown> = {},
) {
  return {
    content:
      `Git repository not initialized for this workspace; skipped ${command}. Do not run git init automatically. Use workspace snapshots, diagnostics, browser preview, or tests for verification instead.`,
    isError: false,
    metadata: {
      ...metadata,
      code: "ERR_GIT_REPOSITORY_MISSING",
      skipped: true,
      gitRepositoryMissing: true,
      exitCode: undefined,
    },
  };
}

function parseGitDiffInput(input: unknown): {
  staged: boolean;
  paths: string[];
  includeUntracked: boolean;
} {
  const parsed = getObjectInput(input);
  const staged = getOptionalBoolean(parsed, "staged", false);
  const includeUntracked = getOptionalBoolean(parsed, "includeUntracked", true);
  const paths = getOptionalPathArray(parsed, "paths");

  return {
    staged,
    paths,
    includeUntracked,
  };
}

async function getUntrackedDiff(
  host: GitHost,
  pathFilter: string[],
  signal?: AbortSignal,
): Promise<string> {
  if (!host.readWorkspaceFile) {
    return "";
  }

  const status = await host.run(["status", "--porcelain"], signal);

  if (status.exitCode !== 0) {
    return "";
  }

  const untrackedPaths = status.stdout
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.startsWith("?? "))
    .map((line) => line.slice(3).trim())
    .filter((path) => !isNavPrivatePath(path))
    .map(validateWorkspaceRelativePath)
    .filter((path) => !pathFilter.length || pathFilter.includes(path))
    .slice(0, MAX_PATHS);
  const chunks: string[] = [];

  for (const path of untrackedPaths) {
    throwIfCanceled(signal);
    const text = await host.readWorkspaceFile(path, signal);
    const limitedText = truncate(text, MAX_UNTRACKED_FILE_CHARS);
    chunks.push(formatNewFileDiff(path, limitedText));
  }

  return chunks.join("\n");
}

async function getWorkspaceSnapshotDiff(
  host: GitHost,
  paths: string[],
  signal?: AbortSignal,
): Promise<string> {
  if (!host.readWorkspaceFile || !paths.length) {
    return "";
  }

  const chunks: string[] = [];

  for (const path of paths.slice(0, MAX_PATHS)) {
    throwIfCanceled(signal);

    try {
      const text = await host.readWorkspaceFile(path, signal);
      const limitedText = truncate(text, MAX_UNTRACKED_FILE_CHARS);
      chunks.push(formatNewFileDiff(path, limitedText));
    } catch {
      // A missing path should not hide diffs for the other changed files.
    }
  }

  return chunks.join("\n");
}

function formatNewFileDiff(path: string, text: string): string {
  const lines = text.split(/\r?\n/);

  return [
    `diff --git a/${path} b/${path}`,
    "new file mode 100644",
    "index 0000000..0000000",
    "--- /dev/null",
    `+++ b/${path}`,
    ...lines.map((line) => `+${line}`),
  ].join("\n");
}

function formatGitCommandResult(command: string, result: GitRunResult): string {
  return [
    `Command: ${command}`,
    `Exit code: ${result.exitCode ?? "null"}`,
    result.stdout ? `STDOUT:\n${truncate(result.stdout, MAX_OUTPUT_CHARS)}` : undefined,
    result.stderr ? `STDERR:\n${truncate(result.stderr, MAX_OUTPUT_CHARS)}` : undefined,
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n");
}

function getWorkspaceRootPath(): string {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];

  if (!workspaceFolder) {
    throw new Error("Open a workspace before using Git tools.");
  }

  return workspaceFolder.uri.fsPath;
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (input === undefined) {
    return {};
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Git tool input must be an object.");
  }

  return input as Record<string, unknown>;
}

function getOptionalBoolean(
  input: Record<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  const value = input[key];

  if (value === undefined) {
    return fallback;
  }

  if (typeof value !== "boolean") {
    throw new Error(`Git tool input ${key} must be a boolean.`);
  }

  return value;
}

function getOptionalPathArray(
  input: Record<string, unknown>,
  key: string,
): string[] {
  const value = input[key];

  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(`Git tool input ${key} must be an array.`);
  }

  if (value.length > MAX_PATHS) {
    throw new Error(`Git tool input ${key} can contain at most ${MAX_PATHS} paths.`);
  }

  return value.map((item) => {
    if (typeof item !== "string") {
      throw new Error(`Git tool input ${key} items must be strings.`);
    }

    return validateWorkspaceRelativePath(item);
  });
}

function appendLimited(current: string, chunk: string, maxChars: number): string {
  return truncate(current + chunk, maxChars);
}

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars)}\n[Output truncated.]`;
}

function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new Error("Agent run canceled.");
  }
}
