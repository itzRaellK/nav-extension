import * as path from "path";
import { createHash } from "crypto";
import * as vscode from "vscode";
import { AgentTool, AgentToolResult } from "../agentTypes";
import { isNavBrainIndexablePath } from "../../navBrain/navBrainIndexer";
import {
  isNavPrivatePath,
  WORKSPACE_EXCLUDE_PATTERN,
} from "../../workspaceExclusions";

const DEFAULT_MAX_READ_CHARS = 12_000;
const MAX_LIST_RESULTS = 200;
const MAX_SEARCH_RESULTS = 100;
const MAX_SEARCH_FILES = 1_200;
const MAX_SEARCH_FILE_BYTES = 256 * 1024;

export function createWorkspaceReadTools(): AgentTool[] {
  return [
    createListFilesTool(),
    createSearchTextTool(),
    createReadFileTool(),
    createReadRangeTool(),
  ];
}

function createListFilesTool(): AgentTool {
  return {
    name: "workspace.listFiles",
    description:
      "List files in the open workspace. Use query to narrow results by a path fragment.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "file-list",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Optional case-insensitive path fragment.",
        },
        limit: {
          type: "number",
          minimum: 1,
          maximum: MAX_LIST_RESULTS,
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const parsed = getObjectInput(input);
      const query = getOptionalString(parsed, "query");
      return {
        kind: "retrieval",
        label: query
          ? `Listando arquivos relacionados a ${query}…`
          : "Listando arquivos do workspace…",
      };
    },
    execute: async (input, context) => {
      const parsed = getObjectInput(input);
      const query = getOptionalString(parsed, "query")?.toLowerCase();
      const limit = getBoundedInteger(
        parsed,
        "limit",
        100,
        1,
        MAX_LIST_RESULTS,
      );
      const uris = await vscode.workspace.findFiles(
        "**/*",
        WORKSPACE_EXCLUDE_PATTERN,
        MAX_LIST_RESULTS * 5,
      );
      const paths: string[] = [];

      for (const uri of uris) {
        throwIfCanceled(context.signal);
        const relativePath = getDisplayPath(uri);

        if (!query || relativePath.toLowerCase().includes(query)) {
          paths.push(relativePath);
        }
      }

      const selected = paths.sort().slice(0, limit);
      return {
        content: selected.length
          ? `Found ${selected.length} file(s):\n${selected.join("\n")}`
          : "No workspace files matched.",
        metadata: {
          count: selected.length,
          truncated: paths.length > selected.length,
        },
      };
    },
  };
}

function createSearchTextTool(): AgentTool {
  return {
    name: "workspace.searchText",
    description:
      "Search literal text in supported source, documentation and configuration files in the workspace.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "file-list",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          minLength: 1,
        },
        path: {
          type: "string",
          description: "Optional workspace-relative path fragment.",
        },
        caseSensitive: {
          type: "boolean",
          default: false,
        },
        limit: {
          type: "number",
          minimum: 1,
          maximum: MAX_SEARCH_RESULTS,
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const query = getOptionalString(getObjectInput(input), "query");
      return {
        kind: "retrieval",
        label: query
          ? `Buscando "${query}" no workspace…`
          : "Buscando texto no workspace…",
      };
    },
    execute: async (input, context) => {
      const parsed = getObjectInput(input);
      const query = getRequiredString(parsed, "query");
      const pathFilter = getOptionalString(parsed, "path")?.toLowerCase();
      const caseSensitive = getOptionalBoolean(parsed, "caseSensitive", false);
      const limit = getBoundedInteger(
        parsed,
        "limit",
        50,
        1,
        MAX_SEARCH_RESULTS,
      );
      const needle = caseSensitive ? query : query.toLowerCase();
      const uris = await vscode.workspace.findFiles(
        "**/*",
        WORKSPACE_EXCLUDE_PATTERN,
        MAX_SEARCH_FILES,
      );
      const matches: string[] = [];

      for (const uri of uris) {
        throwIfCanceled(context.signal);

        if (!isNavBrainIndexablePath(uri.path)) {
          continue;
        }

        const relativePath = getDisplayPath(uri);

        if (pathFilter && !relativePath.toLowerCase().includes(pathFilter)) {
          continue;
        }

        const stat = await vscode.workspace.fs.stat(uri);

        if (stat.size > MAX_SEARCH_FILE_BYTES) {
          continue;
        }

        const text = decodeText(await vscode.workspace.fs.readFile(uri));

        if (text === undefined) {
          continue;
        }

        const lines = text.split(/\r?\n/);

        for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
          const line = lines[lineIndex];
          const haystack = caseSensitive ? line : line.toLowerCase();

          if (haystack.includes(needle)) {
            matches.push(
              `${relativePath}:${lineIndex + 1}: ${truncateLine(line)}`,
            );
          }

          if (matches.length >= limit) {
            break;
          }
        }

        if (matches.length >= limit) {
          break;
        }
      }

      return {
        content: matches.length
          ? `Found ${matches.length} match(es):\n${matches.join("\n")}`
          : `No matches found for: ${query}`,
        metadata: {
          count: matches.length,
          truncated: matches.length >= limit,
        },
      };
    },
  };
}

