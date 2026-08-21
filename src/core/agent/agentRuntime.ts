import {
  AgentActivity,
  AgentActivityKind,
  AgentDecision,
  AgentRunRequest,
  AgentRunResult,
  AgentStep,
  AgentTurnDriver,
} from "./agentTypes";
import {
  AgentRunCanceledError,
  AgentToolRegistry,
} from "./agentToolRegistry";

const DEFAULT_MAX_STEPS = 12;
const MAX_IDENTICAL_CONSECUTIVE_CALLS = 2;

export class AgentRuntime {
  private runSequence = 0;

  constructor(
    private readonly driver: AgentTurnDriver,
    private readonly tools: AgentToolRegistry,
  ) {}

  async run(request: AgentRunRequest): Promise<AgentRunResult> {
    const runId = request.runId ?? this.createRunId();
    const steps: AgentStep[] = [];
    let approvalSequence = 0;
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
          decision = await this.driver.decide({
            runId,
            goal: request.goal,
            context: request.context,
            tools: this.tools.list(),
            steps: [...steps],
            signal: request.signal,
          });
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

          return {
            runId,
            status: "completed",
            content: decision.content,
            steps,
          };
        }

        if (this.isRepeatedLoop(decision, steps)) {
          return {
            runId,
            status: "failed",
            content: `Agent stopped after repeating the same tool call more than ${MAX_IDENTICAL_CONSECUTIVE_CALLS} times.`,
            steps,
          };
        }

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

        let observation;

        try {
          observation = await this.tools.execute(
            decision.name,
            decision.input,
            {
              runId,
              signal: request.signal,
              requestApproval: async (prompt) => {
                approvalSequence += 1;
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

      return {
        runId,
        status: "max_steps",
        content: `Agent stopped after reaching the ${maxSteps}-step limit.`,
        steps,
      };
    } catch (error) {
      if (error instanceof AgentRunCanceledError || request.signal?.aborted) {
        return {
          runId,
          status: "canceled",
          content: "Agent run canceled.",
          steps,
        };
      }

      return {
        runId,
        status: "failed",
        content: error instanceof Error ? error.message : "Agent run failed.",
        steps,
      };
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
