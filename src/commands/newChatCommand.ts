import * as vscode from "vscode";

export function registerNewChatCommand(context: vscode.ExtensionContext) {
  const dispoable = vscode.commands.registerCommand("nextdev.newChat", () => {
    vscode.window.showInformationMessage("New Chat");
  });

  context.subscriptions.push(dispoable);
}
