export const AGENT_FIXED_TASK_BENCHMARK_PROTOCOL =
  "agent-fixed-task-benchmark-v1" as const;

export const AGENT_FIXED_TASK_BENCHMARK_SCHEMA_VERSION = 1 as const;

export const AGENT_FIXED_TASK_CLASSES = [
  "local_read_only_continuation",
  "local_edit",
  "contract_consumer",
  "distant_bug",
  "multi_file_change",
  "test_fail_correction",
  "distractor_near_duplicate",
  "stale_invalidation",
  "long_multi_decision",
  "subtask_handoff",
] as const;

export type AgentFixedTaskClass = typeof AGENT_FIXED_TASK_CLASSES[number];

export type AgentBenchmarkAutonomy = "ask" | "autoEdit" | "planOnly";

export type AgentBenchmarkReasoningProfile =
  | "default"
  | "disabled"
  | "low"
  | "medium"
  | "high"
  | "max";

export interface AgentBenchmarkProviderProfile {
  id: string;
  providerId: string;
  modelId: string;
  reasoningProfile: AgentBenchmarkReasoningProfile;
  requestOptionsProfileId?: string;
}

export interface AgentBenchmarkCommand {
  id: string;
  command: string;
  cwd?: string;
}

export interface AgentBenchmarkWorkspaceSetup {
  kind: "fixture" | "existing_workspace";
  fixturePath?: string;
  baselineRef?: string;
  setupCommands: AgentBenchmarkCommand[];
  cleanupPolicy: "reset_workspace" | "throwaway_workspace" | "manual";
}

export interface AgentBenchmarkPermissions {
  terminal: "blocked" | "listed_commands" | "approval_required";
  web: "disabled" | "approval_required";
  workspaceWrites: "blocked" | "allowed_paths";
  allowedTools: string[];
  allowedCommands: AgentBenchmarkCommand[];
}

export interface AgentBenchmarkVerifier {
  required: boolean;
  commands: AgentBenchmarkCommand[];
  diagnostics: "none" | "no_errors" | "capture_only";
  reviewRequired: boolean;
}

export type AgentBenchmarkAssertionKind =
  | "final_status"
  | "file_contains"
  | "file_not_contains"
  | "command_passed"
  | "provenance_contains"
  | "mutation_equivalence";

export interface AgentBenchmarkAssertion {
  id: string;
  kind: AgentBenchmarkAssertionKind;
  target?: string;
  pattern?: string;
  required: boolean;
}

export interface AgentBenchmarkRequiredProvenance {
  paths: Array<{
    path: string;
    reason: string;
    sourceVersion: "current" | "any";
  }>;
  minimumCitationCount: number;
}

export interface AgentBenchmarkAllowedMutations {
  paths: string[];
  maxFilesChanged: number;
  allowFormattingOnlyOutsidePaths: boolean;
}

export interface AgentBenchmarkPrivateEvaluator {
  visibility: "private";
  evaluatorId: string;
  requiredAssertions: AgentBenchmarkAssertion[];
  requiredProvenancePaths: string[];
  notes?: string;
}

export interface AgentBenchmarkTaskManifest {
  id: string;
  class: AgentFixedTaskClass;
  objective: string;
  workspace: AgentBenchmarkWorkspaceSetup;
  providerProfileIds: string[];
  autonomy: AgentBenchmarkAutonomy;
  permissions: AgentBenchmarkPermissions;
  verifier: AgentBenchmarkVerifier;
  successAssertions: AgentBenchmarkAssertion[];
  requiredProvenance: AgentBenchmarkRequiredProvenance;
  allowedMutations: AgentBenchmarkAllowedMutations;
  privateEvaluator?: AgentBenchmarkPrivateEvaluator;
  hypothesisIds: string[];
}

export interface AgentBenchmarkHypothesis {
  id: string;
  statement: string;
  expectedSignals: string[];
}

