import * as vscode from "vscode";

export function registerNewChatCommand(
  context: vscode.ExtensionContext,
  startNewChat: () => void,
) {
  const disposable = vscode.commands.registerCommand("nextdev.newChat", () => {
    startNewChat();
  });

  context.subscriptions.push(disposable);
}
