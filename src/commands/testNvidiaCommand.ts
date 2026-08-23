import * as vscode from "vscode";
import { SecretStorage } from "../core/secretStorage";
import { resolveProviderApiKey } from "../core/providerApiKeys";
import { getConfiguredModelProfiles } from "../core/userModelSettings";
import { createAIProvider } from "../providers/providerFactory";

export function registerTestNvidiaCommand(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
) {
  const disposable = vscode.commands.registerCommand(
    "nav.testNvidia",
    async () => {
      const apiKey = await resolveProviderApiKey(secretStorage, "nvidia");

      if (!apiKey) {
        vscode.window.showErrorMessage("NVIDIA API key not found.");
        return;
      }

      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: "Nav: Testing NVIDIA connection...",
            cancellable: false,
          },
          async () => {
            const modelProfile = getConfiguredModelProfiles().find(
              (profile) =>
                profile.provider === "nvidia" &&
                (profile.status ?? "available") === "available",
            );

            if (!modelProfile) {
              throw new Error(
                "No available Nav model configured. Run Nav: Add Model.",
              );
            }

            const provider = await createAIProvider(modelProfile, secretStorage);

            const response = await provider.chat({
              messages: [
                {
                  role: "user",
                  content: `Reply only with: Nav NVIDIA connection OK via ${modelProfile.label}`,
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
