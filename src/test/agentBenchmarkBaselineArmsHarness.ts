import {
  AgentBenchmarkManifest,
  AgentBenchmarkTaskManifest,
} from "./agentBenchmarkManifestHarness";
import {
  AgentBenchmarkBranchKind,
  AgentBenchmarkReportBranch,
} from "./agentBenchmarkReportHarness";

export const AGENT_FIXED_TASK_BASELINE_ARMS_PROTOCOL =
  "agent-fixed-task-baseline-arms-v1" as const;

export const AGENT_FIXED_TASK_BASELINE_ARMS_SCHEMA_VERSION = 1 as const;

export const AGENT_BENCHMARK_ARM_A_RAW_REPLAY =
  "arm-a-raw-replay" as const;

export const AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION =
  "arm-b-b1-lifecycle-projection" as const;

export type AgentBenchmarkArmRole = "control" | "candidate";

export type AgentBenchmarkProjectionEligibility =
  | "eligible"
  | "not_applicable";

export interface AgentBenchmarkBaselineArm {
  id: string;
  role: AgentBenchmarkArmRole;
  branch: AgentBenchmarkReportBranch;
  runtimeFlags: string[];
  requiresContinuation: boolean;
  requiresB1LifecycleProjection: boolean;
  taskIds: string[];
  hypothesisIds: string[];
  writtenHypothesisId?: string;
}

export interface AgentBenchmarkTaskProjectionEligibility {
  b1LifecycleProjection: AgentBenchmarkProjectionEligibility;
  requiresContinuation: boolean;
  reason: string;
}

export interface AgentBenchmarkTaskRunRepetitions {
  diagnosticRunsPerProvider: number;
  stableRepeatedRunsPerProvider: number;
}

export interface AgentBenchmarkTaskBaselinePlan {
  taskId: string;
  providerProfileIds: string[];
  armIds: string[];
  comparisonArmIds: string[];
  projectionEligibility: AgentBenchmarkTaskProjectionEligibility;
  repetitions: AgentBenchmarkTaskRunRepetitions;
}

export interface AgentBenchmarkBaselineArmsManifest {
  schemaVersion: typeof AGENT_FIXED_TASK_BASELINE_ARMS_SCHEMA_VERSION;
  protocolVersion: typeof AGENT_FIXED_TASK_BASELINE_ARMS_PROTOCOL;
  benchmarkId: string;
  benchmarkRevision: number;
  description: string;
  createdAt: string;
  constraints: {
    noPaidCalls: boolean;
    additionalArmPolicy: string;
  };
  arms: AgentBenchmarkBaselineArm[];
  taskPlans: AgentBenchmarkTaskBaselinePlan[];
}

export interface AgentBenchmarkBaselineRunCell {
  taskId: string;
  taskClass: string;
  providerProfileId: string;
  armId: string;
  branch: AgentBenchmarkReportBranch;
  comparisonGroupId: string;
}

const armRoleSet = new Set<AgentBenchmarkArmRole>(["control", "candidate"]);
const projectionEligibilitySet = new Set<AgentBenchmarkProjectionEligibility>([
  "eligible",
  "not_applicable",
]);
const branchKindSet = new Set<AgentBenchmarkBranchKind>([
  "baseline_raw",
  "b1_lifecycle_projection",
  "projection_control",
  "custom",
]);
const forbiddenFieldName = /(?:api[_-]?key|authorization|bearer|password|secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|raw[_-]?prompt|prompt[_-]?text|raw[_-]?provider[_-]?response|raw[_-]?response|messages|conversation)/i;

