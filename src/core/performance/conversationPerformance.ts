export type ConversationPerformanceStage =
  | "routing"
  | "retrieval"
  | "attachments"
  | "context"
  | "planning"
  | "agent"
  | "verification"
  | "review"
  | "inference";

export interface ConversationPerformanceSnapshot {
  runId: string;
  status: "completed" | "failed" | "canceled";
  totalMs: number;
  stages: Partial<Record<ConversationPerformanceStage, number>>;
  metadata: Record<string, string | number | boolean | undefined>;
}

type Clock = () => number;

export class ConversationPerformanceTrace {
  private readonly startedAt: number;
  private readonly stageStartedAt = new Map<ConversationPerformanceStage, number>();
  private readonly stageDurations = new Map<ConversationPerformanceStage, number>();

  constructor(
    private readonly runId: string,
    private readonly now: Clock = () => performance.now(),
  ) {
    this.startedAt = this.now();
  }

  start(stage: ConversationPerformanceStage): void {
    this.stageStartedAt.set(stage, this.now());
  }

  finishStage(stage: ConversationPerformanceStage): number | undefined {
    const startedAt = this.stageStartedAt.get(stage);

    if (startedAt === undefined) {
      return undefined;
    }

    this.stageStartedAt.delete(stage);
    const duration = Math.max(0, this.now() - startedAt);
    this.stageDurations.set(
      stage,
      (this.stageDurations.get(stage) ?? 0) + duration,
    );
    return roundMilliseconds(duration);
  }

  async measure<T>(
    stage: ConversationPerformanceStage,
    operation: () => Promise<T>,
  ): Promise<T> {
    this.start(stage);

    try {
      return await operation();
    } finally {
      this.finishStage(stage);
    }
  }

  finish(
    status: ConversationPerformanceSnapshot["status"],
    metadata: ConversationPerformanceSnapshot["metadata"] = {},
  ): ConversationPerformanceSnapshot {
    for (const stage of [...this.stageStartedAt.keys()]) {
      this.finishStage(stage);
    }

    return {
      runId: this.runId,
      status,
      totalMs: roundMilliseconds(Math.max(0, this.now() - this.startedAt)),
      stages: Object.fromEntries(
        [...this.stageDurations.entries()].map(([stage, duration]) => [
          stage,
          roundMilliseconds(duration),
        ]),
      ),
      metadata,
    };
  }
}

function roundMilliseconds(value: number): number {
  return Math.round(value * 10) / 10;
}