function createReadFileTool(): AgentTool {
  return {
    name: "workspace.readFile",
    description:
      "Read a UTF-8 text file inside the workspace. Returns numbered lines and truncates large observations.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "file-snapshot",
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: {
        path: {
          type: "string",
          description: "Workspace-relative file path.",
        },
        maxChars: {
          type: "number",
          minimum: 1_000,
          maximum: DEFAULT_MAX_READ_CHARS,
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const filePath = getOptionalString(getObjectInput(input), "path");
      return {
        kind: "tool",
        label: filePath ? `Lendo ${filePath}…` : "Lendo arquivo…",
      };
    },
    execute: async (input, context) => {
      const parsed = getObjectInput(input);
      const filePath = getRequiredString(parsed, "path");
      const maxChars = getBoundedInteger(
        parsed,
        "maxChars",
        DEFAULT_MAX_READ_CHARS,
        1_000,
        DEFAULT_MAX_READ_CHARS,
      );
      let uri: vscode.Uri;

      try {
        uri = await resolveWorkspaceFile(filePath);
      } catch (error) {
        if (isFileNotFoundError(error)) {
          return createFileNotFoundObservation(filePath, context.signal);
        }

        throw error;
      }

      throwIfCanceled(context.signal);
      const document = await vscode.workspace.openTextDocument(uri);
      const text = document.getText();

      if (text.includes("\u0000")) {
        throw new Error(`Cannot read binary file as text: ${filePath}.`);
      }

      const numbered = numberLines(text);
      const truncated = numbered.length > maxChars;
      return {
        content: `${getDisplayPath(uri)}\n${numbered.slice(0, maxChars)}${
          truncated ? "\n[Content truncated.]" : ""
        }`,
        metadata: {
          path: getDisplayPath(uri),
          sha256: hashText(text),
          truncated,
        },
      };
    },
  };
}

function createReadRangeTool(): AgentTool {
  return {
    name: "workspace.readRange",
    description:
      "Read an inclusive line range from a UTF-8 text file inside the workspace.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "file-snapshot",
    inputSchema: {
      type: "object",
      required: ["path", "startLine", "endLine"],
      properties: {
        path: { type: "string" },
        startLine: { type: "number", minimum: 1 },
        endLine: { type: "number", minimum: 1 },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const parsed = getObjectInput(input);
      const filePath = getOptionalString(parsed, "path");
      const startLine = parsed.startLine;
      const endLine = parsed.endLine;
      return {
        kind: "tool",
        label: filePath
          ? `Lendo ${filePath}:${String(startLine ?? "?")}-${String(endLine ?? "?")}…`
          : "Lendo trecho do arquivo…",
      };
    },
    execute: async (input, context) => {
      const parsed = getObjectInput(input);
      const filePath = getRequiredString(parsed, "path");
      const startLine = getBoundedInteger(
        parsed,
        "startLine",
        1,
        1,
        Number.MAX_SAFE_INTEGER,
      );
      const requestedEndLine = getBoundedInteger(
        parsed,
        "endLine",
        startLine,
        startLine,
        Number.MAX_SAFE_INTEGER,
      );
      const endLine = Math.min(requestedEndLine, startLine + 399);
      let uri: vscode.Uri;

      try {
        uri = await resolveWorkspaceFile(filePath);
      } catch (error) {
        if (isFileNotFoundError(error)) {
          return createFileNotFoundObservation(filePath, context.signal);
        }

        throw error;
      }

      throwIfCanceled(context.signal);
      const document = await vscode.workspace.openTextDocument(uri);
      const text = document.getText();

      if (text.includes("\u0000")) {
        throw new Error(`Cannot read binary file as text: ${filePath}.`);
      }

      const lines = text.split(/\r?\n/);
      const selected = lines.slice(startLine - 1, endLine);

      if (!selected.length) {
        throw new Error(
          `Line ${startLine} is outside ${filePath} (${lines.length} line(s)).`,
        );
      }

      return {
        content: `${getDisplayPath(uri)}:${startLine}-${
          startLine + selected.length - 1
        }\n${selected
          .map((line, index) => `${startLine + index}: ${line}`)
          .join("\n")}${
          requestedEndLine > endLine ? "\n[Range truncated to 400 lines.]" : ""
        }`,
        metadata: {
          path: getDisplayPath(uri),
          sha256: hashText(text),
          startLine,
          endLine: startLine + selected.length - 1,
          truncated: requestedEndLine > endLine,
        },
      };
    },
  };
}

export async function resolveWorkspaceFile(candidatePath: string): Promise<vscode.Uri> {
  const normalized = validateWorkspaceRelativePath(candidatePath);

  const folders = vscode.workspace.workspaceFolders ?? [];

  if (!folders.length) {
    throw new Error("Open a workspace before using repository tools.");
  }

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

  const uri = vscode.Uri.joinPath(folder.uri, ...relativePath.split("/").filter(Boolean));
  const stat = await vscode.workspace.fs.stat(uri);

  if (stat.type & vscode.FileType.Directory) {
    throw new Error(`Expected a file but received a folder: ${candidatePath}.`);
  }

  return uri;
}

export function validateWorkspaceRelativePath(candidatePath: string): string {
  const normalized = candidatePath.trim().replace(/\\/g, "/");

  if (
    !normalized ||
    path.posix.isAbsolute(normalized) ||
    /^[a-zA-Z]:\//.test(normalized) ||
    normalized.split("/").includes("..") ||
    normalized.split("/").includes(".")
  ) {
    throw new Error("Agent tools require a safe workspace-relative path.");
  }

  if (isNavPrivatePath(normalized)) {
    throw new Error("This folder is private to Nav and off limits to tools.");
  }

  return normalized;
}

export function getDisplayPath(uri: vscode.Uri): string {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  const relativePath = vscode.workspace.asRelativePath(uri, false);

  if (!folder || (vscode.workspace.workspaceFolders?.length ?? 0) <= 1) {
    return relativePath.replace(/\\/g, "/");
  }

  return `${folder.name}/${relativePath.replace(/\\/g, "/")}`;
}

export function decodeText(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) {
    return undefined;
  }

  return Buffer.from(bytes).toString("utf8");
}

export function hashText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function numberLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line, index) => `${index + 1}: ${line}`)
    .join("\n");
}

