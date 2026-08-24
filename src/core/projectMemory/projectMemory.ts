import * as crypto from "crypto";
import * as vscode from "vscode";
import {
  AgentAutonomyPreset,
  AgentRunResult,
  AgentWorkingSetCommand,
  AgentWorkingSetFile,
} from "../agent/agentTypes";
import { AgentReviewReport } from "../agent/agentReviewer";
import { AgentVerificationReport } from "../agent/agentVerifier";

const PROJECT_MEMORY_FILE_NAME = "project-memory.json";
const PROJECT_MEMORY_SCHEMA_VERSION = 1;
const MAX_MEMORY_ENTRIES = 120;
const MAX_TASK_ENTRIES = 40;
const MAX_MEMORY_TEXT_CHARS = 2_000;
const MAX_CONTEXT_CHARS = 6_000;

export type ProjectMemoryCategory =
  | "architecture"
  | "convention"
  | "decision"
  | "knownIssue"
  | "task";

export interface ProjectMemoryEntry {
  id: string;
  category: ProjectMemoryCategory;
  text: string;
  source?: string;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemorySnapshot {
  schemaVersion: 1;
  updatedAt: string;
  entries: ProjectMemoryEntry[];
}

export interface ProjectMemoryEntryInput {
  category: ProjectMemoryCategory;
  text: string;
  source?: string;
  tags?: string[];
}

export interface ProjectMemoryHost {
  readFile(uri: vscode.Uri): Promise<Uint8Array>;
  writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void>;
  createDirectory(uri: vscode.Uri): Promise<void>;
  deleteFile(uri: vscode.Uri): Promise<void>;
}

export interface RecordAgentRunMemoryRequest {
  goal: string;
  result: AgentRunResult;
  autonomy: AgentAutonomyPreset;
  verification?: AgentVerificationReport;
  review?: AgentReviewReport;
}

const CATEGORY_LABELS: Record<ProjectMemoryCategory, string> = {
  architecture: "Architecture",
  convention: "Conventions",
  decision: "Decisions",
  knownIssue: "Known Issues",
  task: "Recent Tasks",
};

export interface ProjectMemoryContextOptions {
  includeTasks?: boolean;
}

export class ProjectMemoryStore {
  constructor(
    private readonly storageUri: vscode.Uri,
    private readonly host: ProjectMemoryHost = createVsCodeProjectMemoryHost(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async load(): Promise<ProjectMemorySnapshot> {
    try {
      const content = await this.host.readFile(this.getMemoryUri());
      const parsed = JSON.parse(Buffer.from(content).toString("utf8"));

      return normalizeSnapshot(parsed);
    } catch {
      return createEmptySnapshot(this.now());
    }
  }

  async save(snapshot: ProjectMemorySnapshot): Promise<void> {
    const normalized = pruneSnapshot({
      ...snapshot,
      updatedAt: this.now().toISOString(),
      entries: snapshot.entries.map(normalizeEntry),
    });

    await this.host.createDirectory(this.storageUri);
    await this.host.writeFile(
      this.getMemoryUri(),
      Buffer.from(JSON.stringify(normalized, null, 2), "utf8"),
    );
  }

  async addEntry(input: ProjectMemoryEntryInput): Promise<ProjectMemoryEntry> {
    const snapshot = await this.load();
    const timestamp = this.now().toISOString();
    const entry: ProjectMemoryEntry = {
      id: createEntryId(input, timestamp),
      category: input.category,
      text: sanitizeMemoryText(input.text),
      source: sanitizeOptionalText(input.source),
      tags: sanitizeTags(input.tags),
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    snapshot.entries.push(entry);
    await this.save(snapshot);
    return entry;
  }

  async recordAgentRun(
    request: RecordAgentRunMemoryRequest,
  ): Promise<ProjectMemoryEntry | undefined> {
    const memoryInput = buildAgentRunMemoryInput(request);

    if (!memoryInput) {
      return undefined;
    }

    return this.addEntry(memoryInput);
  }

  async clear(): Promise<void> {
    try {
      await this.host.deleteFile(this.getMemoryUri());
    } catch {
      // Clearing memory is idempotent; missing or unreadable files should not block it.
    }
  }

  private getMemoryUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, PROJECT_MEMORY_FILE_NAME);
  }
}

export function formatProjectMemoryContext(
  snapshot: ProjectMemorySnapshot,
  maxChars = MAX_CONTEXT_CHARS,
  options: ProjectMemoryContextOptions = {},
): string | undefined {
  const includeTasks = options.includeTasks ?? true;
  const entries = snapshot.entries.filter((entry) =>
    entry.text.trim() && (includeTasks || entry.category !== "task")
  );

  if (!entries.length) {
    return undefined;
  }

  const sections: string[] = ["Project memory:"];

  for (const category of getCategoryOrder()) {
    const categoryEntries = entries
      .filter((entry) => entry.category === category)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, category === "task" ? 8 : 12);

    if (!categoryEntries.length) {
      continue;
    }

    sections.push(
      `${CATEGORY_LABELS[category]}:\n${categoryEntries
        .map((entry) => `- ${entry.text.replace(/\s+/g, " ").trim()}`)
        .join("\n")}`,
    );
  }

