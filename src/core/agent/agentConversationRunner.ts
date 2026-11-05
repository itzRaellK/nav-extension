import { DEFAULT_PREMATURE_STOP_TRIGGER } from "./agentActionDiscipline";
import { AIMessage, AIProvider } from "../../providers/aiProvider";
import { ConversationPerformanceTrace } from "../performance/conversationPerformance";
import {
  buildAgentCorrectionGoal,
  formatAgentResponseWithVerification,
  mergeAgentRunResults,
} from "./agentCorrection";
import { formatAgentObservationContext } from "./agentObservationContext";
import {
  AgentPlan,
  buildFallbackAgentPlan,
  createAgentPlan,
  formatAgentPlanForContext,
} from "./agentPlanner";
import {
  AgentReviewReport,
  buildSkippedAgentReview,
  createAgentReview,
  formatAgentResponseWithReview,
  shouldRunAgentReview,
} from "./agentReviewer";
import {
  AgentRunHistorySnapshot,
  buildAgentRunHistorySnapshot,
} from "./agentRunHistory";
import { AgentRuntime } from "./agentRuntime";
import { maybeRunSubtaskOrchestration } from "./agentSubtaskOrchestrator";
import {
  AgentSubtaskResumeSelection,
  hasAgentSubtaskResumeSignal,
  selectAgentSubtaskResumeState,
} from "./agentSubtaskResumeSelection";
import { AgentSubtaskStateRepository } from "./agentSubtaskStore";
import { AgentTaskGraphState } from "./agentSubtasks";
import {
  AgentTaskContinuationProjectionEconomicPolicy,
  AgentTaskContinuationProjectionDecision,
  buildAgentTaskContinuationContextProjection,
  buildAgentTaskContinuationDecisionLifecycleProjection,
  formatAgentTaskContinuationState,
  runAgentTaskWithContinuations,
  shouldContinueAgentTask,
} from "./agentTaskController";
import { AgentToolRegistry } from "./agentToolRegistry";
import {
  AgentActivity,
  AgentActivityKind,
  AgentActivityStatus,
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentAutonomyPreset,
  AgentRunMetrics,
  AgentRunResult,
  AgentRuntimeBudget,
} from "./agentTypes";
import {
  AgentVerificationReport,
  AgentVerifier,
  AgentVerifierOptions,
} from "./agentVerifier";
import { createAgentTurnDriver } from "./nativeAgentTurnDriver";
import { getCurrentDatePrompt } from "./agentPromptTime";
import { getResponseLanguageInstruction } from "../responseLanguage";
import { createAgentExploration } from "./agentExplorer";
import { AgentPromptBudgetOptions } from "./agentWorkingMemory";
import { ModelAgentSubtaskBudget } from "../modelRegistry";
import { LOCAL_DEFAULT_CONTEXT_WINDOW } from "../modelContextWindow";

const MAX_AGENT_CORRECTION_ATTEMPTS = 1;
const MAX_AGENT_CONTINUATION_ATTEMPTS = 3;

export interface AgentConversationRunRequest {
  runId: string;
  goal: string;
  provider: AIProvider;
  plannerProvider?: AIProvider;
  reviewerProvider?: AIProvider;
  promptBudget?: AgentPromptBudgetOptions;
  subtaskBudget?: ModelAgentSubtaskBudget;
  roleLabels?: {
    executor?: string;
    planner?: string;
    reviewer?: string;
  };
  tools: AgentToolRegistry;
  modelContext?: string;
  recentMessages: AIMessage[];
  autonomy: AgentAutonomyPreset;
  signal: AbortSignal;
  performanceTrace: ConversationPerformanceTrace;
  verifierPolicy: Pick<
    AgentVerifierOptions,
    | "includeGitDiff"
    | "includeDiagnostics"
    | "includePreview"
    | "includeTests"
    | "packagePath"
    | "testScript"
  >;
  onActivity(activity: AgentActivity): void | Promise<void>;
  startActivity(
    kind: AgentActivityKind,
    label: string,
  ): Promise<void>;
  finishActivity(
    status: Extract<AgentActivityStatus, "completed" | "failed">,
    detail?: string,
  ): Promise<void>;
  requestApproval(
    request: AgentApprovalRequest,
  ): Promise<AgentApprovalDecision>;
  publishPlan?(plan: AgentPlan): void | Promise<void>;
  enableReadOnlyExploration?: boolean;
  enableActionDiscipline?: boolean;
  prematureStopTrigger?: "permission_request" | "before_mutation";
  providerNetworkRetry?: "single" | "backoff";
  enableStalledChangeSetGuidance?: boolean;
  verificationBudgetPolicy?: "strict" | "post_edit";
  enableTextPatchGuidance?: boolean;
  enableScopeReview?: boolean;
  enableModelProgress?: boolean;
  enableContinuationContextProjection?: boolean;
  enableContinuationDecisionLifecycleProjection?: boolean;
  continuationProjectionEconomicPolicy?:
    AgentTaskContinuationProjectionEconomicPolicy;
  onContinuationProjectionDecision?(
    decision: AgentTaskContinuationProjectionDecision,
  ): void | Promise<void>;
  subtaskStateStore?: AgentSubtaskStateRepository;
}

