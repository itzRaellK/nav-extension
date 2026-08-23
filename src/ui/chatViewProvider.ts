import * as vscode from "vscode";
import { renderChatStyles } from "./styles/chatStyles";
import { renderChatInput } from "./components/chatInput";
import { renderChatActivityDock } from "./components/chatActivityDock";
import { renderSettingsHub } from "./components/settingsHub";
import { renderChatInputScript } from "./scripts/chatInputScript";
import { SecretStorage } from "../core/secretStorage";
import { AIMessage, isAIProviderError } from "../providers/aiProvider";
import {
  ModelIntent,
  ModelRouter,
  ModelRuntimePreference,
  ModelSelection,
} from "../core/modelRouter";
import {
  getConfiguredModelProfiles,
  removeConfiguredModelProfile,
} from "../core/userModelSettings";
import { ModelProfile } from "../core/modelRegistry";
import { createAIProvider } from "../providers/providerFactory";
import { NavBrainContextProvider } from "../core/navBrain/navBrainContext";
import { getNavBrainContextOptions } from "../core/navBrain/navBrainContext";
import {
  formatNavBrainEmbeddingProfile,
  getNavBrainEmbeddingProfile,
} from "../core/navBrain/navBrainEmbeddingProfiles";
import { NavBrainStore } from "../core/navBrain/navBrainStore";
import { getNavBrainWorkspaceStorage } from "../core/navBrain/navBrainWorkspaceStorage";
import { shouldRetrieveNavBrainContext } from "../core/navBrain/navBrainIntent";
import {
  ContextCondenser,
  formatTranslatedContext,
  getContextCondenserOptions,
  getContextCondenserProfile,
  saveContextCondenserOptions,
} from "../core/context/contextCondenser";
import {
  ContextPreparationResult,
  ContextCondenserOptions,
  TranslatedContext,
} from "../core/context/contextTypes";
import {
  buildContextCompositionDiagnostic,
  buildRepositoryReferenceBlock,
  ContextCompositionDiagnostic,
  formatContextCompositionDiagnostic,
} from "../core/context/contextSources";
import {
  buildWorkspaceAttachmentContext,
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
  AgentConversationRunner,
} from "../core/agent/agentConversationRunner";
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