  if (sections.length === 1) {
    return undefined;
  }

  const context = sections.join("\n\n");
  return context.length > maxChars
    ? `${context.slice(0, maxChars)}\n[Project memory truncated.]`
    : context;
}

export function formatProjectMemoryInspect(
  snapshot: ProjectMemorySnapshot,
): string {
  const entries = snapshot.entries
    .slice()
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  if (!entries.length) {
    return "Project memory is empty for this workspace.";
  }

  return entries.map((entry) =>
    [
      `## ${CATEGORY_LABELS[entry.category]} - ${entry.id}`,
      "",
      entry.text,
      "",
      `- Source: ${entry.source ?? "manual"}`,
      `- Tags: ${(entry.tags ?? []).join(", ") || "none"}`,
      `- Created: ${entry.createdAt}`,
      `- Updated: ${entry.updatedAt}`,
    ].join("\n"),
  ).join("\n\n");
}

function createVsCodeProjectMemoryHost(): ProjectMemoryHost {
  return {
    readFile: async (uri) => vscode.workspace.fs.readFile(uri),
    writeFile: async (uri, content) =>
      vscode.workspace.fs.writeFile(uri, content),
    createDirectory: async (uri) => vscode.workspace.fs.createDirectory(uri),
    deleteFile: async (uri) => vscode.workspace.fs.delete(uri, {
      recursive: false,
      useTrash: false,
    }),
  };
}

function createEmptySnapshot(now: Date): ProjectMemorySnapshot {
  return {
    schemaVersion: PROJECT_MEMORY_SCHEMA_VERSION,
    updatedAt: now.toISOString(),
    entries: [],
  };
}

function normalizeSnapshot(value: unknown): ProjectMemorySnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Project memory snapshot must be an object.");
  }

  const record = value as Record<string, unknown>;
  const entries = Array.isArray(record.entries)
    ? record.entries.map(normalizeEntry)
    : [];

  return pruneSnapshot({
    schemaVersion: PROJECT_MEMORY_SCHEMA_VERSION,
    updatedAt: typeof record.updatedAt === "string"
      ? record.updatedAt
      : new Date(0).toISOString(),
    entries,
  });
}

function normalizeEntry(value: unknown): ProjectMemoryEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Project memory entry must be an object.");
  }

  const record = value as Record<string, unknown>;
  const category = normalizeCategory(record.category);
  const text = sanitizeMemoryText(record.text);
  const createdAt = typeof record.createdAt === "string"
    ? record.createdAt
    : new Date(0).toISOString();
  const updatedAt = typeof record.updatedAt === "string"
    ? record.updatedAt
    : createdAt;

  return {
    id: typeof record.id === "string" && record.id
      ? record.id
      : createEntryId({ category, text }, createdAt),
    category,
    text,
    source: sanitizeOptionalText(record.source),
    tags: sanitizeTags(record.tags),
    createdAt,
    updatedAt,
  };
}

function normalizeCategory(value: unknown): ProjectMemoryCategory {
  return typeof value === "string" && getCategoryOrder().includes(
    value as ProjectMemoryCategory,
  )
    ? value as ProjectMemoryCategory
    : "task";
}

function sanitizeMemoryText(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Project memory text must be a non-empty string.");
  }

  const text = value.trim().replace(/\u0000/g, "");
  return text.length > MAX_MEMORY_TEXT_CHARS
    ? `${text.slice(0, MAX_MEMORY_TEXT_CHARS)}\n[Memory truncated.]`
    : text;
}

function sanitizeOptionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, 240)
    : undefined;
}

function sanitizeTags(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const tags = [...new Set(
    value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 12),
  )];

  return tags.length ? tags : undefined;
}

function pruneSnapshot(snapshot: ProjectMemorySnapshot): ProjectMemorySnapshot {
  const deduped = dedupeEntries(snapshot.entries);
  const tasks = deduped
    .filter((entry) => entry.category === "task")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, MAX_TASK_ENTRIES);
  const durable = deduped
    .filter((entry) => entry.category !== "task")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const entries = [...durable, ...tasks]
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, MAX_MEMORY_ENTRIES);

  return {
    ...snapshot,
    entries,
  };
}

function dedupeEntries(entries: ProjectMemoryEntry[]): ProjectMemoryEntry[] {
  const byKey = new Map<string, ProjectMemoryEntry>();

  for (const entry of entries) {
    const key = getDedupeKey(entry);
    const existing = byKey.get(key);

    if (!existing || entry.updatedAt.localeCompare(existing.updatedAt) > 0) {
      byKey.set(key, entry);
    }
  }

  return [...byKey.values()];
}

function getDedupeKey(entry: ProjectMemoryEntry): string {
  if (entry.source) {
    return `source:${entry.source}`;
  }

  if (entry.category === "task") {
    const goal = entry.text.match(/^Goal:\s*(.+)$/m)?.[1];
    const files = entry.text.match(/^Files:\s*(.+)$/m)?.[1];

    return `task:${normalizeMemoryKey([goal, files].filter(Boolean).join("|"))}`;
  }

  return `${entry.category}:${normalizeMemoryKey(entry.text)}`;
}

function normalizeMemoryKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 360);
}

function createEntryId(input: ProjectMemoryEntryInput, timestamp: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${input.category}\n${input.text}\n${timestamp}`)
    .digest("hex")
    .slice(0, 12);

  return `${input.category}-${hash}`;
}

export function buildAgentRunMemoryInput(
  request: RecordAgentRunMemoryRequest,
): ProjectMemoryEntryInput | undefined {
  if (request.result.status !== "completed") {
    return undefined;
  }

  if (!hasDurableAgentRunSignal(request)) {
    return undefined;
  }

  return {
    category: "task",
    text: summarizeAgentRun(request),
    source: `agent:${request.result.runId}`,
    tags: buildAgentRunTags(request),
  };
}

function hasDurableAgentRunSignal(request: RecordAgentRunMemoryRequest): boolean {
  const changedFiles = request.result.workingSet.files.some(
    (file) => file.operation !== "read",
  );
  const commands = request.result.workingSet.commands.length > 0;
  const failedVerification = request.verification?.status === "failed";
  const reviewFindings = request.review?.status === "findings";

  return changedFiles || commands || failedVerification || reviewFindings;
}

function buildAgentRunTags(request: RecordAgentRunMemoryRequest): string[] {
  return [
    "agent-run",
    request.autonomy,
    request.result.workingSet.files.some((file) => file.operation !== "read")
      ? "changed-files"
      : undefined,
    request.verification ? `verification:${request.verification.status}` : undefined,
    request.review ? `review:${request.review.status}` : undefined,
  ].filter((tag): tag is string => Boolean(tag));
}

function summarizeAgentRun(request: RecordAgentRunMemoryRequest): string {
  const files = request.result.workingSet.files
    .filter((file) => file.operation !== "read")
    .slice(0, 16)
    .map(formatWorkingSetFile);
  const commands = request.result.workingSet.commands
    .slice(0, 8)
    .map(formatWorkingSetCommand);
  const navBrain = request.result.workingSet.navBrainQueries.slice(0, 4);
  const changeSet = request.result.changeSet ?? request.result.workingSet.changeSet;
  const parts = [
    `Goal: ${request.goal}`,
    `Outcome: ${request.result.content.slice(0, 360)}`,
    changeSet ? `Change set: ${changeSet.summary}` : undefined,
    files.length ? `Files: ${files.join("; ")}` : undefined,
    commands.length ? `Commands: ${commands.join("; ")}` : undefined,
    request.result.workingSet.git.statusRead ||
      request.result.workingSet.git.diffRead
      ? `Git inspected: status=${request.result.workingSet.git.statusRead}, diff=${request.result.workingSet.git.diffRead}`
      : undefined,
    request.result.workingSet.diagnostics.read
      ? `Diagnostics read: ${request.result.workingSet.diagnostics.count}`
      : undefined,
    formatVerificationMemory(request.verification),
    formatReviewMemory(request.review),
    navBrain.length ? `NavBrain queries: ${navBrain.join("; ")}` : undefined,
    `Autonomy: ${request.autonomy}`,
  ];

  return parts.filter((part): part is string => Boolean(part)).join("\n");
}

function formatVerificationMemory(
  verification: AgentVerificationReport | undefined,
): string | undefined {
  if (!verification) {
    return undefined;
  }

  const usefulSteps = verification.steps.filter((step) =>
    step.status === "failed" ||
    step.tool === "tests.run" ||
    step.tool === "browser.preview" ||
    (
      step.tool === "diagnostics.get" &&
      typeof step.metadata?.count === "number" &&
      step.metadata.count > 0
    ),
  );

  if (verification.status === "passed" && !usefulSteps.length) {
    return undefined;
  }

  const detail = usefulSteps.length
    ? ` (${usefulSteps.map((step) => `${step.tool}:${step.status}`).join("; ")})`
    : "";

  return `Verification: ${verification.status}${detail}`;
}

function formatReviewMemory(
  review: AgentReviewReport | undefined,
): string | undefined {
  if (!review || review.status !== "findings" || !review.findings.length) {
    return undefined;
  }

  return `Review findings: ${review.findings
    .slice(0, 3)
    .map((finding) => `${finding.severity} ${finding.title}`)
    .join("; ")}`;
}

function formatWorkingSetFile(file: AgentWorkingSetFile): string {
  if (file.operation === "renamed") {
    return `${file.operation} ${file.from ?? "?"} -> ${file.to ?? file.path}`;
  }

  return `${file.operation} ${file.path}`;
}

function formatWorkingSetCommand(command: AgentWorkingSetCommand): string {
  if (command.tool === "tests.run") {
    return `${command.tool} ${command.script ?? "default"} exit=${String(command.exitCode)}`;
  }

  return `${command.tool} ${[
    command.command,
    ...(command.args ?? []),
  ].filter(Boolean).join(" ")} exit=${String(command.exitCode)}`;
}

function getCategoryOrder(): ProjectMemoryCategory[] {
  return ["architecture", "convention", "decision", "knownIssue", "task"];
}
