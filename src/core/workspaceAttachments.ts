import { NAV_PRIVATE_DIRECTORY } from "./workspaceExclusions";
import * as path from "path";
import * as vscode from "vscode";

export type WorkspaceItemKind =
  | "source"
  | "test"
  | "docs"
  | "config"
  | "folder"
  | "other";

export interface WorkspaceAttachment {
  uri: string;
  relativePath: string;
  name: string;
  kind: WorkspaceItemKind;
}

const SOURCE_EXTENSIONS = new Set([
  ".c",
  ".cc",
  ".cpp",
  ".cs",
  ".css",
  ".go",
  ".html",
  ".java",
  ".js",
  ".jsx",
  ".kt",
  ".php",
  ".py",
  ".rb",
  ".rs",
  ".scss",
  ".swift",
  ".ts",
  ".tsx",
  ".vue",
]);

const CONFIG_EXTENSIONS = new Set([
  ".env",
  ".ini",
  ".json",
  ".properties",
  ".toml",
  ".xml",
  ".yaml",
  ".yml",
]);

const CONFIG_NAMES = new Set([
  "dockerfile",
  "makefile",
  "package-lock.json",
  "package.json",
  "tsconfig.json",
]);

export function classifyWorkspaceItem(
  relativePath: string,
  isDirectory: boolean,
): WorkspaceItemKind {
  if (isDirectory) {
    return "folder";
  }

  const normalized = relativePath.replace(/\\/g, "/").toLowerCase();
  const name = path.posix.basename(normalized);
  const extension = path.posix.extname(name);

  if (
    /(^|\/)(__tests__|tests?|specs?)(\/|$)/.test(normalized) ||
    /\.(spec|test)\.[^.]+$/.test(name)
  ) {
    return "test";
  }

  if (
    /(^|\/)(docs?|documentation)(\/|$)/.test(normalized) ||
    [".md", ".mdx", ".rst", ".txt"].includes(extension)
  ) {
    return "docs";
  }

  if (
    CONFIG_NAMES.has(name) ||
    CONFIG_EXTENSIONS.has(extension) ||
    name.startsWith(".")
  ) {
    return "config";
  }

  if (SOURCE_EXTENSIONS.has(extension)) {
    return "source";
  }

  return "other";
}

export async function resolveWorkspaceAttachments(
  values: string[],
  limit = 12,
): Promise<WorkspaceAttachment[]> {
  const attachments: WorkspaceAttachment[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    if (attachments.length >= limit) {
      break;
    }

    const uri = parseWorkspaceItemUri(value);
    const relativePath = uri ? getWorkspaceRelativePath(uri) : undefined;

    if (!uri || !relativePath || seen.has(uri.toString())) {
      continue;
    }

    try {
      const stat = await vscode.workspace.fs.stat(uri);
      const isDirectory = Boolean(stat.type & vscode.FileType.Directory);
      seen.add(uri.toString());
      attachments.push({
        uri: uri.toString(),
        relativePath,
        name: path.posix.basename(uri.path) || relativePath,
        kind: classifyWorkspaceItem(relativePath, isDirectory),
      });
    } catch {
      // Drag payloads can contain editor metadata in addition to resource URIs.
    }
  }

  return attachments;
}

export async function buildWorkspaceAttachmentContext(
  attachments: WorkspaceAttachment[],
  maxChars = 40_000,
): Promise<string | undefined> {
  const sections: string[] = [];
  let remaining = maxChars;

  for (const attachment of attachments.slice(0, 12)) {
    if (remaining <= 0) {
      break;
    }

    const [resolved] = await resolveWorkspaceAttachments([attachment.uri], 1);

    if (!resolved) {
      continue;
    }

    const uri = vscode.Uri.parse(resolved.uri);
    let body: string | undefined;

    try {
      body = resolved.kind === "folder"
        ? await listFolder(uri, 100)
        : await readTextFile(uri, Math.min(20_000, remaining));
    } catch {
      body = "[Item changed or became unreadable before the message was sent.]";
    }

    if (!body) {
      continue;
    }

    const header = `Explicit repository attachment: ${resolved.relativePath}`;
    const section = `${header}\n${body}`.slice(0, remaining);
    sections.push(section);
    remaining -= section.length;
  }

  return sections.length ? sections.join("\n\n") : undefined;
}

function parseWorkspaceItemUri(value: string): vscode.Uri | undefined {
  const trimmed = value.trim();

  if (!trimmed || trimmed.startsWith("#")) {
    return undefined;
  }

  try {
    return path.isAbsolute(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed)
      ? vscode.Uri.file(trimmed)
      : vscode.Uri.parse(trimmed, true);
  } catch {
    return undefined;
  }
}

function getWorkspaceRelativePath(uri: vscode.Uri): string | undefined {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    if (folder.uri.scheme !== uri.scheme || folder.uri.authority !== uri.authority) {
      continue;
    }

    const root = folder.uri.path.replace(/\/$/, "");
    const candidate = uri.path;
    const caseInsensitive = uri.scheme === "file" && process.platform === "win32";
    const comparableRoot = caseInsensitive ? root.toLowerCase() : root;
    const comparableCandidate = caseInsensitive
      ? candidate.toLowerCase()
      : candidate;

    if (
      comparableCandidate !== comparableRoot &&
      !comparableCandidate.startsWith(`${comparableRoot}/`)
    ) {
      continue;
    }

    const itemPath = candidate.slice(root.length).replace(/^\//, "");
    return folder.name + (itemPath ? `/${itemPath}` : "");
  }

  return undefined;
}

async function readTextFile(uri: vscode.Uri, maxChars: number): Promise<string | undefined> {
  const bytes = await vscode.workspace.fs.readFile(uri);
  const sample = bytes.slice(0, Math.min(bytes.length, maxChars * 4));

  if (sample.includes(0)) {
    return "[Binary file; content omitted.]";
  }

  const text = new TextDecoder("utf-8").decode(sample);
  return text.length > maxChars
    ? `${text.slice(0, maxChars)}\n[Content truncated.]`
    : text;
}

async function listFolder(uri: vscode.Uri, limit: number): Promise<string> {
  const queue = [uri];
  const lines: string[] = [];

  while (queue.length && lines.length < limit) {
    const current = queue.shift()!;
    let entries: [string, vscode.FileType][];

    try {
      entries = await vscode.workspace.fs.readDirectory(current);
    } catch {
      continue;
    }

    for (const [name, type] of entries) {
      if (lines.length >= limit) {
        break;
      }

      const child = vscode.Uri.joinPath(current, name);
      const relative = getWorkspaceRelativePath(child);

      if (!relative) {
        continue;
      }

      const isDirectory = Boolean(type & vscode.FileType.Directory);
      lines.push(`${isDirectory ? "folder" : "file"}: ${relative}`);

      if (
        isDirectory && !name.startsWith(".") &&
        name !== "node_modules" && name !== NAV_PRIVATE_DIRECTORY
      ) {
        queue.push(child);
      }
    }
  }

  if (queue.length || lines.length === limit) {
    lines.push("[Folder listing truncated.]");
  }

  return lines.join("\n");
}
