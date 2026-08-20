import * as vscode from "vscode";
import { SecretStorage } from "../core/secretStorage";

export function registerSetNvidiaApiKeyCommand(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
) {
  const disposable = vscode.commands.registerCommand(
    "nextdev.setNvidiaApiKey",
    async () => {
      const apiKey = await vscode.window.showInputBox({
        prompt: "Enter your NVIDIA API key",
        password: true,
        ignoreFocusOut: true,
      });

      if (!apiKey) {
        return;
      }

      await secretStorage.save("nvidia.apiKey", apiKey);

      vscode.window.showInformationMessage(
        "NVIDIA API key saved successfully.",
      );
    },
  );

  context.subscriptions.push(disposable);
}
