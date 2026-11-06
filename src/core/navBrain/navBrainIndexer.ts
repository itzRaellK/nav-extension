import { NAV_PRIVATE_DIRECTORY } from "../workspaceExclusions";
import * as path from "path";
import * as vscode from "vscode";
import { buildTermFrequency } from "./navBrainText";
import { NavBrainChunk, NavBrainIndex } from "./navBrainTypes";

export const NAV_BRAIN_MAX_FILE_BYTES = 256 * 1024;
export const NAV_BRAIN_MAX_FILES = 1200;
const CHUNK_MAX_LINES = 90;
const CHUNK_OVERLAP_LINES = 12;

export const NAV_BRAIN_EXCLUDE_PATTERN =
  `**/{.git,.nav-agent-e2e,.tmp,.vscode,.vscode-test,node_modules,dist,out,build,coverage,.next,${NAV_PRIVATE_DIRECTORY}}/**`;
const EXCLUDED_DIRECTORY_NAMES = new Set([
  ".git",
  ".nav-agent-e2e",
  ".tmp",
  ".vscode",
  "node_modules",
  "dist",
  "out",
  "build",
  "coverage",
  ".next",
  ".vscode-test",
  NAV_PRIVATE_DIRECTORY,
]);

const TEXT_EXTENSIONS = new Set([
  ".c",
  ".cpp",
  ".cs",
  ".css",
  ".go",
  ".h",
  ".html",
  ".java",
  ".js",
  ".jsx",
  ".json",
  ".kt",
  ".md",
  ".mjs",
  ".py",
  ".rs",
  ".scss",
  ".sql",
  ".svelte",
  ".ts",
  ".tsx",
  ".txt",
  ".vue",
  ".xml",
  ".yaml",
  ".yml",
]);

export class NavBrainIndexer {
  async indexWorkspace(
    progress?: vscode.Progress<{ message?: string; increment?: number }>,
  ): Promise<NavBrainIndex> {
    const workspaceFolders = vscode.workspace.workspaceFolders ?? [];

    if (!workspaceFolders.length) {
      throw new Error("NavBrain needs an open workspace to index.");
    }

    const workspaceName = workspaceFolders.map((folder) => folder.name).join(", ");
    const uris = (await vscode.workspace.findFiles(
      "**/*",
      NAV_BRAIN_EXCLUDE_PATTERN,
      NAV_BRAIN_MAX_FILES,
    )).filter((uri) => isNavBrainIndexablePath(uri.fsPath));

    const chunks: NavBrainChunk[] = [];

    for (let index = 0; index < uris.length; index += 1) {
      const uri = uris[index];
      progress?.report({
        message: vscode.workspace.asRelativePath(uri, false),
        increment: 100 / Math.max(uris.length, 1),
      });

      const fileChunks = await this.indexFile(uri);
      chunks.push(...fileChunks);
    }

    return createNavBrainIndex(workspaceName, chunks);
  }

  async indexFile(uri: vscode.Uri): Promise<NavBrainChunk[]> {
    const stat = await vscode.workspace.fs.stat(uri);

    if (stat.size > NAV_BRAIN_MAX_FILE_BYTES) {
      return [];
    }

    const content = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString(
      "utf8",
    );

    if (content.includes("\u0000")) {
      return [];
    }

    const relativePath = vscode.workspace.asRelativePath(uri, false);
    return indexNavBrainContent(uri.toString(), relativePath, content);
  }
}

// Reconciliation hashes and chunks the same read, avoiding a second read race.
export function indexNavBrainContent(
  uri: string,
  relativePath: string,
  content: string,
): NavBrainChunk[] {
    const lines = content.split(/\r?\n/);
    const chunks: NavBrainChunk[] = [];

    for (
      let start = 0;
      start < lines.length;
      start += CHUNK_MAX_LINES - CHUNK_OVERLAP_LINES
    ) {
      const end = Math.min(start + CHUNK_MAX_LINES, lines.length);
      const text = lines.slice(start, end).join("\n").trim();

      if (!text) {
        continue;
      }

      const id = `${relativePath}:${start + 1}-${end}`;
      const searchableText = `${relativePath}\n${text}`;

      chunks.push({
        id,
        uri,
        relativePath,
        startLine: start + 1,
        endLine: end,
        text,
        terms: buildTermFrequency(searchableText),
      });

      if (end === lines.length) {
        break;
      }
    }

    return chunks;
}

export function isNavBrainIndexablePath(candidatePath: string): boolean {
  const normalizedPath = candidatePath.replace(/\\/g, "/");
  const segments = normalizedPath.toLowerCase().split("/");

  return (
    TEXT_EXTENSIONS.has(path.extname(normalizedPath).toLowerCase()) &&
    !segments.some((segment) => EXCLUDED_DIRECTORY_NAMES.has(segment))
  );
}

export function createNavBrainIndex(
  workspaceName: string,
  chunks: NavBrainChunk[],
): NavBrainIndex {
  const uniqueFiles = new Set(chunks.map((chunk) => chunk.uri));

  return {
    schemaVersion: 1,
    workspaceName,
    indexedAt: new Date().toISOString(),
    chunkCount: chunks.length,
    fileCount: uniqueFiles.size,
    sourceChunkCount: chunks.filter((chunk) =>
      isSourcePath(chunk.relativePath),
    ).length,
    docsChunkCount: chunks.filter((chunk) => isDocsPath(chunk.relativePath))
      .length,
    otherChunkCount: chunks.filter(
      (chunk) =>
        !isSourcePath(chunk.relativePath) && !isDocsPath(chunk.relativePath),
    ).length,
    chunks,
  };
}

function isSourcePath(relativePath: string): boolean {
  const normalizedPath = relativePath.replace(/\\/g, "/").toLowerCase();

  return (
    normalizedPath.startsWith("src/") ||
    normalizedPath.startsWith("lib/") ||
    normalizedPath.startsWith("app/") ||
    normalizedPath.startsWith("packages/")
  );
}

function isDocsPath(relativePath: string): boolean {
  const normalizedPath = relativePath.replace(/\\/g, "/").toLowerCase();

  return normalizedPath.startsWith("docs/") || normalizedPath.endsWith(".md");
}
