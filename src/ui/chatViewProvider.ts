import * as vscode from "vscode";
import { renderChatStyles } from "./styles/chatStyles";
import { renderChatInput } from "./components/chatInput";
import { renderSettingsHub } from "./components/settingsHub";
import { renderChatInputScript } from "./scripts/chatInputScript";
import { formatDurationMs } from "./scripts/activityTiming";
import { SecretStorage } from "../core/secretStorage";
import {
  ConversationInfo,
  ConversationStore,
} from "../core/conversations/conversationStore";
import { AIMessage, isAIProviderError } from "../providers/aiProvider";
import {
  AgentRoleRoutes,
  ModelIntent,
  ModelRoute,
  ModelRouter,
  ModelRuntimePreference,
  ModelSelection,
} from "../core/modelRouter";
import {
  getConfiguredModelProfiles,
  removeConfiguredModelProfile,
} from "../core/userModelSettings";
import { ModelProfile } from "../core/modelRegistry";
import { resolveModelContextWindow } from "../core/modelContextWindow";
import { createAIProvider } from "../providers/providerFactory";
import { NavBrainContextProvider } from "../core/navBrain/navBrainContext";
import { getNavBrainContextOptions } from "../core/navBrain/navBrainContext";
import {
  formatNavBrainEmbeddingProfile,
  getNavBrainEmbeddingProfile,
} from "../core/navBrain/navBrainEmbeddingProfiles";
import { NavBrainStore } from "../core/navBrain/navBrainStore";
import { getNavBrainWorkspaceStorage } from "../core/navBrain/navBrainWorkspaceStorage";
import {
  ContextCondenser,
  getContextCondenserOptions,
  getContextCondenserProfile,
  saveContextCondenserOptions,
} from "../core/context/contextCondenser";
import { ContextCondenserLog } from "../core/context/contextCondenserLog";
import { decideContextCondensation } from "../core/context/contextCondenserPolicy";
import { selectUncoveredMessages } from "../core/context/contextCondenserText";
import { chatWithStream } from "../providers/chatWithStream";
import { buildNavRunRecord, NavRunLog } from "../core/agent/navRunLog";
import {
  composeConversationModelContext,
  getCondenserRepositoryReferences,
  clipRepositoryReferences,
  getRepositoryContextPolicy,
} from "../core/context/conversationModelContext";
import {
  ContextPreparationResult,
  ContextCondenserOptions,
  TranslatedContext,
} from "../core/context/contextTypes";
import {
  buildContextCompositionDiagnostic,
  ContextCompositionDiagnostic,
  formatContextCompositionDiagnostic,
} from "../core/context/contextSources";
import { ContextOrchestrator } from "../core/context/contextOrchestrator";
import { classifyContextCondenserFailure, formatContextCondenserFailure } from "../core/context/contextCondenserFailure";
import {
  resolveWorkspaceAttachments,
  WorkspaceAttachment,
} from "../core/workspaceAttachments";
import {
  AgentActivity,
  AgentActivityKind,
  AgentActivityStatus,
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentAutonomyPreset,
  AgentRunMetrics,
  AgentRunResult,
  AgentUndoAction,
} from "../core/agent/agentTypes";
import { executeAgentUndo } from "../core/agent/agentUndo";
import { formatAgentFailureMessage } from "../core/agent/agentFailure";
import {
  AgentConversationRunFailedError,
  AgentConversationRunResult,
  AgentConversationRunner,
} from "../core/agent/agentConversationRunner";
import { AgentSubtaskStateStore } from "../core/agent/agentSubtaskStore";
import { isAgentDecisionFormatErrorMessage } from "../core/agent/jsonAgentTurnDriver";
import {
  AgentRunHistorySnapshot,
  buildAgentRunHistorySnapshot,
} from "../core/agent/agentRunHistory";
import { AgentReviewReport } from "../core/agent/agentReviewer";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import { AgentVerificationReport } from "../core/agent/agentVerifier";
import {
  AgentSettings,
  getAgentSettings,
  saveAgentSettings as saveAgentSettingsConfig,
} from "../core/agent/agentSettings";
import { getCoreAgentToolContracts } from "../core/agent/agentToolContracts";
import { getCurrentDatePrompt } from "../core/agent/agentPromptTime";
import { createBrowserTools } from "../core/agent/tools/browserTools";
import { createDiagnosticsTools } from "../core/agent/tools/diagnosticsTools";
import { createGitTools } from "../core/agent/tools/gitTools";
import {
  createNavBrainTools,
  createVsCodeNavBrainReferenceHost,
} from "../core/agent/tools/navBrainTools";
import { createTerminalTools } from "../core/agent/tools/terminalTools";
import { createTestTools } from "../core/agent/tools/testTools";
import { createVscodeLanguageModelTools } from "../core/agent/tools/vscodeLanguageModelToolAdapter";
import { createWebTools } from "../core/agent/tools/webTools";
import { createRunReportTools } from "../core/agent/tools/runReportTools";
import { createWorkspaceReadTools } from "../core/agent/tools/workspaceReadTools";
import {
  createVsCodeWorkspacePatchHost,
  createWorkspaceWriteTools,
} from "../core/agent/tools/workspaceWriteTools";
import {
  ComposerMode,
  resolveConversationWorkflow,
  resolveRoutedIntent,
} from "../core/conversationWorkflow";
import { parseConversationModeHint } from "../core/conversationModeHints";
import { ConversationPerformanceTrace } from "../core/performance/conversationPerformance";
import {
  getIntentOrchestratorProfiles,
  IntentOrchestrator,
} from "../core/intentOrchestrator";
import {
  formatProjectMemoryContext,
  ProjectMemoryStore,
} from "../core/projectMemory/projectMemory";
import { getProjectMemoryWorkspaceStorage } from "../core/projectMemory/projectMemoryWorkspaceStorage";
import { getResponseLanguageInstruction } from "../core/responseLanguage";
import { ShadowDocumentProvider } from "../core/shadow/shadowDocumentProvider";
import {
  createShadowCodeDraft,
  ShadowCodeDraft,
} from "../core/shadow/shadowRunner";
import { formatShadowResponse } from "../core/shadow/shadowTutor";
import {
  createShadowWebContext,
  shouldRequestExternalDocumentation,
} from "../core/shadow/shadowWebContext";

type ChatMessage = AIMessage & {
  attachments?: WorkspaceAttachment[];
};

