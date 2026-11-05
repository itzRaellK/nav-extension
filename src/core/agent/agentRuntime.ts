import {
  isAIProviderError,
  type AIProviderError,
} from "../../providers/aiProvider";
import {
  ERR_SCOPE_REVIEW,
  ERR_UNREQUESTED_TEST_MUTATION,
  getPrematureStopGuidance,
  getScopeReviewObservation,
  getUnrequestedTestMutationObservation,
  withTextPatchCorrection,
} from "./agentActionDiscipline";
import {
  AgentActivity,
  AgentActivityKind,
  AgentApprovalPrompt,
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentDecision,
  AgentRunFailure,
  AgentRunEvaluation,
  AgentRunMetrics,
  AgentRunRequest,
  AgentRunResult,
  AgentRuntimeBudget,
  AgentStep,
  AgentTool,
  AgentToolDescriptor,
  AgentToolResult,
  AgentToolRisk,
  AgentTurnDriver,
  AgentUndoAction,
  AgentWorkingSet,
  AgentWorkingSetFile,
} from "./agentTypes";
import {
  AgentRunCanceledError,
  AgentToolRegistry,
} from "./agentToolRegistry";
import { isCommitOnlyDecisionTurn } from "./agentWorkingMemory";
import { commandLinesEqual, parsePlannedCommand } from "./agentCommandLine";

const DEFAULT_MAX_STEPS = 12;
const MAX_IDENTICAL_CONSECUTIVE_CALLS = 2;
const MAX_CONSECUTIVE_TOOL_ERROR_OBSERVATIONS = 3;
const MAX_PROVIDER_DECISION_RETRIES = 1;
const MAX_EMPTY_RESPONSE_DECISION_RETRIES = 2;
const MAX_NETWORK_DECISION_RETRIES = 4;
const STALLED_CHANGE_SET_TOOL_STEPS = 3;
const NETWORK_RETRY_BASE_DELAY_MS = 1_000;
const NETWORK_RETRY_MAX_DELAY_MS = 8_000;
const DEFAULT_PROVIDER_NETWORK_RETRY: ProviderNetworkRetryPolicy = "backoff";
const DEFAULT_VERIFICATION_BUDGET_POLICY: VerificationBudgetPolicy = "post_edit";

type VerificationBudgetPolicy = NonNullable<
  AgentRunRequest["verificationBudgetPolicy"]
>;

export type ProviderNetworkRetryPolicy = NonNullable<
  AgentRunRequest["providerNetworkRetry"]
>;
const DEFAULT_PROVIDER_RETRY_DELAY_MS = 250;
const MAX_PROVIDER_RETRY_DELAY_MS = 1_500;

type MutableAgentRunMetrics = Omit<
  AgentRunMetrics,
  "startedAt" | "completedAt" | "durationMs" | "maxSteps"
>;

export class AgentRuntime {
  private runSequence = 0;

  constructor(
    private readonly driver: AgentTurnDriver,
    private readonly tools: AgentToolRegistry,
  ) {}