function truncateLine(line: string): string {
  const trimmed = line.trim();
  return trimmed.length > 240 ? `${trimmed.slice(0, 237)}...` : trimmed;
}

async function createFileNotFoundObservation(
  filePath: string,
  signal: AbortSignal | undefined,
): Promise<AgentToolResult> {
  const normalized = validateWorkspaceRelativePath(filePath);
  const candidates = await findFilePathCandidates(normalized, signal);
  const candidateText = candidates.length
    ? ` Candidate path(s) with the same filename: ${candidates.join(", ")}.`
    : " No same-filename candidates were found in the workspace.";

  return {
    content:
      `ERR_FILE_NOT_FOUND: ${normalized} does not exist in the current workspace.${candidateText} Do not retry this exact path. Use one of the listed paths exactly, inspect the file list/search results, or plan a create/rename operation if the file is required but absent.`,
    isError: true,
    metadata: {
      code: "ERR_FILE_NOT_FOUND",
      path: normalized,
      candidatePaths: candidates,
    },
  };
}

async function findFilePathCandidates(
  normalizedPath: string,
  signal: AbortSignal | undefined,
): Promise<string[]> {
  const requestedBaseName = path.posix.basename(normalizedPath).toLowerCase();

  if (!requestedBaseName) {
    return [];
  }

  const uris = await vscode.workspace.findFiles(
    "**/*",
    WORKSPACE_EXCLUDE_PATTERN,
    MAX_LIST_RESULTS * 5,
  );
  const matches: string[] = [];

  for (const uri of uris) {
    throwIfCanceled(signal);
    const displayPath = getDisplayPath(uri);

    if (path.posix.basename(displayPath).toLowerCase() === requestedBaseName) {
      matches.push(displayPath);
    }
  }

  return matches.sort().slice(0, 8);
}

function isFileNotFoundError(error: unknown): boolean {
  if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error);
  return /ENOENT|no such file|file not found|FileNotFound/i.test(message);
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Agent tool input must be an object.");
  }

  return input as Record<string, unknown>;
}

function getRequiredString(
  input: Record<string, unknown>,
  key: string,
): string {
  const value = input[key];

  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Agent tool input requires a non-empty ${key}.`);
  }

  return value.trim();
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
    throw new Error(`Agent tool input ${key} must be a string.`);
  }

  return value.trim() || undefined;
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
    throw new Error(`Agent tool input ${key} must be a boolean.`);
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
    throw new Error(`Agent tool input ${key} must be an integer.`);
  }

  if (value < minimum || value > maximum) {
    throw new Error(
      `Agent tool input ${key} must be between ${minimum} and ${maximum}.`,
    );
  }

  return value;
}

function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new Error("Agent run canceled.");
  }
}
