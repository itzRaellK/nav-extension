import * as vscode from "vscode";
import {
  formatProjectMemoryInspect,
  ProjectMemoryCategory,
  ProjectMemoryEntry,
  ProjectMemoryStore,
} from "../core/projectMemory/projectMemory";
import { getProjectMemoryWorkspaceStorage } from "../core/projectMemory/projectMemoryWorkspaceStorage";

const CATEGORY_OPTIONS: Array<{
  label: string;
  description: string;
  category: ProjectMemoryCategory;
}> = [
  {
    label: "Architecture",
    description: "System shape, ownership and important components",
    category: "architecture",
  },
  {
    label: "Convention",
    description: "Style, patterns and local engineering rules",
    category: "convention",
  },
  {
    label: "Decision",
    description: "Accepted choices and rationale",
    category: "decision",
  },
  {
    label: "Known Issue",
    description: "Debt, bugs and recurring risks",
    category: "knownIssue",
  },
  {
    label: "Task",
    description: "Manual note about recent work",
    category: "task",
  },
];

export function registerProjectMemoryCommands(
  context: vscode.ExtensionContext,
): void {
  const getStore = () =>
    new ProjectMemoryStore(
      getProjectMemoryWorkspaceStorage(context.globalStorageUri).storageUri,
    );

  context.subscriptions.push(
    vscode.commands.registerCommand("nav.projectMemoryAdd", async () => {
      const category = await vscode.window.showQuickPick(CATEGORY_OPTIONS, {
        placeHolder: "Choose what kind of project memory to add",
        ignoreFocusOut: true,
      });

      if (!category) {
        return;
      }

      const text = await vscode.window.showInputBox({
        prompt: `Add ProjectMemory: ${category.label}`,
        placeHolder: "Example: Intent must be resolved by the orchestrator before model routing.",
        ignoreFocusOut: true,
      });

      if (!text?.trim()) {
        return;
      }

      const source = await vscode.window.showInputBox({
        prompt: "Optional source/reference",
        placeHolder: "docs/details.md, architecture discussion, user instruction...",
        ignoreFocusOut: true,
      });
      const entry = await getStore().addEntry({
        category: category.category,
        text,
        source,
        tags: ["manual"],
      });

      vscode.window.showInformationMessage(
        `ProjectMemory saved: ${entry.category}`,
      );
    }),
    vscode.commands.registerCommand("nav.projectMemoryShow", async () => {
      const workspaceStorage = getProjectMemoryWorkspaceStorage(
        context.globalStorageUri,
      );
      const snapshot = await getStore().load();
      const body = formatProjectMemoryInspect(snapshot);
      const document = await vscode.workspace.openTextDocument({
        language: "markdown",
        content: [
          `# ProjectMemory: ${workspaceStorage.label}`,
          "",
          body,
        ].join("\n"),
      });

      await vscode.window.showTextDocument(document, { preview: true });
    }),
    vscode.commands.registerCommand("nav.projectMemoryInspect", async () => {
      const workspaceStorage = getProjectMemoryWorkspaceStorage(
        context.globalStorageUri,
      );
      const snapshot = await getStore().load();
      const entries = snapshot.entries
        .slice()
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

      if (!entries.length) {
        vscode.window.showInformationMessage(
          "ProjectMemory is empty for this workspace.",
        );
        return;
      }

      const selected = await vscode.window.showQuickPick(
        entries.map((entry) => ({
          label: formatEntryLabel(entry),
          description: entry.source ?? "manual",
          detail: entry.text.split(/\r?\n/)[0],
          entry,
        })),
        {
          placeHolder: `Inspect ProjectMemory for ${workspaceStorage.label}`,
          ignoreFocusOut: true,
        },
      );

      if (!selected) {
        return;
      }

      const document = await vscode.workspace.openTextDocument({
        language: "markdown",
        content: [
          `# ProjectMemory Entry: ${workspaceStorage.label}`,
          "",
          formatProjectMemoryInspect({
            schemaVersion: 1,
            updatedAt: snapshot.updatedAt,
            entries: [selected.entry],
          }),
        ].join("\n"),
      });

      await vscode.window.showTextDocument(document, { preview: true });
    }),
    vscode.commands.registerCommand("nav.projectMemoryClear", async () => {
      const workspaceStorage = getProjectMemoryWorkspaceStorage(
        context.globalStorageUri,
      );
      const selected = await vscode.window.showWarningMessage(
        `Clear ProjectMemory for ${workspaceStorage.label}?`,
        {
          modal: true,
          detail:
            "This removes stored decisions, conventions, known issues and task summaries for the current workspace.",
        },
        "Clear ProjectMemory",
      );

      if (selected !== "Clear ProjectMemory") {
        return;
      }

      await getStore().clear();
      vscode.window.showInformationMessage("ProjectMemory cleared.");
    }),
  );
}

function formatEntryLabel(entry: ProjectMemoryEntry): string {
  const firstLine = entry.text.split(/\r?\n/)[0]?.replace(/^Goal:\s*/i, "") ??
    entry.id;

  return `${entry.category}: ${firstLine.slice(0, 72)}`;
}