  async run(request: AgentRunRequest): Promise<AgentRunResult> {
    const runId = request.runId ?? this.createRunId();
    const steps: AgentStep[] = [];
    const runStartedAt = new Date();
    let approvalSequence = 0;
    const metrics: MutableAgentRunMetrics = {
      modelDecisions: 0,
      toolCalls: 0,
      failedToolCalls: 0,
      repeatedToolLoopStops: 0,
      approvalRequests: 0,
      approvedApprovals: 0,
      deniedApprovals: 0,
      autoApprovals: 0,
      reusedReadObservations: 0,
      repeatedToolRecoveries: 0,
      budgetExhaustions: 0,
      providerRetryCount: 0,
      prematureStopNudges: 0,
      unrequestedTestMutationBlocks: 0,
    };
    const autonomy = request.autonomy ?? "ask";
    const actionDiscipline = request.enableActionDiscipline !== false;
    const textPatchGuidance = request.enableTextPatchGuidance !== false;
    let runtimeGuidance: string | undefined;
    const maxSteps = Math.min(
      50,
      Math.max(
        1,
        request.budget?.maxModelTurns ?? request.maxSteps ?? DEFAULT_MAX_STEPS,
      ),
    );
    const runtimeBudget = normalizeRuntimeBudget(request.budget, maxSteps);

    try {
      for (let index = 0; index < maxSteps; index += 1) {
        this.throwIfCanceled(request.signal);
        const decisionActivity = this.createActivity(
          runId,
          `decision-${index}`,
          "inference",
          "Planejando a próxima ação…",
        );
        await request.onActivity?.(decisionActivity);

        const startedAt = new Date().toISOString();
        let decision: AgentDecision;

        try {
          const runtimeCorrectiveGuidance = [
            runtimeGuidance,
            buildDynamicRuntimeGuidance(steps),
            request.enableStalledChangeSetGuidance === false
              ? undefined
              : buildStalledChangeSetGuidance(steps, (name) =>
                this.isMutatingTool(name)
              ),
          ].filter(Boolean).join("\n\n") || undefined;

          const selectedTools = selectAgentTurnTools(
            this.tools.list(),
            steps,
            autonomy,
          );
          const turnTools = isCommitOnlyDecisionTurn(request.contextProjection)
            ? []
            : selectedTools;

          decision = await this.decideWithProviderRetry(
            {
              runId,
              goal: request.goal,
              context: runtimeCorrectiveGuidance
                ? [
                    `Runtime corrective feedback:\n${runtimeCorrectiveGuidance}`,
                    request.context,
                  ].filter(Boolean).join("\n\n")
                : request.context,
              stableContext: request.context ?? "",
              runtimeGuidance: runtimeCorrectiveGuidance,
              onModelProgress: request.enableModelProgress
                ? createModelProgressReporter(
                  decisionActivity,
                  request.onActivity,
                )
                : undefined,
              tools: turnTools,
              steps: [...steps],
              contextProjection: request.contextProjection,
              signal: request.signal,
              textPatchGuidance,
            },
            decisionActivity,
            request,
            metrics,
          );
        } catch (error) {
          await request.onActivity?.({
            ...this.completeActivity(decisionActivity, "failed"),
            detail:
              error instanceof Error
                ? this.getObservationDetail(error.message)
                : "Model decision failed",
          });
          throw error;
        }
        this.throwIfCanceled(request.signal);
        await request.onActivity?.(
          this.completeActivity(decisionActivity, "completed"),
        );

        if (decision.type === "tool") {
          decision = this.normalizeToolDecision(decision);
        }

        const provenanceId = getStepProvenanceId(runId, index);

        if (decision.type === "final") {
          const pendingWorkspaceOperations = autonomy === "planOnly"
            ? []
            : getPendingWorkspaceChangeSetOperations(steps);
          const unappliedChangeSet = autonomy === "planOnly"
            ? undefined
            : getUnappliedPlanOnlyChangeSet(steps);

          steps.push({
            index,
            provenanceId,
            decision,
            startedAt,
            completedAt: new Date().toISOString(),
          });

          const prematureStopGuidance =
            actionDiscipline &&
              request.prematureStopTrigger !== undefined &&
              !request.priorMutationAttempted &&
              metrics.prematureStopNudges === 0 &&
              index < maxSteps - 1
              ? getPrematureStopGuidance({
                goal: request.userGoal ?? request.goal,
                autonomy,
                steps: steps.slice(0, -1),
                finalContent: decision.content,
                trigger: request.prematureStopTrigger,
                isMutatingTool: (name) => this.isMutatingTool(name),
              })
              : undefined;

          if (prematureStopGuidance) {
            metrics.prematureStopNudges =
              (metrics.prematureStopNudges ?? 0) + 1;
            runtimeGuidance = withTextPatchCorrection(
              prematureStopGuidance,
              decision.content,
              textPatchGuidance,
            );
            continue;
          }

          if (unappliedChangeSet) {
            const message = [
              "Agent stopped after planning changes without applying them.",
              "A workspace.planChanges observation is not a file edit.",
              `Pending operation(s): ${unappliedChangeSet.operations
                .filter(isExecutableChangeSetOperation)
                .map(formatPlannedOperation)
                .join("; ")}.`,
              "Call the matching write, command, or verification tool before returning a completed final answer.",
            ].join(" ");

            if (index < maxSteps - 1) {
              runtimeGuidance = withTextPatchCorrection(
                message,
                decision.content,
                textPatchGuidance,
              );
              continue;
            }

            return buildRunResult(
              runId,
              "failed",
              message,
              steps,
              runStartedAt,
              maxSteps,
              metrics,
              {
                source: "runtime",
                message,
              },
            );
          }

          if (pendingWorkspaceOperations.length) {
            runtimeGuidance = withTextPatchCorrection(
              [
                "The latest change set is only partially applied.",
                `Pending operation(s): ${pendingWorkspaceOperations
                  .map(formatPlannedOperation)
                  .join("; ")}.`,
                "Call the matching workspace tool for every pending operation before returning a final answer.",
              ].join(" "),
              decision.content,
              textPatchGuidance,
            );
            continue;
          }

          return buildRunResult(
            runId,
            "completed",
            decision.content,
            steps,
            runStartedAt,
            maxSteps,
            metrics,
          );
        }

        const repeatedLoopObservation = this.getRepeatedLoopObservation(
          decision,
          steps,
        );

        if (repeatedLoopObservation) {
          metrics.repeatedToolRecoveries += 1;
          const completedAt = new Date().toISOString();

          steps.push({
            index,
            provenanceId,
            decision,
            observation: withObservationProvenance(
              repeatedLoopObservation,
              provenanceId,
            ),
            startedAt,
            completedAt,
          });

          await request.onActivity?.({
            id: `${runId}-tool-${index}`,
            runId,
            kind: "tool",
            status: "completed",
            label: `Reutilizando resultado de ${decision.name}`,
            detail: this.getObservationDetail(repeatedLoopObservation.content),
            startedAt,
            completedAt,
          });
          continue;
        }

        const knownMissingFileObservation = getKnownMissingFileObservation(
          decision,
          steps,
        ) ?? (actionDiscipline
          ? getUnrequestedTestMutationObservation(
            decision,
            steps,
            request.userGoal ?? request.goal,
          )
          : undefined) ?? (actionDiscipline &&
            request.enableScopeReview === true
          ? getScopeReviewObservation(
            decision,
            steps,
            request.userGoal ?? request.goal,
          )
          : undefined);
        if (
          knownMissingFileObservation?.metadata?.code ===
            ERR_UNREQUESTED_TEST_MUTATION
        ) {
          metrics.unrequestedTestMutationBlocks =
            (metrics.unrequestedTestMutationBlocks ?? 0) + 1;
        }

        if (knownMissingFileObservation) {
          metrics.failedToolCalls += 1;
          const completedAt = new Date().toISOString();

          steps.push({
            index,
            provenanceId,
            decision,
            observation: withObservationProvenance(
              knownMissingFileObservation,
              provenanceId,
            ),
            startedAt,
            completedAt,
          });

          await request.onActivity?.({
            id: `${runId}-tool-${index}`,
            runId,
            kind: "tool",
            status: "failed",
            label: knownMissingFileObservation.metadata?.code ===
                ERR_UNREQUESTED_TEST_MUTATION
              ? "Preservando testes que o pedido não mencionou"
              : knownMissingFileObservation.metadata?.code === ERR_SCOPE_REVIEW
              ? "Revisando o escopo do plano contra o pedido"
              : `Evitando caminho inexistente em ${decision.name}`,
            detail: this.getObservationDetail(knownMissingFileObservation.content),
            startedAt,
            completedAt,
          });

          if (this.hasTooManyConsecutiveToolErrors(steps)) {
            return buildRunResult(
              runId,
              "failed",
              `Agent stopped after ${MAX_CONSECUTIVE_TOOL_ERROR_OBSERVATIONS} consecutive tool errors. Last error: ${knownMissingFileObservation.content}`,
              steps,
              runStartedAt,
              maxSteps,
              metrics,
              {
                source: "runtime",
                message:
                  `Agent stopped after ${MAX_CONSECUTIVE_TOOL_ERROR_OBSERVATIONS} consecutive tool errors. Last error: ${knownMissingFileObservation.content}`,
              },
            );
          }

          continue;
        }

        if (this.isRepeatedLoop(decision, steps)) {
          metrics.failedToolCalls += 1;
          metrics.repeatedToolRecoveries += 1;
          const observation = buildRepeatedToolCallObservation(
            decision,
            steps,
          );
          const completedAt = new Date().toISOString();

          steps.push({
            index,
            provenanceId,
            decision,
            observation: withObservationProvenance(
              observation,
              provenanceId,
            ),
            startedAt,
            completedAt,
          });

          await request.onActivity?.({
            id: `${runId}-tool-${index}`,
            runId,
            kind: "tool",
            status: "failed",
            label: `Evitando repetição de ${decision.name}`,
            detail: this.getObservationDetail(observation.content),
            startedAt,
            completedAt,
          });

          if (this.hasTooManyConsecutiveToolErrors(steps)) {
            metrics.repeatedToolLoopStops += 1;
            return buildRunResult(
              runId,
              "failed",
              `Agent stopped after repeated identical tool-call guidance was ignored. Last repeated tool: ${decision.name}.`,
              steps,
              runStartedAt,
              maxSteps,
              metrics,
              {
                source: "runtime",
                message:
                  `Agent stopped after repeated identical tool-call guidance was ignored. Last repeated tool: ${decision.name}.`,
              },
            );
          }

          continue;
        }

        const repeatedBudgetViolation = getRepeatedEquivalentBudgetViolation(
          decision,
          steps,
          runtimeBudget,
        );

        if (repeatedBudgetViolation) {
          metrics.failedToolCalls += 1;
          metrics.budgetExhaustions += 1;
          const completedAt = new Date().toISOString();

          steps.push({
            index,
            provenanceId,
            decision,
            observation: withObservationProvenance(
              repeatedBudgetViolation,
              provenanceId,
            ),
            startedAt,
            completedAt,
          });

          return buildRunResult(
            runId,
            "failed",
            repeatedBudgetViolation.content,
            steps,
            runStartedAt,
            maxSteps,
            metrics,
            {
              source: "runtime",
              message: repeatedBudgetViolation.content,
            },
          );
        }

        metrics.toolCalls += 1;

        const tool = this.tools.get(decision.name);
        const verificationBudget = request.verificationBudgetPolicy ??
          DEFAULT_VERIFICATION_BUDGET_POLICY;
        const budgetViolation = getRuntimeBudgetViolation(
          decision,
          tool,
          steps,
          runtimeBudget,
          verificationBudget,
        );

        if (budgetViolation) {
          metrics.failedToolCalls += 1;
          metrics.budgetExhaustions += 1;
          const completedAt = new Date().toISOString();
          const softVerificationLimit = verificationBudget === "post_edit" &&
            budgetViolation.metadata?.budget === "verification cycles" &&
            hasAppliedWorkspaceMutation(steps);

          steps.push({
            index,
            provenanceId,
            decision,
            observation: withObservationProvenance(
              softVerificationLimit
                ? {
                  ...budgetViolation,
                  content:
                    `${budgetViolation.content} Your edits are already applied and the runner verifies them after you finish; do not run more checks. Finish now with a summary of what changed.`,
                }
                : budgetViolation,
              provenanceId,
            ),
            startedAt,
            completedAt,
          });

          if (softVerificationLimit) {
            // After an applied edit, running out of checks is not a failed
            // task (C1.16/C1.17: correct edits with passing tests were
            // reported as failures). Let the agent finish; the conversation
            // runner's verifier still checks the result.
            continue;
          }

          return buildRunResult(
            runId,
            "failed",
            budgetViolation.content,
            steps,
            runStartedAt,
            maxSteps,
            metrics,
            {
              source: "runtime",
              message: budgetViolation.content,
            },
          );
        }

        const toolActivityDefinition = tool?.getActivity?.(decision.input);
        const toolActivity = this.createActivity(
          runId,
          `tool-${index}`,
          toolActivityDefinition?.kind ?? this.getActivityKind(tool?.risk),
          toolActivityDefinition?.label ?? `Executando ${decision.name}…`,
          toolActivityDefinition?.detail,
        );
        await request.onActivity?.(toolActivity);

        const blockedObservation = getPlanOnlyObservation(
          autonomy,
          decision.name,
          tool?.risk,
        );

        if (blockedObservation) {
          metrics.failedToolCalls += 1;
          const completedAt = new Date().toISOString();

          steps.push({
            index,
            provenanceId,
            decision,
            observation: withObservationProvenance(
              blockedObservation,
              provenanceId,
            ),
            startedAt,
            completedAt,
          });

          await request.onActivity?.({
            ...this.completeActivity(toolActivity, "failed"),
            detail: this.getObservationDetail(blockedObservation.content),
          });
          continue;
        }

        const changeSetViolation = getChangeSetViolationObservation(
          decision,
          tool,
          steps,
        );

        if (changeSetViolation) {
          metrics.failedToolCalls += 1;
          const completedAt = new Date().toISOString();

          steps.push({
            index,
            provenanceId,
            decision,
            observation: withObservationProvenance(
              changeSetViolation,
              provenanceId,
            ),
            startedAt,
            completedAt,
          });

          await request.onActivity?.({
            ...this.completeActivity(toolActivity, "failed"),
            detail: this.getObservationDetail(changeSetViolation.content),
          });

          if (this.hasTooManyConsecutiveToolErrors(steps)) {
            return buildRunResult(
              runId,
              "failed",
              `Agent stopped after ${MAX_CONSECUTIVE_TOOL_ERROR_OBSERVATIONS} consecutive tool errors. Last error: ${changeSetViolation.content}`,
              steps,
              runStartedAt,
              maxSteps,
              metrics,
            );
          }

          continue;
        }

        let observation: AgentToolResult;

        try {
          observation = await this.tools.execute(
            decision.name,
            decision.input,
            {
              runId,
              signal: request.signal,
              requestApproval: async (prompt) => {
                approvalSequence += 1;
                metrics.approvalRequests += 1;
                const automaticDecision = getAutomaticApprovalDecision(
                  autonomy,
                  prompt.risk,
                  decision.name,
                  prompt,
                );

                if (automaticDecision) {
                  metrics.approvedApprovals += 1;
                  metrics.autoApprovals += 1;
                  await request.onActivity?.({
                    id: `${runId}-approval-${approvalSequence}`,
                    runId,
                    kind: "approval",
                    status: "completed",
                    label: prompt.title,
                    detail: "Autorizado pelo preset Auto Edit",
                    startedAt: new Date().toISOString(),
                    completedAt: new Date().toISOString(),
                  });
                  return automaticDecision;
                }

                const approvalActivity: AgentActivity = {
                  id: `${runId}-approval-${approvalSequence}`,
                  runId,
                  kind: "approval",
                  status: "waiting",
                  label: prompt.title,
                  detail: prompt.description,
                  startedAt: new Date().toISOString(),
                };
                await request.onActivity?.(approvalActivity);
                this.throwIfCanceled(request.signal);
                const userDecision = request.requestApproval
                  ? await request.requestApproval({
                      ...prompt,
                      id: approvalActivity.id,
                      runId,
                    })
                  : "denied";
                this.throwIfCanceled(request.signal);
                if (userDecision === "approved") {
                  metrics.approvedApprovals += 1;
                } else {
                  metrics.deniedApprovals += 1;
                }
                await request.onActivity?.({
                  ...approvalActivity,
                  status: "completed",
                  detail:
                    userDecision === "approved"
                      ? "Autorizado pelo usuário"
                      : "Negado pelo usuário",
                  completedAt: new Date().toISOString(),
                });
                return userDecision;
              },
            },
          );
        } catch (error) {
          await request.onActivity?.({
            ...this.completeActivity(toolActivity, "failed"),
            detail:
              error instanceof Error
                ? this.getObservationDetail(error.message)
                : "Tool execution failed",
          });
          throw error;
        }
        // Keep fresh read contents even when the SHA is unchanged. Prompt
        // compaction may have evicted the earlier observation; a reference to
        // that step cannot replace the evidence returned by this tool call.
        observation = addRuntimeStrategicGuidance(
          decision,
          observation,
          steps,
          this.tools.list(),
        );
        observation = withObservationProvenance(observation, provenanceId);
        if (observation.metadata?.cached === true) {
          metrics.reusedReadObservations += 1;
        }
        if (observation.isError) {
          metrics.failedToolCalls += 1;
        }
        const completedAt = new Date().toISOString();

        steps.push({
          index,
          provenanceId,
          decision,
          observation,
          startedAt,
          completedAt,
        });

        if (
          runtimeGuidance &&
          !observation.isError &&
          !getPendingWorkspaceChangeSetOperations(steps).length
        ) {
          runtimeGuidance = undefined;
        }

        await request.onActivity?.({
          ...this.completeActivity(
            toolActivity,
            observation.isError ? "failed" : "completed",
          ),
          detail: this.getObservationDetail(observation.content),
        });

        if (this.hasTooManyConsecutiveToolErrors(steps)) {
          return buildRunResult(
            runId,
            "failed",
            `Agent stopped after ${MAX_CONSECUTIVE_TOOL_ERROR_OBSERVATIONS} consecutive tool errors. Last error: ${observation.content}`,
            steps,
            runStartedAt,
            maxSteps,
            metrics,
          );
        }
      }

      return buildRunResult(
        runId,
        "max_steps",
        `Agent stopped after reaching the ${maxSteps}-step limit.`,
        steps,
        runStartedAt,
        maxSteps,
        metrics,
      );
    } catch (error) {
      if (error instanceof AgentRunCanceledError || request.signal?.aborted) {
        return buildRunResult(
          runId,
          "canceled",
          "Agent run canceled.",
          steps,
          runStartedAt,
          maxSteps,
          metrics,
        );
      }

      const failure = getRunFailure(error);
      recordFailureMetrics(metrics, failure);

      return buildRunResult(
        runId,
        "failed",
        failure.message,
        steps,
        runStartedAt,
        maxSteps,
        metrics,
        failure,
      );
    }
  }

