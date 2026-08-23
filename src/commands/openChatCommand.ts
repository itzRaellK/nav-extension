import * as vscode from "vscode";

export function registerOpenChatCommand(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    "nav.openChat",
    async () => {
      await vscode.commands.executeCommand("nav.chatView.open");
    },
  );

  context.subscriptions.push(disposable);
}
