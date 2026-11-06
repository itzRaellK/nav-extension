import * as path from "path";
import * as vscode from "vscode";
import { classifyWorkspaceItem, WorkspaceItemKind } from "../workspaceAttachments";

const EXCLUDE_PATTERN =
  "**/{.git,node_modules,dist,out,build,coverage,.next,.vscode-test,nav.tmp}/**";
const MAX_FILES = 120;
const MAX_PACKAGE_FILES = 8;
const MAX_IMPORT_FILES = 16;
const IMPORTANT_NAMES = new Set([
  "package.json",
  "tsconfig.json",
  "README.md",
  "docs/README.md",
  "src/extension.ts",
]);

export interface RepoMapOptions {
  maxFiles?: number;
}

export async function buildRepoMapContext(
  options: RepoMapOptions = {},
): Promise<string | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];

  if (!folders.length) {
    return undefined;
  }

  const maxFiles = Math.max(20, Math.min(options.maxFiles ?? MAX_FILES, 300));
  const uris = await vscode.workspace.findFiles(
    "**/*",
    EXCLUDE_PATTERN,
    maxFiles * 8,
  );
  const entries = uris
    .map((uri) => {
      const relativePath = getDisplayPath(uri);
      return {
        path: relativePath,
        kind: classifyWorkspaceItem(relativePath, false),
        score: scorePath(relativePath),
      };
    })
    .sort((left, right) =>
      right.score - left.score || left.path.localeCompare(right.path)
    )
    .slice(0, maxFiles);

  const packageSummaries = await getPackageSummaries(
    entries
      .filter((entry) => path.posix.basename(entry.path) === "package.json")
      .map((entry) => entry.path)
      .slice(0, MAX_PACKAGE_FILES),
  );
  const entrypoints = getEntrypoints(entries.map((entry) => entry.path));
  const importSummaries = await getImportSummaries(
    entries
      .filter((entry) => entry.kind === "source" || entry.kind === "test")
      .map((entry) => entry.path)
      .slice(0, MAX_IMPORT_FILES),
  );

  const grouped = groupEntries(entries);
  const sections = [
    `Repository map (${folders.map((folder) => folder.name).join(", ")})`,
    entrypoints.length
      ? `Likely entrypoints:\n${entrypoints.map((item) => `- ${item}`).join("\n")}`
      : undefined,
    packageSummaries.length
      ? `Package scripts:\n${packageSummaries.join("\n")}`
      : undefined,
    importSummaries.length
      ? `Module signals:\n${importSummaries.join("\n")}`
      : undefined,
    ...(["source", "test", "config", "docs"] as WorkspaceItemKind[])
      .flatMap((kind) => {
        const paths = grouped.get(kind) ?? [];
        return paths.length
          ? [`${kind} files:\n${paths.slice(0, 24).map((item) => `- ${item}`).join("\n")}`]
          : [];
      }),
  ];

  return sections.filter((value): value is string => Boolean(value)).join("\n\n");
}

function getEntrypoints(paths: string[]): string[] {
  const entrypointPatterns = [
    /^src\/extension\.ts$/,
    /^src\/main\.[jt]sx?$/,
    /^src\/index\.[jt]sx?$/,
    /^src\/app\.[jt]sx?$/,
    /^src\/server\.[jt]s$/,
    /^package\.json$/,
    /^README\.md$/,
  ];

  return paths
    .filter((item) => entrypointPatterns.some((pattern) => pattern.test(item)))
    .slice(0, 16);
}

async function getImportSummaries(paths: string[]): Promise<string[]> {
  const summaries: string[] = [];

  for (const sourcePath of paths) {
    try {
      const uri = await resolveWorkspaceFile(sourcePath);
      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = Buffer.from(bytes).toString("utf8");
      const signals = extractModuleSignals(text);

      if (signals.length) {
        summaries.push(`- ${sourcePath}: ${signals.join("; ")}`);
      }
    } catch {
      // RepoMap is advisory; unreadable files are simply omitted.
    }
  }

  return summaries.slice(0, MAX_IMPORT_FILES);
}

function extractModuleSignals(text: string): string[] {
  const signals: string[] = [];
  const importMatches = [...text.matchAll(/^\s*import\s+(?:.+?\s+from\s+)?["'](.+?)["']/gm)]
    .map((match) => match[1])
    .filter((value) => value.startsWith(".") || value.startsWith("@/"))
    .slice(0, 5);
  const exportCount = [...text.matchAll(/^\s*export\s+/gm)].length;

  if (importMatches.length) {
    signals.push(`imports ${importMatches.join(", ")}`);
  }

  if (exportCount) {
    signals.push(`${exportCount} export(s)`);
  }

  return signals;
}

function groupEntries(
  entries: Array<{ path: string; kind: WorkspaceItemKind }>,
): Map<WorkspaceItemKind, string[]> {
  const grouped = new Map<WorkspaceItemKind, string[]>();

  for (const entry of entries) {
    const current = grouped.get(entry.kind) ?? [];
    current.push(entry.path);
    grouped.set(entry.kind, current);
  }

  return grouped;
}

async function getPackageSummaries(paths: string[]): Promise<string[]> {
  const summaries: string[] = [];

  for (const packagePath of paths) {
    try {
      const uri = await resolveWorkspaceFile(packagePath);
      const bytes = await vscode.workspace.fs.readFile(uri);
      const parsed = JSON.parse(Buffer.from(bytes).toString("utf8")) as {
        scripts?: unknown;
      };
      const scripts = parsed.scripts && typeof parsed.scripts === "object"
        ? Object.keys(parsed.scripts as Record<string, unknown>).slice(0, 12)
        : [];

      summaries.push(
        scripts.length
          ? `- ${packagePath}: ${scripts.join(", ")}`
          : `- ${packagePath}: no scripts`,
      );
    } catch {
      summaries.push(`- ${packagePath}: unreadable`);
    }
  }

  return summaries;
}

function scorePath(relativePath: string): number {
  const normalized = relativePath.replace(/\\/g, "/");
  const name = path.posix.basename(normalized);
  let score = 0;

  if (IMPORTANT_NAMES.has(normalized) || IMPORTANT_NAMES.has(name)) {
    score += 100;
  }

  if (/^src\//.test(normalized)) {
    score += 40;
  }

  if (/(test|spec)\.[^.]+$/.test(name) || /(^|\/)test(s)?\//.test(normalized)) {
    score += 30;
  }

  if (/^(docs|src\/core|src\/ui)\//.test(normalized)) {
    score += 20;
  }

  if (/^(src\/extension|src\/main|src\/index|src\/app|src\/server)\.[jt]sx?$/.test(normalized)) {
    score += 80;
  }

  return score;
}

function getDisplayPath(uri: vscode.Uri): string {
  const folder = vscode.workspace.getWorkspaceFolder(uri);

  if (!folder) {
    return uri.fsPath.replace(/\\/g, "/");
  }

  const relative = path.relative(folder.uri.fsPath, uri.fsPath).replace(/\\/g, "/");
  return vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 1
    ? `${folder.name}/${relative}`
    : relative;
}

async function resolveWorkspaceFile(relativePath: string): Promise<vscode.Uri> {
  const folders = vscode.workspace.workspaceFolders ?? [];

  for (const folder of folders) {
    const candidate = vscode.Uri.joinPath(folder.uri, ...relativePath.split("/"));

    try {
      const stat = await vscode.workspace.fs.stat(candidate);

      if (stat.type & vscode.FileType.File) {
        return candidate;
      }
    } catch {
      // Try the next workspace folder.
    }
  }

  throw new Error(`Workspace file not found: ${relativePath}`);
}
