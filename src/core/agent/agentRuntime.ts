import {
  isAIProviderError,
  type AIProviderError,
} from "../../providers/aiProvider";
import {
  AgentActivity,
  AgentActivityKind,
  AgentDecision,
  AgentRunFailure,
  AgentRunMetrics,
  AgentRunRequest,
  AgentRunResult,
  AgentStep,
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
const MAX_PROVIDER_DECISION_RETRIES = 1;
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
              context: request.context,
              tools: this.tools.list(),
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

        if (decision.type === "final") {
          steps.push({
            index,
            decision,
            startedAt,
            completedAt: new Date().toISOString(),
          });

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
            decision,
            observation: blockedObservation,
            startedAt,
            completedAt,
          });

          await request.onActivity?.({
            ...this.completeActivity(toolActivity, "failed"),
            detail: this.getObservationDetail(blockedObservation.content),
          });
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
        if (observation.metadata?.cached === true) {
          metrics.reusedReadObservations += 1;
        }
        if (observation.isError) {
          metrics.failedToolCalls += 1;
        }
        const completedAt = new Date().toISOString();

        steps.push({
          index,
          decision,
          observation,
          startedAt,
          completedAt,
        });

        await request.onActivity?.({
          ...this.completeActivity(
            toolActivity,
            observation.isError ? "failed" : "completed",
          ),
          detail: this.getObservationDetail(observation.content),
        });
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
        if (
          !isRetryableProviderDecisionError(error) ||
          retryAttempt >= MAX_PROVIDER_DECISION_RETRIES
        ) {
          throw error;
        }

        retryAttempt += 1;
        metrics.providerRetryCount = (metrics.providerRetryCount ?? 0) + 1;
        const retryDelayMs = getProviderRetryDelayMs(error);
        const retryDetail = formatProviderRetryDetail(
          error,
          retryAttempt,
          MAX_PROVIDER_DECISION_RETRIES,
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
