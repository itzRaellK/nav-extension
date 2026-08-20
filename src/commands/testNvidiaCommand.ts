import * as vscode from "vscode";
import { SecretStorage } from "../core/secretStorage";
import { NvidiaProvider } from "../providers/nvidia/nvidiaProvider";

export function registerTestNvidiaCommand(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
) {
  const disposable = vscode.commands.registerCommand(
    "nextdev.testNvidia",
    async () => {
      const apiKey = await secretStorage.get("nvidia.apiKey");

      if (!apiKey) {
        vscode.window.showErrorMessage("NVIDIA API key not found.");
        return;
      }

      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: "NextDev: Testing NVIDIA connection...",
            cancellable: false,
          },
          async () => {
            const provider = new NvidiaProvider(apiKey);

            const response = await provider.chat({
              messages: [
                {
                  role: "user",
                  content: "Reply only with: NextDev NVIDIA connection OK",
                },
              ],
            });

            vscode.window.showInformationMessage(response.content);
          },
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error.";

        vscode.window.showErrorMessage(message);
      }
    },
  );

  context.subscriptions.push(disposable);
}
