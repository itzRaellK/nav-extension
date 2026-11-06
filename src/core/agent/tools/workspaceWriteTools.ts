import * as vscode from "vscode";
import { createTwoFilesPatch, diffLines } from "diff";
import {
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentChangeSetOperationKind,
  AgentTool,
} from "../agentTypes";
import {
  getDisplayPath,
  hashText,
  validateWorkspaceRelativePath,
  resolveWorkspaceFile,
} from "./workspaceReadTools";

const MAX_CHANGED_FILES = 10;
const MAX_CREATED_FILES = 10;
const MAX_RENAMED_FILES = 10;
const MAX_DELETED_FILES = 10;
const MAX_EDITS = 40;
const MAX_CHANGE_SET_OPERATIONS = 20;
const MAX_CHANGE_SET_VERIFICATION = 8;
const MAX_FILE_CHARS = 1_000_000;
const MAX_DIFF_CHARS = 30_000;

export interface ExactEdit {
  oldText: string;
  newText: string;
  replaceAll: boolean;
}

interface FileChange {
  path: string;
  expectedSha256: string;
  edits: ExactEdit[];
}

interface PreparedFileChange {
  resource: string;
  path: string;
  expectedSha256: string;
  before: string;
  after: string;
  diff: string;
}

interface NewFile {
  path: string;
  content: string;
  overwrite: boolean;
}

interface DeleteFile {
  path: string;
  expectedSha256?: string;
}

interface RenameFile {
  from: string;
  to: string;
  expectedSha256?: string;
}

export interface WorkspacePatchHost {
  readFile(filePath: string): Promise<{
    resource: string;
    displayPath: string;
    text: string;
  }>;
  applyFiles(
    changes: Array<{
      resource: string;
      displayPath: string;
      expectedSha256: string;
      text: string;
    }>,
    signal?: AbortSignal,
  ): Promise<void>;
  createFiles?(
    files: Array<{
      displayPath: string;
      text: string;
      overwrite: boolean;
    }>,
    signal?: AbortSignal,
  ): Promise<void>;
  deleteFiles?(
    files: Array<{
      displayPath: string;
      expectedSha256?: string;
    }>,
    signal?: AbortSignal,
  ): Promise<void>;
  renameFiles?(
    files: Array<{
      from: string;
      to: string;
      expectedSha256?: string;
    }>,
    signal?: AbortSignal,
  ): Promise<void>;
}

export function createWorkspaceWriteTools(
  host: WorkspacePatchHost = createVsCodeWorkspacePatchHost(),
): AgentTool[] {
  return [
    createPlanChangesTool(),
    createApplyPatchTool(host),
    createCreateFileTool(host),
    createRenameFileTool(host),
    createDeleteFileTool(host),
  ];
}