export class ChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "nav.chatView";

  private readonly messages: ChatMessage[] = [];
  private webviewView?: vscode.WebviewView;
  private isThinking = false;
  private chatSessionId = 0;
  private currentAbortController?: AbortController;
  private readonly modelRouter = new ModelRouter();
  private readonly contextCondenser: ContextCondenser;
  private readonly pendingAgentApprovals = new Map<
    string,
    (decision: AgentApprovalDecision) => void
  >();
  private translatedContext?: TranslatedContext;
  private translatedContextMessageCount = 0;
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
        "resources",
        "codicons",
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
    this.translatedContextMessageCount = 0;
    this.isThinking = false;
    this.lastAgentUndoPlan = undefined;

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
    this.cancelBackgroundContextRollup();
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

    const sessionId = this.chatSessionId;
    const userMessage: ChatMessage = {
      role: "user",
      content,
      attachments: attachments.length ? attachments : undefined,
    };

    this.messages.push(userMessage);

    await this.postToWebview({
      type: "appendMessage",
      message: userMessage,
    });

    this.isThinking = true;
    let selectedProfile: ModelProfile | undefined;
    let agentRuntimeStarted = false;
    let activeActivity: AgentActivity | undefined;
    let activitySequence = 0;
    let activityRunFinished = false;
    const activityRunId = `chat-${sessionId}-${Date.now()}`;
    const performanceTrace = new ConversationPerformanceTrace(activityRunId);
    let performanceStatus: "completed" | "failed" | "canceled" = "canceled";
    let completedSuccessfully = false;
    let selectedWorkflow: "chat" | "agent" | undefined;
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

    const finishActivity = async (
      status: Extract<AgentActivityStatus, "completed" | "failed">,
      detail?: string,
    ) => {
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
    ) => {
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
    ) => {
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
        content,
        configuredProfiles,
        mode,
        runtimePreference,
        abortController.signal,
      );
      const routedIntent = resolveRoutedIntent(mode, detectedIntent);
      const route = this.modelRouter.route(
        routedIntent,
        configuredProfiles,
        model,
        runtimePreference,
      );
      const workflow = resolveConversationWorkflow(mode, route.intent);
      selectedWorkflow = workflow;
      selectedProfile = route.profile;
      const provider = await createAIProvider(
        route.profile,
        this.secretStorage,
      );
      tokenMetricsSupported = Boolean(provider.capabilities?.usageMetrics);
      performanceTrace.finishStage("routing");
      await finishActivity(
        "completed",
        `${route.profile.label} · ${workflow}${
          mode === "auto" ? " (auto)" : ""
        }`,
      );

      const shouldRetrieve = Boolean(attachments.length) || shouldRetrieveNavBrainContext(
        content,
        route.intent,
      );
      navBrainRequested = shouldRetrieve;
      let navBrainContext: string | undefined;

      if (shouldRetrieve) {
        await startActivity(
          "retrieval",
          "Buscando referências no NavBrain…",
        );
        navBrainContext = await performanceTrace.measure(
          "retrieval",
          () => this.getNavBrainContext(content),
        );
        await finishActivity(
          "completed",
          navBrainContext
            ? "Referências relacionadas encontradas"
            : "Nenhuma referência adicional encontrada",
        );
      }

      let attachmentContext: string | undefined;

      if (attachments.length) {
        await startActivity(
          "context",
          `Lendo ${attachments.length} item(ns) anexado(s)…`,
        );
        attachmentContext = await performanceTrace.measure(
          "attachments",
          () => buildWorkspaceAttachmentContext(attachments),
        );
        await finishActivity(
          "completed",
          `${attachments.length} item(ns) validado(s) no workspace`,
        );
      }

      const projectMemoryContext = await this.getProjectMemoryContext();
      const repositoryReferenceSources = [
        {
          id: "attachments" as const,
          label: "Workspace Attachments",
          content: attachmentContext,
        },
        {
          id: "navBrain" as const,
          label: "NavBrain References",
          content: navBrainContext,
        },
        {
          id: "projectMemory" as const,
          label: "ProjectMemory",
          content: projectMemoryContext,
        },
      ];
      const repositoryReferences = buildRepositoryReferenceBlock(
        repositoryReferenceSources,
      );
      await startActivity("context", "Preparando o contexto da conversa…");
      const contextPreparation = await performanceTrace.measure(
        "context",
        () => this.prepareContext(
          repositoryReferences || undefined,
          abortController.signal,
        ),
      );
      const preparedContext = contextPreparation.preparedContext;
      contextStrategy = contextPreparation.strategy;
      contextReason = contextPreparation.reason;
      contextCacheHit = Boolean(contextPreparation.cacheHit);
      const translatedContext = preparedContext?.translatedContext ??
        this.translatedContext;
      const modelContext = [
        translatedContext
          ? formatTranslatedContext(translatedContext)
          : undefined,
        !preparedContext && repositoryReferences
          ? repositoryReferences
          : undefined,
      ]
        .filter((value): value is string => Boolean(value))
        .join("\n\n") || undefined;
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
          : getLiteralContextDetail(contextPreparation.reason),
      );
      const recentMessages = contextPreparation.recentMessages
        .map(({ role, content }) => ({ role, content }));
      let responseContent: string;

      if (workflow === "agent") {
        agentRuntimeStarted = true;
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
          ...createBrowserTools(),
        ]);
        const agentOutput = await new AgentConversationRunner().run({
          runId: activityRunId,
          goal: content,
          provider,
          tools: agentTools,
          modelContext,
          recentMessages,
          autonomy,
          signal: abortController.signal,
          performanceTrace,
          verifierPolicy: getAgentSettings().verifier,
          onActivity: async (activity) => {
            await this.postToWebview({
              type: "activityUpdate",
              activity,
            });
          },
          startActivity,
          finishActivity,
          requestApproval: (request) =>
            this.requestAgentApproval(request, abortController.signal),
          publishPlan: async (plan) => {
            await this.postToWebview({
              type: "agentPlanReady",
              runId: activityRunId,
              plan,
            });
          },
        });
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
      } else {
        await startActivity(
          "inference",
          `Gerando resposta com ${route.profile.label}…`,
        );
        const response = await performanceTrace.measure(
          "inference",
          () => provider.chat({
            messages: [
              {
                role: "system",
                content: this.buildSystemPrompt(route.intent, modelContext),
              },
              ...recentMessages,
            ],
            signal: abortController.signal,
          }),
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
      const message = formatAgentFailureMessage(agentFailure, rawMessage);

      if (rawMessage === "Request canceled.") {
        await finishActivity("failed", "Interrompido pelo usuário");
        await finishActivityRun("canceled");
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
        if (this.currentAbortController === abortController) {
          this.currentAbortController = undefined;
        }

        await this.postToWebview({
          type: "setBusy",
          isBusy: false,
        });

        if (completedSuccessfully) {
          this.scheduleBackgroundContextRollup(
            sessionId,
            agentObservationContext,
          );
        }
      }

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
      agent: {
        defaultAutonomy: agentSettings.defaultAutonomy,
      },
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

  private buildSystemPrompt(
    intent: ModelIntent,
    preparedContext: string | undefined,
  ): string {
    const basePrompt =
      "You are Nav, an AI programming assistant inside VS Code. The user is building and maintaining their own software project. Help with programming, architecture, debugging, refactoring, and implementation tasks. Be concise, practical, and specific.";
    const contextPrompt = preparedContext ? `\n\n${preparedContext}` : "";
    const datePrompt = getCurrentDatePrompt();

    if (intent === "agent") {
      return `${basePrompt} ${datePrompt} Think like an agent: produce clear plans, identify required tools or file operations, and separate proposed actions from explanation.${contextPrompt}`;
    }

    if (intent === "coder") {
      return `${basePrompt} ${datePrompt} Prioritize correct code, small implementation steps, and concrete file-level guidance.${contextPrompt}`;
    }

    if (intent === "review") {
      return `${basePrompt} ${datePrompt} Review code like a senior engineer: lead with bugs, regressions, risks, and missing tests.${contextPrompt}`;
    }

    return `${basePrompt} ${datePrompt}${contextPrompt}`;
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

  private async getProjectMemoryContext(): Promise<string | undefined> {
    try {
      const workspaceStorage = getProjectMemoryWorkspaceStorage(
        this.globalStorageUri,
      );
      const memory = await new ProjectMemoryStore(
        workspaceStorage.storageUri,
      ).load();

      return formatProjectMemoryContext(memory);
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
  ): Promise<ContextPreparationResult> {
    try {
      const result = await this.contextCondenser.prepare({
        messages: this.messages,
        repositoryReferences,
        previousContext: this.translatedContext,
        previousContextMessageCount: this.translatedContextMessageCount,
        signal,
      });

      if (result.preparedContext) {
        this.translatedContext = result.preparedContext.translatedContext;
        this.translatedContextMessageCount = this.messages.length;
      }

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error.";

      if (message === "Request canceled.") {
        throw error;
      }

      console.warn(`Nav context condenser fallback: ${message}`);
      const options = getContextCondenserOptions();
      return {
        recentMessages: this.translatedContext
          ? this.messages.slice(-options.recentMessageCount)
          : this.messages,
        strategy: "literal",
        reason: "fallback-error",
      };
    }
  }

  private scheduleBackgroundContextRollup(
    sessionId: number,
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
      (!this.translatedContext &&
        this.messages.length < options.recentMessageCount)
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

            ${renderChatActivityDock()}
            ${renderChatInput()}
            ${renderSettingsHub()}
          </div>
          
          ${renderChatInputScript()}
        </body>
      </html>
    `;
  }
}

function getLiteralContextDetail(
  reason: ContextPreparationResult["reason"],
): string {
  switch (reason) {
    case "literal-history-sufficient":
      return "Histórico literal suficiente; condensador ignorado";
    case "disabled":
      return "Condensador desativado; usando contexto literal";
    case "model-unavailable":
      return "Sem condensador disponível; usando contexto literal";
    case "fallback-error":
      return "Falha no condensador; usando fallback literal";
    default:
      return "Usando mensagens recentes e referências diretas";
  }
}
