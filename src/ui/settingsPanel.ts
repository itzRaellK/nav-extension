import * as vscode from "vscode";
import { SecretStorage } from "../core/secretStorage";
import {
  getConfiguredModelProfiles,
  saveConfiguredModelProfiles,
  UserModelProfile,
} from "../core/userModelSettings";
import { ModelCapability } from "../core/modelRegistry";
import { getNavBrainContextOptions } from "../core/navBrain/navBrainContext";
import { NavBrainStore } from "../core/navBrain/navBrainStore";
import { getNavBrainWorkspaceStorage } from "../core/navBrain/navBrainWorkspaceStorage";
import { renderSettingsHub } from "./components/settingsHub";
import { renderSettingsPanelScript } from "./scripts/settingsPanelScript";
import { renderChatStyles } from "./styles/chatStyles";
import {
  getContextCondenserOptions,
  getContextCondenserProfile,
  saveContextCondenserOptions,
} from "../core/context/contextCondenser";
import { ContextCondenserOptions } from "../core/context/contextTypes";

type SettingsPanelMessage =
  | {
      type: "ready";
    }
  | {
      type: "closeSettings";
    }
  | {
      type: "settingsAction";
      action: SettingsAction;
      model?: {
        id: string;
        provider: string;
      };
    }
  | {
      type: "saveModel";
      original?: {
        id: string;
        provider: string;
      };
      model: EditableModelPayload;
    }
  | {
      type: "saveContextSettings";
      settings: ContextCondenserOptions;
    };

type SettingsAction =
  | "addModel"
  | "editModel"
  | "removeModel"
  | "testModels"
  | "setNvidiaApiKey"
  | "testNvidia"
  | "testOllama"
  | "navBrainIndex"
  | "navBrainBuildEmbeddings"
  | "navBrainStatus"
  | "navBrainSemanticSearch"
  | "openModelSettings"
  | "refreshSettings";

interface EditableModelPayload {
  id: string;
  label: string;
  provider: string;
  endpoint?: string;
  apiKey?: string;
  capabilities: ModelCapability[];
  timeoutSeconds?: number;
  maxTokens?: number;
}