export interface AgentBenchmarkManifest {
  schemaVersion: typeof AGENT_FIXED_TASK_BENCHMARK_SCHEMA_VERSION;
  protocolVersion: typeof AGENT_FIXED_TASK_BENCHMARK_PROTOCOL;
  benchmarkId: string;
  revision: number;
  description: string;
  createdAt: string;
  providerProfiles: AgentBenchmarkProviderProfile[];
  hypotheses: AgentBenchmarkHypothesis[];
  tasks: AgentBenchmarkTaskManifest[];
}

export type AgentBenchmarkPublicTaskManifest =
  Omit<AgentBenchmarkTaskManifest, "privateEvaluator">;

export type AgentBenchmarkPublicManifest =
  Omit<AgentBenchmarkManifest, "tasks"> & {
    tasks: AgentBenchmarkPublicTaskManifest[];
  };

const taskClassSet = new Set<AgentFixedTaskClass>(AGENT_FIXED_TASK_CLASSES);
const reasoningProfileSet = new Set<AgentBenchmarkReasoningProfile>([
  "default",
  "disabled",
  "low",
  "medium",
  "high",
  "max",
]);
const autonomySet = new Set<AgentBenchmarkAutonomy>([
  "ask",
  "autoEdit",
  "planOnly",
]);
const assertionKindSet = new Set<AgentBenchmarkAssertionKind>([
  "final_status",
  "file_contains",
  "file_not_contains",
  "command_passed",
  "provenance_contains",
  "mutation_equivalence",
]);

const forbiddenFieldName = /(?:api[_-]?key|authorization|bearer|password|secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|raw[_-]?prompt|prompt[_-]?text|raw[_-]?provider[_-]?response|raw[_-]?response|messages|conversation)/i;

export function validateAgentBenchmarkManifest(
  value: unknown,
): AgentBenchmarkManifest {
  assertNoForbiddenFields(value, "manifest");
  const manifest = assertRecord(value, "manifest");
  const schemaVersion = assertExact(
    manifest.schemaVersion,
    AGENT_FIXED_TASK_BENCHMARK_SCHEMA_VERSION,
    "manifest.schemaVersion",
  );
  const protocolVersion = assertExact(
    manifest.protocolVersion,
    AGENT_FIXED_TASK_BENCHMARK_PROTOCOL,
    "manifest.protocolVersion",
  );
  const providerProfiles = assertArray(
    manifest.providerProfiles,
    "manifest.providerProfiles",
  ).map((entry, index) => parseProviderProfile(
    entry,
    `manifest.providerProfiles[${index}]`,
  ));
  const providerProfileIds = new Set(
    assertUnique(
      providerProfiles.map((profile) => profile.id),
      "manifest.providerProfiles.id",
    ),
  );
  const hypotheses = assertArray(
    manifest.hypotheses,
    "manifest.hypotheses",
  ).map((entry, index) => parseHypothesis(
    entry,
    `manifest.hypotheses[${index}]`,
  ));
  const hypothesisIds = new Set(
    assertUnique(
      hypotheses.map((hypothesis) => hypothesis.id),
      "manifest.hypotheses.id",
    ),
  );
  const tasks = assertArray(manifest.tasks, "manifest.tasks").map(
    (entry, index) => parseTask(
      entry,
      `manifest.tasks[${index}]`,
      providerProfileIds,
      hypothesisIds,
    ),
  );
  if (tasks.length === 0) {
    throw new Error("manifest.tasks must include at least one task.");
  }
  assertUnique(tasks.map((task) => task.id), "manifest.tasks.id");

  return {
    schemaVersion,
    protocolVersion,
    benchmarkId: assertNonEmptyString(
      manifest.benchmarkId,
      "manifest.benchmarkId",
    ),
    revision: assertPositiveInteger(manifest.revision, "manifest.revision"),
    description: assertNonEmptyString(
      manifest.description,
      "manifest.description",
    ),
    createdAt: assertIsoDateString(manifest.createdAt, "manifest.createdAt"),
    providerProfiles,
    hypotheses,
    tasks,
  };
}