export interface AgentConversationRunResult {
  result: AgentRunResult;
  responseContent: string;
  observationContext?: string;
  history: AgentRunHistorySnapshot;
  verification?: AgentVerificationReport;
  review?: AgentReviewReport;
  subtasks?: AgentTaskGraphState;
  metrics?: AgentRunMetrics;
  status: AgentRunResult["status"];
}

export class AgentConversationRunFailedError extends Error {
  constructor(
    readonly result: AgentRunResult,
    readonly subtasks?: AgentTaskGraphState,
  ) {
    super(result.content);
    this.name = "AgentConversationRunFailedError";
  }
}

export class AgentConversationRunner {
  async run(
    request: AgentConversationRunRequest,
  ): Promise<AgentConversationRunResult> {
    throwIfCanceled(request.signal);
    const effectiveRequest = {
      ...request,
      tools: selectAgentToolsForGoal(request.tools, request.goal),
    };
    const resumeSelection = await this.prepareSubtaskResumeSelection(
      effectiveRequest,
    );
    const explorationContext = resumeSelection?.kind === "ambiguous"
      ? undefined
      : await this.prepareReadOnlyExploration(effectiveRequest);
    const modelContext = [
      effectiveRequest.modelContext,
      explorationContext,
    ].filter((value): value is string => Boolean(value)).join("\n\n") ||
      undefined;
    const plan = shouldCreateStructuredAgentPlan(effectiveRequest.autonomy) &&
        resumeSelection?.kind !== "selected" &&
        resumeSelection?.kind !== "ambiguous"
      ? await this.prepareStructuredAgentPlan(effectiveRequest, modelContext)
      : undefined;
    throwIfCanceled(effectiveRequest.signal);

    await effectiveRequest.startActivity(
      "inference",
      "Iniciando modo agente...",
    );
    await effectiveRequest.finishActivity("completed", "Tools do workspace carregadas");

    const runtime = new AgentRuntime(
      createAgentTurnDriver(
        effectiveRequest.provider,
        effectiveRequest.promptBudget,
      ),
      effectiveRequest.tools,
    );
    const agentContext = buildAgentContext(
      modelContext,
      effectiveRequest.recentMessages,
      effectiveRequest.autonomy,
      plan,
      effectiveRequest.goal,
    );
    const runtimeStepBudget = getConversationRuntimeStepBudget(
      effectiveRequest.promptBudget,
    );
    const runtimeBudget = buildConversationRuntimeBudget(runtimeStepBudget);
    let subtaskState: AgentTaskGraphState | undefined;
    const orchestrationResult = await effectiveRequest.performanceTrace.measure(
      "agent",
      async () => {
        const orchestrated = await maybeRunSubtaskOrchestration({
          runId: effectiveRequest.runId,
          goal: effectiveRequest.goal,
          provider: effectiveRequest.provider,
          tools: effectiveRequest.tools,
          modelContext,
          recentMessages: effectiveRequest.recentMessages,
          autonomy: effectiveRequest.autonomy,
          signal: effectiveRequest.signal,
          promptBudget: effectiveRequest.promptBudget,
          subtaskBudget: effectiveRequest.subtaskBudget,
          verifierPolicy: effectiveRequest.verifierPolicy,
          subtaskStateStore: effectiveRequest.subtaskStateStore,
          resumeSelection,
          plan,
          onActivity: effectiveRequest.onActivity,
          requestApproval: effectiveRequest.requestApproval,
        });

        if (orchestrated) {
          return orchestrated;
        }

        return {
          result: await runAgentTaskWithContinuations({
            runtime,
            runRequest: {
              runId: effectiveRequest.runId,
              goal: effectiveRequest.goal,
              context: agentContext,
              signal: effectiveRequest.signal,
              autonomy: effectiveRequest.autonomy,
              enableActionDiscipline: effectiveRequest.enableActionDiscipline,
              providerNetworkRetry: effectiveRequest.providerNetworkRetry,
              enableStalledChangeSetGuidance:
                effectiveRequest.enableStalledChangeSetGuidance,
              verificationBudgetPolicy:
                effectiveRequest.verificationBudgetPolicy,
              enableTextPatchGuidance:
                effectiveRequest.enableTextPatchGuidance,
              enableScopeReview: effectiveRequest.enableScopeReview,
              enableModelProgress: effectiveRequest.enableModelProgress,
              prematureStopTrigger: effectiveRequest.prematureStopTrigger ??
                DEFAULT_PREMATURE_STOP_TRIGGER,
              maxSteps: runtimeStepBudget,
              budget: runtimeBudget,
              onActivity: effectiveRequest.onActivity,
              requestApproval: effectiveRequest.requestApproval,
            },
            signal: effectiveRequest.signal,
            maxContinuationAttempts: MAX_AGENT_CONTINUATION_ATTEMPTS,
            continuationRunIdPrefix: effectiveRequest.runId,
            buildContinuationGoal: ({ attempt, maxAttempts, result }) =>
              buildAgentContinuationGoal({
                originalGoal: effectiveRequest.goal,
                attempt,
                maxAttempts,
                result,
              }),
            buildContinuationContext: ({ result, contextProjection }) =>
              buildAgentContinuationContext(
                agentContext,
                result,
                contextProjection,
              ),
            enableContinuationContextProjection:
              Boolean(
                effectiveRequest.enableContinuationContextProjection ||
                  effectiveRequest.enableContinuationDecisionLifecycleProjection,
              ),
            buildContinuationContextProjection: ({ result }) =>
              effectiveRequest.enableContinuationDecisionLifecycleProjection
                ? buildAgentTaskContinuationDecisionLifecycleProjection(result)
                : buildAgentTaskContinuationContextProjection(result),
            continuationProjectionEconomicPolicy:
              effectiveRequest.continuationProjectionEconomicPolicy,
            onContinuationProjectionDecision:
              effectiveRequest.onContinuationProjectionDecision,
            onContinuationStart: async ({ attempt, maxAttempts }) => {
              await effectiveRequest.startActivity(
                "inference",
                `Continuando agente (${attempt}/${maxAttempts})...`,
              );
            },
            onContinuationComplete: async ({ continuation }) => {
              await effectiveRequest.finishActivity(
                continuation.status === "failed" ? "failed" : "completed",
                shouldContinueAgentTask(continuation)
                  ? "Rodada continuada atingiu um limite recuperável; avaliando nova continuação"
                  : "Rodada continuada concluída",
              );
            },
          }),
          state: undefined,
        };
      },
    );
    let result = orchestrationResult.result;
    subtaskState = orchestrationResult.state;
    throwIfCanceled(effectiveRequest.signal);

    if (result.status === "canceled") {
      throw new Error("Request canceled.");
    }

    if (result.status !== "completed") {
      throw new AgentConversationRunFailedError(result, subtaskState);
    }

    let verification = await this.verifyAgentRun(result, effectiveRequest);
    throwIfCanceled(effectiveRequest.signal);

    if (verification?.status === "failed") {
      const correction = await this.correctAgentRun(
        result,
        verification,
        runtime,
        effectiveRequest,
      );

      if (correction) {
        result = correction.result;
        verification = correction.verificationReport;
        subtaskState = undefined;
      }
    }
    throwIfCanceled(effectiveRequest.signal);

    const review = await this.reviewAgentRun(
      result,
      verification,
      effectiveRequest,
    );
    throwIfCanceled(effectiveRequest.signal);

    const responseContent = formatAgentResponseWithReview(
      formatAgentResponseWithVerification(result.content, verification),
      review,
    );

    return {
      result,
      responseContent,
      observationContext: formatAgentObservationContext(
        effectiveRequest.goal,
        result,
      ),
      history: buildAgentRunHistorySnapshot(
        effectiveRequest.goal,
        result,
        verification,
        review,
        subtaskState,
      ),
      verification,
      review,
      subtasks: subtaskState,
      metrics: result.metrics,
      status: result.status,
    };
  }

