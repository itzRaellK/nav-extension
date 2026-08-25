import {
  isAIProviderError,
  type AIProviderError,
} from "../../providers/aiProvider";
import {
  AgentActivity,
  AgentActivityKind,
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentDecision,
  AgentRunFailure,
  AgentRunMetrics,
  AgentRunRequest,
  AgentRunResult,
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

const DEFAULT_MAX_STEPS = 12;
const MAX_IDENTICAL_CONSECUTIVE_CALLS = 2;
const MAX_CONSECUTIVE_TOOL_ERROR_OBSERVATIONS = 3;
const MAX_PROVIDER_DECISION_RETRIES = 1;
const MAX_EMPTY_RESPONSE_DECISION_RETRIES = 2;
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
      providerRetryCount: 0,
    };
    const autonomy = request.autonomy ?? "ask";
    let runtimeGuidance: string | undefined;
    const maxSteps = Math.min(
      50,
      Math.max(1, request.maxSteps ?? DEFAULT_MAX_STEPS),
    );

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
          decision = await this.decideWithProviderRetry(
            {
              runId,
              goal: request.goal,
              context: runtimeGuidance
                ? [
                    `Runtime corrective feedback:\n${runtimeGuidance}`,
                    request.context,
                  ].filter(Boolean).join("\n\n")
                : request.context,
              tools: selectAgentTurnTools(
                this.tools.list(),
                steps,
                autonomy,
              ),
              steps: [...steps],
              signal: request.signal,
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
              runtimeGuidance = message;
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
            runtimeGuidance = [
              "The latest change set is only partially applied.",
              `Pending operation(s): ${pendingWorkspaceOperations
                .map(formatPlannedOperation)
                .join("; ")}.`,
              "Call the matching workspace tool for every pending operation before returning a final answer.",
            ].join(" ");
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

        if (this.isRepeatedLoop(decision, steps)) {
          metrics.repeatedToolLoopStops += 1;
          return buildRunResult(
            runId,
            "failed",
            `Agent stopped after repeating the same tool call more than ${MAX_IDENTICAL_CONSECUTIVE_CALLS} times.`,
            steps,
            runStartedAt,
            maxSteps,
            metrics,
          );
        }

        metrics.toolCalls += 1;

        const tool = this.tools.get(decision.name);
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
                const decision = request.requestApproval
                  ? await request.requestApproval({
                      ...prompt,
                      id: approvalActivity.id,
                      runId,
                    })
                  : "denied";
                this.throwIfCanceled(request.signal);
                if (decision === "approved") {
                  metrics.approvedApprovals += 1;
                } else {
                  metrics.deniedApprovals += 1;
                }
                await request.onActivity?.({
                  ...approvalActivity,
                  status: "completed",
                  detail:
                    decision === "approved"
                      ? "Autorizado pelo usuário"
                      : "Negado pelo usuário",
                  completedAt: new Date().toISOString(),
                });
                return decision;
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
        observation = reuseReadObservationIfUnchanged(
          decision,
          observation,
          steps,
        );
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
      try {
        metrics.modelDecisions += 1;
        return await this.driver.decide(turnRequest);
      } catch (error) {
        const maxRetries = getMaxProviderDecisionRetries(error);

        if (!isRetryableProviderDecisionError(error) || retryAttempt >= maxRetries) {
          throw error;
        }

        retryAttempt += 1;
        metrics.providerRetryCount = (metrics.providerRetryCount ?? 0) + 1;
        const retryDelayMs = getProviderRetryDelayMs(error);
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

function getMaxProviderDecisionRetries(error: unknown): number {
  return isAIProviderError(error) && error.category === "empty_response"
    ? MAX_EMPTY_RESPONSE_DECISION_RETRIES
    : MAX_PROVIDER_DECISION_RETRIES;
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
    error.category === "empty_response"
  );
}

function getProviderRetryDelayMs(error: unknown): number {
  if (!isAIProviderError(error)) {
    return DEFAULT_PROVIDER_RETRY_DELAY_MS;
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

function reuseReadObservationIfUnchanged(
  decision: Extract<AgentDecision, { type: "tool" }>,
  observation: AgentToolResult,
  steps: AgentStep[],
): AgentToolResult {
  if (
    !observation ||
    observation.isError ||
    !isReusableReadTool(decision.name)
  ) {
    return observation;
  }

  const path = getString(observation.metadata?.path);
  const sha256 = getString(observation.metadata?.sha256);

  if (!path || !sha256) {
    return observation;
  }

  const signature = stableStringify(decision.input);

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const previous = steps[index];
    const previousObservation = previous.observation;

    if (
      previous.decision.type !== "tool" ||
      previous.decision.name !== decision.name ||
      stableStringify(previous.decision.input) !== signature ||
      !previousObservation ||
      previousObservation.isError
    ) {
      continue;
    }

    const previousSha256 = getString(previousObservation.metadata?.sha256);

    if (previousSha256 !== sha256) {
      return observation;
    }

    return {
      ...observation,
      content: `${path} is unchanged since step ${previous.index}. Reuse the previous ${decision.name} observation for this same input. sha256: ${sha256}`,
      metadata: {
        ...(observation.metadata ?? {}),
        cached: true,
        reusedStep: previous.index,
        originalContentChars: observation.content.length,
      },
    };
  }

  return observation;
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

function isReusableReadTool(name: string): boolean {
  return name === "workspace.readFile" || name === "workspace.readRange";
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
): "approved" | undefined {
  return autonomy === "autoEdit" && risk === "write"
    ? "approved"
    : undefined;
}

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
        missingChangeSet: true,
        tool: decision.name,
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
    plannedCommands.some((planned) =>
      actualCommands.some((actual) => commandsMatch(planned, actual))
    )
  ) {
    return undefined;
  }

  return {
    content:
      `${decision.name} is outside the declared command/verification change set. Declared command(s): ${plannedCommands.join(", ")}. Requested command: ${actualCommands[0] ?? decision.name}. Revise workspace.planChanges or run the declared command.`,
    isError: true,
    metadata: {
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
  if (toolName === "tests.run") {
    return operation.kind === "verify" || operation.kind === "command";
  }

  return toolName === "terminal.run" && operation.kind === "command";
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

function getPendingWorkspaceChangeSetOperations(
  steps: AgentStep[],
): AgentChangeSetOperation[] {
  const latest = getLatestChangeSetStep(steps);

  if (!latest) {
    return [];
  }

  const planIndex = steps.indexOf(latest.step);
  const completedOperations = steps
    .slice(planIndex + 1)
    .flatMap((step) => {
      if (
        step.decision.type !== "tool" ||
        !step.observation ||
        step.observation.isError
      ) {
        return [];
      }

      return getConfirmedWorkspaceOperations(step);
    });

  return latest.changeSet.operations.filter((planned) =>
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

function commandsMatch(left: string, right: string): boolean {
  return normalizeCommand(left) === normalizeCommand(right);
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
