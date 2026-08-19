import * as vscode from "vscode";

export function registerHelloWorldCommand(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    "nextdev.helloWorld",
    () => {
      vscode.window.showInformationMessage("Hello World, NextDev!");
    },
  );

  context.subscriptions.push(disposable);
}