  private async prepareSubtaskResumeSelection(
    request: AgentConversationRunRequest,
  ): Promise<AgentSubtaskResumeSelection | undefined> {
    if (
      !request.subtaskStateStore ||
      !hasAgentSubtaskResumeSignal(request.goal)
    ) {
      return undefined;
    }

    return selectAgentSubtaskResumeState(
      await request.subtaskStateStore.loadResumableStates(),
      request.goal,
    );
  }

  private async prepareReadOnlyExploration(
    request: AgentConversationRunRequest,
  ): Promise<string | undefined> {
    if (!request.enableReadOnlyExploration) {
      return undefined;
    }

    throwIfCanceled(request.signal);
    await request.startActivity(
      "retrieval",
      request.roleLabels?.planner
        ? `Explorando contexto com ${request.roleLabels.planner}...`
        : "Explorando contexto do repositório...",
    );

    try {
      const exploration = await createAgentExploration({
        runId: request.runId,
        goal: request.goal,
        provider: request.plannerProvider ?? request.provider,
        tools: request.tools,
        context: request.modelContext,
        autonomy: request.autonomy,
        signal: request.signal,
        performanceTrace: request.performanceTrace,
        promptBudget: request.promptBudget,
        onActivity: request.onActivity,
      });

      await request.finishActivity(
        "completed",
        exploration
          ? "Exploração read-only concluída"
          : "Nenhuma ferramenta read-only de exploração disponível",
      );
      return exploration?.context;
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error("Request canceled.");
      }

      const message = error instanceof Error
        ? error.message
        : "Read-only exploration failed.";
      await request.finishActivity(
        "failed",
        `Exploração read-only ignorada: ${message}`,
      );
      return undefined;
    }
  }

  private async prepareStructuredAgentPlan(
    request: AgentConversationRunRequest,
    modelContext?: string,
  ): Promise<AgentPlan> {
    throwIfCanceled(request.signal);
    await request.startActivity(
      "planning",
      request.roleLabels?.planner
        ? `Montando plano do agente com ${request.roleLabels.planner}...`
        : "Montando plano do agente...",
    );

    const plannerContext = buildPlannerContext(
      modelContext,
      request.recentMessages,
    );
    let plan: AgentPlan;

    try {
      plan = await request.performanceTrace.measure(
        "planning",
        () => createAgentPlan(request.plannerProvider ?? request.provider, {
          goal: request.goal,
          context: plannerContext,
          autonomy: request.autonomy,
          signal: request.signal,
          responseLanguageInstruction: getResponseLanguageInstruction(
            request.goal,
          ),
        }),
      );
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error("Request canceled.");
      }

      const message = error instanceof Error
        ? error.message
        : "Agent planner failed.";
      console.warn(`Nav agent planner fallback: ${message}`);
      plan = buildFallbackAgentPlan(request.goal, message);
    }

    await request.publishPlan?.(plan);
    throwIfCanceled(request.signal);
    await request.finishActivity(
      "completed",
      `${plan.steps.length} planned step(s)`,
    );
    return plan;
  }

  private async correctAgentRun(
    result: AgentRunResult,
    verificationReport: AgentVerificationReport,
    runtime: AgentRuntime,
    request: AgentConversationRunRequest,
  ): Promise<
    | {
        result: AgentRunResult;
        verificationReport: AgentVerificationReport;
      }
    | undefined
  > {
    let currentResult = result;
    let currentReport = verificationReport;

    for (
      let attempt = 1;
      attempt <= MAX_AGENT_CORRECTION_ATTEMPTS &&
      currentReport.status === "failed";
      attempt += 1
    ) {
      throwIfCanceled(request.signal);
      await request.startActivity(
        "validation",
        `Corrigindo falhas de validação (${attempt}/${MAX_AGENT_CORRECTION_ATTEMPTS})...`,
      );

      const correctionGoal = buildAgentCorrectionGoal({
        originalGoal: request.goal,
        attempt,
        maxAttempts: MAX_AGENT_CORRECTION_ATTEMPTS,
        result: currentResult,
        verification: currentReport,
      });

      const correctionResult = await request.performanceTrace.measure(
        "agent",
        () => {
          const correctionStepBudget = Math.max(
            10,
            Math.ceil(getConversationRuntimeStepBudget(request.promptBudget) / 2),
          );
          const correctionContext =
            "This is an automatic correction run after verifier failure. Use the verification report as the source of truth for what must be fixed.";
          const correctionRunRequest = {
            runId: `${result.runId}-correction-${attempt}`,
            goal: correctionGoal,
            userGoal: request.goal,
            context: correctionContext,
            signal: request.signal,
            autonomy: request.autonomy,
            enableActionDiscipline: request.enableActionDiscipline,
            providerNetworkRetry: request.providerNetworkRetry,
            enableStalledChangeSetGuidance: request.enableStalledChangeSetGuidance,
            verificationBudgetPolicy: request.verificationBudgetPolicy,
            enableTextPatchGuidance: request.enableTextPatchGuidance,
            enableScopeReview: request.enableScopeReview,
            enableModelProgress: request.enableModelProgress,
            prematureStopTrigger: request.prematureStopTrigger ??
              DEFAULT_PREMATURE_STOP_TRIGGER,
            maxSteps: correctionStepBudget,
            budget: {
              ...buildConversationRuntimeBudget(correctionStepBudget),
              maxRecoveries: 1,
            },
            onActivity: request.onActivity,
            requestApproval: request.requestApproval,
          };

          return runAgentTaskWithContinuations({
            runtime,
            runRequest: correctionRunRequest,
            signal: request.signal,
            maxContinuationAttempts: 2,
            continuationRunIdPrefix: correctionRunRequest.runId,
            buildContinuationGoal: ({ attempt: continuationAttempt, maxAttempts, result }) =>
              buildAgentContinuationGoal({
                originalGoal: correctionGoal,
                attempt: continuationAttempt,
                maxAttempts,
                result,
              }),
            buildContinuationContext: ({ result, contextProjection }) =>
              buildAgentContinuationContext(
                correctionContext,
                result,
                contextProjection,
              ),
            enableContinuationContextProjection:
              Boolean(
                request.enableContinuationContextProjection ||
                  request.enableContinuationDecisionLifecycleProjection,
              ),
            buildContinuationContextProjection: ({ result }) =>
              request.enableContinuationDecisionLifecycleProjection
                ? buildAgentTaskContinuationDecisionLifecycleProjection(result)
                : buildAgentTaskContinuationContextProjection(result),
            continuationProjectionEconomicPolicy:
              request.continuationProjectionEconomicPolicy,
            onContinuationProjectionDecision:
              request.onContinuationProjectionDecision,
            onContinuationStart: async ({ attempt: continuationAttempt, maxAttempts }) => {
              await request.startActivity(
                "validation",
                `Continuando correção (${continuationAttempt}/${maxAttempts})...`,
              );
            },
            onContinuationComplete: async ({ continuation }) => {
              await request.finishActivity(
                continuation.status === "failed" ? "failed" : "completed",
                shouldContinueAgentTask(continuation)
                  ? "Correção atingiu um limite recuperável; avaliando nova continuação"
                  : "Correção continuada concluída",
              );
            },
          });
        },
      );
      throwIfCanceled(request.signal);

      if (correctionResult.status === "canceled") {
        throw new Error("Request canceled.");
      }

      currentResult = mergeAgentRunResults(currentResult, correctionResult);

      if (correctionResult.status !== "completed") {
        await request.finishActivity(
          "failed",
          `Correção interrompida: ${correctionResult.content}`,
        );
        break;
      }

      await request.finishActivity("completed", "Correção aplicada; verificando de novo");
      throwIfCanceled(request.signal);
      currentReport = await this.verifyAgentRun(
        currentResult,
        request,
      ) ?? currentReport;
      throwIfCanceled(request.signal);
    }

    return currentResult === result
      ? undefined
      : {
          result: currentResult,
          verificationReport: currentReport,
        };
  }

  private async verifyAgentRun(
    result: AgentRunResult,
    request: AgentConversationRunRequest,
  ): Promise<AgentVerificationReport | undefined> {
    throwIfCanceled(request.signal);
    if (!result.workingSet.files.some((file) => file.operation !== "read")) {
      return undefined;
    }

    await request.startActivity("validation", "Verificando alterações do agente...");

    try {
      const report = await request.performanceTrace.measure(
        "verification",
        () => new AgentVerifier(request.tools).verify(result, {
          includeGitDiff: request.verifierPolicy.includeGitDiff,
          includeDiagnostics: request.verifierPolicy.includeDiagnostics,
          includePreview: request.verifierPolicy.includePreview,
          includeTests: request.verifierPolicy.includeTests,
          packagePath: request.verifierPolicy.packagePath,
          testScript: request.verifierPolicy.testScript,
          signal: request.signal,
          requestApproval: request.requestApproval,
        }),
      );
      throwIfCanceled(request.signal);

      await request.finishActivity(
        report.status === "failed" ? "failed" : "completed",
        report.summary,
      );
      return report;
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error("Request canceled.");
      }

      const message = error instanceof Error ? error.message : "Unknown error.";
      await request.finishActivity("failed", `Verification failed: ${message}`);
      return {
        runId: result.runId,
        status: "failed",
        steps: [],
        summary: `Verification failed: ${message}.`,
      };
    }
  }

  private async reviewAgentRun(
    result: AgentRunResult,
    verificationReport: AgentVerificationReport | undefined,
    request: AgentConversationRunRequest,
  ): Promise<AgentReviewReport | undefined> {
    throwIfCanceled(request.signal);
    if (!shouldRunAgentReview(result, verificationReport)) {
      return undefined;
    }

    await request.startActivity(
      "review",
      request.roleLabels?.reviewer
        ? `Revisando diff e riscos com ${request.roleLabels.reviewer}...`
        : "Revisando diff e riscos...",
    );

    try {
      const report = await request.performanceTrace.measure(
        "review",
        () => createAgentReview(request.reviewerProvider ?? request.provider, {
          goal: request.goal,
          result,
          verification: verificationReport,
          signal: request.signal,
          responseLanguageInstruction: getResponseLanguageInstruction(
            request.goal,
          ),
        }),
      );
      throwIfCanceled(request.signal);

      await request.finishActivity(
        "completed",
        report.status === "findings"
          ? `${report.findings.length} review finding(s)`
          : report.summary,
      );
      return report;
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error("Request canceled.");
      }

      const message = error instanceof Error ? error.message : "Unknown error.";
      console.warn(`Nav agent review skipped: ${message}`);
      const skipped = buildSkippedAgentReview(
        result.runId,
        `Review skipped: ${message}`,
      );
      await request.finishActivity("failed", skipped.summary);
      return skipped;
    }
  }
}

