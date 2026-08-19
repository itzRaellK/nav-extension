import * as vscode from "vscode";
import { registerHelloWorldCommand } from "./commands/helloWorldCommand";
import { ChatViewProvider } from "./ui/chatViewProvider";
import { registerOpenChatCommand } from "./commands/openChatCommand";
import { registerNewChatCommand } from "./commands/newChatCommand";

export function activate(context: vscode.ExtensionContext) {
  console.log("NextDev is now active!");

  registerHelloWorldCommand(context);
  registerOpenChatCommand(context);
  registerNewChatCommand(context);

  const chatViewProvider = new ChatViewProvider(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      chatViewProvider,
    ),
  );
}

export function deactivate() {}
