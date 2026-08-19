import * as vscode from "vscode";

export function registerOpenChatCommand(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    "nextdev.openChat",
    async () => {
      await vscode.commands.executeCommand("nextdev.chatView.open");
    },
  );

  context.subscriptions.push(disposable);
}