export function selectAgentToolsForGoal(
  tools: AgentToolRegistry,
  _goal: string,
): AgentToolRegistry {
  return tools;
}

function throwIfCanceled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Request canceled.");
  }
}

function getConversationRuntimeStepBudget(
  budget: AgentPromptBudgetOptions | undefined,
): number {
  const contextWindow = budget?.contextWindow ??
    LOCAL_DEFAULT_CONTEXT_WINDOW;

  if (contextWindow <= 8_192) {
    return 20;
  }

  if (contextWindow <= 32_768) {
    return 24;
  }

  return 28;
}

function buildConversationRuntimeBudget(
  maxSteps: number,
): AgentRuntimeBudget {
  return {
    maxModelTurns: maxSteps,
    maxReadOps: Math.max(40, maxSteps * 3),
    maxMutations: Math.max(12, Math.ceil(maxSteps * 0.75)),
    maxVerificationCycles: 3,
    maxRecoveries: 3,
  };
}

function buildAgentContinuationGoal(options: {
  originalGoal: string;
  attempt: number;
  maxAttempts: number;
  result: AgentRunResult;
}): string {
  return [
    "Continue the same user task after the previous agent run reached a recoverable stop.",
    `Continuation ${options.attempt} of ${options.maxAttempts}.`,
    "",
    "Original user goal:",
    options.originalGoal,
    "",
    "Previous run status:",
    `${options.result.status}: ${options.result.content}`,
    "",
    "Use the Automatic continuation state as the source of truth for accepted changes and pending workspace operations. Do not restart completed setup, repeat accepted mutations, recreate existing files, or resume broad exploration.",
    "If the previous observation contains an error, distinguish an actual code defect from a rejected or unavailable verification command. Apply the smallest focused fix only for a concrete defect. For rejected verification, use at most one useful available alternative; if none is available, report that limitation honestly instead of starting new searches.",
    "If no concrete work remains, return the final answer now.",
  ].join("\n");
}