type ChatWebviewMessage =
  | {
      type: "ready";
    }
  | {
      type: "sendMessage";
      text: string;
      mode?: ComposerMode;
      autonomy?: AgentAutonomyPreset;
      model?: ModelSelection;
      runtimePreference?: ModelRuntimePreference;
      attachments?: WorkspaceAttachment[];
    }
  | {
      type: "stopResponse";
    }
  | {
      type: "pickWorkspaceItems";
    }
  | {
      type: "resolveWorkspaceItems";
      values: string[];
    }
  | {
      type: "approvalDecision";
      id: string;
      decision: AgentApprovalDecision;
    }
  | {
      type: "undoLastAgentRun";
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

const STREAM_POST_INTERVAL_MS = 80;

export class ChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "nav.chatView";

  private readonly messages: ChatMessage[] = [];
  private webviewView?: vscode.WebviewView;
  private isThinking = false;
  private chatSessionId = 0;
  private currentAbortController?: AbortController;
  private currentRunCancel?: () => Promise<void>;
  private readonly modelRouter = new ModelRouter();
  private readonly contextCondenser: ContextCondenser;
  private readonly pendingAgentApprovals = new Map<
    string,
    (decision: AgentApprovalDecision) => void
  >();
  private translatedContext?: TranslatedContext;
  private translatedContextMessageCount = 0;
  /** Settles to the open conversation; unset until its first message. */
  private conversationId?: Promise<string>;
  private conversationRestored = false;
  private backgroundContextTimer?: NodeJS.Timeout;
  private backgroundContextAbortController?: AbortController;
  private activePanel: "chat" | "settings" = "chat";
  private lastAgentUndoPlan?: {
    runId: string;
    actions: AgentUndoAction[];
  };

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly secretStorage: SecretStorage,
    private readonly globalStorageUri: vscode.Uri,
    private readonly shadowDocuments: ShadowDocumentProvider,
    private readonly runLog: NavRunLog,
    private readonly conversations: ConversationStore,
  ) {
    const condenserLog = new ContextCondenserLog(
      vscode.Uri.joinPath(
        globalStorageUri,
        "diagnostics",
        "context-condenser.jsonl",
      ).fsPath,
    );
    this.contextCondenser = new ContextCondenser(
      secretStorage,
      (record) => condenserLog.append(record),
    );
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
        "resources",
        "codicons",
        "codicon.css",
      ),
    );

    webview.html = this.getHtml(webview, codiconsUri);

    webview.onDidReceiveMessage((message: ChatWebviewMessage) => {
      void this.handleWebviewMessage(message);
    });

    void vscode.commands.executeCommand(
      "setContext",
      "nav.chatBusy",
      this.isThinking,
    );
  }

  startNewChat(): void {
    this.stopResponse();
    this.chatSessionId += 1;
    this.messages.length = 0;
    this.conversationId = undefined;
    this.conversationRestored = true;
    this.translatedContext = undefined;
    this.translatedContextMessageCount = 0;
    this.isThinking = false;
    this.lastAgentUndoPlan = undefined;
    void vscode.commands.executeCommand("setContext", "nav.chatBusy", false);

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

  listConversations(): Promise<ConversationInfo[]> {
    return this.conversations.list();
  }

  async openConversation(id: string): Promise<void> {
    this.startNewChat();
    await this.loadConversation(id);
    await this.postToWebview({
      type: "replaceMessages",
      messages: this.messages,
    });
  }

  renameConversation(id: string, title: string): Promise<void> {
    return this.conversations.rename(id, title);
  }

  async deleteConversation(id: string): Promise<void> {
    const isOpen = await this.conversationId?.catch(() => undefined) === id;
    await this.conversations.delete(id);
    if (isOpen) {
      this.startNewChat();
    }
  }

  private async restoreLatestConversation(): Promise<void> {
    if (this.conversationRestored) {
      return;
    }
    this.conversationRestored = true;
    const [latest] = await this.conversations.list();
    if (latest) {
      await this.loadConversation(latest.id);
    }
  }

  private async loadConversation(id: string): Promise<void> {
    const sessionId = this.chatSessionId;
    const { messages } = await this.conversations.read(id);
    // A message sent while reading belongs to a new conversation.
    if (sessionId !== this.chatSessionId || this.messages.length) {
      return;
    }
    this.messages.push(...messages.map(({ role, content, attachments }) => ({
      role,
      content,
      attachments,
    })));
    this.conversationId = Promise.resolve(id);
  }

  /** A failed write must not cost the user the reply on screen. */
  private persistMessage(message: ChatMessage, model?: string): void {
    const opening = this.conversationId ??= this.conversations
      .create(message.content)
      .then((info) => info.id);
    void opening
      .then((id) => this.conversations.append(id, { ...message, model }))
      .catch((error: unknown) => {
        if (this.conversationId === opening) {
          this.conversationId = undefined;
        }
        console.warn("Nav could not save the conversation.", error);
      });
  }

  stopResponse(): void {
    const wasThinking = this.isThinking;
    const cancelRun = this.currentRunCancel;

    this.currentAbortController?.abort();
    this.currentAbortController = undefined;
    this.currentRunCancel = undefined;
    this.cancelBackgroundContextRollup();
    this.denyPendingAgentApprovals();

    if (!wasThinking) {
      void this.postToWebview({
        type: "setBusy",
        isBusy: false,
      });
      return;
    }

    this.chatSessionId += 1;
    this.isThinking = false;

    void vscode.commands.executeCommand("setContext", "nav.chatBusy", false);
    void this.postToWebview({
      type: "setBusy",
      isBusy: false,
    });
    void cancelRun?.();
  }

  async undoLastAgentRun(): Promise<void> {
    if (this.isThinking) {
      void vscode.window.showInformationMessage(
        "Nav is still working. Stop or wait before undoing the last agent run.",
      );
      return;
    }

    const undoPlan = this.lastAgentUndoPlan;

    if (!undoPlan?.actions.length) {
      void vscode.window.showInformationMessage(
        "No agent undo plan is available for the current chat.",
      );
      return;
    }

    try {
      const result = await executeAgentUndo({
        actions: undoPlan.actions,
        host: createVsCodeWorkspacePatchHost(),
        requestApproval: async (request) => {
          const selected = await vscode.window.showWarningMessage(
            request.title,
            {
              modal: true,
              detail: `${request.description}\n\n${request.details ?? ""}`,
            },
            "Undo Changes",
          );

          return selected === "Undo Changes" ? "approved" : "denied";
        },
      });

      if (result.applied > 0) {
        this.lastAgentUndoPlan = undefined;
      }

      void vscode.window.showInformationMessage(result.content);
    } catch (error) {
      void vscode.window.showErrorMessage(
        error instanceof Error ? error.message : "Agent undo failed.",
      );
    }
  }

  async showSettings(): Promise<void> {
    this.activePanel = "settings";

    if (!this.webviewView) {
      await vscode.commands.executeCommand("nav.chatView.open");
      return;
    }

    await this.postSettingsData();
    await this.postToWebview({
      type: "showSettings",
    });
  }

  private async handleWebviewMessage(message: ChatWebviewMessage) {
    if (message.type === "ready") {
      await this.restoreLatestConversation().catch((error: unknown) => {
        console.warn("Nav could not restore the conversation.", error);
      });
      await this.postToWebview({
        type: "replaceMessages",
        messages: this.messages,
      });

      await this.postToWebview({
        type: "setBusy",
        isBusy: this.isThinking,
      });

      await this.postChatControlsData();

      if (this.activePanel === "settings") {
        await this.showSettings();
      }

      return;
    }

    if (message.type === "sendMessage") {
      await this.sendMessage(
        message.text,
        message.mode ?? "auto",
        message.autonomy ?? getAgentSettings().defaultAutonomy,
        message.model,
        message.runtimePreference ?? "any",
        message.attachments ?? [],
      );
    }

    if (message.type === "stopResponse") {
      this.stopResponse();
      return;
    }

    if (message.type === "pickWorkspaceItems") {
      await this.pickWorkspaceItems();
    }

    if (message.type === "resolveWorkspaceItems") {
      await this.resolveAndPostWorkspaceItems(message.values);
    }

    if (message.type === "approvalDecision") {
      this.resolveAgentApproval(message.id, message.decision);
    }

    if (message.type === "undoLastAgentRun") {
      await this.undoLastAgentRun();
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

    if (message.type === "saveContextSettings") {
      await this.saveContextSettings(message.settings);
    }

    if (message.type === "saveAgentSettings") {
      await this.saveAgentSettings(message.settings);
    }
  }

  private async sendMessage(
    text: string,
    mode: ComposerMode = "auto",
    autonomy: AgentAutonomyPreset = getAgentSettings().defaultAutonomy,
    model?: ModelSelection,
    runtimePreference: ModelRuntimePreference = "any",
    requestedAttachments: WorkspaceAttachment[] = [],
  ): Promise<void> {
    if (this.isThinking) {
      return;
    }

    this.cancelBackgroundContextRollup();
    const attachments = await resolveWorkspaceAttachments(
      requestedAttachments.map((attachment) => attachment.uri),
    );
    const content = text.trim() || (attachments.length
      ? "Analyze the attached repository items."
      : "");

    if (!content || this.isThinking) {
      return;
    }

    const modeHint = parseConversationModeHint(content);
    const workflowContent = modeHint.content || content;
    const effectiveMode = modeHint.mode ?? mode;
    const sessionId = this.chatSessionId;
    const userMessage: ChatMessage = {
      role: "user",
      content,
      attachments: attachments.length ? attachments : undefined,
    };

    this.messages.push(userMessage);
    this.persistMessage(userMessage);

    await this.postToWebview({
      type: "appendMessage",
      message: userMessage,
    });

    this.isThinking = true;
    await vscode.commands.executeCommand("setContext", "nav.chatBusy", true);
    let selectedProfile: ModelProfile | undefined;
    let agentRuntimeStarted = false;
    let activeActivity: AgentActivity | undefined;
    let activitySequence = 0;
    let activityRunFinished = false;
    const runStartedAtMs = Date.now();
    let runErrorMessage: string | undefined;
    const activityRunId = `chat-${sessionId}-${Date.now()}`;
    const performanceTrace = new ConversationPerformanceTrace(activityRunId);
    let performanceStatus: "completed" | "failed" | "canceled" = "canceled";
    let completedSuccessfully = false;
    let selectedWorkflow: "chat" | "agent" | "shadow" | undefined;
    let contextStrategy: ContextPreparationResult["strategy"] = "literal";
    let contextReason: ContextPreparationResult["reason"] | undefined;
    let contextCacheHit = false;
    let contextDiagnostic: ContextCompositionDiagnostic | undefined;
    let navBrainRequested = false;
    let agentObservationContext: string | undefined;
    let agentMetrics: AgentRunMetrics | undefined;
    let agentRunStatus: AgentRunResult["status"] | undefined;
    let agentFailure: AgentRunResult["failure"] | undefined;
    let agentRunHistory: AgentRunHistorySnapshot | undefined;
    let tokenMetricsSupported: boolean | undefined;
    let verificationReport: AgentVerificationReport | undefined;
    let reviewReport: AgentReviewReport | undefined;
    const abortController = new AbortController();
    this.currentAbortController = abortController;
    const isCurrentRun = () =>
      sessionId === this.chatSessionId &&
      this.currentAbortController === abortController;

    const finishActivity = async (
      status: Extract<AgentActivityStatus, "completed" | "failed">,
      detail?: string,
      force = false,
    ) => {
      if (!force && !isCurrentRun()) {
        return;
      }

      if (activityRunFinished) {
        return;
      }

      if (!activeActivity || activeActivity.status !== "running") {
        return;
      }

      activeActivity = {
        ...activeActivity,
        status,
        detail: detail ?? activeActivity.detail,
        completedAt: new Date().toISOString(),
      };
      await this.postToWebview({
        type: "activityUpdate",
        activity: activeActivity,
      });
    };
    const startActivity = async (
      kind: AgentActivityKind,
      label: string,
      force = false,
    ) => {
      if (!force && !isCurrentRun()) {
        return;
      }

      if (activityRunFinished) {
        return;
      }

      await finishActivity("completed");
      activitySequence += 1;
      activeActivity = {
        id: `${activityRunId}-${activitySequence}`,
        runId: activityRunId,
        kind,
        status: "running",
        label,
        startedAt: new Date().toISOString(),
      };
      await this.postToWebview({
        type: "activityUpdate",
        activity: activeActivity,
      });
    };
    const finishActivityRun = async (
      status: "completed" | "failed" | "canceled",
      force = false,
    ) => {
      if (!force && !isCurrentRun()) {
        return;
      }

      if (activityRunFinished) {
        return;
      }

      activityRunFinished = true;
      performanceStatus = status;
      await this.postToWebview({
        type: "activityRunFinished",
        runId: activityRunId,
        status,
      });
    };
    const cancelCurrentRun = async () => {
      await finishActivity("failed", "Interrompido pelo usuário", true);
      await finishActivityRun("canceled", true);
    };
    this.currentRunCancel = cancelCurrentRun;

    await this.postToWebview({
      type: "activityRunStarted",
      runId: activityRunId,
      label: "Nav está trabalhando",
    });
    await this.postToWebview({
      type: "setBusy",
      isBusy: true,
      statusText: "Nav is working...",
    });

    try {
      await startActivity("routing", "Selecionando o modelo para a tarefa…");
      performanceTrace.start("routing");
      const configuredProfiles = getConfiguredModelProfiles();
      const detectedIntent = await this.orchestrateIntent(
        workflowContent,
        configuredProfiles,
        effectiveMode,
        runtimePreference,
        abortController.signal,
      );
      const routedIntent = resolveRoutedIntent(effectiveMode, detectedIntent);
      let routes = this.modelRouter.routes(
        routedIntent,
        configuredProfiles,
        model,
        runtimePreference,
      );
      let route = routes[0];
      const workflow = resolveConversationWorkflow(effectiveMode, route.intent);
      const agentRoleRoutes = workflow === "agent"
        ? this.modelRouter.agentRoleRoutes(
          configuredProfiles,
          model,
          runtimePreference,
        )
        : undefined;

      if (agentRoleRoutes) {
        routes = agentRoleRoutes.executorRoutes;
        route = routes[0];
      }

      selectedWorkflow = workflow;
      selectedProfile = route.profile;
      performanceTrace.finishStage("routing");
      const agentRoleDetail = agentRoleRoutes
        ? formatAgentRoleRoutes(agentRoleRoutes)
        : undefined;
      if (agentRoleDetail) {
        console.info(`[Nav agent roles] ${agentRoleDetail}`);
      }
      await finishActivity(
        "completed",
        `${route.profile.label} · ${workflow}${
          effectiveMode === "auto" ? " (auto)" : ""
        }${routes.length > 1 ? ` · ${routes.length - 1} fallback(s)` : ""}`,
      );

      const contextBundle = await new ContextOrchestrator({
        getNavBrainContext: (query) => this.getNavBrainContext(query),
        getProjectMemoryContext: (options) =>
          this.getProjectMemoryContext(options),
        startStage: startActivity,
        finishStage: (detail) => finishActivity("completed", detail),
        measure: (stage, task) => performanceTrace.measure(stage, task),
      }).prepare({
        content: workflowContent,
        intent: route.intent,
        attachments,
        includeRepoMap: workflow === "agent" || workflow === "shadow",
        deferNavBrainToTools: workflow === "agent",
        signal: abortController.signal,
      });
      navBrainRequested = contextBundle.navBrainRequested;
      const repositoryReferenceSources = contextBundle.sources;
      const repositoryReferences = workflow === "agent"
        ? contextBundle.repositoryReferences
        : clipRepositoryReferences(
          contextBundle.repositoryReferences,
          resolveModelContextWindow(route.profile).contextWindow,
        );
      await startActivity("context", "Preparando o contexto da conversa…");
      const repositoryPolicy = getRepositoryContextPolicy(workflow);
      const contextPreparation = await performanceTrace.measure(
        "context",
        () => this.prepareContext(
          getCondenserRepositoryReferences(
            repositoryPolicy,
            repositoryReferences,
          ),
          abortController.signal,
          { contextWindow: resolveModelContextWindow(route.profile).contextWindow },
        ),
      );
      const preparedContext = contextPreparation.preparedContext;
      contextStrategy = contextPreparation.strategy;
      contextReason = contextPreparation.reason;
      contextCacheHit = Boolean(contextPreparation.cacheHit);
      let modelContext = composeConversationModelContext({
        policy: repositoryPolicy,
        translatedContext: preparedContext?.translatedContext ??
          this.translatedContext,
        repositoryReferences,
        condensed: Boolean(preparedContext),
      });
      contextDiagnostic = buildContextCompositionDiagnostic({
        sources: repositoryReferenceSources,
        repositoryReferences,
        modelContext,
        preparation: contextPreparation,
      });
      console.info(
        `[Nav context] ${formatContextCompositionDiagnostic(contextDiagnostic)}`,
      );
      await finishActivity(
        "completed",
        preparedContext
          ? `Contexto condensado com ${preparedContext.condenserProfile.label}`
          : getLiteralContextDetail(contextPreparation.reason, contextPreparation.failure),
      );
      const recentMessages = contextPreparation.recentMessages
        .map(({ role, content }) => ({ role, content }));
      let responseContent: string;

      if (workflow === "agent") {
        agentRuntimeStarted = true;
        const agentSettings = getAgentSettings();
        const agentTools = new AgentToolRegistry([
          ...createNavBrainTools(
            createVsCodeNavBrainReferenceHost(this.globalStorageUri),
          ),
          ...createWorkspaceReadTools(),
          ...createWorkspaceWriteTools(),
          ...createTerminalTools(),
          ...createTestTools(),
          ...createGitTools(),
          ...createDiagnosticsTools(),
          ...createRunReportTools({
            logPath: this.runLog.filePath,
            workspace: vscode.workspace.name ?? "no-workspace",
            read: () => this.runLog.read(),
            writeReport: (markdown) => this.runLog.writeReport(markdown),
          }),
          ...createBrowserTools(),
          ...(agentSettings.web.enabled
            ? createWebTools(agentSettings.web)
            : []),
          ...(agentSettings.enableVscodeLmTools
            ? createVscodeLanguageModelTools()
            : []),
        ]);
        const agentFallbackOutput = await this.runAgentWithModelFallback({
          routes,
          plannerRoute: agentRoleRoutes?.plannerRoute,
          reviewerRoute: agentRoleRoutes?.reviewerRoute,
          runId: activityRunId,
          goal: workflowContent,
          tools: agentTools,
          modelContext,
          recentMessages,
          autonomy,
          signal: abortController.signal,
          performanceTrace,
          verifierPolicy: agentSettings.verifier,
          onActivity: async (activity) => {
            if (!isCurrentRun() || activityRunFinished) {
              return;
            }

            // Exploration, planning and corrections run under their own ids.
            await this.postToWebview({
              type: "activityUpdate",
              activity: { ...activity, runId: activityRunId },
            });
          },
          startActivity,
          finishActivity,
          requestApproval: (request) =>
            this.requestAgentApproval(
              { ...request, runId: activityRunId },
              abortController.signal,
            ),
          subtaskStateStore: new AgentSubtaskStateStore(
            vscode.Uri.joinPath(this.globalStorageUri, "agent-subtasks"),
          ),
          publishPlan: async (plan) => {
            if (!isCurrentRun() || activityRunFinished) {
              return;
            }

            await this.postToWebview({
              type: "agentPlanReady",
              runId: activityRunId,
              plan,
            });
          },
        });
        const agentOutput = agentFallbackOutput.output;
        selectedProfile = agentFallbackOutput.profile;
        tokenMetricsSupported = agentFallbackOutput.tokenMetricsSupported;
        agentRunStatus = agentOutput.status;
        agentMetrics = agentOutput.metrics;
        agentFailure = agentOutput.result.failure;
        verificationReport = agentOutput.verification;
        reviewReport = agentOutput.review;
        this.lastAgentUndoPlan = agentOutput.result.undoPlan.length
          ? {
              runId: agentOutput.result.runId,
              actions: agentOutput.result.undoPlan,
            }
          : undefined;
        agentObservationContext = agentOutput.observationContext;
        await this.recordProjectMemory(
          content,
          agentOutput.result,
          autonomy,
          agentOutput.verification,
          agentOutput.review,
        );
        responseContent = agentOutput.responseContent;
        agentRunHistory = agentOutput.history;
      } else if (workflow === "shadow") {
        if (shouldRequestExternalDocumentation(workflowContent)) {
          await startActivity("retrieval", "Buscando documentacao externa...");
          const agentSettings = getAgentSettings();
          let approvalSequence = 0;
          const shadowWebContext = await performanceTrace.measure(
            "retrieval",
            () => createShadowWebContext({
              goal: workflowContent,
              policy: agentSettings.web,
              runId: activityRunId,
              signal: abortController.signal,
              requestApproval: (prompt) => {
                approvalSequence += 1;
                return this.requestAgentApproval({
                  ...prompt,
                  id: `${activityRunId}-shadow-web-${approvalSequence}`,
                  runId: activityRunId,
                }, abortController.signal);
              },
            }),
          );

          modelContext = [
            modelContext,
            shadowWebContext
              ? `Shadow external documentation context:\n${shadowWebContext}`
              : undefined,
          ]
            .filter((value): value is string => Boolean(value))
            .join("\n\n") || undefined;
          await finishActivity(
            "completed",
            shadowWebContext
              ? "Documentacao externa anexada ao Shadow"
              : "Sem documentacao externa adicional",
          );
        }

        let draft: ShadowCodeDraft | undefined;
        let shadowDurationMs = 0;
        let lastShadowError: unknown;

        for (const [index, shadowRoute] of routes.entries()) {
          if (index > 0) {
            await startActivity(
              "routing",
              `Tentando fallback com ${shadowRoute.profile.label}...`,
            );
            await finishActivity(
              "completed",
              `${shadowRoute.profile.provider}/${shadowRoute.profile.id}`,
            );
          }

          try {
            const provider = await createAIProvider(
              shadowRoute.profile,
              this.secretStorage,
            );
            tokenMetricsSupported = Boolean(provider.capabilities?.usageMetrics);
            selectedProfile = shadowRoute.profile;
            await startActivity(
              "inference",
              `Gerando Shadow com ${shadowRoute.profile.label}...`,
            );
            const shadowStartedAt = Date.now();
            draft = await performanceTrace.measure(
              "inference",
              () => createShadowCodeDraft(provider, {
                goal: workflowContent,
                modelContext,
                recentMessages,
                signal: abortController.signal,
                onProgress: async (stage) => {
                  if (stage === "repairing") {
                    await finishActivity("completed", "Rascunho inicial recebido; revisando pendências");
                    await startActivity("inference", "Complementando o rascunho Shadow...");
                  }
                },
              }),
            );
            shadowDurationMs = Date.now() - shadowStartedAt;
            await finishActivity(
              "completed",
              `${draft.files.length} arquivo(s) shadow em ${formatDurationMs(shadowDurationMs)}`,
            );
            break;
          } catch (error) {
            if (abortController.signal.aborted) {
              throw new Error("Request canceled.");
            }

            lastShadowError = error;
            await finishActivity(
              "failed",
              `${shadowRoute.profile.label} falhou: ${formatRouteFailureReason(error)}`,
            );

            if (index >= routes.length - 1) {
              throw error;
            }
          }
        }

        if (!draft) {
          throw lastShadowError ?? new Error("Shadow model fallback failed.");
        }

        await this.shadowDocuments.openDraft(draft, activityRunId);
        responseContent = formatShadowResponse(draft, shadowDurationMs);
      } else {
        const provider = await createAIProvider(
          route.profile,
          this.secretStorage,
        );
        tokenMetricsSupported = Boolean(provider.capabilities?.usageMetrics);
        await startActivity(
          "inference",
          `Gerando resposta com ${route.profile.label}…`,
        );
        let lastStreamPostMs = 0;
        const response = await performanceTrace.measure(
          "inference",
          () => chatWithStream(
            provider,
            {
              messages: [
                {
                  role: "system",
                  content: this.buildSystemPrompt(
                    route.intent,
                    modelContext,
                    workflowContent,
                  ),
                },
                ...recentMessages,
              ],
              signal: abortController.signal,
            },
            (text) => {
              const now = Date.now();
              if (
                now - lastStreamPostMs >= STREAM_POST_INTERVAL_MS &&
                isCurrentRun()
              ) {
                lastStreamPostMs = now;
                void this.postToWebview({ type: "streamText", text });
              }
            },
          ),
        );
        await finishActivity("completed", "Resposta recebida");
        responseContent = response.content;
      }

      if (sessionId !== this.chatSessionId) {
        return;
      }

      const assistantMessage: AIMessage = {
        role: "assistant",
        content: responseContent,
      };

      this.messages.push(assistantMessage);
      this.persistMessage(assistantMessage, selectedProfile?.id);

      await this.postToWebview({
        type: "appendMessage",
        message: assistantMessage,
      });
      if (agentRunHistory) {
        await this.postToWebview({
          type: "agentRunHistory",
          runId: activityRunId,
          history: agentRunHistory,
        });
      }
      await finishActivityRun("completed");
      completedSuccessfully = true;
    } catch (error) {
      if (sessionId !== this.chatSessionId) {
        return;
      }

      if (error instanceof AgentConversationRunFailedError) {
        agentRunStatus = error.result.status;
        agentMetrics = error.result.metrics;
        agentFailure = error.result.failure;
        this.lastAgentUndoPlan = error.result.undoPlan.length
          ? {
              runId: error.result.runId,
              actions: error.result.undoPlan,
            }
          : undefined;
        agentRunHistory = buildAgentRunHistorySnapshot(
          content,
          error.result,
          undefined,
          undefined,
          error.subtasks,
        );
      } else if (isAIProviderError(error)) {
        agentFailure = {
          source: "provider",
          message: error.message,
          providerCategory: error.category,
          provider: error.provider,
          model: error.model,
          statusCode: error.statusCode,
          retryAfterMs: error.retryAfterMs,
        };
      }

      const rawMessage = error instanceof Error ? error.message : "Unknown error.";
      runErrorMessage = rawMessage;
      const message = formatAgentFailureMessage(agentFailure, rawMessage);

      if (rawMessage === "Request canceled.") {
        await finishActivity("failed", "Interrompido pelo usuário", true);
        await finishActivityRun("canceled", true);
        return;
      }

      await finishActivity("failed", message);
      await finishActivityRun("failed");

      if (agentRunHistory) {
        await this.postToWebview({
          type: "agentRunHistory",
          runId: activityRunId,
          history: agentRunHistory,
        });
      }

      await this.postToWebview({
        type: "showError",
        message,
      });

      if (!agentRuntimeStarted) {
        await this.showModelError(message, selectedProfile);
      }
    } finally {
      if (sessionId === this.chatSessionId) {
        if (!activityRunFinished) {
          await finishActivityRun("canceled");
        }
        this.isThinking = false;
        await this.postToWebview({ type: "streamClear" });
        await vscode.commands.executeCommand("setContext", "nav.chatBusy", false);
        if (this.currentAbortController === abortController) {
          this.currentAbortController = undefined;
        }
        if (this.currentRunCancel === cancelCurrentRun) {
          this.currentRunCancel = undefined;
        }

        await this.postToWebview({
          type: "setBusy",
          isBusy: false,
        });

        if (completedSuccessfully && selectedProfile) {
          this.scheduleBackgroundContextRollup(
            sessionId,
            resolveModelContextWindow(selectedProfile).contextWindow,
            agentObservationContext,
          );
        }
      }

      this.runLog.append(buildNavRunRecord({
        runId: activityRunId,
        workspace: vscode.workspace.name ?? "no-workspace",
        content,
        mode,
        workflow: selectedWorkflow,
        status: performanceStatus,
        provider: selectedProfile?.provider,
        model: selectedProfile?.id,
        startedAtMs: runStartedAtMs,
        nowMs: Date.now(),
        contextStrategy,
        agentStatus: agentRunStatus,
        metrics: agentMetrics,
        failure: agentFailure,
        errorMessage: runErrorMessage,
        history: agentRunHistory,
        verification: verificationReport?.status,
        review: reviewReport?.status,
        reviewFindings: reviewReport?.findings.length,
      }));

      console.info(
        `[Nav performance] ${JSON.stringify(performanceTrace.finish(
          performanceStatus,
          {
            mode,
            workflow: selectedWorkflow,
            runtimePreference,
            provider: selectedProfile?.provider,
            model: selectedProfile?.id,
            navBrainRequested,
            attachmentCount: attachments.length,
            messageCount: this.messages.length,
            contextStrategy,
            contextReason,
            contextCacheHit,
            contextReferenceChars: contextDiagnostic?.repositoryReferenceChars,
            contextModelChars: contextDiagnostic?.modelContextChars,
            contextRecentMessages: contextDiagnostic?.recentMessageCount,
            contextSources: contextDiagnostic?.sources
              .map((source) =>
                `${source.id}:${source.included ? source.chars : "skipped"}`,
              )
              .join(","),
            tokenMetricsSupported,
            agentStatus: agentRunStatus,
            agentFailureSource: agentFailure?.source,
            providerErrorCategory:
              agentFailure?.providerCategory ?? agentMetrics?.providerErrorCategory,
            providerErrorStatusCode:
              agentFailure?.statusCode ?? agentMetrics?.providerErrorStatusCode,
            providerRetryAfterMs:
              agentFailure?.retryAfterMs ?? agentMetrics?.providerRetryAfterMs,
            providerRetryCount: agentMetrics?.providerRetryCount,
            providerFallbackCount: agentMetrics?.providerFallbackCount,
            agentCompleted: agentRunStatus === undefined
              ? undefined
              : agentRunStatus === "completed",
            agentDurationMs: agentMetrics?.durationMs,
            agentMaxSteps: agentMetrics?.maxSteps,
            agentModelDecisions: agentMetrics?.modelDecisions,
            agentToolCalls: agentMetrics?.toolCalls,
            agentFailedToolCalls: agentMetrics?.failedToolCalls,
            agentRepeatedToolLoopStops: agentMetrics?.repeatedToolLoopStops,
            agentApprovalRequests: agentMetrics?.approvalRequests,
            agentApprovedApprovals: agentMetrics?.approvedApprovals,
            agentDeniedApprovals: agentMetrics?.deniedApprovals,
            agentAutoApprovals: agentMetrics?.autoApprovals,
            agentReusedReadObservations: agentMetrics?.reusedReadObservations,
            verificationStatus: verificationReport?.status,
            verificationStepCount: verificationReport?.steps.length,
            reviewStatus: reviewReport?.status,
            reviewFindingCount: reviewReport?.findings.length,
          },
        ))}`,
      );
    }
  }

  private async postToWebview(message: unknown): Promise<void> {
    await this.webviewView?.webview.postMessage(message);
  }

  private async requestAgentApproval(
    request: AgentApprovalRequest,
    signal: AbortSignal,
  ): Promise<AgentApprovalDecision> {
    if (signal.aborted || !this.webviewView) {
      return "denied";
    }

    return new Promise<AgentApprovalDecision>((resolve) => {
      const complete = (decision: AgentApprovalDecision) => {
        signal.removeEventListener("abort", cancel);
        this.pendingAgentApprovals.delete(request.id);
        resolve(decision);
      };
      const cancel = () => complete("denied");

      this.pendingAgentApprovals.set(request.id, complete);
      signal.addEventListener("abort", cancel, { once: true });
      void this.postToWebview({
        type: "approvalRequest",
        request,
      });
    });
  }

  private resolveAgentApproval(
    id: string,
    decision: AgentApprovalDecision,
  ): void {
    const resolve = this.pendingAgentApprovals.get(id);

    if (!resolve) {
      return;
    }

    resolve(decision === "approved" ? "approved" : "denied");
  }

  private denyPendingAgentApprovals(): void {
    for (const resolve of [...this.pendingAgentApprovals.values()]) {
      resolve("denied");
    }
  }

  private async postChatControlsData(): Promise<void> {
    const agentSettings = getAgentSettings();

    await this.postToWebview({
      type: "chatControlsData",
      models: getConfiguredModelProfiles().map((model) => ({
        id: model.id,
        label: model.label,
        provider: model.provider,
        capabilities: model.capabilities,
        status: model.status ?? "available",
      })),
      agent: agentSettings,
    });
  }

  private async pickWorkspaceItems(): Promise<void> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];

    if (!workspaceFolder) {
      await this.postToWebview({
        type: "workspaceItemsError",
        message: "Open a workspace before attaching repository items.",
      });
      return;
    }

    const selected = await vscode.window.showOpenDialog({
      defaultUri: workspaceFolder.uri,
      canSelectFiles: true,
      canSelectFolders: true,
      canSelectMany: true,
      openLabel: "Attach to Nav",
      title: "Attach repository items",
    });

    if (selected?.length) {
      await this.resolveAndPostWorkspaceItems(
        selected.map((uri) => uri.toString()),
      );
    }
  }

  private async resolveAndPostWorkspaceItems(values: string[]): Promise<void> {
    const items = await resolveWorkspaceAttachments(values);

    await this.postToWebview({
      type: "workspaceItemsResolved",
      items,
    });

    if (!items.length && values.length) {
      await this.postToWebview({
        type: "workspaceItemsError",
        message: "Only existing items inside the current workspace can be attached.",
      });
    }
  }

  private async orchestrateIntent(
    content: string,
    configuredProfiles: ModelProfile[],
    mode: ComposerMode,
    runtimePreference: ModelRuntimePreference,
    signal: AbortSignal,
  ): Promise<ModelIntent> {
    if (mode === "agent") {
      return "agent";
    }

    const profiles = getIntentOrchestratorProfiles(
      configuredProfiles,
      runtimePreference,
    );

    if (!profiles.length) {
      throw new Error(
        `No configured available ${runtimePreference} model can orchestrate intent. Run Nav: Add Model or update nav.models.`,
      );
    }

    let lastError: Error | undefined;

    for (const profile of profiles) {
      try {
        const provider = await createAIProvider(profile, this.secretStorage);
        const result = await new IntentOrchestrator(provider).classify(
          content,
          signal,
        );

        return result.intent;
      } catch (error) {
        if (signal.aborted) {
          throw new Error("Request canceled.");
        }

        lastError = error instanceof Error
          ? error
          : new Error("Intent orchestration failed.");
      }
    }

    throw new Error(
      `Intent orchestration failed${
        lastError ? `: ${lastError.message}` : "."
      }`,
    );
  }

  private async runAgentWithModelFallback(options: {
    routes: ModelRoute[];
    plannerRoute?: ModelRoute;
    reviewerRoute?: ModelRoute;
    runId: string;
    goal: string;
    tools: AgentToolRegistry;
    modelContext?: string;
    recentMessages: AIMessage[];
    autonomy: AgentAutonomyPreset;
    signal: AbortSignal;
    performanceTrace: ConversationPerformanceTrace;
    verifierPolicy: ReturnType<typeof getAgentSettings>["verifier"];
    onActivity(activity: AgentActivity): void | Promise<void>;
    startActivity(kind: AgentActivityKind, label: string): Promise<void>;
    finishActivity(
      status: Extract<AgentActivityStatus, "completed" | "failed">,
      detail?: string,
    ): Promise<void>;
    requestApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
    subtaskStateStore?: AgentSubtaskStateStore;
    publishPlan(plan: Parameters<NonNullable<Parameters<AgentConversationRunner["run"]>[0]["publishPlan"]>>[0]): void | Promise<void>;
  }): Promise<{
    output: AgentConversationRunResult;
    profile: ModelProfile;
    tokenMetricsSupported: boolean;
  }> {
    let lastError: AgentConversationRunFailedError | undefined;
    let providerFallbackCount = 0;

    for (let index = 0; index < options.routes.length; index += 1) {
      if (options.signal.aborted) {
        throw new Error("Request canceled.");
      }

      const route = options.routes[index];
      const provider = await createAIProvider(route.profile, this.secretStorage);
      const plannerProvider = options.plannerRoute
        ? await this.createRoleProvider(
          options.plannerRoute.profile,
          route.profile,
          provider,
        )
        : provider;
      const reviewerProvider = options.reviewerRoute
        ? await this.createRoleProvider(
          options.reviewerRoute.profile,
          route.profile,
          provider,
        )
        : provider;
      const tokenMetricsSupported = Boolean(provider.capabilities?.usageMetrics);

      if (index > 0) {
        await options.startActivity(
          "routing",
          `Tentando fallback com ${route.profile.label}...`,
        );
        await options.finishActivity(
          "completed",
          `${route.profile.provider}/${route.profile.id}`,
        );
      }

      try {
        const output = await new AgentConversationRunner().run({
          runId: index === 0
            ? options.runId
            : `${options.runId}-fallback-${index}`,
          goal: options.goal,
          provider,
          plannerProvider,
          reviewerProvider,
          promptBudget: {
            contextWindow: resolveModelContextWindow(route.profile).contextWindow,
            maxOutputTokens: route.profile.maxTokens,
          },
          subtaskBudget: route.profile.agentSubtaskBudget,
          roleLabels: {
            executor: route.profile.label,
            planner: options.plannerRoute?.profile.label,
            reviewer: options.reviewerRoute?.profile.label,
          },
          tools: options.tools,
          modelContext: options.modelContext,
          recentMessages: options.recentMessages,
          autonomy: options.autonomy,
          signal: options.signal,
          performanceTrace: options.performanceTrace,
          verifierPolicy: options.verifierPolicy,
          enableScopeReview: true,
          enableModelProgress: true,
          onActivity: options.onActivity,
          startActivity: options.startActivity,
          finishActivity: options.finishActivity,
          requestApproval: options.requestApproval,
          subtaskStateStore: options.subtaskStateStore,
          publishPlan: options.publishPlan,
          enableReadOnlyExploration:
            resolveModelContextWindow(route.profile).contextWindow > 16_384,
        });

        if (output.result.metrics) {
          output.result.metrics.providerFallbackCount = providerFallbackCount;
        }

        return {
          output,
          profile: route.profile,
          tokenMetricsSupported,
        };
      } catch (error) {
        if (options.signal.aborted) {
          throw new Error("Request canceled.");
        }

        if (!(error instanceof AgentConversationRunFailedError)) {
          throw error;
        }

        lastError = error;

        if (
          index >= options.routes.length - 1 ||
          !canRetryAgentRunWithAnotherModel(error.result)
        ) {
          throw error;
        }

        providerFallbackCount += 1;
        await options.startActivity(
          "routing",
          `Fallback de modelo (${providerFallbackCount}/${options.routes.length - 1})...`,
        );
        await options.finishActivity(
          "completed",
          `${route.profile.label} falhou: ${formatAgentRetryReason(error.result)}`,
        );
      }
    }

    throw lastError ?? new Error("Agent model fallback failed.");
  }

  private async createRoleProvider(
    roleProfile: ModelProfile,
    executorProfile: ModelProfile,
    executorProvider: Awaited<ReturnType<typeof createAIProvider>>,
  ): Promise<Awaited<ReturnType<typeof createAIProvider>>> {
    if (isSameModelProfile(roleProfile, executorProfile)) {
      return executorProvider;
    }

    return createAIProvider(roleProfile, this.secretStorage);
  }

  private buildSystemPrompt(
    intent: ModelIntent,
    preparedContext: string | undefined,
    latestUserMessage: string,
  ): string {
    const basePrompt =
      "You are Nav, an AI programming assistant inside VS Code. The user is building and maintaining their own software project. Help with programming, architecture, debugging, refactoring, and implementation tasks. Be concise, practical, and specific. Shadow Mode/modo shadow is this extension's read-only draft mode, not browser Shadow DOM unless the user explicitly says Shadow DOM. Prefer the least surprising canonical form for the requested artifact and do not add demo behavior, styles, scripts, frameworks, or extra files unless the user asks for them or they are necessary.";
    const contextPrompt = preparedContext ? `\n\n${preparedContext}` : "";
    const datePrompt = getCurrentDatePrompt();
    const languagePrompt = getResponseLanguageInstruction(latestUserMessage);

    if (intent === "agent") {
      return `${basePrompt} ${datePrompt} ${languagePrompt} Think like an agent: produce clear plans, identify required tools or file operations, and separate proposed actions from explanation.${contextPrompt}`;
    }

    if (intent === "coder") {
      return `${basePrompt} ${datePrompt} ${languagePrompt} Prioritize correct code, small implementation steps, and concrete file-level guidance.${contextPrompt}`;
    }

    if (intent === "review") {
      return `${basePrompt} ${datePrompt} ${languagePrompt} Review code like a senior engineer: lead with bugs, regressions, risks, and missing tests.${contextPrompt}`;
    }

    return `${basePrompt} ${datePrompt} ${languagePrompt}${contextPrompt}`;
  }

  private async getNavBrainContext(
    content: string,
  ): Promise<string | undefined> {
    try {
      const workspaceStorage = getNavBrainWorkspaceStorage(
        this.globalStorageUri,
      );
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

  private async getProjectMemoryContext(options: {
    includeRecentTasks: boolean;
  }): Promise<string | undefined> {
    try {
      const workspaceStorage = getProjectMemoryWorkspaceStorage(
        this.globalStorageUri,
      );
      const memory = await new ProjectMemoryStore(
        workspaceStorage.storageUri,
      ).load();

      return formatProjectMemoryContext(memory, undefined, {
        includeTasks: options.includeRecentTasks,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error.";
      console.warn(`Project memory fallback: ${message}`);
      return undefined;
    }
  }

  private async recordProjectMemory(
    goal: string,
    result: AgentRunResult,
    autonomy: AgentAutonomyPreset,
    verification?: AgentVerificationReport,
    review?: AgentReviewReport,
  ): Promise<void> {
    try {
      const workspaceStorage = getProjectMemoryWorkspaceStorage(
        this.globalStorageUri,
      );

      await new ProjectMemoryStore(workspaceStorage.storageUri).recordAgentRun({
        goal,
        result,
        autonomy,
        verification,
        review,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error.";
      console.warn(`Project memory save skipped: ${message}`);
    }
  }

  private async prepareContext(
    repositoryReferences: string | undefined,
    signal: AbortSignal,
    options: {
      contextWindow?: number;
      ignoreRepositoryEvidence?: boolean;
    } = {},
  ): Promise<ContextPreparationResult> {
    try {
      const result = await this.contextCondenser.prepare({
        messages: this.messages,
        repositoryReferences,
        previousContext: this.translatedContext,
        previousContextMessageCount: this.translatedContextMessageCount,
        contextWindow: options.contextWindow,
        signal,
      }, options);

      if (result.preparedContext) {
        this.translatedContext = result.preparedContext.translatedContext;
        this.translatedContextMessageCount = this.messages.length;
      }

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error.";

      if (signal.aborted || message === "Request canceled.") {
        throw error;
      }

      console.warn(`Nav context condenser fallback: ${message}`);
      const options = getContextCondenserOptions();
      return {
        recentMessages: this.translatedContext
          ? selectUncoveredMessages(
            this.messages,
            this.translatedContextMessageCount,
            options.recentMessageCount,
          )
          : this.messages,
        strategy: "literal",
        reason: "fallback-error",
        failure: classifyContextCondenserFailure(error),
      };
    }
  }

  private scheduleBackgroundContextRollup(
    sessionId: number,
    contextWindow: number,
    repositoryReferences?: string,
  ): void {
    this.cancelBackgroundContextRollup();

    const options = getContextCondenserOptions();
    const profile = getContextCondenserProfile(
      getConfiguredModelProfiles(),
      options.model,
    );

    if (
      !options.enabled ||
      !profile ||
      this.messages.length <= this.translatedContextMessageCount ||
      !decideContextCondensation({
        messages: this.messages,
        previousContext: this.translatedContext,
        previousContextMessageCount: this.translatedContextMessageCount,
        contextWindow,
      }, options.recentMessageCount).shouldCondense
    ) {
      return;
    }

    this.backgroundContextTimer = setTimeout(() => {
      this.backgroundContextTimer = undefined;
      void this.runBackgroundContextRollup(sessionId, repositoryReferences);
    }, 1_200);
    this.backgroundContextTimer.unref?.();
  }

  private async runBackgroundContextRollup(
    sessionId: number,
    repositoryReferences?: string,
  ): Promise<void> {
    if (this.isThinking || sessionId !== this.chatSessionId) {
      return;
    }

    const messages = this.messages.map(({ role, content }) => ({
      role,
      content,
    }));
    const messageCount = messages.length;
    const previousContext = this.translatedContext;
    const previousContextMessageCount = this.translatedContextMessageCount;
    const abortController = new AbortController();
    const trace = new ConversationPerformanceTrace(
      `context-background-${sessionId}-${Date.now()}`,
    );
    this.backgroundContextAbortController = abortController;

    try {
      const result = await trace.measure(
        "context",
        () => this.contextCondenser.prepare(
          {
            messages,
            repositoryReferences,
            previousContext,
            previousContextMessageCount,
            signal: abortController.signal,
          },
          { force: true },
        ),
      );

      if (
        result.preparedContext &&
        !abortController.signal.aborted &&
        sessionId === this.chatSessionId &&
        this.messages.length === messageCount
      ) {
        this.translatedContext = result.preparedContext.translatedContext;
        this.translatedContextMessageCount = messageCount;
      }

      console.info(
        `[Nav performance] ${JSON.stringify(trace.finish("completed", {
          workflow: "context-background",
          provider: result.preparedContext?.condenserProfile.provider,
          model: result.preparedContext?.condenserProfile.id,
          messageCount,
          contextStrategy: result.strategy,
          contextReason: result.reason,
          contextCacheHit: Boolean(result.cacheHit),
        }))}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error.";
      const canceled = abortController.signal.aborted ||
        message === "Request canceled.";

      if (!canceled) {
        console.warn(`Nav background context fallback: ${message}`);
      }

      console.info(
        `[Nav performance] ${JSON.stringify(trace.finish(
          canceled ? "canceled" : "failed",
          {
            workflow: "context-background",
            messageCount,
          },
        ))}`,
      );
    } finally {
      if (this.backgroundContextAbortController === abortController) {
        this.backgroundContextAbortController = undefined;
      }
    }
  }

  private cancelBackgroundContextRollup(): void {
    clearTimeout(this.backgroundContextTimer);
    this.backgroundContextTimer = undefined;
    this.backgroundContextAbortController?.abort();
    this.backgroundContextAbortController = undefined;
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

    if (action === "openModelSettings") {
      await vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "nav.models",
      );
      return;
    }

    const command = commandByAction[action];

    if (command) {
      await vscode.commands.executeCommand(command, model);
      await this.postSettingsData();
      await this.postChatControlsData();

      if (
        action === "navBrainIndex" ||
        action === "navBrainBuildEmbeddings" ||
        action === "navBrainClearStorage"
      ) {
        await this.postToWebview({
          type: "navBrainActionComplete",
          action,
        });
      }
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
    const agentSettings = getAgentSettings();
    const activeContextModel = getContextCondenserProfile(
      models,
      contextOptions.model,
    );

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
          hasApiKey: model.provider !== "ollama",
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
        agent: agentSettings,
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

  private async saveContextSettings(
    options: ContextCondenserOptions,
  ): Promise<void> {
    try {
      if (
        options.model &&
        !getContextCondenserProfile(getConfiguredModelProfiles(), options.model)
      ) {
        throw new Error(
          "The selected context model is unavailable or does not have the context capability.",
        );
      }

      await saveContextCondenserOptions(options);
      await this.postSettingsData();
      await this.postToWebview({
        type: "contextSettingsSaved",
      });
    } catch (error) {
      await this.postToWebview({
        type: "settingsError",
        message:
          error instanceof Error
            ? error.message
            : "Unable to save context settings.",
      });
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
      await this.postChatControlsData();
      await this.postToWebview({
        type: "agentSettingsSaved",
        settings: getAgentSettings(),
      });
    } catch (error) {
      await this.postToWebview({
        type: "settingsError",
        message:
          error instanceof Error
            ? error.message
            : "Unable to save agent settings.",
      });
    }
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
        await vscode.commands.executeCommand("nav.addModel");
      }

      if (action === "Open Settings") {
        await vscode.commands.executeCommand(
          "workbench.action.openSettings",
          "nav.models",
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
        "nav.models",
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

function formatAgentRoleRoutes(routes: AgentRoleRoutes): string {
  const executor = routes.executorRoutes[0].profile;
  const planner = routes.plannerRoute.profile;
  const reviewer = routes.reviewerRoute.profile;
  const roleParts = [
    isSameModelProfile(planner, executor) ? undefined : `planner ${planner.label}`,
    isSameModelProfile(reviewer, executor) ? undefined : `review ${reviewer.label}`,
  ].filter((value): value is string => Boolean(value));

  return roleParts.length ? roleParts.join(" - ") : "single-model";
}

function isSameModelProfile(left: ModelProfile, right: ModelProfile): boolean {
  return left.id === right.id && left.provider === right.provider;
}

function getLiteralContextDetail(
  reason: ContextPreparationResult["reason"],
  failure?: ContextPreparationResult["failure"],
): string {
  switch (reason) {
    case "literal-history-sufficient":
      return "Histórico literal suficiente; condensador ignorado";
    case "disabled":
      return "Condensador desativado; usando contexto literal";
    case "model-unavailable":
      return "Sem condensador disponível; usando contexto literal";
    case "fallback-error":
      return formatContextCondenserFailure(failure);
    default:
      return "Usando mensagens recentes e referências diretas";
  }
}

function canRetryAgentRunWithAnotherModel(result: AgentRunResult): boolean {
  if (hasAgentRunSideEffects(result)) {
    return false;
  }

  if (
    result.failure?.source === "runtime" &&
    isAgentDecisionFormatErrorMessage(result.failure.message)
  ) {
    return true;
  }

  const category = result.failure?.providerCategory;

  if (
    result.failure?.source !== "provider" ||
    (
      category !== "rate_limit" &&
      category !== "timeout" &&
      category !== "network" &&
      category !== "overloaded" &&
      category !== "empty_response"
    )
  ) {
    return false;
  }

  return true;
}

function formatAgentRetryReason(result: AgentRunResult): string {
  if (
    result.failure?.source === "runtime" &&
    isAgentDecisionFormatErrorMessage(result.failure.message)
  ) {
    return "resposta fora do contrato JSON";
  }

  return result.failure?.providerCategory ?? result.status;
}

function formatRouteFailureReason(error: unknown): string {
  if (isAIProviderError(error)) {
    return error.category;
  }

  return error instanceof Error ? error.message : "Unknown error";
}

function hasAgentRunSideEffects(result: AgentRunResult): boolean {
  return (
    result.workingSet.files.some((file) => file.operation !== "read") ||
    result.workingSet.commands.length > 0 ||
    result.undoPlan.length > 0
  );
}
