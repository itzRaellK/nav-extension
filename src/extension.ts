import * as vscode from "vscode";
import { registerHelloWorldCommand } from "./commands/helloWorldCommand";

export function activate(context: vscode.ExtensionContext) {
  console.log("NextDev is now active!");

  registerHelloWorldCommand(context);
}

export function deactivate() {}