  private createRunId(): string {
    this.runSequence += 1;
    return `agent-${Date.now()}-${this.runSequence}`;
  }

  private createActivity(
    runId: string,
    id: string,
    kind: AgentActivityKind,
    label: string,
    detail?: string,
  ): AgentActivity {
    return {
      id: `${runId}-${id}`,
      runId,
      kind,
      status: "running",
      label,
      detail,
      startedAt: new Date().toISOString(),
    };
  }

  private completeActivity(
    activity: AgentActivity,
    status: "completed" | "failed",
  ): AgentActivity {
    return {
      ...activity,
      status,
      completedAt: new Date().toISOString(),
    };
  }

  private getActivityKind(
    risk: "read" | "write" | "execute" | "destructive" | undefined,
  ): AgentActivityKind {
    if (risk === "write" || risk === "destructive") {
      return "edit";
    }

    if (risk === "execute") {
      return "validation";
    }

    return "tool";
  }

  private getObservationDetail(content: string): string {
    const firstLine = content.split(/\r?\n/, 1)[0].trim();
    return firstLine.length > 160
      ? `${firstLine.slice(0, 157)}...`
      : firstLine;
  }

  private getRepeatedLoopObservation(
    decision: Extract<AgentDecision, { type: "tool" }>,
    steps: AgentStep[],
  ): AgentToolResult | undefined {
    if (!isRecoverableRepeatedTool(decision.name)) {
      return undefined;
    }

    const signature = this.getToolCallSignature(decision);
    const repeatedSteps: AgentStep[] = [];

    for (let index = steps.length - 1; index >= 0; index -= 1) {
      const previous = steps[index];

      if (
        previous.decision.type !== "tool" ||
        this.getToolCallSignature(previous.decision) !== signature
      ) {
        break;
      }

      repeatedSteps.push(previous);
    }

    if (repeatedSteps.length < MAX_IDENTICAL_CONSECUTIVE_CALLS) {
      return undefined;
    }

    const successful = repeatedSteps.filter((step) =>
      step.observation && !step.observation.isError
    );

    if (!successful.length) {
      return undefined;
    }

    const previous = successful[0];
    const files = getStringArray(previous.observation?.metadata?.files);

    return {
      content: [
        `ERR_ALREADY_APPLIED: ${decision.name} was already accepted for this exact input at step ${previous.index}.`,
        files.length
          ? `Affected file(s): ${files.join(", ")}.`
          : "No additional workspace mutation was executed.",
        "Do not repeat the same tool call. Continue with verification or final response using the previous confirmed observation.",
      ].join(" "),
      metadata: {
        code: "ERR_ALREADY_APPLIED",
        repeatedToolCall: true,
        alreadyApplied: true,
        tool: decision.name,
        reusedStep: previous.index,
        files,
      },
    };
  }

  private isRepeatedLoop(
    decision: Extract<AgentDecision, { type: "tool" }>,
    steps: AgentStep[],
  ): boolean {
    const signature = this.getToolCallSignature(decision);
    let repeated = 0;

    for (let index = steps.length - 1; index >= 0; index -= 1) {
      const previous = steps[index].decision;

      if (
        previous.type !== "tool" ||
        this.getToolCallSignature(previous) !== signature
      ) {
        break;
      }

      repeated += 1;
    }

    return repeated >= MAX_IDENTICAL_CONSECUTIVE_CALLS;
  }

  private getToolCallSignature(
    decision: Extract<AgentDecision, { type: "tool" }>,
  ): string {
    return `${decision.name}:${stableStringify(decision.input)}`;
  }

  private normalizeToolDecision(
    decision: Extract<AgentDecision, { type: "tool" }>,
  ): Extract<AgentDecision, { type: "tool" }> {
    const resolvedName = this.tools.resolveName(decision.name);

    if (resolvedName === decision.name) {
      return decision;
    }

    return {
      ...decision,
      name: resolvedName,
    };
  }

  private hasTooManyConsecutiveToolErrors(steps: AgentStep[]): boolean {
    let errors = 0;

    for (let index = steps.length - 1; index >= 0; index -= 1) {
      const step = steps[index];

      if (step.decision.type !== "tool" || !step.observation?.isError) {
        break;
      }

      errors += 1;
    }

    return errors >= MAX_CONSECUTIVE_TOOL_ERROR_OBSERVATIONS;
  }

  /** Whether a tool can change the workspace, directly or through a command. */
  isMutatingTool(name: string): boolean {
    const risk = this.tools.get(name)?.risk;
    return risk === "write" || risk === "destructive" || risk === "execute";
  }

  private throwIfCanceled(signal: AbortSignal | undefined): void {
    if (signal?.aborted) {
      throw new AgentRunCanceledError();
    }
  }