export function projectAgentBenchmarkPublicManifest(
  manifest: AgentBenchmarkManifest,
): AgentBenchmarkPublicManifest {
  return {
    ...manifest,
    providerProfiles: manifest.providerProfiles.map((profile) => ({
      ...profile,
    })),
    hypotheses: manifest.hypotheses.map((hypothesis) => ({
      ...hypothesis,
      expectedSignals: [...hypothesis.expectedSignals],
    })),
    tasks: manifest.tasks.map((task) => {
      const {
        privateEvaluator: _privateEvaluator,
        ...publicTask
      } = task;
      return clonePublicTask(publicTask);
    }),
  };
}

function parseProviderProfile(
  value: unknown,
  path: string,
): AgentBenchmarkProviderProfile {
  const record = assertRecord(value, path);
  return {
    id: assertId(record.id, `${path}.id`),
    providerId: assertNonEmptyString(record.providerId, `${path}.providerId`),
    modelId: assertNonEmptyString(record.modelId, `${path}.modelId`),
    reasoningProfile: assertEnum(
      record.reasoningProfile,
      reasoningProfileSet,
      `${path}.reasoningProfile`,
    ),
    requestOptionsProfileId: assertOptionalId(
      record.requestOptionsProfileId,
      `${path}.requestOptionsProfileId`,
    ),
  };
}

function parseHypothesis(
  value: unknown,
  path: string,
): AgentBenchmarkHypothesis {
  const record = assertRecord(value, path);
  return {
    id: assertId(record.id, `${path}.id`),
    statement: assertNonEmptyString(record.statement, `${path}.statement`),
    expectedSignals: assertStringArray(
      record.expectedSignals,
      `${path}.expectedSignals`,
    ),
  };
}

function parseTask(
  value: unknown,
  path: string,
  providerProfileIds: ReadonlySet<string>,
  hypothesisIds: ReadonlySet<string>,
): AgentBenchmarkTaskManifest {
  const record = assertRecord(value, path);
  const taskClass = assertEnum(record.class, taskClassSet, `${path}.class`);
  const providerIds = assertStringArray(
    record.providerProfileIds,
    `${path}.providerProfileIds`,
  );
  for (const providerId of providerIds) {
    if (!providerProfileIds.has(providerId)) {
      throw new Error(
        `${path}.providerProfileIds references unknown profile ${providerId}.`,
      );
    }
  }
  const taskHypothesisIds = assertStringArray(
    record.hypothesisIds,
    `${path}.hypothesisIds`,
  );
  for (const hypothesisId of taskHypothesisIds) {
    if (!hypothesisIds.has(hypothesisId)) {
      throw new Error(
        `${path}.hypothesisIds references unknown hypothesis ${hypothesisId}.`,
      );
    }
  }

  const allowedMutations = parseAllowedMutations(
    record.allowedMutations,
    `${path}.allowedMutations`,
  );
  if (
    taskClass === "local_read_only_continuation"
    && allowedMutations.paths.length > 0
  ) {
    throw new Error(
      `${path}.allowedMutations.paths must be empty for local_read_only_continuation.`,
    );
  }
  if (
    taskClass !== "local_read_only_continuation"
    && allowedMutations.maxFilesChanged < 1
  ) {
    throw new Error(
      `${path}.allowedMutations.maxFilesChanged must allow at least one file for mutation tasks.`,
    );
  }

  return {
    id: assertId(record.id, `${path}.id`),
    class: taskClass,
    objective: assertNonEmptyString(record.objective, `${path}.objective`),
    workspace: parseWorkspace(record.workspace, `${path}.workspace`),
    providerProfileIds: assertUnique(providerIds, `${path}.providerProfileIds`),
    autonomy: assertEnum(record.autonomy, autonomySet, `${path}.autonomy`),
    permissions: parsePermissions(record.permissions, `${path}.permissions`),
    verifier: parseVerifier(record.verifier, `${path}.verifier`),
    successAssertions: parseAssertions(
      record.successAssertions,
      `${path}.successAssertions`,
    ),
    requiredProvenance: parseRequiredProvenance(
      record.requiredProvenance,
      `${path}.requiredProvenance`,
    ),
    allowedMutations,
    privateEvaluator: record.privateEvaluator === undefined
      ? undefined
      : parsePrivateEvaluator(record.privateEvaluator, `${path}.privateEvaluator`),
    hypothesisIds: assertUnique(taskHypothesisIds, `${path}.hypothesisIds`),
  };
}

