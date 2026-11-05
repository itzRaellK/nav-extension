import * as fs from "fs/promises";
import * as path from "path";
import { AgentRunHistorySnapshot } from "./agentRunHistory";
import { AgentRunMetrics, AgentRunResult } from "./agentTypes";

/**
 * One real conversation run, kept locally so failures outside the benchmark
 * can be inspected later. It stores a short goal and error excerpts, never
 * prompts, model output or file contents.
 */
export interface NavRunRecord {
  at: string;
  runId: string;
  workspace: string;
  goal: string;
  mode: string;
  workflow?: string;
  status: "completed" | "failed" | "canceled";
  provider?: string;
  model?: string;
  durationMs: number;
  contextStrategy?: string;
  agentStatus?: string;
  modelDecisions?: number;
  toolCalls?: number;
  failedToolCalls?: number;
  budgetExhaustions?: number;
  providerRetries?: number;
  failure?: {
    source?: string;
    category?: string;
    statusCode?: number;
    message: string;
  };
  failedTools: Array<{ name: string; error: string }>;
  failedCommands: Array<{ command: string; exitCode?: number | null; timedOut?: boolean }>;
  changedFiles: string[];
  verification?: string;
  review?: string;
  reviewFindings?: number;
}

export interface NavRunRecordInput {
  runId: string;
  workspace: string;
  content: string;
  mode: string;
  workflow?: string;
  status: NavRunRecord["status"];
  provider?: string;
  model?: string;
  startedAtMs: number;
  nowMs: number;
  contextStrategy?: string;
  agentStatus?: string;
  metrics?: AgentRunMetrics;
  failure?: AgentRunResult["failure"];
  errorMessage?: string;
  history?: AgentRunHistorySnapshot;
  verification?: string;
  review?: string;
  reviewFindings?: number;
}

const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_GOAL_CHARS = 120;
const MAX_ERROR_CHARS = 240;
const MAX_FAILED_TOOLS = 12;
const MAX_CHANGED_FILES = 30;
const REPORT_RECENT_RUNS = 20;
const REPORT_TOP_ITEMS = 8;

export function buildNavRunRecord(input: NavRunRecordInput): NavRunRecord {
  const failureMessage = input.failure?.message ?? input.errorMessage;
  const failedTools = (input.history?.tools ?? [])
    .filter((tool) => tool.status === "failed")
    .slice(-MAX_FAILED_TOOLS)
    .map((tool) => ({
      name: tool.name,
      error: oneLine(tool.content, MAX_ERROR_CHARS),
    }));

  return {
    at: new Date(input.nowMs).toISOString(),
    runId: input.runId,
    workspace: input.workspace,
    goal: oneLine(input.content, MAX_GOAL_CHARS),
    mode: input.mode,
    workflow: input.workflow,
    status: input.status,
    provider: input.provider,
    model: input.model,
    durationMs: Math.max(0, input.nowMs - input.startedAtMs),
    contextStrategy: input.contextStrategy,
    agentStatus: input.agentStatus,
    modelDecisions: input.metrics?.modelDecisions,
    toolCalls: input.metrics?.toolCalls,
    failedToolCalls: input.metrics?.failedToolCalls,
    budgetExhaustions: input.metrics?.budgetExhaustions,
    providerRetries: input.metrics?.providerRetryCount,
    failure: failureMessage && input.status !== "canceled"
      ? {
        source: input.failure?.source,
        category: input.failure?.providerCategory,
        statusCode: input.failure?.statusCode,
        message: oneLine(failureMessage, MAX_ERROR_CHARS),
      }
      : undefined,
    failedTools,
    failedCommands: (input.history?.commands ?? [])
      .filter((command) =>
        command.timedOut || (command.exitCode ?? 0) !== 0
      )
      .slice(-MAX_FAILED_TOOLS)
      .map((command) => ({
        command: oneLine(
          command.command ?? command.script ?? command.tool,
          MAX_GOAL_CHARS,
        ),
        exitCode: command.exitCode,
        timedOut: command.timedOut,
      })),
    changedFiles: (input.history?.files ?? [])
      .filter((file) => file.operation !== "read")
      .map((file) => file.path)
      .slice(0, MAX_CHANGED_FILES),
    verification: input.verification,
    review: input.review,
    reviewFindings: input.reviewFindings,
  };
}

/** Appends records as JSON lines, keeping one rotated file. */
export class NavRunLog {
  private pending: Promise<void> = Promise.resolve();

  constructor(readonly filePath: string) {}

  append(record: NavRunRecord): void {
    const line = `${JSON.stringify(record)}\n`;
    this.pending = this.pending
      .then(() => this.write(line))
      .catch((error) => {
        console.warn(
          `Nav run log skipped: ${
            error instanceof Error ? error.message : "Unknown error."
          }`,
        );
      });
  }

  flush(): Promise<void> {
    return this.pending;
  }

  /** Saves the latest report beside the log and returns its path. */
  async writeReport(markdown: string): Promise<string> {
    const reportPath = path.join(
      path.dirname(this.filePath),
      "run-report.md",
    );
    await fs.mkdir(path.dirname(reportPath), { recursive: true });
    await fs.writeFile(reportPath, markdown, "utf8");
    return reportPath;
  }

  /** Oldest first, across the rotated and the current file. */
  async read(): Promise<NavRunRecord[]> {
    await this.flush();
    const records: NavRunRecord[] = [];
    for (const file of [`${this.filePath}.1`, this.filePath]) {
      const text = await fs.readFile(file, "utf8").catch(() => "");
      for (const line of text.split("\n")) {
        const record = parseRecord(line);
        if (record) {
          records.push(record);
        }
      }
    }
    return records;
  }