export function validateAgentBenchmarkBaselineArms(
  value: unknown,
  manifest: AgentBenchmarkManifest,
): AgentBenchmarkBaselineArmsManifest {
  assertNoForbiddenFields(value, "baselineArms");
  const record = assertRecord(value, "baselineArms");
  const benchmarkId = assertNonEmptyString(
    record.benchmarkId,
    "baselineArms.benchmarkId",
  );
  const benchmarkRevision = assertPositiveInteger(
    record.benchmarkRevision,
    "baselineArms.benchmarkRevision",
  );
  if (benchmarkId !== manifest.benchmarkId) {
    throw new Error("baselineArms.benchmarkId must match manifest.");
  }
  if (benchmarkRevision !== manifest.revision) {
    throw new Error("baselineArms.benchmarkRevision must match manifest.");
  }

  const manifestTaskIds = new Set(manifest.tasks.map((task) => task.id));
  const manifestHypothesisIds = new Set(
    manifest.hypotheses.map((hypothesis) => hypothesis.id),
  );
  const arms = assertArray(record.arms, "baselineArms.arms").map(
    (entry, index) => parseArm(
      entry,
      `baselineArms.arms[${index}]`,
      manifestTaskIds,
      manifestHypothesisIds,
    ),
  );
  assertUnique(arms.map((arm) => arm.id), "baselineArms.arms.id");

  const taskPlans = assertArray(record.taskPlans, "baselineArms.taskPlans").map(
    (entry, index) => parseTaskPlan(
      entry,
      `baselineArms.taskPlans[${index}]`,
      manifest,
      new Set(arms.map((arm) => arm.id)),
    ),
  );
  assertUnique(
    taskPlans.map((plan) => plan.taskId),
    "baselineArms.taskPlans.taskId",
  );

  assertC1BaselineContracts({ manifest, arms, taskPlans });

  return {
    schemaVersion: assertExact(
      record.schemaVersion,
      AGENT_FIXED_TASK_BASELINE_ARMS_SCHEMA_VERSION,
      "baselineArms.schemaVersion",
    ),
    protocolVersion: assertExact(
      record.protocolVersion,
      AGENT_FIXED_TASK_BASELINE_ARMS_PROTOCOL,
      "baselineArms.protocolVersion",
    ),
    benchmarkId,
    benchmarkRevision,
    description: assertNonEmptyString(
      record.description,
      "baselineArms.description",
    ),
    createdAt: assertIsoDateString(record.createdAt, "baselineArms.createdAt"),
    constraints: parseConstraints(record.constraints, "baselineArms.constraints"),
    arms,
    taskPlans,
  };
}

export function expandAgentBenchmarkBaselineRunCells(
  baselineArms: AgentBenchmarkBaselineArmsManifest,
  manifest: AgentBenchmarkManifest,
): AgentBenchmarkBaselineRunCell[] {
  const armsById = new Map(baselineArms.arms.map((arm) => [arm.id, arm]));
  const tasksById = new Map(manifest.tasks.map((task) => [task.id, task]));
  const cells: AgentBenchmarkBaselineRunCell[] = [];

  for (const plan of baselineArms.taskPlans) {
    const task = tasksById.get(plan.taskId);
    if (!task) {
      throw new Error(`task plan references unknown task ${plan.taskId}.`);
    }
    for (const providerProfileId of plan.providerProfileIds) {
      for (const armId of plan.armIds) {
        const arm = armsById.get(armId);
        if (!arm) {
          throw new Error(`task plan references unknown arm ${armId}.`);
        }
        cells.push({
          taskId: task.id,
          taskClass: task.class,
          providerProfileId,
          armId,
          branch: { ...arm.branch },
          comparisonGroupId: `${task.id}:${providerProfileId}`,
        });
      }
    }
  }

  return cells;
}

function parseArm(
  value: unknown,
  path: string,
  manifestTaskIds: ReadonlySet<string>,
  manifestHypothesisIds: ReadonlySet<string>,
): AgentBenchmarkBaselineArm {
  const record = assertRecord(value, path);
  const id = assertId(record.id, `${path}.id`);
  const branch = parseBranch(record.branch, `${path}.branch`);
  const taskIds = assertStringArray(record.taskIds, `${path}.taskIds`);
  const hypothesisIds = assertStringArray(
    record.hypothesisIds,
    `${path}.hypothesisIds`,
  );
  for (const taskId of taskIds) {
    if (!manifestTaskIds.has(taskId)) {
      throw new Error(`${path}.taskIds references unknown task ${taskId}.`);
    }
  }
  for (const hypothesisId of hypothesisIds) {
    if (!manifestHypothesisIds.has(hypothesisId)) {
      throw new Error(
        `${path}.hypothesisIds references unknown hypothesis ${hypothesisId}.`,
      );
    }
  }

  const writtenHypothesisId = assertOptionalId(
    record.writtenHypothesisId,
    `${path}.writtenHypothesisId`,
  );
  if (
    id !== AGENT_BENCHMARK_ARM_A_RAW_REPLAY &&
    id !== AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION &&
    !writtenHypothesisId
  ) {
    throw new Error(`${path}.writtenHypothesisId is required for additional arms.`);
  }
  if (writtenHypothesisId && !manifestHypothesisIds.has(writtenHypothesisId)) {
    throw new Error(
      `${path}.writtenHypothesisId references unknown hypothesis ${writtenHypothesisId}.`,
    );
  }

  return {
    id,
    role: assertEnum(record.role, armRoleSet, `${path}.role`),
    branch,
    runtimeFlags: assertUnique(
      assertStringArray(record.runtimeFlags, `${path}.runtimeFlags`),
      `${path}.runtimeFlags`,
    ),
    requiresContinuation: assertBoolean(
      record.requiresContinuation,
      `${path}.requiresContinuation`,
    ),
    requiresB1LifecycleProjection: assertBoolean(
      record.requiresB1LifecycleProjection,
      `${path}.requiresB1LifecycleProjection`,
    ),
    taskIds: assertUnique(taskIds, `${path}.taskIds`),
    hypothesisIds: assertUnique(hypothesisIds, `${path}.hypothesisIds`),
    writtenHypothesisId,
  };
}

