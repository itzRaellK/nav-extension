import * as vscode from "vscode";
import { formatNavRunReport, NavRunLog } from "../core/agent/navRunLog";

export function getNavRunLogPath(globalStorageUri: vscode.Uri): string {
  return vscode.Uri.joinPath(globalStorageUri, "diagnostics", "agent-runs.jsonl")
    .fsPath;
}

export function registerRunReportCommand(
  context: vscode.ExtensionContext,
  log: NavRunLog,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("nav.showRunReport", async () => {
      const document = await vscode.workspace.openTextDocument({
        language: "markdown",
        content: formatNavRunReport(await log.read(), log.filePath),
      });
      await vscode.window.showTextDocument(document, { preview: false });
    }),
  );
}
