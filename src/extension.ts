import * as vscode from "vscode";
import { registerHelloWorldCommand } from "./commands/helloWorldCommand";
import { ChatViewProvider } from "./ui/chatViewProvider";
import { SettingsPanel } from "./ui/settingsPanel";
import { registerOpenChatCommand } from "./commands/openChatCommand";
import { registerNewChatCommand } from "./commands/newChatCommand";
import { SecretStorage } from "./core/secretStorage";
import { registerSetNvidiaApiKeyCommand } from "./commands/setNvidiaApiKeyCommand";
import { registerTestNvidiaCommand } from "./commands/testNvidiaCommand";
import { registerChatHistoryCommand } from "./commands/chatHistoryCommand";
import { registerModelCommands } from "./commands/modelCommands";
import { registerNavBrainCommands } from "./commands/navBrainCommands";
import { registerNavBrainLifecycle } from "./core/navBrain/navBrainLifecycle";
import { NavBrainStore } from "./core/navBrain/navBrainStore";

export function activate(context: vscode.ExtensionContext) {
  console.log("Nav is now active!");

  const secretStorage = new SecretStorage(context.secrets);
  const chatViewProvider = new ChatViewProvider(
    context.extensionUri,
    secretStorage,
    context.globalStorageUri,
  );
  const settingsPanel = new SettingsPanel(
    context.extensionUri,
    context.globalStorageUri,
    secretStorage,
  );

  registerHelloWorldCommand(context);
  registerOpenChatCommand(context);
  registerNewChatCommand(context, () => chatViewProvider.startNewChat());
  context.subscriptions.push(
    vscode.commands.registerCommand("nextdev.stopResponse", () =>
      chatViewProvider.stopResponse(),
    ),
    vscode.commands.registerCommand("nextdev.openSettings", () =>
      settingsPanel.open(),
    ),
  );
  registerChatHistoryCommand(context);

  registerSetNvidiaApiKeyCommand(context, secretStorage);
  registerTestNvidiaCommand(context, secretStorage);
  registerModelCommands(context, secretStorage);
  registerNavBrainCommands(context);
  registerNavBrainLifecycle(context);
  context.subscriptions.push({
    dispose: () => NavBrainStore.clearMemoryCache(),
  });

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      chatViewProvider,
    ),
  );
}

export function deactivate() {}