function parseTaskPlan(
  value: unknown,
  path: string,
  manifest: AgentBenchmarkManifest,
  armIds: ReadonlySet<string>,
): AgentBenchmarkTaskBaselinePlan {
  const record = assertRecord(value, path);
  const taskId = assertId(record.taskId, `${path}.taskId`);
  const task = manifest.tasks.find((entry) => entry.id === taskId);
  if (!task) {
    throw new Error(`${path}.taskId references unknown task ${taskId}.`);
  }
  const providerProfileIds = assertUnique(
    assertStringArray(record.providerProfileIds, `${path}.providerProfileIds`),
    `${path}.providerProfileIds`,
  );
  for (const providerProfileId of providerProfileIds) {
    if (!task.providerProfileIds.includes(providerProfileId)) {
      throw new Error(
        `${path}.providerProfileIds includes provider ${providerProfileId} not allowed by task ${taskId}.`,
      );
    }
  }
  const planArmIds = assertUnique(
    assertStringArray(record.armIds, `${path}.armIds`),
    `${path}.armIds`,
  );
  const comparisonArmIds = assertUnique(
    assertStringArray(record.comparisonArmIds, `${path}.comparisonArmIds`),
    `${path}.comparisonArmIds`,
  );
  for (const armId of [...planArmIds, ...comparisonArmIds]) {
    if (!armIds.has(armId)) {
      throw new Error(`${path}.armIds references unknown arm ${armId}.`);
    }
  }
  for (const comparisonArmId of comparisonArmIds) {
    if (!planArmIds.includes(comparisonArmId)) {
      throw new Error(
        `${path}.comparisonArmIds must be included in ${path}.armIds.`,
      );
    }
  }

  return {
    taskId,
    providerProfileIds,
    armIds: planArmIds,
    comparisonArmIds,
    projectionEligibility: parseProjectionEligibility(
      record.projectionEligibility,
      `${path}.projectionEligibility`,
    ),
    repetitions: parseRepetitions(record.repetitions, `${path}.repetitions`),
  };
}

