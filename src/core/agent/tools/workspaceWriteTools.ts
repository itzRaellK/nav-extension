import * as vscode from "vscode";
import { createTwoFilesPatch, diffLines } from "diff";
import { AgentTool } from "../agentTypes";
import {
  getDisplayPath,
  hashText,
  resolveWorkspaceFile,
} from "./workspaceReadTools";

const MAX_CHANGED_FILES = 10;
const MAX_EDITS = 40;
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
}

export function createWorkspaceWriteTools(
  host: WorkspacePatchHost = createVsCodeWorkspacePatchHost(),
): AgentTool[] {
  return [createApplyPatchTool(host)];
}

function createApplyPatchTool(host: WorkspacePatchHost): AgentTool {
  return {
    name: "workspace.applyPatch",
    description:
      "Apply exact text replacements to existing workspace files after explicit user approval. Read each file first and pass its sha256 metadata as expectedSha256.",
    risk: "write",
    inputSchema: {
      type: "object",
      required: ["changes"],
      properties: {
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
          additions: totals.additions,
          deletions: totals.deletions,
          diff,
        },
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
      `${change.path} has changed since it was read. Expected ${change.expectedSha256}, received ${actualHash}.`,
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
    const occurrences = countOccurrences(after, edit.oldText);

    if (!occurrences) {
      throw new Error(
        `Exact text was not found in ${filePath}. Read the current file and rebuild the patch.`,
      );
    }

    if (!edit.replaceAll && occurrences !== 1) {
      throw new Error(
        `Exact text is ambiguous in ${filePath}: found ${occurrences} occurrences. Provide a larger unique oldText or set replaceAll intentionally.`,
      );
    }

    after = edit.replaceAll
      ? after.split(edit.oldText).join(edit.newText)
      : after.replace(edit.oldText, edit.newText);
  }

  return after;
}

function createVsCodeWorkspacePatchHost(): WorkspacePatchHost {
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
            `${change.displayPath} changed after the patch was prepared. Read it again and build a new patch.`,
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
  };
}

function parseFileChanges(input: unknown): FileChange[] {
  const parsed = getObject(input, "Agent patch input must be an object.");
  const rawChanges = parsed.changes;

  if (!Array.isArray(rawChanges) || !rawChanges.length) {
    throw new Error("Agent patch requires at least one file change.");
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

function getChangeCount(input: unknown): number | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return undefined;
  }

  const changes = (input as Record<string, unknown>).changes;
  return Array.isArray(changes) ? changes.length : undefined;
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
