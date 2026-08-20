import * as vscode from "vscode";
import { registerHelloWorldCommand } from "./commands/helloWorldCommand";
import { ChatViewProvider } from "./ui/chatViewProvider";
import { registerOpenChatCommand } from "./commands/openChatCommand";
import { registerNewChatCommand } from "./commands/newChatCommand";
import { SecretStorage } from "./core/secretStorage";
import { registerSetNvidiaApiKeyCommand } from "./commands/setNvidiaApiKeyCommand";
import { registerTestNvidiaCommand } from "./commands/testNvidiaCommand";

export function activate(context: vscode.ExtensionContext) {
  console.log("NextDev is now active!");

  registerHelloWorldCommand(context);
  registerOpenChatCommand(context);
  registerNewChatCommand(context);

  const secretStorage = new SecretStorage(context.secrets);

  registerSetNvidiaApiKeyCommand(context, secretStorage);
  registerTestNvidiaCommand(context, secretStorage);

  const chatViewProvider = new ChatViewProvider(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      chatViewProvider,
    ),
  );
}

export function deactivate() {}
