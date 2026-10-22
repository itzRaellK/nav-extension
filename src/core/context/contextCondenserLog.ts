import * as fs from "fs/promises";
import * as path from "path";
import { ContextCondensationReason } from "./contextCondenserPolicy";
import { ContextCondenserFailure } from "./contextCondenserFailure";

/**
 * One context preparation, as the condenser saw it. Written locally so the
 * real outcomes (window, sizes, tokens, latency, failures and the condensed
 * output the agent receives) can be inspected after the fact.
 */
export interface ContextCondenserAttemptRecord {
  at: string;
  outcome: "condensed" | "cache_hit" | "failed" | "skipped";
  reason: ContextCondensationReason | "disabled" | "model-unavailable";
  model?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  inputBudgetChars?: number;
  inputChars?: number;
  estimatedInputTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  durationMs?: number;
  failure?: ContextCondenserFailure;
  failureMessage?: string;
  referencesKept?: number;
  output?: string;
}

export type ContextCondenserAttemptSink = (
  record: ContextCondenserAttemptRecord,
) => void;

const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 4_000;

/** Appends records as JSON lines, keeping one rotated file. */
export class ContextCondenserLog {
  private pending: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  append(record: ContextCondenserAttemptRecord): void {
    const line = JSON.stringify({
      ...record,
      output: record.output?.slice(0, MAX_OUTPUT_CHARS),
      failureMessage: record.failureMessage?.slice(0, 200),
    }) + "\n";
    this.pending = this.pending
      .then(() => this.write(line))
      .catch((error) => {
        console.warn(
          `Nav condenser log skipped: ${
            error instanceof Error ? error.message : "Unknown error."
          }`,
        );
      });
  }

  /** Resolves once every record appended so far is on disk. */
  flush(): Promise<void> {
    return this.pending;
  }

  private async write(line: string): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const size = await fs.stat(this.filePath).then((stat) => stat.size, () => 0);
    if (size + line.length > MAX_LOG_BYTES) {
      await fs.rename(this.filePath, `${this.filePath}.1`).catch(() => undefined);
    }
    await fs.appendFile(this.filePath, line, "utf8");
  }
}