function createPlanChangesTool(): AgentTool {
  return {
    name: "workspace.planChanges",
    description:
      "Declare the intended repository change set before using write or destructive tools. Use this for any project type. Group operations by intent: create, edit, rename, delete, command, verify. For file operations, optionally include artifact.kind and artifact.role as open semantic labels such as react-component, database-migration, landing-page-ui, or build-config; do not force labels into a fixed language enum. After planning, execute only changes that match this declared change set unless new observations require a revised workspace.planChanges call.",
    risk: "read",
    effects: {
      files: "none",
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "plan",
    inputSchema: {
      type: "object",
      required: ["summary", "operations"],
      properties: {
        id: { type: "string", minLength: 1 },
        summary: { type: "string", minLength: 1 },
        risk: {
          type: "string",
          enum: ["low", "medium", "high"],
        },
        operations: {
          type: "array",
          minItems: 1,
          maxItems: MAX_CHANGE_SET_OPERATIONS,
          items: {
            type: "object",
            required: ["kind", "reason"],
            properties: {
              kind: {
                type: "string",
                enum: ["create", "edit", "rename", "delete", "command", "verify"],
              },
              path: { type: "string" },
              from: { type: "string" },
              to: { type: "string" },
              command: { type: "string" },
              artifact: {
                type: "object",
                properties: {
                  kind: { type: "string" },
                  role: { type: "string" },
                },
                additionalProperties: false,
              },
              reason: { type: "string", minLength: 1 },
            },
            additionalProperties: false,
          },
        },
        verification: {
          type: "array",
          maxItems: MAX_CHANGE_SET_VERIFICATION,
          items: { type: "string" },
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const count = getArrayInputCount(input, "operations");
      return {
        kind: "planning",
        label: count
          ? `Planejando change set de ${count} operação(ões)...`
          : "Planejando change set...",
      };
    },
    execute: async (input) => {
      const changeSet = parseChangeSet(input);
      const operationSummary = changeSet.operations
        .map((operation) => `- ${operation.kind}: ${formatChangeSetOperation(operation)}`)
        .join("\n");

      return {
        content: [
          `Change set planned: ${changeSet.summary}`,
          `changeSetId: ${changeSet.id}`,
          operationSummary,
          changeSet.verification.length
            ? `Verification:\n${changeSet.verification.map((item) => `- ${item}`).join("\n")}`
            : undefined,
        ].filter((value): value is string => Boolean(value)).join("\n"),
        metadata: {
          changeSetId: changeSet.id,
          changeSet,
        },
      };
    },
  };
}

function createApplyPatchTool(host: WorkspacePatchHost): AgentTool {
  return {
    name: "workspace.applyPatch",
    description:
      "Apply exact text replacements to existing workspace files after explicit user approval. Read each file first and pass its sha256 metadata as expectedSha256. For small changes, replace unique surrounding snippets. For broad restructures in any project type, use one edit whose oldText is the full current file content and whose newText is the complete replacement content.",
    risk: "write",
    effects: {
      files: "write",
      workspaceMutation: true,
    },
    requiresChangeSet: true,
    approvalPolicy: "ask",
    idempotent: false,
    concurrency: "exclusive",
    observationKind: "workspace-change",
    inputSchema: {
      type: "object",
      required: ["changes"],
      properties: {
        changeSetId: { type: "string", minLength: 1 },
        changes: {
          type: "array",
          minItems: 1,
          maxItems: MAX_CHANGED_FILES,
          items: {
            type: "object",
            required: ["path", "expectedSha256", "edits"],
            properties: {
              path: { type: "string", minLength: 1 },
              expectedSha256: {
                type: "string",
                pattern: "^[a-fA-F0-9]{64}$",
              },
              edits: {
                type: "array",
                minItems: 1,
                items: {
                  type: "object",
                  required: ["oldText", "newText"],
                  properties: {
                    oldText: { type: "string", minLength: 1 },
                    newText: { type: "string" },
                    replaceAll: { type: "boolean", default: false },
                  },
                  additionalProperties: false,
                },
              },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const count = getChangeCount(input);
      return {
        kind: "edit",
        label: count
          ? `Preparando edição de ${count} arquivo(s)…`
          : "Preparando edição…",
      };
    },
    execute: async (input, context) => {
      const changes = parseFileChanges(input);
      const prepared = await Promise.all(
        changes.map((change) => prepareFileChange(change, host)),
      );
      const totals = getDiffTotals(prepared);
      const diff = truncateDiff(
        prepared.map((change) => change.diff).join("\n"),
      );
      const approval = await context.requestApproval?.({
        title: `Editar ${prepared.length} arquivo(s)?`,
        description: `${totals.additions} adição(ões), ${totals.deletions} remoção(ões)`,
        risk: "write",
        details: diff,
      });

      if (approval !== "approved") {
        return {
          content: "User denied the proposed workspace edit. Do not claim that files were changed.",
          isError: true,
          metadata: {
            denied: true,
            files: prepared.map((change) => change.path),
          },
        };
      }

      await host.applyFiles(
        prepared.map((change) => ({
          resource: change.resource,
          displayPath: change.path,
          expectedSha256: change.expectedSha256,
          text: change.after,
        })),
        context.signal,
      );

      return {
        content: `Edited ${prepared.length} file(s). Diff:\n${diff}`,
        metadata: {
          files: prepared.map((change) => change.path),
          operations: prepared.map((change) => ({
            kind: "edit",
            path: change.path,
            changeSetId: getOptionalTopLevelString(input, "changeSetId"),
          })),
          additions: totals.additions,
          deletions: totals.deletions,
          diff,
        },
        undoActions: prepared.map((change) => ({
          type: "writeFile",
          path: change.path,
          content: change.before,
          expectedSha256: hashText(change.after),
        })),
      };
    },
  };
}

function createCreateFileTool(host: WorkspacePatchHost): AgentTool {
  return {
    name: "workspace.createFile",
    description:
      "Create one or more UTF-8 text files inside the workspace after explicit user approval. Use overwrite only when the user clearly asked to replace existing files.",
    risk: "write",
    effects: {
      files: "write",
      workspaceMutation: true,
    },
    requiresChangeSet: true,
    approvalPolicy: "ask",
    idempotent: false,
    concurrency: "exclusive",
    observationKind: "workspace-change",
    inputSchema: {
      type: "object",
      required: ["files"],
      properties: {
        changeSetId: { type: "string", minLength: 1 },
        files: {
          type: "array",
          minItems: 1,
          maxItems: MAX_CREATED_FILES,
          items: {
            type: "object",
            required: ["path", "content"],
            properties: {
              path: { type: "string", minLength: 1 },
              content: { type: "string" },
              overwrite: { type: "boolean", default: false },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const count = getArrayInputCount(input, "files");
      return {
        kind: "edit",
        label: count
          ? `Preparando criacao de ${count} arquivo(s)...`
          : "Preparando criacao de arquivo...",
      };
    },
    execute: async (input, context) => {
      if (!host.createFiles) {
        throw new Error("workspace.createFile is unavailable in this host.");
      }

      const files = parseNewFiles(input);
      const undoActions = await Promise.all(
        files.map(async (file) => {
          if (!file.overwrite) {
            return {
              type: "deleteFile" as const,
              path: file.path,
            };
          }

          try {
            const snapshot = await host.readFile(file.path);
            return {
              type: "writeFile" as const,
              path: snapshot.displayPath,
              content: snapshot.text,
              expectedSha256: hashText(file.content),
            };
          } catch {
            return {
              type: "deleteFile" as const,
              path: file.path,
            };
          }
        }),
      );
      const summary = files
        .map((file) => `${file.overwrite ? "overwrite" : "create"} ${file.path} (${file.content.length} chars)`)
        .join("\n");
      const approval = await context.requestApproval?.({
        title: `Criar ${files.length} arquivo(s)?`,
        description: "Criar arquivos de texto no workspace",
        risk: "write",
        details: summary,
      });

      if (approval !== "approved") {
        return {
          content: "User denied the proposed file creation. Do not claim that files were created.",
          isError: true,
          metadata: {
            denied: true,
            files: files.map((file) => file.path),
          },
        };
      }

      await host.createFiles(
        files.map((file) => ({
          displayPath: file.path,
          text: file.content,
          overwrite: file.overwrite,
        })),
        context.signal,
      );

      return {
        content: `Created ${files.length} file(s):\n${files.map((file) => file.path).join("\n")}`,
        metadata: {
          files: files.map((file) => file.path),
          operations: files.map((file) => ({
            kind: "create",
            path: file.path,
            changeSetId: getOptionalTopLevelString(input, "changeSetId"),
          })),
        },
        undoActions,
      };
    },
  };
}

function createRenameFileTool(host: WorkspacePatchHost): AgentTool {
  return {
    name: "workspace.renameFile",
    description:
      "Rename or move one or more existing workspace files after explicit user approval. Does not overwrite existing target files. Pass expectedSha256 when the source file was read first.",
    risk: "write",
    effects: {
      files: "rename",
      workspaceMutation: true,
    },
    requiresChangeSet: true,
    approvalPolicy: "ask",
    idempotent: false,
    concurrency: "exclusive",
    observationKind: "workspace-change",
    inputSchema: {
      type: "object",
      required: ["files"],
      properties: {
        changeSetId: { type: "string", minLength: 1 },
        files: {
          type: "array",
          minItems: 1,
          maxItems: MAX_RENAMED_FILES,
          items: {
            type: "object",
            required: ["from", "to"],
            properties: {
              from: { type: "string", minLength: 1 },
              to: { type: "string", minLength: 1 },
              expectedSha256: {
                type: "string",
                pattern: "^[a-fA-F0-9]{64}$",
              },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const count = getArrayInputCount(input, "files");
      return {
        kind: "edit",
        label: count
          ? `Preparando rename de ${count} arquivo(s)...`
          : "Preparando rename de arquivo...",
      };
    },
    execute: async (input, context) => {
      if (!host.renameFiles) {
        throw new Error("workspace.renameFile is unavailable in this host.");
      }

      const files = parseRenameFiles(input);
      const approval = await context.requestApproval?.({
        title: `Renomear ${files.length} arquivo(s)?`,
        description: "Renomear ou mover arquivos no workspace",
        risk: "write",
        details: files
          .map((file) => `${file.from} -> ${file.to}`)
          .join("\n"),
      });

      if (approval !== "approved") {
        return {
          content:
            "User denied the proposed file rename. Do not claim that files were renamed.",
          isError: true,
          metadata: {
            denied: true,
            files: files.map((file) => `${file.from} -> ${file.to}`),
          },
        };
      }

      await host.renameFiles(files, context.signal);

      return {
        content: `Renamed ${files.length} file(s):\n${files
          .map((file) => `${file.from} -> ${file.to}`)
          .join("\n")}`,
        metadata: {
          files: files.map((file) => ({
            from: file.from,
            to: file.to,
          })),
          operations: files.map((file) => ({
            kind: "rename",
            from: file.from,
            to: file.to,
            changeSetId: getOptionalTopLevelString(input, "changeSetId"),
          })),
        },
        undoActions: files.map((file) => ({
          type: "renameFile",
          from: file.to,
          to: file.from,
        })),
      };
    },
  };
}

function createDeleteFileTool(host: WorkspacePatchHost): AgentTool {
  return {
    name: "workspace.deleteFile",
    description:
      "Delete one or more existing workspace text files after explicit destructive user approval. Pass expectedSha256 when the file was read first.",
    risk: "destructive",
    effects: {
      files: "delete",
      workspaceMutation: true,
    },
    requiresChangeSet: true,
    approvalPolicy: "destructive",
    idempotent: false,
    concurrency: "exclusive",
    observationKind: "workspace-change",
    inputSchema: {
      type: "object",
      required: ["files"],
      properties: {
        changeSetId: { type: "string", minLength: 1 },
        files: {
          type: "array",
          minItems: 1,
          maxItems: MAX_DELETED_FILES,
          items: {
            type: "object",
            required: ["path"],
            properties: {
              path: { type: "string", minLength: 1 },
              expectedSha256: {
                type: "string",
                pattern: "^[a-fA-F0-9]{64}$",
              },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const count = getArrayInputCount(input, "files");
      return {
        kind: "edit",
        label: count
          ? `Preparando remocao de ${count} arquivo(s)...`
          : "Preparando remocao de arquivo...",
      };
    },
    execute: async (input, context) => {
      if (!host.deleteFiles) {
        throw new Error("workspace.deleteFile is unavailable in this host.");
      }

      const files = parseDeleteFiles(input);
      const snapshots = await Promise.all(
        files.map(async (file) => {
          const snapshot = await host.readFile(file.path);

          if (file.expectedSha256) {
            const actualHash = hashText(snapshot.text);

            if (actualHash !== file.expectedSha256) {
              throw new Error(
                `${file.path} changed after it was read. Read it again before deleting.`,
              );
            }
          }

          return snapshot;
        }),
      );
      const approval = await context.requestApproval?.({
        title: `Excluir ${files.length} arquivo(s)?`,
        description: "Remover arquivos do workspace",
        risk: "destructive",
        details: files
          .map((file) =>
            file.expectedSha256
              ? `${file.path} (${file.expectedSha256})`
              : file.path,
          )
          .join("\n"),
      });

      if (approval !== "approved") {
        return {
          content: "User denied the proposed file deletion. Do not claim that files were deleted.",
          isError: true,
          metadata: {
            denied: true,
            files: files.map((file) => file.path),
          },
        };
      }

      await host.deleteFiles(
        files.map((file) => ({
          displayPath: file.path,
          expectedSha256: file.expectedSha256,
        })),
        context.signal,
      );

      return {
        content: `Deleted ${files.length} file(s):\n${files.map((file) => file.path).join("\n")}`,
        metadata: {
          files: files.map((file) => file.path),
          operations: files.map((file) => ({
            kind: "delete",
            path: file.path,
            changeSetId: getOptionalTopLevelString(input, "changeSetId"),
          })),
        },
        undoActions: snapshots.map((snapshot) => ({
          type: "writeFile",
          path: snapshot.displayPath,
          content: snapshot.text,
        })),
      };
    },
  };
}

async function prepareFileChange(
  change: FileChange,
  host: WorkspacePatchHost,
): Promise<PreparedFileChange> {
  const snapshot = await host.readFile(change.path);
  const before = snapshot.text;
  const actualHash = hashText(before);

  if (actualHash !== change.expectedSha256) {
    throw new Error(
      `${change.path} has changed since it was read. Expected ${change.expectedSha256}, received ${actualHash}. Call workspace.readFile for ${change.path} again and rebuild the patch with the new sha256 metadata before retrying workspace.applyPatch.`,
    );
  }

  if (before.includes("\u0000")) {
    throw new Error(`Cannot edit binary file as text: ${change.path}.`);
  }

  const after = applyExactTextEdits(before, change.edits, change.path);

  if (after === before) {
    throw new Error(`Patch produced no change in ${change.path}.`);
  }

  if (after.length > MAX_FILE_CHARS) {
    throw new Error(
      `Patched file exceeds the ${MAX_FILE_CHARS}-character safety limit: ${change.path}.`,
    );
  }

  const displayPath = snapshot.displayPath;
  return {
    resource: snapshot.resource,
    path: displayPath,
    expectedSha256: change.expectedSha256,
    before,
    after,
    diff: createTwoFilesPatch(
      `a/${displayPath}`,
      `b/${displayPath}`,
      before,
      after,
      "before",
      "after",
      { context: 3 },
    ),
  };
}

export function applyExactTextEdits(
  before: string,
  edits: ExactEdit[],
  filePath: string,
): string {
  let after = before;

  for (const edit of edits) {
    // Models write \n. On Windows, checkouts use \r\n, so a multi-line oldText
    // never matched and a newText left mixed endings.
    const oldText = after.includes(edit.oldText)
      ? edit.oldText
      : matchLineEndings(edit.oldText, after);
    const newText = matchLineEndings(edit.newText, after);
    const occurrences = countOccurrences(after, oldText);

    if (!occurrences) {
      throw new Error(
        `Exact text was not found in ${filePath}. Call workspace.readFile for ${filePath} again, copy the current surrounding text exactly, and rebuild workspace.applyPatch with the latest sha256 metadata.`,
      );
    }

    if (!edit.replaceAll && occurrences !== 1) {
      throw new Error(
        `Exact text is ambiguous in ${filePath}: found ${occurrences} occurrences. Call workspace.readFile for ${filePath} again and provide a larger unique oldText, or set replaceAll intentionally when every occurrence should change.`,
      );
    }

    after = edit.replaceAll
      ? after.split(oldText).join(newText)
      // A replacer function inserts newText literally. A replacement string
      // would expand "$$", "$&", "$`", "$'" and "$1", corrupting edits to
      // template literals, shell or regex code (C1.19: "`$${x}`" was
      // written as "`${x}`", and corrections then produced no change).
      : after.replace(oldText, () => newText);
  }

  return after;
}

function matchLineEndings(text: string, content: string): string {
  return content.includes("\r\n")
    ? text.replace(/\r?\n/g, "\r\n")
    : text.replace(/\r\n/g, "\n");
}

export function createVsCodeWorkspacePatchHost(): WorkspacePatchHost {
  return {
    readFile: async (filePath) => {
      const uri = await resolveWorkspaceFile(filePath);
      const document = await vscode.workspace.openTextDocument(uri);
      return {
        resource: uri.toString(),
        displayPath: getDisplayPath(uri),
        text: document.getText(),
      };
    },
    applyFiles: async (changes, signal) => {
      const workspaceEdit = new vscode.WorkspaceEdit();
      const documents: vscode.TextDocument[] = [];

      for (const change of changes) {
        throwIfCanceled(signal);
        const uri = vscode.Uri.parse(change.resource, true);
        const document = await vscode.workspace.openTextDocument(uri);
        const currentText = document.getText();

        if (hashText(currentText) !== change.expectedSha256) {
          throw new Error(
            `${change.displayPath} changed after the patch was prepared. Call workspace.readFile for ${change.displayPath} again and build a new patch with the latest sha256 metadata.`,
          );
        }

        documents.push(document);
        workspaceEdit.replace(
          uri,
          new vscode.Range(
            document.positionAt(0),
            document.positionAt(currentText.length),
          ),
          change.text,
        );
      }

      if (!(await vscode.workspace.applyEdit(workspaceEdit))) {
        throw new Error("VS Code rejected the workspace edit.");
      }

      const saveResults = await Promise.all(
        documents.map((document) => document.save()),
      );

      if (saveResults.some((saved) => !saved)) {
        throw new Error(
          "The edit was applied to the editor, but at least one file could not be saved.",
        );
      }
    },
    createFiles: async (files, signal) => {
      for (const file of files) {
        throwIfCanceled(signal);
        const uri = resolveWorkspaceTargetUri(file.displayPath);

        if (file.text.includes("\u0000")) {
          throw new Error(`Cannot create binary file as text: ${file.displayPath}.`);
        }

        if (file.text.length > MAX_FILE_CHARS) {
          throw new Error(
            `Created file exceeds the ${MAX_FILE_CHARS}-character safety limit: ${file.displayPath}.`,
          );
        }

        if (!file.overwrite && await workspaceFileExists(uri)) {
          throw new Error(
            `${file.displayPath} already exists. Read it and use workspace.applyPatch, or set overwrite only when replacement is intended.`,
          );
        }

        const parent = vscode.Uri.joinPath(uri, "..");
        await vscode.workspace.fs.createDirectory(parent);
        await vscode.workspace.fs.writeFile(uri, Buffer.from(file.text, "utf8"));
      }
    },
    renameFiles: async (files, signal) => {
      for (const file of files) {
        throwIfCanceled(signal);
        const sourceUri = await resolveWorkspaceFile(file.from);
        const targetUri = resolveWorkspaceTargetUri(file.to);

        if (file.expectedSha256) {
          const document = await vscode.workspace.openTextDocument(sourceUri);
          const currentText = document.getText();

          if (hashText(currentText) !== file.expectedSha256) {
            throw new Error(
              `${file.from} changed after it was read. Read it again before renaming.`,
            );
          }
        }

        if (await workspaceFileExists(targetUri)) {
          throw new Error(
            `${file.to} already exists. Rename will not overwrite existing files.`,
          );
        }

        const parent = vscode.Uri.joinPath(targetUri, "..");
        await vscode.workspace.fs.createDirectory(parent);
        await vscode.workspace.fs.rename(sourceUri, targetUri, {
          overwrite: false,
        });
      }
    },
    deleteFiles: async (files, signal) => {
      for (const file of files) {
        throwIfCanceled(signal);
        const uri = await resolveWorkspaceFile(file.displayPath);

        if (file.expectedSha256) {
          const document = await vscode.workspace.openTextDocument(uri);
          const currentText = document.getText();

          if (hashText(currentText) !== file.expectedSha256) {
            throw new Error(
              `${file.displayPath} changed after it was read. Read it again before deleting.`,
            );
          }
        }

        await vscode.workspace.fs.delete(uri, { recursive: false, useTrash: true });
      }
    },
  };
}

function resolveWorkspaceTargetUri(candidatePath: string): vscode.Uri {
  const normalized = validateWorkspaceRelativePath(candidatePath);
  const folders = vscode.workspace.workspaceFolders ?? [];

  if (!folders.length) {
    throw new Error("Open a workspace before using repository tools.");
  }

  let folder: vscode.WorkspaceFolder | undefined;
  let relativePath = normalized;

  for (const candidate of folders) {
    if (normalized === candidate.name) {
      throw new Error("Expected a file path but received a workspace folder.");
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

  return vscode.Uri.joinPath(folder.uri, ...relativePath.split("/").filter(Boolean));
}

function parseChangeSet(input: unknown): AgentChangeSet {
  const parsed = getObject(input, "Change set input must be an object.");
  const summary = getString(parsed, "summary");
  const rawOperations = parsed.operations;

  if (!Array.isArray(rawOperations) || !rawOperations.length) {
    throw new Error(
      "workspace.planChanges requires at least one operation before write or destructive tools.",
    );
  }

  if (rawOperations.length > MAX_CHANGE_SET_OPERATIONS) {
    throw new Error(
      `workspace.planChanges can contain at most ${MAX_CHANGE_SET_OPERATIONS} operations.`,
    );
  }

  const operations = rawOperations.map(parseChangeSetOperation);
  const verification = Array.isArray(parsed.verification)
    ? parsed.verification
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, MAX_CHANGE_SET_VERIFICATION)
    : [];
  const risk = parsed.risk;

  if (
    risk !== undefined &&
    risk !== "low" &&
    risk !== "medium" &&
    risk !== "high"
  ) {
    throw new Error("workspace.planChanges risk must be low, medium, or high.");
  }

  return {
    id: getOptionalString(parsed, "id") ?? buildChangeSetId({
      summary,
      operations,
      verification,
    }),
    summary,
    operations,
    risk: risk as AgentChangeSet["risk"],
    verification,
  };
}

function parseChangeSetOperation(input: unknown): AgentChangeSetOperation {
  const parsed = getObject(input, "Each change set operation must be an object.");
  const kind = getString(parsed, "kind") as AgentChangeSetOperationKind;
  const allowedKinds: AgentChangeSetOperationKind[] = [
    "create",
    "edit",
    "rename",
    "delete",
    "command",
    "verify",
  ];

  if (!allowedKinds.includes(kind)) {
    throw new Error(`Unsupported change set operation kind: ${kind}.`);
  }

  const operation: AgentChangeSetOperation = {
    kind,
    reason: getString(parsed, "reason"),
  };
  const path = getOptionalString(parsed, "path");
  const from = getOptionalString(parsed, "from");
  const to = getOptionalString(parsed, "to");
  const command = getOptionalString(parsed, "command");
  const artifact = parseChangeSetArtifact(parsed.artifact);

  if (path) {
    operation.path = validateWorkspaceRelativePath(path);
  }

  if (from) {
    operation.from = validateWorkspaceRelativePath(from);
  }

  if (to) {
    operation.to = validateWorkspaceRelativePath(to);
  }

  if (command) {
    operation.command = command;
  }

  if (artifact) {
    operation.artifact = artifact;
  }

  if (
    (kind === "create" || kind === "edit" || kind === "delete") &&
    !operation.path
  ) {
    throw new Error(`workspace.planChanges ${kind} operation requires path.`);
  }

  if (kind === "rename" && (!operation.from || !operation.to)) {
    throw new Error("workspace.planChanges rename operation requires from and to.");
  }

  if (kind === "command" && !operation.command) {
    throw new Error("workspace.planChanges command operation requires command.");
  }

  return operation;
}

function parseChangeSetArtifact(
  input: unknown,
): AgentChangeSetOperation["artifact"] {
  if (input === undefined || input === null) {
    return undefined;
  }

  const parsed = getObject(input, "workspace.planChanges artifact must be an object.");
  const artifact = {
    kind: normalizeOpenLabel(getOptionalString(parsed, "kind")),
    role: normalizeOpenLabel(getOptionalString(parsed, "role")),
  };

  return artifact.kind || artifact.role ? artifact : undefined;
}

function formatChangeSetOperation(operation: AgentChangeSetOperation): string {
  const artifact = operation.artifact
    ? [
        operation.artifact.kind ? `kind=${operation.artifact.kind}` : undefined,
        operation.artifact.role ? `role=${operation.artifact.role}` : undefined,
      ].filter(Boolean).join(" ")
    : undefined;

  if (operation.kind === "rename") {
    return [
      `${operation.from ?? "?"} -> ${operation.to ?? "?"}`,
      artifact,
      `(${operation.reason})`,
    ].filter(Boolean).join(" ");
  }

  if (operation.kind === "command") {
    return [
      operation.command ?? "command",
      artifact,
      `(${operation.reason})`,
    ].filter(Boolean).join(" ");
  }

  return [
    operation.path ?? operation.kind,
    artifact,
    `(${operation.reason})`,
  ].filter(Boolean).join(" ");
}

function parseFileChanges(input: unknown): FileChange[] {
  const parsed = getObject(input, "Agent patch input must be an object.");
  const rawChanges = parsed.changes;

  if (!Array.isArray(rawChanges) || !rawChanges.length) {
    throw new Error(
      "workspace.applyPatch input was empty. Call workspace.applyPatch with changes containing at least one file change: {path, expectedSha256, edits:[{oldText,newText}]}. Use sha256 from workspace.readFile metadata. For broad file rewrites, set oldText to the full current file content and newText to the complete replacement content.",
    );
  }

  if (rawChanges.length > MAX_CHANGED_FILES) {
    throw new Error(`Agent patch can change at most ${MAX_CHANGED_FILES} files.`);
  }

  let editCount = 0;
  const paths = new Set<string>();

  return rawChanges.map((rawChange) => {
    const change = getObject(rawChange, "Each file change must be an object.");
    const filePath = getString(change, "path");
    const expectedSha256 = getString(change, "expectedSha256").toLowerCase();
    const rawEdits = change.edits;

    if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
      throw new Error(`Invalid expectedSha256 for ${filePath}.`);
    }

    if (paths.has(filePath)) {
      throw new Error(`Agent patch contains duplicate file path: ${filePath}.`);
    }

    paths.add(filePath);

    if (!Array.isArray(rawEdits) || !rawEdits.length) {
      throw new Error(`Agent patch requires edits for ${filePath}.`);
    }

    editCount += rawEdits.length;

    if (editCount > MAX_EDITS) {
      throw new Error(`Agent patch can contain at most ${MAX_EDITS} edits.`);
    }

    const edits = rawEdits.map((rawEdit) => {
      const edit = getObject(rawEdit, "Each exact edit must be an object.");
      const oldText = getString(edit, "oldText", false);
      const newText = getString(edit, "newText", true);

      if (!oldText) {
        throw new Error(`Agent patch oldText cannot be empty in ${filePath}.`);
      }

      if (oldText === newText) {
        throw new Error(`Agent patch contains a no-op edit in ${filePath}.`);
      }

      if (edit.replaceAll !== undefined && typeof edit.replaceAll !== "boolean") {
        throw new Error(`replaceAll must be a boolean in ${filePath}.`);
      }

      return {
        oldText,
        newText,
        replaceAll: edit.replaceAll === true,
      };
    });

    return {
      path: filePath,
      expectedSha256,
      edits,
    };
  });
}

function getObject(input: unknown, errorMessage: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error(errorMessage);
  }

  return input as Record<string, unknown>;
}

function getString(
  input: Record<string, unknown>,
  key: string,
  allowEmpty = false,
): string {
  const value = input[key];

  if (typeof value !== "string" || (!allowEmpty && !value)) {
    throw new Error(`Agent patch requires string field: ${key}.`);
  }

  return value;
}

function getOptionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = input[key];

  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`Expected string field: ${key}.`);
  }

  return value;
}

function getOptionalTopLevelString(
  input: unknown,
  key: string,
): string | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return undefined;
  }

  const value = (input as Record<string, unknown>)[key];

  return typeof value === "string" && value.trim()
    ? value.trim()
    : undefined;
}

function buildChangeSetId(changeSet: Omit<AgentChangeSet, "id" | "risk">): string {
  return `cs_${hashText(JSON.stringify(changeSet)).slice(0, 12)}`;
}

function normalizeOpenLabel(value: string | undefined): string | undefined {
  const normalized = value?.trim();

  if (!normalized) {
    return undefined;
  }

  return normalized.slice(0, 120);
}

function parseNewFiles(input: unknown): NewFile[] {
  const parsed = getObject(input, "Agent create file input must be an object.");
  const rawFiles = parsed.files;

  if (!Array.isArray(rawFiles) || !rawFiles.length) {
    throw new Error(
      "workspace.createFile requires a non-empty files array. Retry with input like {\"files\":[{\"path\":\"index.html\",\"content\":\"...\"}]}; every file needs both path and content.",
    );
  }

  if (rawFiles.length > MAX_CREATED_FILES) {
    throw new Error(`Agent create file can create at most ${MAX_CREATED_FILES} files.`);
  }

  const paths = new Set<string>();

  return rawFiles.map((rawFile) => {
    const file = getObject(rawFile, "Each created file must be an object.");
    const filePath = validateWorkspaceRelativePath(getString(file, "path"));
    const content = getString(file, "content", true);

    if (paths.has(filePath)) {
      throw new Error(`Agent create file contains duplicate path: ${filePath}.`);
    }

    if (content.includes("\u0000")) {
      throw new Error(`Cannot create binary file as text: ${filePath}.`);
    }

    if (content.length > MAX_FILE_CHARS) {
      throw new Error(
        `Created file exceeds the ${MAX_FILE_CHARS}-character safety limit: ${filePath}.`,
      );
    }

    paths.add(filePath);

    if (file.overwrite !== undefined && typeof file.overwrite !== "boolean") {
      throw new Error(`overwrite must be a boolean in ${filePath}.`);
    }

    return {
      path: filePath,
      content,
      overwrite: file.overwrite === true,
    };
  });
}

function parseDeleteFiles(input: unknown): DeleteFile[] {
  const parsed = getObject(input, "Agent delete file input must be an object.");
  const rawFiles = parsed.files;

  if (!Array.isArray(rawFiles) || !rawFiles.length) {
    throw new Error("Agent delete file requires at least one file.");
  }

  if (rawFiles.length > MAX_DELETED_FILES) {
    throw new Error(`Agent delete file can delete at most ${MAX_DELETED_FILES} files.`);
  }

  const paths = new Set<string>();

  return rawFiles.map((rawFile) => {
    const file = getObject(rawFile, "Each deleted file must be an object.");
    const filePath = validateWorkspaceRelativePath(getString(file, "path"));
    const expectedSha256 = file.expectedSha256 === undefined
      ? undefined
      : getString(file, "expectedSha256").toLowerCase();

    if (paths.has(filePath)) {
      throw new Error(`Agent delete file contains duplicate path: ${filePath}.`);
    }

    paths.add(filePath);

    if (expectedSha256 && !/^[a-f0-9]{64}$/.test(expectedSha256)) {
      throw new Error(`Invalid expectedSha256 for ${filePath}.`);
    }

    return {
      path: filePath,
      expectedSha256,
    };
  });
}

function parseRenameFiles(input: unknown): RenameFile[] {
  const parsed = getObject(input, "Agent rename file input must be an object.");
  const rawFiles = parsed.files;

  if (!Array.isArray(rawFiles) || !rawFiles.length) {
    throw new Error("Agent rename file requires at least one file.");
  }

  if (rawFiles.length > MAX_RENAMED_FILES) {
    throw new Error(`Agent rename file can rename at most ${MAX_RENAMED_FILES} files.`);
  }

  const sources = new Set<string>();
  const targets = new Set<string>();

  return rawFiles.map((rawFile) => {
    const file = getObject(rawFile, "Each renamed file must be an object.");
    const from = validateWorkspaceRelativePath(getString(file, "from"));
    const to = validateWorkspaceRelativePath(getString(file, "to"));
    const expectedSha256 = file.expectedSha256 === undefined
      ? undefined
      : getString(file, "expectedSha256").toLowerCase();

    if (from === to) {
      throw new Error(`Agent rename file source and target are identical: ${from}.`);
    }

    if (sources.has(from)) {
      throw new Error(`Agent rename file contains duplicate source: ${from}.`);
    }

    if (targets.has(to)) {
      throw new Error(`Agent rename file contains duplicate target: ${to}.`);
    }

    sources.add(from);
    targets.add(to);

    if (expectedSha256 && !/^[a-f0-9]{64}$/.test(expectedSha256)) {
      throw new Error(`Invalid expectedSha256 for ${from}.`);
    }

    return {
      from,
      to,
      expectedSha256,
    };
  });
}

function getChangeCount(input: unknown): number | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return undefined;
  }

  const changes = (input as Record<string, unknown>).changes;
  return Array.isArray(changes) ? changes.length : undefined;
}

function getArrayInputCount(input: unknown, key: string): number | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return undefined;
  }

  const value = (input as Record<string, unknown>)[key];
  return Array.isArray(value) ? value.length : undefined;
}

async function workspaceFileExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

function countOccurrences(value: string, search: string): number {
  let count = 0;
  let offset = 0;

  while ((offset = value.indexOf(search, offset)) !== -1) {
    count += 1;
    offset += search.length;
  }

  return count;
}

function getDiffTotals(changes: PreparedFileChange[]): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;

  for (const change of changes) {
    for (const part of diffLines(change.before, change.after)) {
      const lineCount = part.count ?? part.value.split(/\r?\n/).length - 1;

      if (part.added) {
        additions += lineCount;
      }

      if (part.removed) {
        deletions += lineCount;
      }
    }
  }

  return { additions, deletions };
}

function truncateDiff(diff: string): string {
  return diff.length > MAX_DIFF_CHARS
    ? `${diff.slice(0, MAX_DIFF_CHARS)}\n[Diff truncated.]`
    : diff;
}

function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new Error("Agent run canceled.");
  }
}