function parseWorkspace(
  value: unknown,
  path: string,
): AgentBenchmarkWorkspaceSetup {
  const record = assertRecord(value, path);
  const kind = assertEnum(
    record.kind,
    new Set<AgentBenchmarkWorkspaceSetup["kind"]>([
      "fixture",
      "existing_workspace",
    ]),
    `${path}.kind`,
  );
  const fixturePath = record.fixturePath === undefined
    ? undefined
    : normalizeRelativePath(
      assertNonEmptyString(record.fixturePath, `${path}.fixturePath`),
      `${path}.fixturePath`,
    );
  if (kind === "fixture" && !fixturePath) {
    throw new Error(`${path}.fixturePath is required for fixture workspaces.`);
  }
  return {
    kind,
    fixturePath,
    baselineRef: assertOptionalString(record.baselineRef, `${path}.baselineRef`),
    setupCommands: parseCommands(record.setupCommands, `${path}.setupCommands`),
    cleanupPolicy: assertEnum(
      record.cleanupPolicy,
      new Set<AgentBenchmarkWorkspaceSetup["cleanupPolicy"]>([
        "reset_workspace",
        "throwaway_workspace",
        "manual",
      ]),
      `${path}.cleanupPolicy`,
    ),
  };
}

function parsePermissions(
  value: unknown,
  path: string,
): AgentBenchmarkPermissions {
  const record = assertRecord(value, path);
  const allowedTools = assertStringArray(
    record.allowedTools,
    `${path}.allowedTools`,
  );
  return {
    terminal: assertEnum(
      record.terminal,
      new Set<AgentBenchmarkPermissions["terminal"]>([
        "blocked",
        "listed_commands",
        "approval_required",
      ]),
      `${path}.terminal`,
    ),
    web: assertEnum(
      record.web,
      new Set<AgentBenchmarkPermissions["web"]>([
        "disabled",
        "approval_required",
      ]),
      `${path}.web`,
    ),
    workspaceWrites: assertEnum(
      record.workspaceWrites,
      new Set<AgentBenchmarkPermissions["workspaceWrites"]>([
        "blocked",
        "allowed_paths",
      ]),
      `${path}.workspaceWrites`,
    ),
    allowedTools: assertUnique(allowedTools, `${path}.allowedTools`),
    allowedCommands: parseCommands(
      record.allowedCommands,
      `${path}.allowedCommands`,
    ),
  };
}

function parseVerifier(value: unknown, path: string): AgentBenchmarkVerifier {
  const record = assertRecord(value, path);
  return {
    required: assertBoolean(record.required, `${path}.required`),
    commands: parseCommands(record.commands, `${path}.commands`),
    diagnostics: assertEnum(
      record.diagnostics,
      new Set<AgentBenchmarkVerifier["diagnostics"]>([
        "none",
        "no_errors",
        "capture_only",
      ]),
      `${path}.diagnostics`,
    ),
    reviewRequired: assertBoolean(record.reviewRequired, `${path}.reviewRequired`),
  };
}

function parseAllowedMutations(
  value: unknown,
  path: string,
): AgentBenchmarkAllowedMutations {
  const record = assertRecord(value, path);
  const paths = assertStringArray(record.paths, `${path}.paths`).map(
    (entry, index) => normalizeRelativePath(entry, `${path}.paths[${index}]`),
  );
  return {
    paths: assertUnique(paths, `${path}.paths`),
    maxFilesChanged: assertNonNegativeInteger(
      record.maxFilesChanged,
      `${path}.maxFilesChanged`,
    ),
    allowFormattingOnlyOutsidePaths: assertBoolean(
      record.allowFormattingOnlyOutsidePaths,
      `${path}.allowFormattingOnlyOutsidePaths`,
    ),
  };
}