export class SettingsPanel {
  private panel?: vscode.WebviewPanel;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly globalStorageUri: vscode.Uri,
    private readonly secretStorage: SecretStorage,
  ) {}

  async open(): Promise<void> {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      await this.postSettingsData();
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      "nextdev.settings",
      "Nav Settings",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [this.extensionUri],
        retainContextWhenHidden: true,
      },
    );

    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });

    this.panel.webview.html = this.getHtml(this.panel.webview);
    this.panel.webview.onDidReceiveMessage((message: SettingsPanelMessage) => {
      void this.handleMessage(message);
    });
  }

  private async handleMessage(message: SettingsPanelMessage): Promise<void> {
    if (message.type === "ready") {
      await this.postSettingsData();
      return;
    }

    if (message.type === "closeSettings") {
      this.panel?.dispose();
      return;
    }

    if (message.type === "settingsAction") {
      await this.handleSettingsAction(message.action, message.model);
      return;
    }

    if (message.type === "saveModel") {
      await this.saveModel(message.model, message.original);
      return;
    }

    if (message.type === "saveContextSettings") {
      await this.saveContextSettings(message.settings);
    }
  }

  private async saveContextSettings(
    options: ContextCondenserOptions,
  ): Promise<void> {
    try {
      if (options.model) {
        const selectedProfile = getContextCondenserProfile(
          getConfiguredModelProfiles(),
          options.model,
        );

        if (!selectedProfile) {
          throw new Error(
            "The selected context model is unavailable or does not have the context capability.",
          );
        }
      }

      await saveContextCondenserOptions(options);
      await this.postSettingsData();
      await this.panel?.webview.postMessage({
        type: "contextSettingsSaved",
      });
    } catch (error) {
      await this.panel?.webview.postMessage({
        type: "settingsError",
        message:
          error instanceof Error
            ? error.message
            : "Unable to save context settings.",
      });
    }
  }

  private async saveModel(
    payload: EditableModelPayload,
    original?: {
      id: string;
      provider: string;
    },
  ): Promise<void> {
    try {
      const profile = await this.toUserModelProfile(payload, original);
      const profiles = getConfiguredModelProfiles();
      const nextProfiles = profiles.filter((candidate) => {
        if (
          original &&
          candidate.id === original.id &&
          candidate.provider === original.provider
        ) {
          return false;
        }

        return (
          candidate.id !== profile.id || candidate.provider !== profile.provider
        );
      });

      await saveConfiguredModelProfiles([profile, ...nextProfiles]);
      await this.postSettingsData();
      await this.panel?.webview.postMessage({
        type: "modelSaved",
      });
    } catch (error) {
      await this.panel?.webview.postMessage({
        type: "settingsError",
        message: error instanceof Error ? error.message : "Unable to save model.",
      });
    }
  }

  private async toUserModelProfile(
    payload: EditableModelPayload,
    original?: {
      id: string;
      provider: string;
    },
  ): Promise<UserModelProfile> {
    const provider = payload.provider.trim().toLowerCase();
    const id = payload.id.trim();

    if (!provider || !id) {
      throw new Error("Provider and model ID are required.");
    }

    if (!payload.capabilities.length) {
      throw new Error("Select at least one capability.");
    }

    const existingProfile = original
      ? getConfiguredModelProfiles().find(
          (candidate) =>
            candidate.id === original.id && candidate.provider === original.provider,
        )
      : undefined;
    const endpoint = payload.endpoint?.trim().replace(/\/$/, "");
    const apiKeySecretKey =
      provider !== "ollama" && provider !== "nvidia"
        ? existingProfile?.apiKeySecretKey ?? `provider.${provider}.apiKey`
        : existingProfile?.apiKeySecretKey;

    if (apiKeySecretKey && payload.apiKey?.trim()) {
      await this.secretStorage.save(apiKeySecretKey, payload.apiKey.trim());
    }

    if (
      provider !== "ollama" &&
      provider !== "nvidia" &&
      !apiKeySecretKey
    ) {
      throw new Error("Custom providers need an API key.");
    }

    return {
      id,
      label: payload.label.trim() || id,
      provider,
      capabilities: payload.capabilities,
      status: "available",
      endpoint:
        endpoint ||
        (provider === "ollama" ? "http://localhost:11434" : undefined),
      apiKeySecretKey,
      timeoutMs: payload.timeoutSeconds
        ? payload.timeoutSeconds * 1000
        : provider === "ollama"
          ? 180_000
          : 60_000,
      maxTokens: payload.maxTokens,
      requestOptions:
        existingProfile?.provider === provider
          ? existingProfile.requestOptions
          : undefined,
    };
  }

  private async handleSettingsAction(
    action: SettingsAction,
    model?: {
      id: string;
      provider: string;
    },
  ): Promise<void> {
    if (action === "refreshSettings") {
      await this.postSettingsData();
      return;
    }

    if (action === "openModelSettings") {
      await vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "nextdev.models",
      );
      return;
    }

    const commandByAction: Partial<Record<SettingsAction, string>> = {
      addModel: "nextdev.addModel",
      editModel: "nextdev.editModel",
      removeModel: "nextdev.removeModel",
      testModels: "nextdev.testModels",
      setNvidiaApiKey: "nextdev.setNvidiaApiKey",
      testNvidia: "nextdev.testNvidia",
      testOllama: "nextdev.testOllama",
      navBrainIndex: "nextdev.navBrainIndex",
      navBrainBuildEmbeddings: "nextdev.navBrainBuildEmbeddings",
      navBrainStatus: "nextdev.navBrainStatus",
      navBrainSemanticSearch: "nextdev.navBrainSemanticSearch",
    };

    const command = commandByAction[action];

    if (command) {
      await vscode.commands.executeCommand(command, model);
      await this.postSettingsData();
    }
  }

  private async postSettingsData(): Promise<void> {
    const workspaceStorage = getNavBrainWorkspaceStorage(this.globalStorageUri);
    const navBrainStore = new NavBrainStore(workspaceStorage.storageUri);
    const index = await navBrainStore.load();
    const vectorIndex = await navBrainStore.loadVectors();
    const vectorState = await navBrainStore.getVectorState(index);
    const navBrainOptions = getNavBrainContextOptions();
    const models = getConfiguredModelProfiles();
    const contextOptions = getContextCondenserOptions();
    const activeContextModel = getContextCondenserProfile(
      models,
      contextOptions.model,
    );

    await this.panel?.webview.postMessage({
      type: "settingsData",
      data: {
        workspace: workspaceStorage.label,
        models: models.map((model) => ({
          id: model.id,
          label: model.label,
          provider: model.provider,
          capabilities: model.capabilities,
          endpoint: model.endpoint,
          status: model.status ?? "available",
          hasApiKey: Boolean(model.apiKeySecretKey),
          timeoutMs: model.timeoutMs,
          maxTokens: model.maxTokens,
        })),
        context: {
          ...contextOptions,
          activeModel: activeContextModel
            ? {
                id: activeContextModel.id,
                label: activeContextModel.label,
                provider: activeContextModel.provider,
              }
            : undefined,
        },
        navBrain: {
          enabled: navBrainOptions.enabled,
          embeddingModel: navBrainOptions.embeddingModel,
          maxChunks: navBrainOptions.maxChunks,
          maxCharsPerChunk: navBrainOptions.maxCharsPerChunk,
          chunkCount: index?.chunkCount ?? 0,
          fileCount: index?.fileCount,
          sourceChunkCount: index?.sourceChunkCount,
          docsChunkCount: index?.docsChunkCount,
          otherChunkCount: index?.otherChunkCount,
          indexedAt: index?.indexedAt,
          vectorState,
          vectorChunkCount: vectorIndex?.manifest.chunkIds.length ?? 0,
        },
      },
    });
  }

  private getHtml(webview: vscode.Webview): string {
    const codiconsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.extensionUri,
        "node_modules",
        "@vscode",
        "codicons",
        "dist",
        "codicon.css",
      ),
    );

    return `
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta
            http-equiv="Content-Security-Policy"
            content="default-src 'none'; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'unsafe-inline';"
          />

          <link
            href="${codiconsUri}"
            rel="stylesheet"
          />

          ${renderChatStyles()}
        </head>

        <body>
          <div class="settings-window">
            ${renderSettingsHub()}
          </div>

          ${renderSettingsPanelScript()}
        </body>
      </html>
    `;
  }
}
