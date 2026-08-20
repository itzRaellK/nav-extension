import * as vscode from "vscode";
import { renderChatStyles } from "./styles/chatStyles";
import { renderChatInput } from "./components/chatInput";
import { renderSettingsHub } from "./components/settingsHub";
import { renderChatInputScript } from "./scripts/chatInputScript";
import { SecretStorage } from "../core/secretStorage";
import { AIMessage } from "../providers/aiProvider";
import { ModelIntent, ModelRouter } from "../core/modelRouter";
import {
  getConfiguredModelProfiles,
  removeConfiguredModelProfile,
} from "../core/userModelSettings";
import { ModelProfile } from "../core/modelRegistry";
import { createAIProvider } from "../providers/providerFactory";
import { NavBrainContextProvider } from "../core/navBrain/navBrainContext";
import { getNavBrainContextOptions } from "../core/navBrain/navBrainContext";
import { NavBrainStore } from "../core/navBrain/navBrainStore";
import { getNavBrainWorkspaceStorage } from "../core/navBrain/navBrainWorkspaceStorage";
import {
  ContextCondenser,
  formatTranslatedContext,
} from "../core/context/contextCondenser";
import {
  PreparedContext,
  TranslatedContext,
} from "../core/context/contextTypes";

type ChatWebviewMessage =
  | {
      type: "ready";
    }
  | {
      type: "sendMessage";
      text: string;
    }
  | {
      type: "showChat";
    }
  | {
      type: "refreshSettings";
    }
  | {
      type: "settingsAction";
      action: SettingsAction;
      model?: {
        id: string;
        provider: string;
      };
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

export class ChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "nextdev.chatView";

  private readonly messages: AIMessage[] = [];
  private webviewView?: vscode.WebviewView;
  private isThinking = false;
  private chatSessionId = 0;
  private currentAbortController?: AbortController;
  private readonly modelRouter = new ModelRouter();
  private readonly contextCondenser: ContextCondenser;
  private translatedContext?: TranslatedContext;
  private activePanel: "chat" | "settings" = "chat";

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly secretStorage: SecretStorage,
    private readonly globalStorageUri: vscode.Uri,
  ) {
    this.contextCondenser = new ContextCondenser(secretStorage);
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.webviewView = webviewView;

    const webview = webviewView.webview;

    webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };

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

    webview.html = this.getHtml(webview, codiconsUri);

    webview.onDidReceiveMessage((message: ChatWebviewMessage) => {
      void this.handleWebviewMessage(message);
    });
  }

  startNewChat(): void {
    this.stopResponse();
    this.chatSessionId += 1;
    this.messages.length = 0;
    this.translatedContext = undefined;
    this.isThinking = false;

    void this.postToWebview({
      type: "showBootScreen",
    });

    void this.postToWebview({
      type: "replaceMessages",
      messages: this.messages,
    });

    void this.postToWebview({
      type: "setBusy",
      isBusy: false,
    });
  }

  stopResponse(): void {
    this.currentAbortController?.abort();
    this.currentAbortController = undefined;
  }

  async showSettings(): Promise<void> {
    this.activePanel = "settings";

    if (!this.webviewView) {
      await vscode.commands.executeCommand("nextdev.chatView.open");
      return;
    }

    await this.postSettingsData();
    await this.postToWebview({
      type: "showSettings",
    });
  }

  private async handleWebviewMessage(message: ChatWebviewMessage) {
    if (message.type === "ready") {
      await this.postToWebview({
        type: "replaceMessages",
        messages: this.messages,
      });

      await this.postToWebview({
        type: "setBusy",
        isBusy: this.isThinking,
      });

      if (this.activePanel === "settings") {
        await this.showSettings();
      }

      return;
    }

    if (message.type === "sendMessage") {
      await this.sendMessage(message.text);
    }

    if (message.type === "showChat") {
      this.activePanel = "chat";
      await this.postToWebview({
        type: "showChat",
      });
    }

    if (message.type === "refreshSettings") {
      await this.postSettingsData();
    }

    if (message.type === "settingsAction") {
      await this.handleSettingsAction(message.action, message.model);
    }
  }

  private async sendMessage(text: string): Promise<void> {
    const content = text.trim();

    if (!content || this.isThinking) {
      return;
    }

    const sessionId = this.chatSessionId;
    const userMessage: AIMessage = {
      role: "user",
      content,
    };

    this.messages.push(userMessage);

    await this.postToWebview({
      type: "appendMessage",
      message: userMessage,
    });

    this.isThinking = true;
    let selectedProfile: ModelProfile | undefined;
    const abortController = new AbortController();
    this.currentAbortController = abortController;

    try {
      const configuredProfiles = getConfiguredModelProfiles();
      const route = this.modelRouter.route(content, configuredProfiles);
      selectedProfile = route.profile;
      const provider = await createAIProvider(
        route.profile,
        this.secretStorage,
      );

      await this.postToWebview({
        type: "setBusy",
        isBusy: true,
        statusText: `Nav is thinking with ${route.profile.label}...`,
      });

      const navBrainContext = await this.getNavBrainContext(content);
      const preparedContext = await this.prepareContext(
        navBrainContext,
        abortController.signal,
      );
      const modelContext = preparedContext
        ? formatTranslatedContext(preparedContext.translatedContext)
        : navBrainContext;
      const response = await provider.chat({
        messages: [
          {
            role: "system",
            content: this.buildSystemPrompt(route.intent, modelContext),
          },
          ...(preparedContext?.recentMessages ?? this.messages),
        ],
        signal: abortController.signal,
      });

      if (sessionId !== this.chatSessionId) {
        return;
      }

      const assistantMessage: AIMessage = {
        role: "assistant",
        content: response.content,
      };

      this.messages.push(assistantMessage);

      await this.postToWebview({
        type: "appendMessage",
        message: assistantMessage,
      });
    } catch (error) {
      if (sessionId !== this.chatSessionId) {
        return;
      }

      const message = error instanceof Error ? error.message : "Unknown error.";

      if (message === "Request canceled.") {
        return;
      }

      await this.postToWebview({
        type: "showError",
        message,
      });

      await this.showModelError(message, selectedProfile);
    } finally {
      if (sessionId === this.chatSessionId) {
        this.isThinking = false;
        if (this.currentAbortController === abortController) {
          this.currentAbortController = undefined;
        }

        await this.postToWebview({
          type: "setBusy",
          isBusy: false,
        });
      }
    }
  }

  private async postToWebview(message: unknown): Promise<void> {
    await this.webviewView?.webview.postMessage(message);
  }

  private buildSystemPrompt(
    intent: ModelIntent,
    preparedContext: string | undefined,
  ): string {
    const basePrompt =
      "You are Nav, an AI programming assistant inside VS Code. The user is building and maintaining their own software project. Help with programming, architecture, debugging, refactoring, and implementation tasks. Be concise, practical, and specific.";
    const contextPrompt = preparedContext ? `\n\n${preparedContext}` : "";

    if (intent === "agent") {
      return `${basePrompt} Think like an agent: produce clear plans, identify required tools or file operations, and separate proposed actions from explanation.${contextPrompt}`;
    }

    if (intent === "coder") {
      return `${basePrompt} Prioritize correct code, small implementation steps, and concrete file-level guidance.${contextPrompt}`;
    }

    if (intent === "review") {
      return `${basePrompt} Review code like a senior engineer: lead with bugs, regressions, risks, and missing tests.${contextPrompt}`;
    }

    return `${basePrompt}${contextPrompt}`;
  }

  private async getNavBrainContext(
    content: string,
  ): Promise<string | undefined> {
    try {
      const workspaceStorage = getNavBrainWorkspaceStorage(this.globalStorageUri);
      const navBrainContextProvider = new NavBrainContextProvider(
        new NavBrainStore(workspaceStorage.storageUri),
      );

      return await navBrainContextProvider.getContext(content);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error.";
      console.warn(`NavBrain reference fallback: ${message}`);
      return undefined;
    }
  }

  private async prepareContext(
    repositoryReferences: string | undefined,
    signal: AbortSignal,
  ): Promise<PreparedContext | undefined> {
    try {
      const prepared = await this.contextCondenser.prepare({
        messages: this.messages,
        repositoryReferences,
        previousContext: this.translatedContext,
        signal,
      });

      if (prepared) {
        this.translatedContext = prepared.translatedContext;
      }

      return prepared;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error.";

      if (message === "Request canceled.") {
        throw error;
      }

      console.warn(`Nav context condenser fallback: ${message}`);
      return undefined;
    }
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

    if (action === "openModelSettings") {
      await vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "nextdev.models",
      );
      return;
    }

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
    const vectorState = await navBrainStore.getVectorState();
    const navBrainOptions = getNavBrainContextOptions();
    const models = getConfiguredModelProfiles();

    await this.postToWebview({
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
        })),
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

  private async showModelError(
    message: string,
    selectedProfile: ModelProfile | undefined,
  ): Promise<void> {
    if (!selectedProfile) {
      const action = await vscode.window.showErrorMessage(
        `Nav: ${message}`,
        "Add Model",
        "Open Settings",
      );

      if (action === "Add Model") {
        await vscode.commands.executeCommand("nextdev.addModel");
      }

      if (action === "Open Settings") {
        await vscode.commands.executeCommand(
          "workbench.action.openSettings",
          "nextdev.models",
        );
      }

      return;
    }

    const action = await vscode.window.showErrorMessage(
      `Nav: ${selectedProfile.label} failed. ${message}`,
      "Remove Model",
      "Open Settings",
      "Keep",
    );

    if (action === "Remove Model") {
      await removeConfiguredModelProfile(selectedProfile);
      vscode.window.showInformationMessage(
        `Nav model removed: ${selectedProfile.label}`,
      );
    }

    if (action === "Open Settings") {
      await vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "nextdev.models",
      );
    }
  }

  private getHtml(webview: vscode.Webview, codiconsUri: vscode.Uri): string {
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
          <div class="chat-shell">
            <section
              id="boot-screen"
              class="boot-screen"
              aria-label="Nav is linking system"
            >
              <div class="boot-screen__content">
                <div class="boot-screen__title">Nav.</div>
                <div class="boot-screen__subtitle">linking system</div>

                <div
                  class="boot-loader"
                  aria-hidden="true"
                >
                  <span class="boot-loader__dot"></span>
                  <span class="boot-loader__dot"></span>
                  <span class="boot-loader__dot"></span>
                  <span class="boot-loader__dot"></span>
                  <span class="boot-loader__dot"></span>
                  <span class="boot-loader__dot"></span>
                  <span class="boot-loader__dot"></span>
                </div>
              </div>
            </section>

            <main
              id="chat-messages"
              class="chat-messages"
              aria-live="polite"
            ></main>

            <div
              id="chat-status"
              class="chat-status"
              hidden
            ></div>

            ${renderChatInput()}
            ${renderSettingsHub()}
          </div>
          
          ${renderChatInputScript()}
        </body>
      </html>
    `;
  }
}