function buildAgentContinuationContext(
  baseContext: string | undefined,
  result: AgentRunResult,
  contextProjection?: ReturnType<typeof buildAgentTaskContinuationContextProjection>,
): string {
  return [
    baseContext,
    "Automatic continuation state:",
    formatAgentTaskContinuationState(result, { contextProjection }),
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n");
}

export function buildAgentContext(
  preparedContext: string | undefined,
  recentMessages: AIMessage[],
  autonomy: AgentAutonomyPreset,
  plan?: AgentPlan,
  goal?: string,
): string {
  const transcript = formatRecentMessages(recentMessages);
  const responseLanguageInstruction = getResponseLanguageInstruction(
    goal ?? recentMessages.at(-1)?.content ?? "",
  );

  return [
    buildAgentSystemPrompt(preparedContext),
    responseLanguageInstruction,
    transcript ? `Recent conversation:\n${transcript}` : undefined,
    plan ? formatAgentPlanForContext(plan) : undefined,
    getAgentPermissionPrompt(autonomy),
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n");
}

export function buildAgentSystemPrompt(
  preparedContext: string | undefined,
): string {
  const basePrompt =
    "You are Nav, an AI programming assistant inside VS Code. The user is building and maintaining their own software project. Help with programming, architecture, debugging, refactoring, and implementation tasks. Be concise, practical, and specific.";
  const contextPrompt = preparedContext ? `\n\n${preparedContext}` : "";

  return `${basePrompt} ${getCurrentDatePrompt()} Think like an agent: produce clear plans, identify required tools or file operations, and separate proposed actions from explanation. For new-artifact tasks in an empty or irrelevant workspace, do not keep searching for files that do not exist; declare the intended change set and create the requested files with complete content.${contextPrompt}`;
}

function buildPlannerContext(
  preparedContext: string | undefined,
  recentMessages: AIMessage[],
): string | undefined {
  const transcript = formatRecentMessages(recentMessages);

  return [
    preparedContext,
    transcript ? `Recent conversation:\n${transcript}` : undefined,
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n") || undefined;
}

function formatRecentMessages(recentMessages: AIMessage[]): string {
  return recentMessages
    .map(
      (message, index) =>
        `Message ${index + 1} (${message.role}):\n${message.content}`,
    )
    .join("\n\n");
}

function shouldCreateStructuredAgentPlan(
  autonomy: AgentAutonomyPreset,
): boolean {
  return autonomy === "ask" || autonomy === "planOnly";
}

function getAgentPermissionPrompt(autonomy: AgentAutonomyPreset): string {
  if (autonomy === "planOnly") {
    return "Current agent autonomy: Plan Only. Repository reads are automatic. Do not call write, execute, or destructive tools; inspect files as needed and then provide an implementation plan.";
  }

  if (autonomy === "autoEdit") {
    return "Current agent autonomy: Auto Edit. Repository reads and write-risk file edits are automatic. Safe validation commands allowlisted in nav.agent.commands may run automatically. Common JavaScript project setup and dependency commands may also run automatically when needed for the requested implementation. Destructive actions and other unlisted terminal commands still require explicit approval in the chat or are blocked by policy.";
  }

  return "Current agent autonomy: Ask. Repository reads are automatic. Safe validation commands allowlisted in nav.agent.commands may run automatically. File creation, exact patches to existing files, file rename, file deletion, and unlisted terminal commands require explicit approval in the chat.";
}