function assertC1BaselineContracts(options: {
  manifest: AgentBenchmarkManifest;
  arms: AgentBenchmarkBaselineArm[];
  taskPlans: AgentBenchmarkTaskBaselinePlan[];
}): void {
  const armsById = new Map(options.arms.map((arm) => [arm.id, arm]));
  const armA = armsById.get(AGENT_BENCHMARK_ARM_A_RAW_REPLAY);
  const armB = armsById.get(AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION);
  if (!armA) {
    throw new Error("C1 baseline arms require Arm A raw replay.");
  }
  if (!armB) {
    throw new Error("C1 baseline arms require Arm B B1 lifecycle projection.");
  }
  if (armA.role !== "control" || armA.branch.kind !== "baseline_raw") {
    throw new Error("Arm A must be the baseline_raw control arm.");
  }
  if (
    armA.requiresContinuation ||
    armA.requiresB1LifecycleProjection ||
    armA.runtimeFlags.length > 0
  ) {
    throw new Error("Arm A must not require continuation or projection flags.");
  }
  if (armB.role !== "candidate" || armB.branch.kind !== "b1_lifecycle_projection") {
    throw new Error("Arm B must be the b1_lifecycle_projection candidate arm.");
  }
  if (!armB.requiresContinuation || !armB.requiresB1LifecycleProjection) {
    throw new Error("Arm B must require continuation and B1 lifecycle projection.");
  }

  const taskPlansById = new Map(
    options.taskPlans.map((plan) => [plan.taskId, plan]),
  );
  for (const task of options.manifest.tasks) {
    const plan = taskPlansById.get(task.id);
    if (!plan) {
      throw new Error(`task ${task.id} must have a baseline arm plan.`);
    }
    if (!plan.armIds.includes(AGENT_BENCHMARK_ARM_A_RAW_REPLAY)) {
      throw new Error(`task ${task.id} must include Arm A raw replay.`);
    }
    const b1Eligible =
      plan.projectionEligibility.b1LifecycleProjection === "eligible";
    if (b1Eligible) {
      if (!plan.projectionEligibility.requiresContinuation) {
        throw new Error(`task ${task.id} B1 eligibility must require continuation.`);
      }
      if (!plan.armIds.includes(AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION)) {
        throw new Error(`task ${task.id} eligible for B1 must include Arm B.`);
      }
      if (!plan.comparisonArmIds.includes(
        AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION,
      )) {
        throw new Error(`task ${task.id} eligible for B1 must compare Arm B.`);
      }
    } else if (
      plan.armIds.includes(AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION)
    ) {
      throw new Error(`task ${task.id} must not include Arm B when B1 is not applicable.`);
    }
  }

  const allTaskIds = new Set(options.manifest.tasks.map((task) => task.id));
  for (const taskId of armA.taskIds) {
    if (!allTaskIds.has(taskId)) {
      throw new Error(`Arm A references unknown task ${taskId}.`);
    }
  }
  if (armA.taskIds.length !== allTaskIds.size) {
    throw new Error("Arm A must cover every manifest task.");
  }
  for (const taskId of armB.taskIds) {
    const plan = taskPlansById.get(taskId);
    if (plan?.projectionEligibility.b1LifecycleProjection !== "eligible") {
      throw new Error(`Arm B task ${taskId} must be B1 eligible.`);
    }
  }
}

function parseBranch(value: unknown, path: string): AgentBenchmarkReportBranch {
  const record = assertRecord(value, path);
  return {
    id: assertId(record.id, `${path}.id`),
    kind: assertEnum(record.kind, branchKindSet, `${path}.kind`),
    variableUnderTest: assertNonEmptyString(
      record.variableUnderTest,
      `${path}.variableUnderTest`,
    ),
  };
}

function parseProjectionEligibility(
  value: unknown,
  path: string,
): AgentBenchmarkTaskProjectionEligibility {
  const record = assertRecord(value, path);
  return {
    b1LifecycleProjection: assertEnum(
      record.b1LifecycleProjection,
      projectionEligibilitySet,
      `${path}.b1LifecycleProjection`,
    ),
    requiresContinuation: assertBoolean(
      record.requiresContinuation,
      `${path}.requiresContinuation`,
    ),
    reason: assertNonEmptyString(record.reason, `${path}.reason`),
  };
}

function parseRepetitions(
  value: unknown,
  path: string,
): AgentBenchmarkTaskRunRepetitions {
  const record = assertRecord(value, path);
  return {
    diagnosticRunsPerProvider: assertPositiveInteger(
      record.diagnosticRunsPerProvider,
      `${path}.diagnosticRunsPerProvider`,
    ),
    stableRepeatedRunsPerProvider: assertPositiveInteger(
      record.stableRepeatedRunsPerProvider,
      `${path}.stableRepeatedRunsPerProvider`,
    ),
  };
}

function parseConstraints(
  value: unknown,
  path: string,
): AgentBenchmarkBaselineArmsManifest["constraints"] {
  const record = assertRecord(value, path);
  return {
    noPaidCalls: assertBoolean(record.noPaidCalls, `${path}.noPaidCalls`),
    additionalArmPolicy: assertNonEmptyString(
      record.additionalArmPolicy,
      `${path}.additionalArmPolicy`,
    ),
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
      throw new Error(`${path}.${key} is not allowed in baseline arm manifests.`);
    }
    assertNoForbiddenFields(child, `${path}.${key}`);
  }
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

function assertExact<T>(value: unknown, expected: T, path: string): T {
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
  const text = assertNonEmptyString(value, path);
  if (!allowed.has(text as T)) {
    throw new Error(`${path} has unsupported value ${text}.`);
  }
  return text as T;
}

function assertUnique(values: string[], path: string): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`${path} must not contain duplicates.`);
    }
    seen.add(value);
  }
  return values;
}