function parseRequiredProvenance(
  value: unknown,
  path: string,
): AgentBenchmarkRequiredProvenance {
  const record = assertRecord(value, path);
  const paths = assertArray(record.paths, `${path}.paths`).map(
    (entry, index) => {
      const item = assertRecord(entry, `${path}.paths[${index}]`);
      return {
        path: normalizeRelativePath(
          assertNonEmptyString(item.path, `${path}.paths[${index}].path`),
          `${path}.paths[${index}].path`,
        ),
        reason: assertNonEmptyString(
          item.reason,
          `${path}.paths[${index}].reason`,
        ),
        sourceVersion: assertEnum(
          item.sourceVersion,
          new Set<"current" | "any">(["current", "any"]),
          `${path}.paths[${index}].sourceVersion`,
        ),
      };
    },
  );
  return {
    paths,
    minimumCitationCount: assertNonNegativeInteger(
      record.minimumCitationCount,
      `${path}.minimumCitationCount`,
    ),
  };
}

function parsePrivateEvaluator(
  value: unknown,
  path: string,
): AgentBenchmarkPrivateEvaluator {
  const record = assertRecord(value, path);
  return {
    visibility: assertExact(record.visibility, "private", `${path}.visibility`),
    evaluatorId: assertId(record.evaluatorId, `${path}.evaluatorId`),
    requiredAssertions: parseAssertions(
      record.requiredAssertions,
      `${path}.requiredAssertions`,
    ),
    requiredProvenancePaths: assertStringArray(
      record.requiredProvenancePaths,
      `${path}.requiredProvenancePaths`,
    ).map((entry, index) =>
      normalizeRelativePath(entry, `${path}.requiredProvenancePaths[${index}]`)
    ),
    notes: assertOptionalString(record.notes, `${path}.notes`),
  };
}

function parseAssertions(
  value: unknown,
  path: string,
): AgentBenchmarkAssertion[] {
  const assertions = assertArray(value, path).map((entry, index) => {
    const itemPath = `${path}[${index}]`;
    const record = assertRecord(entry, itemPath);
    return {
      id: assertId(record.id, `${itemPath}.id`),
      kind: assertEnum(record.kind, assertionKindSet, `${itemPath}.kind`),
      target: record.target === undefined
        ? undefined
        : normalizeRelativePath(
          assertNonEmptyString(record.target, `${itemPath}.target`),
          `${itemPath}.target`,
        ),
      pattern: assertOptionalString(record.pattern, `${itemPath}.pattern`),
      required: assertBoolean(record.required, `${itemPath}.required`),
    };
  });
  if (assertions.length === 0) {
    throw new Error(`${path} must include at least one assertion.`);
  }
  assertUnique(assertions.map((assertion) => assertion.id), `${path}.id`);
  return assertions;
}

function parseCommands(value: unknown, path: string): AgentBenchmarkCommand[] {
  return assertArray(value, path).map((entry, index) => {
    const itemPath = `${path}[${index}]`;
    const record = assertRecord(entry, itemPath);
    return {
      id: assertId(record.id, `${itemPath}.id`),
      command: assertNonEmptyString(record.command, `${itemPath}.command`),
      cwd: record.cwd === undefined
        ? undefined
        : normalizeRelativePath(
          assertNonEmptyString(record.cwd, `${itemPath}.cwd`),
          `${itemPath}.cwd`,
        ),
    };
  });
}

