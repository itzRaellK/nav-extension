import * as vscode from "vscode";

export function registerChatHistoryCommand(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    "nextdev.chatHistory",
    () => {
      vscode.window.showInformationMessage("Chat History");
    },
  );

  context.subscriptions.push(disposable);
}
