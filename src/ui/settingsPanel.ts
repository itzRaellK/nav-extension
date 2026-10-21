import * as vscode from "vscode";
import { SecretStorage } from "../core/secretStorage";
import {
  getProviderApiKeySecretKey,
  saveProviderApiKey,
} from "../core/providerApiKeys";
import {
  getConfiguredModelProfiles,
  saveConfiguredModelProfiles,
  UserModelProfile,
} from "../core/userModelSettings";
import {
  getFastProviderRequestDefaults,
  mergeRequestOptionDefaults,
} from "../core/modelRequestPolicy";
import { ModelCapability } from "../core/modelRegistry";
import { resolveModelContextWindow } from "../core/modelContextWindow";
import { getNavBrainContextOptions } from "../core/navBrain/navBrainContext";
import {
  formatNavBrainEmbeddingProfile,
  getNavBrainEmbeddingProfile,
} from "../core/navBrain/navBrainEmbeddingProfiles";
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
import {
  AgentSettings,
  getAgentSettings,
  saveAgentSettings as saveAgentSettingsConfig,
} from "../core/agent/agentSettings";
import { getCoreAgentToolContracts } from "../core/agent/agentToolContracts";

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
    }
  | {
      type: "saveAgentSettings";
      settings: AgentSettings;
    };

type SettingsAction =
  | "addModel"
  | "editModel"
  | "removeModel"
  | "toggleModelStatus"
  | "testModels"
  | "setProviderApiKey"
  | "setNvidiaApiKey"
  | "testNvidia"
  | "testOllama"
  | "navBrainIndex"
  | "navBrainBuildEmbeddings"
  | "navBrainStatus"
  | "navBrainSemanticSearch"
  | "navBrainClearStorage"
  | "openModelSettings"
  | "refreshSettings";

interface EditableModelPayload {
  id: string;
  label: string;
  provider: string;
  endpoint?: string;
  apiKey?: string;
  capabilities: ModelCapability[];
  status?: "available" | "unavailable";
  timeoutSeconds?: number;
  contextWindow?: number;
  maxTokens?: number;
  subtaskContextWindow?: number;
  subtaskMaxOutputTokens?: number;
  subtaskMaxSteps?: number;
  subtaskMaxArtifacts?: number;
  requestOptionsJson?: string;
}

function parseRequestOptionsJson(
  value: string | undefined,
): Record<string, unknown> | undefined {
  const trimmed = value?.trim();

  if (!trimmed) {
    return undefined;
  }

  const parsed = JSON.parse(trimmed) as unknown;

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Request options must be a JSON object.");
  }

  return parsed as Record<string, unknown>;
}

function parseOptionalInteger(
  value: number | undefined,
  label: string,
  minimum: number,
  maximum: number,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label} must be an integer from ${minimum} to ${maximum}.`);
  }

  return value;
}

function buildAgentSubtaskBudget(payload: EditableModelPayload) {
  const budget = {
    contextWindow: parseOptionalInteger(
      payload.subtaskContextWindow,
      "Child context window",
      2_048,
      1_048_576,
    ),
    maxOutputTokens: parseOptionalInteger(
      payload.subtaskMaxOutputTokens,
      "Child max output tokens",
      256,
      65_536,
    ),
    maxSteps: parseOptionalInteger(
      payload.subtaskMaxSteps,
      "Child max steps",
      1,
      64,
    ),
    maxArtifactsPerTask: parseOptionalInteger(
      payload.subtaskMaxArtifacts,
      "Artifacts per child",
      1,
      12,
    ),
  };

  return Object.values(budget).some((value) => value !== undefined)
    ? budget
    : undefined;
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
      "nav.settings",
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
      return;
    }

    if (message.type === "saveAgentSettings") {
      await this.saveAgentSettings(message.settings);
    }
  }

  private async saveAgentSettings(settings: AgentSettings): Promise<void> {
    try {
      if (
        !settings.verifier.includeGitDiff &&
        !settings.verifier.includeDiagnostics &&
        !settings.verifier.includePreview &&
        !settings.verifier.includeTests
      ) {
        throw new Error("Enable at least one verifier check.");
      }

      await saveAgentSettingsConfig(settings);
      await this.postSettingsData();
      await this.panel?.webview.postMessage({
        type: "agentSettingsSaved",
        settings: getAgentSettings(),
      });
    } catch (error) {
      await this.panel?.webview.postMessage({
        type: "settingsError",
        message:
          error instanceof Error
            ? error.message
            : "Unable to save agent settings.",
      });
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
    const parsedRequestOptions = parseRequestOptionsJson(payload.requestOptionsJson);
    const requestOptions = mergeRequestOptionDefaults(
      parsedRequestOptions,
      getFastProviderRequestDefaults(provider, id),
    );
    const apiKeySecretKey =
      provider !== "ollama"
        ? existingProfile?.apiKeySecretKey ?? getProviderApiKeySecretKey(provider)
        : undefined;

    if (apiKeySecretKey && payload.apiKey?.trim()) {
      await saveProviderApiKey(
        this.secretStorage,
        provider,
        payload.apiKey.trim(),
        apiKeySecretKey,
      );
    }

    if (provider !== "ollama" && !apiKeySecretKey) {
      throw new Error("Custom providers need an API key.");
    }

    return {
      id,
      label: payload.label.trim() || id,
      provider,
      capabilities: payload.capabilities,
      status: payload.status === "unavailable" ? "unavailable" : "available",
      endpoint:
        endpoint ||
        (provider === "ollama" ? "http://localhost:11434" : undefined),
      apiKeySecretKey,
      timeoutMs: payload.timeoutSeconds
        ? payload.timeoutSeconds * 1000
        : provider === "ollama"
          ? 180_000
          : 60_000,
      contextWindow: payload.contextWindow,
      maxTokens: payload.maxTokens,
      agentSubtaskBudget: buildAgentSubtaskBudget(payload),
      requestOptions,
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
        "nav.models",
      );
      return;
    }

    const commandByAction: Partial<Record<SettingsAction, string>> = {
      addModel: "nav.addModel",
      editModel: "nav.editModel",
      removeModel: "nav.removeModel",
      toggleModelStatus: "nav.toggleModelStatus",
      testModels: "nav.testModels",
      setProviderApiKey: "nav.setProviderApiKey",
      setNvidiaApiKey: "nav.setNvidiaApiKey",
      testNvidia: "nav.testNvidia",
      testOllama: "nav.testOllama",
      navBrainIndex: "nav.navBrainIndex",
      navBrainBuildEmbeddings: "nav.navBrainBuildEmbeddings",
      navBrainStatus: "nav.navBrainStatus",
      navBrainSemanticSearch: "nav.navBrainSemanticSearch",
      navBrainClearStorage: "nav.navBrainClearStorage",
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
    const activeEmbeddingProfile = getNavBrainEmbeddingProfile(models);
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
          hasApiKey: model.provider !== "ollama",
          timeoutMs: model.timeoutMs,
          contextWindow: model.contextWindow,
          effectiveContextWindow: resolveModelContextWindow(model),
          maxTokens: model.maxTokens,
          agentSubtaskBudget: model.agentSubtaskBudget,
          requestOptions: mergeRequestOptionDefaults(
            model.requestOptions,
            getFastProviderRequestDefaults(model.provider, model.id),
          ),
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
        agent: getAgentSettings(),
        agentToolContracts: getCoreAgentToolContracts(),
        navBrain: {
          enabled: navBrainOptions.enabled,
          embeddingModel: formatNavBrainEmbeddingProfile(activeEmbeddingProfile),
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
        "resources",
        "codicons",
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