function clonePublicTask(
  task: AgentBenchmarkPublicTaskManifest,
): AgentBenchmarkPublicTaskManifest {
  return {
    ...task,
    workspace: {
      ...task.workspace,
      setupCommands: task.workspace.setupCommands.map((command) => ({
        ...command,
      })),
    },
    providerProfileIds: [...task.providerProfileIds],
    permissions: {
      ...task.permissions,
      allowedTools: [...task.permissions.allowedTools],
      allowedCommands: task.permissions.allowedCommands.map((command) => ({
        ...command,
      })),
    },
    verifier: {
      ...task.verifier,
      commands: task.verifier.commands.map((command) => ({ ...command })),
    },
    successAssertions: task.successAssertions.map((assertion) => ({
      ...assertion,
    })),
    requiredProvenance: {
      ...task.requiredProvenance,
      paths: task.requiredProvenance.paths.map((entry) => ({ ...entry })),
    },
    allowedMutations: {
      ...task.allowedMutations,
      paths: [...task.allowedMutations.paths],
    },
    hypothesisIds: [...task.hypothesisIds],
  };
}

function assertNoForbiddenFields(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      assertNoForbiddenFields(entry, `${path}[${index}]`)
    );
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (forbiddenFieldName.test(key)) {
      throw new Error(`${path}.${key} is not allowed in benchmark manifests.`);
    }
    assertNoForbiddenFields(child, `${path}.${key}`);
  }
}

function normalizeRelativePath(value: string, path: string): string {
  const normalized = value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized) {
    throw new Error(`${path} must not be empty.`);
  }
  if (normalized.startsWith("/") || /^[a-zA-Z]:\//.test(normalized)) {
    throw new Error(`${path} must be a relative path.`);
  }
  if (normalized.split("/").includes("..")) {
    throw new Error(`${path} must not traverse parent directories.`);
  }
  return normalized;
}

function assertRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${path} must be an object.`);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${path} must be an array.`);
  }
  return value;
}

function assertStringArray(value: unknown, path: string): string[] {
  return assertArray(value, path).map((entry, index) =>
    assertNonEmptyString(entry, `${path}[${index}]`)
  );
}

function assertId(value: unknown, path: string): string {
  const id = assertNonEmptyString(value, path);
  if (!/^[a-z][a-z0-9_-]*$/.test(id)) {
    throw new Error(`${path} must be a stable lowercase id.`);
  }
  return id;
}

function assertOptionalId(value: unknown, path: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return assertId(value, path);
}

function assertNonEmptyString(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${path} must be a non-empty string.`);
  }
  return value.trim();
}

function assertOptionalString(value: unknown, path: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return assertNonEmptyString(value, path);
}

function assertBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`${path} must be a boolean.`);
  }
  return value;
}

function assertPositiveInteger(value: unknown, path: string): number {
  const integer = assertInteger(value, path);
  if (integer < 1) {
    throw new Error(`${path} must be at least 1.`);
  }
  return integer;
}

function assertNonNegativeInteger(value: unknown, path: string): number {
  const integer = assertInteger(value, path);
  if (integer < 0) {
    throw new Error(`${path} must be non-negative.`);
  }
  return integer;
}

function assertInteger(value: unknown, path: string): number {
  if (!Number.isInteger(value)) {
    throw new Error(`${path} must be an integer.`);
  }
  return value as number;
}

function assertIsoDateString(value: unknown, path: string): string {
  const date = assertNonEmptyString(value, path);
  if (Number.isNaN(Date.parse(date))) {
    throw new Error(`${path} must be an ISO date string.`);
  }
  return date;
}

function assertExact<T extends string | number | boolean>(
  value: unknown,
  expected: T,
  path: string,
): T {
  if (value !== expected) {
    throw new Error(`${path} must be ${String(expected)}.`);
  }
  return expected;
}

function assertEnum<T extends string>(
  value: unknown,
  allowed: ReadonlySet<T>,
  path: string,
): T {
  if (typeof value !== "string" || !allowed.has(value as T)) {
    throw new Error(`${path} has unsupported value ${String(value)}.`);
  }
  return value as T;
}

function assertUnique(values: string[], path: string): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`${path} contains duplicate id ${value}.`);
    }
    seen.add(value);
  }
  return values;
}
