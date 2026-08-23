import * as crypto from "crypto";
import * as vscode from "vscode";

export interface ProjectMemoryWorkspaceStorage {
  label: string;
  storageUri: vscode.Uri;
}

export function getProjectMemoryWorkspaceStorage(
  globalStorageUri: vscode.Uri,
): ProjectMemoryWorkspaceStorage {
  const workspaceFolders = vscode.workspace.workspaceFolders ?? [];
  const workspaceFile = vscode.workspace.workspaceFile?.toString();
  const workspaceName =
    vscode.workspace.name ||
    workspaceFolders.map((folder) => folder.name).join(", ") ||
    "no-workspace";
  const source = workspaceFile
    ? `workspace:${workspaceFile}`
    : `folders:${workspaceFolders
        .map((folder) => folder.uri.toString())
        .sort()
        .join("\n")}`;
  const hash = crypto.createHash("sha256").update(source).digest("hex").slice(0, 16);
  const slug = workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  const directoryName = `${slug || "workspace"}-${hash}`;

  return {
    label: workspaceName,
    storageUri: vscode.Uri.joinPath(
      globalStorageUri,
      "project-memory",
      "workspaces",
      directoryName,
    ),
  };
}