  private async write(line: string): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const size = await fs.stat(this.filePath).then(
      (stat) => stat.size,
      () => 0,
    );
    if (size + line.length > MAX_LOG_BYTES) {
      await fs.rename(this.filePath, `${this.filePath}.1`).catch(
        () => undefined,
      );
    }
    await fs.appendFile(this.filePath, line, "utf8");
  }
}

export function formatNavRunReport(
  records: NavRunRecord[],
  logPath: string,
): string {
  const lines = ["# Nav run report", "", `Log: \`${logPath}\``, ""];
  if (!records.length) {
    lines.push("No runs recorded yet.");
    return `${lines.join("\n")}\n`;
  }

  const count = (status: NavRunRecord["status"]) =>
    records.filter((record) => record.status === status).length;
  lines.push(
    `Runs: ${records.length}. Completed: ${count("completed")}. Failed: ${
      count("failed")
    }. Canceled: ${count("canceled")}.`,
    "",
    "## By model",
    "",
  );
  for (const [model, runs] of groupBy(records, (record) => record.model ?? "unknown")) {
    const failed = runs.filter((run) => run.status === "failed").length;
    lines.push(
      `- ${model}: ${runs.length} runs, ${failed} failed, median ${
        formatDuration(median(runs.map((run) => run.durationMs)))
      }`,
    );
  }

  appendProblems(lines, "Internal Nav problems", [
    ...records.flatMap((record) =>
      record.failure ? [describeFailure(record.failure)] : []
    ),
    ...records.flatMap((record) =>
      record.failedTools
        .filter((tool) => !isDevelopmentTool(tool.name))
        .map(describeTool)
    ),
    ...records.flatMap((record) =>
      record.budgetExhaustions
        ? [`runtime budget exhausted (${record.model ?? "unknown model"})`]
        : []
    ),
  ]);
  appendProblems(lines, "Development flow problems", [
    ...records.flatMap((record) =>
      (record.failedCommands ?? []).map((command) =>
        `command ${command.timedOut ? "timed out" : "failed"}: ${command.command}${
          command.exitCode ? ` (exit ${command.exitCode})` : ""
        }`
      )
    ),
    ...records.flatMap((record) =>
      record.failedTools
        .filter((tool) => isDevelopmentTool(tool.name))
        .map(describeTool)
    ),
    ...records.flatMap((record) =>
      record.verification === "failed"
        ? [`verification failed: "${record.goal}"`]
        : []
    ),
    ...records.flatMap((record) =>
      record.reviewFindings
        ? [`review found ${record.reviewFindings} issue(s): "${record.goal}"`]
        : []
    ),
  ]);

  lines.push("", "## Recent runs", "");
  for (const record of records.slice(-REPORT_RECENT_RUNS).reverse()) {
    lines.push(formatRecentRun(record));
  }
  return `${lines.join("\n")}\n`;
}

function appendProblems(lines: string[], title: string, problems: string[]): void {
  lines.push("", `## ${title}`, "");
  if (!problems.length) {
    lines.push("None recorded.");
    return;
  }
  for (const [label, items] of topGroups(problems, (problem) => problem)) {
    lines.push(`- ${items.length}x ${label}`);
  }
}

function isDevelopmentTool(name: string): boolean {
  return name === "tests.run" || name === "terminal.run" ||
    name === "diagnostics.get";
}

function describeTool(tool: { name: string; error: string }): string {
  return `${tool.name}: ${tool.error.slice(0, 120)}`;
}

function formatRecentRun(record: NavRunRecord): string {
  const details = [
    record.workflow ?? record.mode,
    record.model ?? "unknown model",
    formatDuration(record.durationMs),
    record.toolCalls === undefined
      ? undefined
      : `${record.toolCalls} tools, ${record.failedToolCalls ?? 0} failed`,
    record.changedFiles.length
      ? `${record.changedFiles.length} files changed`
      : undefined,
    record.verification ? `verification ${record.verification}` : undefined,
    record.review ? `review ${record.review}` : undefined,
  ].filter(Boolean).join(", ");
  const failure = record.failure ? ` Error: ${record.failure.message}` : "";
  return `- ${record.at.slice(0, 16)} ${record.status} [${record.workspace}] "${record.goal}" (${details}).${failure}`;
}

function describeFailure(failure: NonNullable<NavRunRecord["failure"]>): string {
  const label = [failure.source, failure.category, failure.statusCode]
    .filter((part) => part !== undefined).join("/");
  return `${label ? `${label}: ` : ""}${failure.message.slice(0, 120)}`;
}

function topGroups<T>(items: T[], key: (item: T) => string): Array<[string, T[]]> {
  return [...groupBy(items, key)]
    .sort((left, right) => right[1].length - left[1].length)
    .slice(0, REPORT_TOP_ITEMS);
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const label = key(item);
    groups.set(label, [...(groups.get(label) ?? []), item]);
  }
  return groups;
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function formatDuration(milliseconds: number): string {
  const seconds = Math.round(milliseconds / 1_000);
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, "0")}s`;
}

function oneLine(text: string, maxChars: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, maxChars);
}

function parseRecord(line: string): NavRunRecord | undefined {
  if (!line.trim()) {
    return undefined;
  }
  try {
    return JSON.parse(line) as NavRunRecord;
  } catch {
    return undefined;
  }
}