  private async decideWithProviderRetry(
    turnRequest: Parameters<AgentTurnDriver["decide"]>[0],
    activity: AgentActivity,
    runRequest: AgentRunRequest,
    metrics: MutableAgentRunMetrics,
  ): Promise<AgentDecision> {
    let retryAttempt = 0;

    while (true) {
      this.throwIfCanceled(runRequest.signal);
      try {
        metrics.modelDecisions += 1;
        return await this.driver.decide(turnRequest);
      } catch (error) {
        const networkRetry = runRequest.providerNetworkRetry ??
          DEFAULT_PROVIDER_NETWORK_RETRY;
        const maxRetries = getMaxProviderDecisionRetries(error, networkRetry);

        if (!isRetryableProviderDecisionError(error) || retryAttempt >= maxRetries) {
          throw error;
        }

        retryAttempt += 1;
        if (isAIProviderError(error) && error.category === "invalid_tool_arguments") {
          turnRequest = {
            ...turnRequest,
            context: [
              "Your last response was rejected before any tool executed: " + error.message,
              "Retry the next action using one native tool call with a complete JSON object. Escape newlines, quotes and backslashes inside strings. Keep generated file content concise and create one file at a time to fit the output budget. Do not repeat discovery or claim that the rejected call changed files. If a change plan is still required, submit it first.",
              turnRequest.context,
            ].filter(Boolean).join("\n\n"),
          };
        }
        metrics.providerRetryCount = (metrics.providerRetryCount ?? 0) + 1;
        const retryDelayMs = getProviderRetryDelayMs(
          error,
          retryAttempt,
          networkRetry,
        );
        const retryDetail = formatProviderRetryDetail(
          error,
          retryAttempt,
          maxRetries,
          retryDelayMs,
        );

        await runRequest.onActivity?.({
          ...activity,
          detail: retryDetail,
        });
        await waitForRetry(retryDelayMs, runRequest.signal);
      }
    }
  }
}

const MODEL_PROGRESS_INTERVAL_MS = 1_000;

function createModelProgressReporter(
  activity: AgentActivity,
  onActivity: AgentRunRequest["onActivity"],
): (chars: number) => void {
  let lastReportMs = 0;
  return (chars) => {
    const now = Date.now();
    if (now - lastReportMs < MODEL_PROGRESS_INTERVAL_MS) {
      return;
    }
    lastReportMs = now;
    void onActivity?.({
      ...activity,
      label: `Modelo respondendo… ${(chars / 1_000).toFixed(1)}k caracteres`,
    });
  };
}

export function selectAgentTurnTools(
  tools: AgentToolDescriptor[],
  steps: AgentStep[],
  autonomy: AgentRunRequest["autonomy"] = "ask",
): AgentToolDescriptor[] {
  const planToolAvailable = tools.some(
    (tool) => tool.name === "workspace.planChanges",
  );

  if (!planToolAvailable) {
    return tools;
  }

  const discoveryTools = tools.filter(
    (tool) => tool.risk === "read" && tool.effects?.command !== true,
  );

  if (autonomy === "planOnly") {
    return discoveryTools;
  }

  const changeSet = getLatestChangeSet(steps);

  if (!changeSet) {
    return discoveryTools;
  }

  const requiredNames = new Set<string>();

  for (const operation of changeSet.operations) {
    switch (operation.kind) {
      case "create":
        requiredNames.add("workspace.createFile");
        break;
      case "edit":
        requiredNames.add("workspace.applyPatch");
        break;
      case "rename":
        requiredNames.add("workspace.renameFile");
        break;
      case "delete":
        requiredNames.add("workspace.deleteFile");
        break;
      case "command":
        requiredNames.add("terminal.run");
        break;
      case "verify":
        requiredNames.add("tests.run");
        requiredNames.add("git.status");
        requiredNames.add("git.diff");
        requiredNames.add("diagnostics.get");
        requiredNames.add("browser.preview");
        break;
    }
  }

  return tools.filter(
    (tool) => discoveryTools.includes(tool) || requiredNames.has(tool.name),
  );
}

export function getMaxProviderDecisionRetries(
  error: unknown,
  networkRetry: ProviderNetworkRetryPolicy,
): number {
  if (!isAIProviderError(error)) {
    return MAX_PROVIDER_DECISION_RETRIES;
  }
  if (error.category === "empty_response") {
    return MAX_EMPTY_RESPONSE_DECISION_RETRIES;
  }
  if (error.category === "network" && networkRetry === "backoff") {
    return MAX_NETWORK_DECISION_RETRIES;
  }
  return MAX_PROVIDER_DECISION_RETRIES;
}

function buildRunResult(
  runId: string,
  status: AgentRunResult["status"],
  content: string,
  steps: AgentStep[],
  runStartedAt: Date,
  maxSteps: number,
  metrics: MutableAgentRunMetrics,
  failure?: AgentRunFailure,
): AgentRunResult {
  const completedAt = new Date();

  return {
    runId,
    status,
    content,
    steps,
    workingSet: buildWorkingSet(steps),
    undoPlan: buildUndoPlan(steps),
    changeSet: getLatestChangeSet(steps),
    failure,
    evaluation: evaluateRun(steps, metrics),
    metrics: {
      startedAt: runStartedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs: completedAt.getTime() - runStartedAt.getTime(),
      maxSteps,
      ...metrics,
    },
  };
}

function getStepProvenanceId(runId: string, index: number): string {
  return `${runId}.step.${index}`;
}

function withObservationProvenance(
  observation: AgentToolResult,
  provenanceId: string,
): AgentToolResult {
  return {
    ...observation,
    metadata: {
      ...(observation.metadata ?? {}),
      provenanceId,
    },
  };
}

function getRunFailure(error: unknown): AgentRunFailure {
  if (isAIProviderError(error)) {
    return getProviderFailure(error);
  }

  return {
    source: "runtime",
    message: error instanceof Error ? error.message : "Agent run failed.",
  };
}

function getProviderFailure(error: AIProviderError): AgentRunFailure {
  return {
    source: "provider",
    message: error.message,
    providerCategory: error.category,
    provider: error.provider,
    model: error.model,
    statusCode: error.statusCode,
    retryAfterMs: error.retryAfterMs,
  };
}

function recordFailureMetrics(
  metrics: MutableAgentRunMetrics,
  failure: AgentRunFailure,
): void {
  if (failure.source !== "provider") {
    return;
  }

  metrics.providerErrorCategory = failure.providerCategory;
  metrics.providerErrorStatusCode = failure.statusCode;
  metrics.providerRetryAfterMs = failure.retryAfterMs;
}

function isRetryableProviderDecisionError(error: unknown): boolean {
  if (!isAIProviderError(error)) {
    return false;
  }

  return (
    error.category === "rate_limit" ||
    error.category === "timeout" ||
    error.category === "network" ||
    error.category === "overloaded" ||
    error.category === "empty_response" ||
    error.category === "invalid_tool_arguments"
  );
}

export function getProviderRetryDelayMs(
  error: unknown,
  retryAttempt: number,
  networkRetry: ProviderNetworkRetryPolicy,
): number {
  if (!isAIProviderError(error)) {
    return DEFAULT_PROVIDER_RETRY_DELAY_MS;
  }

  if (error.category === "network" && networkRetry === "backoff") {
    // Connectivity drops last seconds, not milliseconds: back off
    // exponentially, honoring a longer server-provided Retry-After.
    const backoffMs = Math.min(
      NETWORK_RETRY_BASE_DELAY_MS * 2 ** Math.max(retryAttempt - 1, 0),
      NETWORK_RETRY_MAX_DELAY_MS,
    );
    return Math.max(backoffMs, error.retryAfterMs ?? 0);
  }

  return Math.min(
    Math.max(error.retryAfterMs ?? DEFAULT_PROVIDER_RETRY_DELAY_MS, 0),
    MAX_PROVIDER_RETRY_DELAY_MS,
  );
}

function formatProviderRetryDetail(
  error: unknown,
  retryAttempt: number,
  maxRetries: number,
  retryDelayMs: number,
): string {
  const category = isAIProviderError(error) ? error.category : "unknown";

  return `Provider ${category} failure; retrying model decision ${retryAttempt}/${maxRetries} in ${Math.ceil(
    retryDelayMs / 1000,
  )}s.`;
}

async function waitForRetry(
  delayMs: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (delayMs <= 0) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const timeout = setTimeout(() => {
      cleanup();
      resolve();
    }, delayMs);
    const abort = () => {
      clearTimeout(timeout);
      cleanup();
      reject(new AgentRunCanceledError());
    };

    if (signal?.aborted) {
      abort();
      return;
    }

    signal?.addEventListener("abort", abort, { once: true });
  });
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(",")}}`;
  }

  return JSON.stringify(value);
}

function buildUndoPlan(steps: AgentStep[]): AgentUndoAction[] {
  const undoPlan: AgentUndoAction[] = [];

  for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
    const actions = steps[stepIndex].observation?.undoActions ?? [];

    for (let actionIndex = actions.length - 1; actionIndex >= 0; actionIndex -= 1) {
      undoPlan.push(actions[actionIndex]);
    }
  }

  return undoPlan;
}

function addRuntimeStrategicGuidance(
  decision: Extract<AgentDecision, { type: "tool" }>,
  observation: AgentToolResult,
  steps: AgentStep[],
  tools: AgentToolDescriptor[],
): AgentToolResult {
  if (
    observation.isError ||
    !hasWorkspaceCreationTools(tools) ||
    !isNonProductiveDiscovery(decision, observation)
  ) {
    return observation;
  }

  const nonProductiveDiscoveryCount =
    getConsecutiveNonProductiveDiscoveryCount(steps) + 1;

  if (nonProductiveDiscoveryCount < 2) {
    return observation;
  }

  return {
    ...observation,
    content: [
      observation.content,
      "Runtime guidance: recent discovery tools found no matching workspace files. If the user's goal is to create new artifacts, stop searching for files that do not exist; call workspace.planChanges with the intended create operations, then call workspace.createFile with complete file contents. Continue discovery only when existing project conventions are needed.",
    ].join("\n\n"),
    metadata: {
      ...(observation.metadata ?? {}),
      runtimeGuidance: "greenfield-creation-after-empty-discovery",
      nonProductiveDiscoveryCount,
    },
  };
}

function hasWorkspaceCreationTools(tools: AgentToolDescriptor[]): boolean {
  return tools.some((tool) => tool.name === "workspace.createFile") &&
    tools.some((tool) => tool.name === "workspace.planChanges");
}

function getConsecutiveNonProductiveDiscoveryCount(steps: AgentStep[]): number {
  let count = 0;

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];

    if (
      step.decision.type !== "tool" ||
      !step.observation ||
      !isNonProductiveDiscovery(step.decision, step.observation)
    ) {
      break;
    }

    count += 1;
  }

  return count;
}

function isNonProductiveDiscovery(
  decision: Extract<AgentDecision, { type: "tool" }>,
  observation: AgentToolResult,
): boolean {
  if (observation.isError) {
    return false;
  }

  if (decision.name === "workspace.listFiles" || decision.name === "workspace.searchText") {
    return observation.metadata?.count === 0;
  }

  return decision.name === "navbrain.search" && observation.metadata?.found === false;
}

function buildDynamicRuntimeGuidance(steps: AgentStep[]): string | undefined {
  const missingPaths = getKnownMissingReadPaths(steps);

  if (!missingPaths.length) {
    return undefined;
  }

  const latestFileList = getLatestFileListObservation(steps);
  const candidatePaths = getKnownMissingCandidatePaths(steps);
  const candidateGuidance = candidatePaths.length
    ? `Candidate existing path(s): ${candidatePaths.join(", ")}.`
    : "If no listed path matches the intended target, plan a create or rename operation instead of reading the missing path again.";
  const fileListGuidance = latestFileList
    ? `Latest file-list observation is already available; do not call workspace.listFiles again with the same input. Use these paths exactly:\n${truncateRepeatedToolObservation(latestFileList, 1_200)}`
    : undefined;

  return [
    `Known missing file path(s): ${missingPaths.join(", ")}.`,
    "Do not call workspace.readFile or workspace.readRange for those exact paths again unless a later write/rename creates them.",
    candidateGuidance,
    fileListGuidance,
  ].filter((value): value is string => Boolean(value)).join("\n");
}

/**
 * An accepted change set whose edits stay pending while the agent keeps
 * calling non-mutating tools is stalled (C1.15: GLM reread the same three
 * files 11-12 times each after an accepted plan and never applied it).
 * Rereading unchanged files adds nothing, so point the agent back at the
 * pending operations on every turn until it writes or revises the plan.
 */
export function buildStalledChangeSetGuidance(
  steps: AgentStep[],
  isMutatingTool: (name: string) => boolean,
): string | undefined {
  const latest = getLatestChangeSetStep(steps);
  if (!latest) {
    return undefined;
  }

  const pending = getPendingWorkspaceChangeSetOperations(steps);
  if (!pending.length) {
    return undefined;
  }

  const stepsSincePlan = steps.slice(steps.indexOf(latest.step) + 1);
  const toolStepsSincePlan = stepsSincePlan.filter((step) =>
    step.decision.type === "tool"
  );
  const wroteSincePlan = toolStepsSincePlan.some((step) =>
    step.decision.type === "tool" && isMutatingTool(step.decision.name)
  );
  if (
    wroteSincePlan ||
    toolStepsSincePlan.length < STALLED_CHANGE_SET_TOOL_STEPS
  ) {
    return undefined;
  }

  return [
    `An accepted change set is waiting to be applied: ${pending.map(formatPlannedOperation).join("; ")}.`,
    `You have made ${toolStepsSincePlan.length} tool call(s) since accepting it without writing.`,
    "The target files have not changed since you read them, so reading them again adds no information.",
    "Apply the pending edit(s) now with workspace.applyPatch using the sha256 from your latest read, then verify.",
    "If the plan is wrong, submit a revised workspace.planChanges instead of reading again.",
  ].join(" ");
}

function getKnownMissingFileObservation(
  decision: Extract<AgentDecision, { type: "tool" }>,
  steps: AgentStep[],
): AgentToolResult | undefined {
  if (decision.name !== "workspace.readFile" && decision.name !== "workspace.readRange") {
    return undefined;
  }

  const path = getDecisionInputPath(decision);

  if (!path || !getKnownMissingReadPaths(steps).includes(path)) {
    return undefined;
  }

  const candidates = getKnownMissingCandidatePaths(steps);
  const candidateText = candidates.length
    ? ` Candidate existing path(s): ${candidates.join(", ")}.`
    : " No known candidate path exists from prior observations.";

  return {
    content:
      `ERR_KNOWN_MISSING_FILE_PATH: ${path} was already reported missing in this run.${candidateText} Do not retry this exact read. Choose an existing path from the latest file list/search results, create the file if it is required, or finish if the task no longer needs it.`,
    isError: true,
    metadata: {
      code: "ERR_KNOWN_MISSING_FILE_PATH",
      path,
      candidatePaths: candidates,
    },
  };
}

function getKnownMissingReadPaths(steps: AgentStep[]): string[] {
  const paths = new Set<string>();

  for (const step of steps) {
    if (step.decision.type !== "tool" || !step.observation) {
      continue;
    }

    // Missing-file evidence expires when a later confirmed mutation creates
    // that path. A plan, denied write or failed write is not confirmation.
    if (!step.observation.isError && isWorkspaceMutationTool(step.decision.name)) {
      for (const operation of getConfirmedWorkspaceOperations(step)) {
        const presentPath = operation.kind === "rename"
          ? operation.to
          : operation.kind === "create" || operation.kind === "edit"
            ? operation.path
            : undefined;
        if (presentPath) {
          paths.delete(presentPath);
        }
      }
    }

    if (
      !step.observation.isError ||
      (step.decision.name !== "workspace.readFile" &&
        step.decision.name !== "workspace.readRange")
    ) {
      continue;
    }

    const code = getString(step.observation?.metadata?.code);
    const content = step.observation?.content ?? "";

    if (
      code === "ERR_FILE_NOT_FOUND" ||
      code === "ERR_KNOWN_MISSING_FILE_PATH" ||
      /ENOENT|no such file|file not found|FileNotFound/i.test(content)
    ) {
      const path = getString(step.observation?.metadata?.path) ??
        getDecisionInputPath(step.decision);

      if (path) {
        paths.add(path);
      }
    }
  }

  return [...paths];
}

function getKnownMissingCandidatePaths(steps: AgentStep[]): string[] {
  const candidates = new Set<string>();

  for (const step of steps) {
    if (step.decision.type !== "tool") {
      continue;
    }

    for (const candidate of getStringArray(step.observation?.metadata?.candidatePaths)) {
      candidates.add(candidate);
    }
  }

  return [...candidates].slice(0, 12);
}

function getLatestFileListObservation(steps: AgentStep[]): string | undefined {
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];

    if (
      step.decision.type === "tool" &&
      step.decision.name === "workspace.listFiles" &&
      step.observation?.content &&
      !step.observation.isError
    ) {
      return step.observation.content;
    }
  }

  return undefined;
}

function getDecisionInputPath(
  decision: Extract<AgentDecision, { type: "tool" }>,
): string | undefined {
  if (!decision.input || typeof decision.input !== "object") {
    return undefined;
  }

  return getString((decision.input as Record<string, unknown>).path);
}

function normalizeRuntimeBudget(
  budget: AgentRuntimeBudget | undefined,
  maxSteps: number,
): Required<AgentRuntimeBudget> {
  return {
    maxModelTurns: budget?.maxModelTurns ?? maxSteps,
    maxReadOps: budget?.maxReadOps ?? Math.max(20, maxSteps * 3),
    maxMutations: budget?.maxMutations ?? Math.max(1, maxSteps),
    maxVerificationCycles: budget?.maxVerificationCycles ?? 3,
    maxRecoveries: budget?.maxRecoveries ?? 3,
    maxRepeatedEquivalentActions: budget?.maxRepeatedEquivalentActions ?? 2,
  };
}

function getRuntimeBudgetViolation(
  decision: Extract<AgentDecision, { type: "tool" }>,
  tool: AgentTool | undefined,
  steps: AgentStep[],
  budget: Required<AgentRuntimeBudget>,
  verificationBudget: VerificationBudgetPolicy = "strict",
): AgentToolResult | undefined {
  const counts = getRuntimeBudgetCounts(steps, verificationBudget);
  const kind = getBudgetKind(decision.name, tool);
  // Status, diff and diagnostics before any edit are exploration, not
  // verification of a change (C1.16/C1.17: pre-edit git.status calls used up
  // the verification budget before the agent had changed anything).
  const nextKind = kind === "verificationCycles" &&
      verificationBudget === "post_edit" &&
      !hasAppliedWorkspaceMutation(steps)
    ? "readOps"
    : kind;
  const nextCounts = {
    ...counts,
    [nextKind]: counts[nextKind] + 1,
  };

  if (nextKind === "readOps" && nextCounts.readOps > budget.maxReadOps) {
    return buildBudgetExceededObservation("read operations", budget.maxReadOps);
  }

  if (nextKind === "mutations" && nextCounts.mutations > budget.maxMutations) {
    return buildBudgetExceededObservation("workspace mutations", budget.maxMutations);
  }

  if (
    nextKind === "verificationCycles" &&
    nextCounts.verificationCycles > budget.maxVerificationCycles
  ) {
    return buildBudgetExceededObservation(
      "verification cycles",
      budget.maxVerificationCycles,
    );
  }

  if (
    isAfterRecoverableError(steps) &&
    getConsecutiveRecoveryCount(steps) >= budget.maxRecoveries
  ) {
    return buildBudgetExceededObservation("recovery attempts", budget.maxRecoveries);
  }

  return undefined;
}

function getRepeatedEquivalentBudgetViolation(
  decision: Extract<AgentDecision, { type: "tool" }>,
  steps: AgentStep[],
  budget: Required<AgentRuntimeBudget>,
): AgentToolResult | undefined {
  if (
    getConsecutiveEquivalentToolCallCount(decision, steps) <
      budget.maxRepeatedEquivalentActions
  ) {
    return undefined;
  }

  return buildBudgetExceededObservation(
    "repeated equivalent actions",
    budget.maxRepeatedEquivalentActions,
  );
}

function getRuntimeBudgetCounts(
  steps: AgentStep[],
  verificationBudget: VerificationBudgetPolicy = "strict",
): {
  readOps: number;
  mutations: number;
  verificationCycles: number;
  recoveries: number;
} {
  let applied = false;
  return steps.reduce(
    (counts, step) => {
      if (step.decision.type !== "tool") {
        return counts;
      }

      if (step.observation?.isError || step.observation?.metadata?.repeatedToolCall) {
        counts.recoveries += 1;
      }

      const kind = getBudgetKind(step.decision.name, undefined);
      counts[
        kind === "verificationCycles" &&
          verificationBudget === "post_edit" &&
          !applied
          ? "readOps"
          : kind
      ] += 1;
      if (isAppliedWorkspaceMutationStep(step)) {
        applied = true;
      }
      return counts;
    },
    {
      readOps: 0,
      mutations: 0,
      verificationCycles: 0,
      recoveries: 0,
    },
  );
}

function getBudgetKind(
  toolName: string,
  tool: AgentTool | undefined,
): "readOps" | "mutations" | "verificationCycles" {
  if (isWorkspaceMutationTool(toolName)) {
    return "mutations";
  }

  if (
    tool?.effects?.verification ||
    toolName === "tests.run" ||
    toolName === "git.status" ||
    toolName === "git.diff" ||
    toolName === "diagnostics.get" ||
    toolName === "browser.preview"
  ) {
    return "verificationCycles";
  }

  return "readOps";
}

function isAppliedWorkspaceMutationStep(step: AgentStep): boolean {
  return step.decision.type === "tool" &&
    isWorkspaceMutationTool(step.decision.name) &&
    Boolean(step.observation) &&
    !step.observation?.isError;
}

function hasAppliedWorkspaceMutation(steps: AgentStep[]): boolean {
  return steps.some(isAppliedWorkspaceMutationStep);
}

function isAfterRecoverableError(steps: AgentStep[]): boolean {
  const latest = steps.at(-1);
  return Boolean(latest?.observation?.isError || latest?.observation?.metadata?.repeatedToolCall);
}

function getConsecutiveRecoveryCount(steps: AgentStep[]): number {
  let count = 0;

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];

    if (!step.observation?.isError && !step.observation?.metadata?.repeatedToolCall) {
      break;
    }

    count += 1;
  }

  return count;
}

function getConsecutiveEquivalentToolCallCount(
  decision: Extract<AgentDecision, { type: "tool" }>,
  steps: AgentStep[],
): number {
  const signature = `${decision.name}:${stableStringify(decision.input)}`;
  let count = 0;

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const previous = steps[index].decision;

    if (
      previous.type !== "tool" ||
      `${previous.name}:${stableStringify(previous.input)}` !== signature
    ) {
      break;
    }

    count += 1;
  }

  return count;
}

function buildBudgetExceededObservation(
  label: string,
  max: number,
): AgentToolResult {
  return {
    content:
      `ERR_BUDGET_EXCEEDED: Runtime budget exceeded for ${label}. Limit: ${max}. Stop, summarize the blocked state, or request a narrower plan.`,
    isError: true,
    metadata: {
      code: "ERR_BUDGET_EXCEEDED",
      budgetExceeded: true,
      budget: label,
      limit: max,
    },
  };
}

function buildRepeatedToolCallObservation(
  decision: Extract<AgentDecision, { type: "tool" }>,
  steps: AgentStep[],
): AgentToolResult {
  const previous = findPreviousEquivalentToolStep(decision, steps);
  const previousObservation = previous?.observation?.content
    ? ` Previous observation: ${truncateRepeatedToolObservation(previous.observation.content)}`
    : "";

  return {
    content:
      `ERR_REPEATED_TOOL_CALL: ${decision.name} was requested again with the exact same input after ${MAX_IDENTICAL_CONSECUTIVE_CALLS} consecutive equivalent call(s).${previousObservation} Do not call the same tool with the same input again. Use the previous observation, choose a different file/tool, narrow the patch to the failing area, run targeted validation, or finish if the task is complete.`,
    isError: true,
    metadata: {
      code: "ERR_REPEATED_TOOL_CALL",
      repeatedToolCall: true,
      tool: decision.name,
      reusedStep: previous?.index,
    },
  };
}

function findPreviousEquivalentToolStep(
  decision: Extract<AgentDecision, { type: "tool" }>,
  steps: AgentStep[],
): AgentStep | undefined {
  const signature = `${decision.name}:${stableStringify(decision.input)}`;

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const previous = steps[index];

    if (
      previous.decision.type === "tool" &&
      `${previous.decision.name}:${stableStringify(previous.decision.input)}` ===
        signature
    ) {
      return previous;
    }
  }

  return undefined;
}

function truncateRepeatedToolObservation(value: string, maxChars = 700): string {
  return value.length <= maxChars
    ? value
    : `${value.slice(0, maxChars)} [truncated]`;
}

function evaluateRun(
  steps: AgentStep[],
  metrics: MutableAgentRunMetrics,
): AgentRunEvaluation {
  const violations = steps.flatMap((step) => {
    const code = getString(step.observation?.metadata?.code);

    return isComplianceViolationCode(code)
      ? [code]
      : [];
  });
  const redundantToolCalls = steps.filter((step) =>
    step.observation?.metadata?.repeatedToolCall === true ||
    step.observation?.metadata?.cached === true
  ).length;
  const recoveryCycles = steps.filter((step) =>
    step.observation?.isError || step.observation?.metadata?.repeatedToolCall
  ).length;
  const penalty = redundantToolCalls * 8 + recoveryCycles * 12 +
    metrics.failedToolCalls * 15;

  return {
    compliance: {
      status: violations.length ? "failed" : "passed",
      violations,
    },
    efficiency: {
      score: Math.max(0, 100 - penalty),
      redundantToolCalls,
      recoveryCycles,
      toolCalls: metrics.toolCalls,
      modelTurns: metrics.modelDecisions,
    },
  };
}

function isComplianceViolationCode(
  code: string | undefined,
): code is string {
  return code === "ERR_CHANGESET_REQUIRED" ||
    code === "ERR_PATH_NOT_DECLARED" ||
    code === "ERR_CHANGESET_MISMATCH" ||
    code === "ERR_STALE_SHA" ||
    code === "ERR_BUDGET_EXCEEDED";
}

function isRecoverableRepeatedTool(name: string): boolean {
  return (
    name === "workspace.applyPatch" ||
    name === "workspace.createFile" ||
    name === "workspace.renameFile" ||
    name === "workspace.deleteFile"
  );
}

function getPlanOnlyObservation(
  autonomy: "ask" | "autoEdit" | "planOnly",
  toolName: string,
  risk: AgentToolRisk | undefined,
): AgentToolResult | undefined {
  if (autonomy !== "planOnly" || !risk || risk === "read") {
    return undefined;
  }

  return {
    content: `Plan Only mode blocked ${toolName} because it has ${risk} risk. Do not call write, execute, or destructive tools in this run; provide a plan instead.`,
    isError: true,
    metadata: {
      blockedByAutonomy: "planOnly",
      risk,
      tool: toolName,
    },
  };
}

function getAutomaticApprovalDecision(
  autonomy: "ask" | "autoEdit" | "planOnly",
  risk: Extract<AgentToolRisk, "write" | "execute" | "destructive">,
  toolName: string,
  prompt: AgentApprovalPrompt,
): "approved" | undefined {
  if (autonomy !== "autoEdit") {
    return undefined;
  }

  if (risk === "write") {
    return "approved";
  }

  if (
    risk === "execute" &&
    toolName === "terminal.run" &&
    isAutoEditSetupTerminalCommand(prompt.details)
  ) {
    return "approved";
  }

  return undefined;
}

function isAutoEditSetupTerminalCommand(details: string | undefined): boolean {
  const command = normalizeCommand(details ?? "");

  if (!command) {
    return false;
  }

  return AUTO_EDIT_SETUP_TERMINAL_COMMAND_PATTERNS.some((pattern) =>
    pattern.test(command)
  );
}

const PACKAGE_TOKEN_PATTERN =
  String.raw`(?:-[a-z0-9-]+|--[a-z0-9-]+|@?[a-z0-9._-]+(?:/[a-z0-9._-]+)?(?:@[a-z0-9._~^+-]+)?)`;

const AUTO_EDIT_SETUP_TERMINAL_COMMAND_PATTERNS = [
  /^npm (?:create|init) vite@latest \. -- --template [a-z0-9-]+$/,
  /^npm install$/,
  new RegExp(`^npm install(?: ${PACKAGE_TOKEN_PATTERN})+$`),
  new RegExp(`^npm (?:i|add)(?: ${PACKAGE_TOKEN_PATTERN})+$`),
  /^npx create-vite(?:@latest)? \. --template [a-z0-9-]+$/,
  /^pnpm create vite(?:@latest)? \. --template [a-z0-9-]+$/,
  /^pnpm dlx create-vite(?:@latest)? \. --template [a-z0-9-]+$/,
  /^pnpm install$/,
  new RegExp(`^pnpm (?:install|add)(?: ${PACKAGE_TOKEN_PATTERN})+$`),
  /^yarn create vite \. --template [a-z0-9-]+$/,
  /^yarn install$/,
  new RegExp(`^yarn add(?: ${PACKAGE_TOKEN_PATTERN})+$`),
];

function getChangeSetViolationObservation(
  decision: AgentDecision,
  tool: AgentTool | undefined,
  steps: AgentStep[],
): AgentToolResult | undefined {
  if (decision.type !== "tool") {
    return undefined;
  }

  if (!isChangeSetBoundWorkspaceMutation(decision.name, tool)) {
    return getDeclaredCommandViolationObservation(decision, tool, steps);
  }

  const changeSet = getLatestChangeSet(steps);

  if (!changeSet) {
    return {
      content:
        `Before calling ${decision.name}, call workspace.planChanges with a change set that declares the intended create/edit/rename/delete operations, reasons, risk, and verification. Then retry ${decision.name} only for operations covered by that change set.`,
      isError: true,
      metadata: {
        code: "ERR_CHANGESET_REQUIRED",
        missingChangeSet: true,
        tool: decision.name,
      },
    };
  }

  const requestedChangeSetId = getRequestedChangeSetId(decision);

  if (
    requestedChangeSetId &&
    changeSet.id &&
    requestedChangeSetId !== changeSet.id
  ) {
    return {
      content:
        `ERR_CHANGESET_MISMATCH: ${decision.name} requested changeSetId ${requestedChangeSetId}, but the active change set is ${changeSet.id}. Use the active changeSetId or call workspace.planChanges to revise the capability before mutating.`,
      isError: true,
      metadata: {
        code: "ERR_CHANGESET_MISMATCH",
        changeSetViolation: true,
        tool: decision.name,
        requestedChangeSetId,
        activeChangeSetId: changeSet.id,
      },
    };
  }

  const requiredOperations = getRequiredOperationsForDecision(decision);
  const uncovered = requiredOperations.filter(
    (operation) => !changeSet.operations.some((planned) =>
      changeSetOperationMatches(planned, operation)
    ),
  );

  if (!uncovered.length) {
    return undefined;
  }

  return {
    content:
      `${decision.name} is outside the declared change set. Revise the plan with workspace.planChanges or change the tool input so every operation is covered. Uncovered operation(s): ${uncovered.map(formatRequiredOperation).join("; ")}.`,
    isError: true,
    metadata: {
      code: "ERR_PATH_NOT_DECLARED",
      changeSetViolation: true,
      tool: decision.name,
      uncovered,
    },
  };
}

function getDeclaredCommandViolationObservation(
  decision: Extract<AgentDecision, { type: "tool" }>,
  tool: AgentTool | undefined,
  steps: AgentStep[],
): AgentToolResult | undefined {
  if (!tool?.effects?.command) {
    return undefined;
  }

  const changeSet = getLatestChangeSet(steps);

  if (!changeSet) {
    return undefined;
  }

  const plannedCommands = changeSet.operations
    .filter((operation) => changeSetOperationAppliesToCommand(operation, decision.name))
    .map((operation) => operation.command)
    .filter((command): command is string => Boolean(command?.trim()));

  if (!plannedCommands.length) {
    return undefined;
  }

  const actualCommands = getCommandVariantsForDecision(decision);

  if (
    plannedCommands.some((planned) => commandMatchesDecision(planned, decision))
  ) {
    return undefined;
  }

  return {
    content:
      `${decision.name} is outside the declared command/verification change set. Declared command(s): ${plannedCommands.join(", ")}. Requested command: ${actualCommands[0] ?? decision.name}. Revise workspace.planChanges or run the declared command.`,
    isError: true,
    metadata: {
      code: "ERR_PATH_NOT_DECLARED",
      changeSetViolation: true,
      tool: decision.name,
      declaredCommands: plannedCommands,
      requestedCommands: actualCommands,
    },
  };
}

function isChangeSetBoundWorkspaceMutation(
  name: string,
  tool: AgentTool | undefined,
): boolean {
  return Boolean(
    tool &&
      (tool.risk === "write" || tool.risk === "destructive") &&
      (tool.requiresChangeSet || isWorkspaceMutationTool(name)),
  );
}

function isWorkspaceMutationTool(name: string): boolean {
  return (
    name === "workspace.applyPatch" ||
    name === "workspace.createFile" ||
    name === "workspace.renameFile" ||
    name === "workspace.deleteFile"
  );
}

function changeSetOperationAppliesToCommand(
  operation: AgentChangeSetOperation,
  toolName: string,
): boolean {
  return (toolName === "tests.run" || toolName === "terminal.run") &&
    (operation.kind === "verify" || operation.kind === "command");
}

function getLatestChangeSet(steps: AgentStep[]): AgentChangeSet | undefined {
  return getLatestChangeSetStep(steps)?.changeSet;
}

function getLatestChangeSetStep(
  steps: AgentStep[],
): { step: AgentStep; changeSet: AgentChangeSet } | undefined {
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    const changeSet = step.observation?.metadata?.changeSet;

    if (
      step.decision.type === "tool" &&
      step.decision.name === "workspace.planChanges" &&
      !step.observation?.isError &&
      isAgentChangeSet(changeSet)
    ) {
      return { step, changeSet };
    }
  }

  return undefined;
}

function getUnappliedPlanOnlyChangeSet(
  steps: AgentStep[],
): AgentChangeSet | undefined {
  const latest = getLatestChangeSetStep(steps);

  if (!latest || steps.at(-1) !== latest.step) {
    return undefined;
  }

  return latest.changeSet.operations.some(isExecutableChangeSetOperation)
    ? latest.changeSet
    : undefined;
}

export function getPendingWorkspaceChangeSetOperations(
  steps: AgentStep[],
): AgentChangeSetOperation[] {
  let active: AgentChangeSet | undefined;
  let completedOperations: AgentChangeSetOperation[] = [];
  for (const step of steps) {
    if (step.decision.type !== "tool" || !step.observation || step.observation.isError) {
      continue;
    }
    const changeSet = step.observation.metadata?.changeSet;
    if (step.decision.name === "workspace.planChanges" && isAgentChangeSet(changeSet)) {
      // A revision of the same capability keeps confirmed operations still in
      // scope. Another plan, or removing an operation, resets that evidence.
      completedOperations = active?.id && active.id === changeSet.id
        ? completedOperations.filter(completed => changeSet.operations.some(planned =>
          changeSetOperationMatches(planned, completed)
        ))
        : [];
      active = changeSet;
      continue;
    }
    if (active) {
      completedOperations.push(...getConfirmedWorkspaceOperations(step));
    }
  }

  return (active?.operations ?? []).filter((planned) =>
    isWorkspaceChangeSetOperation(planned) &&
    !completedOperations.some((completed) =>
      changeSetOperationMatches(planned, completed)
    )
  );
}

function getConfirmedWorkspaceOperations(
  step: AgentStep,
): AgentChangeSetOperation[] {
  if (step.decision.type !== "tool") {
    return [];
  }

  const metadata = step.observation?.metadata ?? {};
  const metadataOperations = getOperationMetadata(metadata.operations);

  if (metadataOperations.length) {
    return metadataOperations;
  }

  let operations: AgentChangeSetOperation[] = [];

  switch (step.decision.name) {
    case "workspace.createFile":
      operations = getStringArray(metadata.files).map((path) => ({
        kind: "create",
        path,
        reason: "workspace.createFile confirmation",
      }));
      break;
    case "workspace.applyPatch":
      operations = getStringArray(metadata.files).map((path) => ({
        kind: "edit",
        path,
        reason: "workspace.applyPatch confirmation",
      }));
      break;
    case "workspace.deleteFile":
      operations = getStringArray(metadata.files).map((path) => ({
        kind: "delete",
        path,
        reason: "workspace.deleteFile confirmation",
      }));
      break;
    case "workspace.renameFile":
      operations = getRenameMetadata(metadata.files).map((file) => ({
        kind: "rename",
        from: file.from,
        to: file.to,
        reason: "workspace.renameFile confirmation",
      }));
      break;
  }

  return operations.length
    ? operations
    : getRequiredOperationsForDecision(step.decision);
}

function isWorkspaceChangeSetOperation(
  operation: AgentChangeSetOperation,
): boolean {
  return (
    operation.kind === "create" ||
    operation.kind === "edit" ||
    operation.kind === "rename" ||
    operation.kind === "delete"
  );
}

function isExecutableChangeSetOperation(
  operation: AgentChangeSetOperation,
): boolean {
  return (
    operation.kind === "create" ||
    operation.kind === "edit" ||
    operation.kind === "rename" ||
    operation.kind === "delete" ||
    operation.kind === "command" ||
    operation.kind === "verify"
  );
}

function formatPlannedOperation(operation: AgentChangeSetOperation): string {
  if (operation.kind === "rename") {
    return `rename ${operation.from ?? "?"} -> ${operation.to ?? "?"}`;
  }

  if (operation.kind === "command") {
    return `command ${operation.command ?? "?"}`;
  }

  return `${operation.kind} ${operation.path ?? operation.kind}`;
}

function isAgentChangeSet(value: unknown): value is AgentChangeSet {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof (value as AgentChangeSet).summary === "string" &&
    Array.isArray((value as AgentChangeSet).operations)
  );
}

function getRequiredOperationsForDecision(
  decision: Extract<AgentDecision, { type: "tool" }>,
): AgentChangeSetOperation[] {
  const input = getObjectInput(decision.input);

  switch (decision.name) {
    case "workspace.applyPatch":
      return getObjectArray(input.changes).flatMap((change) => {
        const path = getString(change.path);
        return path
          ? [{ kind: "edit" as const, path, reason: "workspace.applyPatch" }]
          : [];
      });
    case "workspace.createFile":
      return getObjectArray(input.files).flatMap((file) => {
        const path = getString(file.path);
        return path
          ? [{ kind: "create" as const, path, reason: "workspace.createFile" }]
          : [];
      });
    case "workspace.deleteFile":
      return getObjectArray(input.files).flatMap((file) => {
        const path = getString(file.path);
        return path
          ? [{ kind: "delete" as const, path, reason: "workspace.deleteFile" }]
          : [];
      });
    case "workspace.renameFile":
      return getObjectArray(input.files).flatMap((file) => {
        const from = getString(file.from);
        const to = getString(file.to);
        return from && to
          ? [{ kind: "rename" as const, from, to, reason: "workspace.renameFile" }]
          : [];
      });
    default:
      return [];
  }
}

function getRequestedChangeSetId(
  decision: Extract<AgentDecision, { type: "tool" }>,
): string | undefined {
  return getString(getObjectInput(decision.input).changeSetId);
}

function getOperationMetadata(value: unknown): AgentChangeSetOperation[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const operations: AgentChangeSetOperation[] = [];

  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }

    const record = item as Record<string, unknown>;
    const kind = getString(record.kind) as AgentChangeSetOperation["kind"] | undefined;

    if (kind === "rename") {
      const from = getString(record.from);
      const to = getString(record.to);

      if (from && to) {
        operations.push({ kind, from, to, reason: "workspace operation metadata" });
      }

      continue;
    }

    if (kind === "create" || kind === "edit" || kind === "delete") {
      const path = getString(record.path);

      if (path) {
        operations.push({ kind, path, reason: "workspace operation metadata" });
      }

      continue;
    }

    if (kind === "command" || kind === "verify") {
      operations.push({
        kind,
        path: getString(record.path),
        command: getString(record.command),
        reason: "workspace operation metadata",
      });
    }
  }

  return operations;
}

function getCommandVariantsForDecision(
  decision: Extract<AgentDecision, { type: "tool" }>,
): string[] {
  const input = getObjectInput(decision.input);

  if (decision.name === "terminal.run") {
    const command = getString(input.command);
    const args = getStringArray(input.args);
    return command
      ? [renderCommand(command, args), command, decision.name]
      : [decision.name];
  }

  if (decision.name === "tests.run") {
    const script = getString(input.script);

    if (!script) {
      return [decision.name];
    }

    return [
      script === "test" ? "npm test" : `npm run ${script}`,
      script,
      decision.name,
    ];
  }

  return [decision.name];
}

function renderCommand(command: string, args: string[]): string {
  return [command, ...args].join(" ").trim();
}

function commandMatchesDecision(
  planned: string,
  decision: Extract<AgentDecision, { type: "tool" }>,
): boolean {
  if (decision.name !== "terminal.run") {
    return getCommandVariantsForDecision(decision).some((actual) => planned.trim() === actual);
  }

  // An explicit tool-level declaration retains its existing meaning. Declaring
  // only an executable, however, must not authorize arbitrary extra arguments.
  if (planned.trim() === decision.name) {
    return true;
  }
  const expected = parsePlannedCommand(planned);
  const input = getObjectInput(decision.input);
  const command = getString(input.command);
  const args = getStringArray(input.args);
  const actual = command
    ? args.length ? { executable: command, args } : parsePlannedCommand(command)
    : undefined;
  return Boolean(expected && actual && commandLinesEqual(expected, actual));
}

function normalizeCommand(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function changeSetOperationMatches(
  planned: AgentChangeSetOperation,
  required: AgentChangeSetOperation,
): boolean {
  if (planned.kind !== required.kind) {
    return false;
  }

  if (required.kind === "rename") {
    return planned.from === required.from && planned.to === required.to;
  }

  return planned.path === required.path;
}

function formatRequiredOperation(operation: AgentChangeSetOperation): string {
  if (operation.kind === "rename") {
    return `rename ${operation.from ?? "?"} -> ${operation.to ?? "?"}`;
  }

  return `${operation.kind} ${operation.path ?? "?"}`;
}

function buildWorkingSet(steps: AgentStep[]): AgentWorkingSet {
  const files = new Map<string, AgentWorkingSetFile>();
  const navBrainQueries: string[] = [];
  const commands: AgentWorkingSet["commands"] = [];
  const git = {
    statusRead: false,
    diffRead: false,
  };
  const diagnostics = {
    read: false,
    count: 0,
  };

  for (const step of steps) {
    if (step.decision.type !== "tool") {
      continue;
    }

    const metadata = step.observation?.metadata ?? {};
    const input = getObjectInput(step.decision.input);

    switch (step.decision.name) {
      case "navbrain.search": {
        const query = getString(metadata.query) ?? getString(input.query);

        if (query) {
          navBrainQueries.push(query);
        }
        break;
      }
      case "workspace.readFile":
      case "workspace.readRange": {
        const path = getString(metadata.path) ?? getString(input.path);

        if (path) {
          upsertFile(files, {
            path,
            operation: "read",
            sha256: getString(metadata.sha256),
          });
        }
        break;
      }
      case "workspace.createFile": {
        for (const path of getStringArray(metadata.files)) {
          upsertFile(files, { path, operation: "created" });
        }
        break;
      }
      case "workspace.applyPatch": {
        for (const path of getStringArray(metadata.files)) {
          upsertFile(files, { path, operation: "modified" });
        }
        break;
      }
      case "workspace.renameFile": {
        for (const item of getRenameMetadata(metadata.files)) {
          upsertFile(files, {
            path: item.to,
            operation: "renamed",
            from: item.from,
            to: item.to,
          });
        }
        break;
      }
      case "workspace.deleteFile": {
        for (const path of getStringArray(metadata.files)) {
          upsertFile(files, { path, operation: "deleted" });
        }
        break;
      }
      case "terminal.run": {
        commands.push({
          tool: "terminal.run",
          command: getString(metadata.command),
          args: getStringArray(metadata.args),
          exitCode: getNumberOrNull(metadata.exitCode),
          timedOut: getBoolean(metadata.timedOut),
        });
        break;
      }
      case "tests.run": {
        commands.push({
          tool: "tests.run",
          script: getString(metadata.script),
          exitCode: getNumberOrNull(metadata.exitCode),
          timedOut: getBoolean(metadata.timedOut),
        });
        break;
      }
      case "git.status": {
        git.statusRead = true;
        break;
      }
      case "git.diff": {
        git.diffRead = true;
        break;
      }
      case "diagnostics.get": {
        diagnostics.read = true;
        diagnostics.count += getNumber(metadata.count) ?? 0;
        break;
      }
    }
  }

  return {
    files: [...files.values()],
    navBrainQueries: [...new Set(navBrainQueries)],
    git,
    diagnostics,
    commands,
    changeSet: getLatestChangeSet(steps),
  };
}

function upsertFile(
  files: Map<string, AgentWorkingSetFile>,
  next: AgentWorkingSetFile,
): void {
  const existing = files.get(next.path);

  files.set(next.path, {
    ...existing,
    ...next,
    operation: next.operation === "read" && existing
      ? existing.operation
      : next.operation,
    sha256: next.sha256 ?? existing?.sha256,
  });
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }

  return input as Record<string, unknown>;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function getStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function getObjectArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) &&
        typeof item === "object" &&
        !Array.isArray(item),
    )
    : [];
}

function getRenameMetadata(value: unknown): Array<{ from: string; to: string }> {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return [];
    }

    const record = item as Record<string, unknown>;
    const from = getString(record.from);
    const to = getString(record.to);

    return from && to ? [{ from, to }] : [];
  });
}

function getNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function getNumberOrNull(value: unknown): number | null | undefined {
  return value === null ? null : getNumber(value);
}

function getBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
