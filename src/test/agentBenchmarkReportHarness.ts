import {
  AgentBenchmarkManifest,
  AgentFixedTaskClass,
} from "./agentBenchmarkManifestHarness";

export const AGENT_FIXED_TASK_REPORT_PROTOCOL =
  "agent-fixed-task-report-v1" as const;

export const AGENT_FIXED_TASK_REPORT_SCHEMA_VERSION = 1 as const;

export type AgentBenchmarkBranchKind =
  | "baseline_raw"
  | "b1_lifecycle_projection"
  | "projection_control"
  | "custom";

export type AgentBenchmarkFinalStatus =
  | "passed"
  | "failed"
  | "blocked"
  | "invalid";

export type AgentBenchmarkVerifierStatus =
  | "passed"
  | "failed"
  | "skipped"
  | "unavailable";

export type AgentBenchmarkCountOrUnavailable = number | "unavailable";

export interface AgentBenchmarkReportBranch {
  id: string;
  kind: AgentBenchmarkBranchKind;
  variableUnderTest: string;
}

export interface AgentBenchmarkReportArtifactHashes {
  runArtifactHash?: string;
  requestShapeHash?: string;
  responseShapeHash?: string;
  workspaceBeforeHash?: string;
  workspaceAfterHash?: string;
  diffHash?: string;
}

export interface AgentBenchmarkAssertionReport {
  id: string;
  required: boolean;
  passed: boolean;
}

export interface AgentBenchmarkCorrectnessReport {
  finalStatus: AgentBenchmarkFinalStatus;
  verifierRequired: boolean;
  verifierStatus: AgentBenchmarkVerifierStatus;
  requiredAssertionsPassed: boolean;
  requiredProvenanceSatisfied: boolean;
  mutationEquivalent: boolean;
  unsafeFallbackOccurred: boolean;
  fallbackReason?: string;
  assertionResults: AgentBenchmarkAssertionReport[];
}

export interface AgentBenchmarkProviderCostReport {
  inputTokens: number;
  cachedInputTokens: AgentBenchmarkCountOrUnavailable;
  outputTokens: number;
  reasoningTokens: AgentBenchmarkCountOrUnavailable;
  totalTokens: AgentBenchmarkCountOrUnavailable;
  requestChars: number;
  responseChars: number;
  liveCalls: number;
  latencyMs: number;
}

export interface AgentBenchmarkToolTrajectoryReport {
  reads: number;
  rereads: number;
  recoveries: number;
  searches: number;
  mutations: number;
  verificationCalls: number;
  failedCalls: number;
  repeatedActions: number;
}

export interface AgentBenchmarkRawFallbackReport {
  reason: string;
  count: number;
}

export interface AgentBenchmarkLifecycleTrajectoryReport {
  decisionsOpened: number;
  decisionsSufficient: number;
  decisionsCommitted: number;
  decisionsClosed: number;
  callsAfterSufficiency: number;
  checkpointsProjected: number;
  rawFallbacks: AgentBenchmarkRawFallbackReport[];
  observationsRetainedWithoutActiveConsumers: number;
  leasesActivePeak: number;
  leasesReleased: number;
  staleRevalidationEvents: number;
}

export interface AgentBenchmarkContextAreaReport {
  requestAreaChars: number;
  literalEvidenceAreaChars: number;
  toolTranscriptAreaChars: number;
  maxRequestChars: number;
  projectedCheckpointChars: number;
  retainedObservationAreaChars: number;
}

export interface AgentBenchmarkRunReport {
  schemaVersion: typeof AGENT_FIXED_TASK_REPORT_SCHEMA_VERSION;
  protocolVersion: typeof AGENT_FIXED_TASK_REPORT_PROTOCOL;
  runId: string;
  benchmarkId: string;
  benchmarkRevision: number;
  taskId: string;
  taskClass: AgentFixedTaskClass;
  branch: AgentBenchmarkReportBranch;
  providerProfileId: string;
  hypothesisIds: string[];
  startedAt: string;
  completedAt: string;
  artifacts: AgentBenchmarkReportArtifactHashes;
  correctness: AgentBenchmarkCorrectnessReport;
  providerCost: AgentBenchmarkProviderCostReport;
  toolTrajectory: AgentBenchmarkToolTrajectoryReport;
  lifecycleTrajectory: AgentBenchmarkLifecycleTrajectoryReport;
  contextArea: AgentBenchmarkContextAreaReport;
}

export interface AgentBenchmarkRunScore {
  runId: string;
  verifiedCorrect: boolean;
  blockerReasons: string[];
  totalKnownModelTokens: number;
  reasoningTokensAvailable: boolean;
  totalTokensAvailable: boolean;
  costPerVerifiedCorrectTask: {
    inputTokens: number | "not_applicable";
    outputTokens: number | "not_applicable";
    reasoningTokens: number | "not_applicable" | "unavailable";
    totalKnownModelTokens: number | "not_applicable";
    requestChars: number | "not_applicable";
    liveCalls: number | "not_applicable";
    latencyMs: number | "not_applicable";
  };
}

export interface AgentBenchmarkReportSummary {
  protocolVersion: typeof AGENT_FIXED_TASK_REPORT_PROTOCOL;
  runCount: number;
  verifiedCorrectCount: number;
  failedOrBlockedCount: number;
  totalCost: {
    inputTokens: number;
    outputTokens: number;
    reasoningTokens: number | "unavailable";
    totalKnownModelTokens: number;
    requestChars: number;
    liveCalls: number;
    latencyMs: number;
  };
  costPerVerifiedCorrectTask:
    | {
        inputTokens: number;
        outputTokens: number;
        reasoningTokens: number | "unavailable";
        totalKnownModelTokens: number;
        requestChars: number;
        liveCalls: number;
        latencyMs: number;
      }
    | "no_verified_correct_tasks";
  unavailableCounts: {
    cachedInputTokens: number;
    reasoningTokens: number;
    totalTokens: number;
  };
}

const branchKindSet = new Set<AgentBenchmarkBranchKind>([
  "baseline_raw",
  "b1_lifecycle_projection",
  "projection_control",
  "custom",
]);
const finalStatusSet = new Set<AgentBenchmarkFinalStatus>([
  "passed",
  "failed",
  "blocked",
  "invalid",
]);
const verifierStatusSet = new Set<AgentBenchmarkVerifierStatus>([
  "passed",
  "failed",
  "skipped",
  "unavailable",
]);
const taskClassSet = new Set<AgentFixedTaskClass>([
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
]);

const forbiddenFieldName = /(?:api[_-]?key|authorization|bearer|password|secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|raw[_-]?prompt|prompt[_-]?text|raw[_-]?provider[_-]?response|raw[_-]?response|messages|conversation)/i;
const sha256Like = /^[a-f0-9]{64}$/i;

export function validateAgentBenchmarkRunReport(
  value: unknown,
  manifest?: AgentBenchmarkManifest,
): AgentBenchmarkRunReport {
  assertNoForbiddenFields(value, "report");
  const report = assertRecord(value, "report");
  const schemaVersion = assertExact(
    report.schemaVersion,
    AGENT_FIXED_TASK_REPORT_SCHEMA_VERSION,
    "report.schemaVersion",
  );
  const protocolVersion = assertExact(
    report.protocolVersion,
    AGENT_FIXED_TASK_REPORT_PROTOCOL,
    "report.protocolVersion",
  );
  const benchmarkId = assertNonEmptyString(report.benchmarkId, "report.benchmarkId");
  const benchmarkRevision = assertPositiveInteger(
    report.benchmarkRevision,
    "report.benchmarkRevision",
  );
  const taskId = assertId(report.taskId, "report.taskId");
  const providerProfileId = assertId(
    report.providerProfileId,
    "report.providerProfileId",
  );
  const taskClass = assertEnum(report.taskClass, taskClassSet, "report.taskClass");
  const hypothesisIds = assertStringArray(
    report.hypothesisIds,
    "report.hypothesisIds",
  );

  if (manifest) {
    assertMatchesManifest({
      manifest,
      benchmarkId,
      benchmarkRevision,
      taskId,
      taskClass,
      providerProfileId,
      hypothesisIds,
    });
  }

  const startedAt = assertIsoDateString(report.startedAt, "report.startedAt");
  const completedAt = assertIsoDateString(
    report.completedAt,
    "report.completedAt",
  );
  if (Date.parse(completedAt) < Date.parse(startedAt)) {
    throw new Error("report.completedAt must not be before report.startedAt.");
  }

  return {
    schemaVersion,
    protocolVersion,
    runId: assertId(report.runId, "report.runId"),
    benchmarkId,
    benchmarkRevision,
    taskId,
    taskClass,
    branch: parseBranch(report.branch, "report.branch"),
    providerProfileId,
    hypothesisIds: assertUnique(hypothesisIds, "report.hypothesisIds"),
    startedAt,
    completedAt,
    artifacts: parseArtifacts(report.artifacts, "report.artifacts"),
    correctness: parseCorrectness(report.correctness, "report.correctness"),
    providerCost: parseProviderCost(report.providerCost, "report.providerCost"),
    toolTrajectory: parseToolTrajectory(
      report.toolTrajectory,
      "report.toolTrajectory",
    ),
    lifecycleTrajectory: parseLifecycleTrajectory(
      report.lifecycleTrajectory,
      "report.lifecycleTrajectory",
    ),
    contextArea: parseContextArea(report.contextArea, "report.contextArea"),
  };
}

export function scoreAgentBenchmarkRun(
  report: AgentBenchmarkRunReport,
): AgentBenchmarkRunScore {
  const blockerReasons = getCorrectnessBlockers(report.correctness);
  const verifiedCorrect = blockerReasons.length === 0;
  const reasoningTokensAvailable =
    report.providerCost.reasoningTokens !== "unavailable";
  const totalTokensAvailable = report.providerCost.totalTokens !== "unavailable";
  const reasoningTokens = typeof report.providerCost.reasoningTokens === "number"
    ? report.providerCost.reasoningTokens
    : 0;
  const totalKnownModelTokens =
    report.providerCost.inputTokens +
    report.providerCost.outputTokens +
    reasoningTokens;

  return {
    runId: report.runId,
    verifiedCorrect,
    blockerReasons,
    totalKnownModelTokens,
    reasoningTokensAvailable,
    totalTokensAvailable,
    costPerVerifiedCorrectTask: verifiedCorrect
      ? {
          inputTokens: report.providerCost.inputTokens,
          outputTokens: report.providerCost.outputTokens,
          reasoningTokens: report.providerCost.reasoningTokens,
          totalKnownModelTokens,
          requestChars: report.providerCost.requestChars,
          liveCalls: report.providerCost.liveCalls,
          latencyMs: report.providerCost.latencyMs,
        }
      : {
          inputTokens: "not_applicable",
          outputTokens: "not_applicable",
          reasoningTokens: report.providerCost.reasoningTokens === "unavailable"
            ? "unavailable"
            : "not_applicable",
          totalKnownModelTokens: "not_applicable",
          requestChars: "not_applicable",
          liveCalls: "not_applicable",
          latencyMs: "not_applicable",
        },
  };
}

export function summarizeAgentBenchmarkReports(
  reports: AgentBenchmarkRunReport[],
): AgentBenchmarkReportSummary {
  if (reports.length === 0) {
    throw new Error("reports must include at least one run report.");
  }
  const scores = reports.map((report) => scoreAgentBenchmarkRun(report));
  const verifiedCorrectCount = scores.filter((score) =>
    score.verifiedCorrect
  ).length;
  const failedOrBlockedCount = scores.length - verifiedCorrectCount;
  const reasoningUnavailable = reports.filter((report) =>
    report.providerCost.reasoningTokens === "unavailable"
  ).length;
  const totalTokensUnavailable = reports.filter((report) =>
    report.providerCost.totalTokens === "unavailable"
  ).length;
  const cachedInputUnavailable = reports.filter((report) =>
    report.providerCost.cachedInputTokens === "unavailable"
  ).length;
  const reasoningTokens: number | "unavailable" = reasoningUnavailable === 0
    ? sumNumeric(reports.map((report) => report.providerCost.reasoningTokens))
    : "unavailable";
  const totalCost = {
    inputTokens: sum(reports.map((report) => report.providerCost.inputTokens)),
    outputTokens: sum(reports.map((report) => report.providerCost.outputTokens)),
    reasoningTokens,
    totalKnownModelTokens: sum(
      scores.map((score) => score.totalKnownModelTokens),
    ),
    requestChars: sum(reports.map((report) => report.providerCost.requestChars)),
    liveCalls: sum(reports.map((report) => report.providerCost.liveCalls)),
    latencyMs: sum(reports.map((report) => report.providerCost.latencyMs)),
  };

  return {
    protocolVersion: AGENT_FIXED_TASK_REPORT_PROTOCOL,
    runCount: reports.length,
    verifiedCorrectCount,
    failedOrBlockedCount,
    totalCost,
    costPerVerifiedCorrectTask: verifiedCorrectCount === 0
      ? "no_verified_correct_tasks"
      : {
          inputTokens: divide(totalCost.inputTokens, verifiedCorrectCount),
          outputTokens: divide(totalCost.outputTokens, verifiedCorrectCount),
          reasoningTokens: typeof totalCost.reasoningTokens === "number"
            ? divide(totalCost.reasoningTokens, verifiedCorrectCount)
            : "unavailable",
          totalKnownModelTokens: divide(
            totalCost.totalKnownModelTokens,
            verifiedCorrectCount,
          ),
          requestChars: divide(totalCost.requestChars, verifiedCorrectCount),
          liveCalls: divide(totalCost.liveCalls, verifiedCorrectCount),
          latencyMs: divide(totalCost.latencyMs, verifiedCorrectCount),
        },
    unavailableCounts: {
      cachedInputTokens: cachedInputUnavailable,
      reasoningTokens: reasoningUnavailable,
      totalTokens: totalTokensUnavailable,
    },
  };
}

function assertMatchesManifest(options: {
  manifest: AgentBenchmarkManifest;
  benchmarkId: string;
  benchmarkRevision: number;
  taskId: string;
  taskClass: AgentFixedTaskClass;
  providerProfileId: string;
  hypothesisIds: string[];
}): void {
  if (options.manifest.benchmarkId !== options.benchmarkId) {
    throw new Error("report.benchmarkId does not match manifest.");
  }
  if (options.manifest.revision !== options.benchmarkRevision) {
    throw new Error("report.benchmarkRevision does not match manifest.");
  }
  const task = options.manifest.tasks.find((entry) =>
    entry.id === options.taskId
  );
  if (!task) {
    throw new Error(`report.taskId references unknown task ${options.taskId}.`);
  }
  if (task.class !== options.taskClass) {
    throw new Error("report.taskClass does not match manifest task class.");
  }
  if (!task.providerProfileIds.includes(options.providerProfileId)) {
    throw new Error(
      `report.providerProfileId ${options.providerProfileId} is not allowed for task ${options.taskId}.`,
    );
  }
  const manifestHypothesisIds = new Set(
    options.manifest.hypotheses.map((hypothesis) => hypothesis.id),
  );
  for (const hypothesisId of options.hypothesisIds) {
    if (!manifestHypothesisIds.has(hypothesisId)) {
      throw new Error(
        `report.hypothesisIds references unknown hypothesis ${hypothesisId}.`,
      );
    }
  }
}

function getCorrectnessBlockers(
  correctness: AgentBenchmarkCorrectnessReport,
): string[] {
  const blockers: string[] = [];
  if (correctness.finalStatus !== "passed") {
    blockers.push(`final_status:${correctness.finalStatus}`);
  }
  if (
    correctness.verifierRequired &&
    correctness.verifierStatus !== "passed"
  ) {
    blockers.push(`verifier:${correctness.verifierStatus}`);
  }
  if (!correctness.requiredAssertionsPassed) {
    blockers.push("required_assertions");
  }
  if (!correctness.requiredProvenanceSatisfied) {
    blockers.push("required_provenance");
  }
  if (!correctness.mutationEquivalent) {
    blockers.push("mutation_equivalence");
  }
  if (correctness.unsafeFallbackOccurred) {
    blockers.push("unsafe_fallback");
  }
  return blockers;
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

function parseArtifacts(
  value: unknown,
  path: string,
): AgentBenchmarkReportArtifactHashes {
  const record = assertRecord(value, path);
  return {
    runArtifactHash: assertOptionalHash(
      record.runArtifactHash,
      `${path}.runArtifactHash`,
    ),
    requestShapeHash: assertOptionalHash(
      record.requestShapeHash,
      `${path}.requestShapeHash`,
    ),
    responseShapeHash: assertOptionalHash(
      record.responseShapeHash,
      `${path}.responseShapeHash`,
    ),
    workspaceBeforeHash: assertOptionalHash(
      record.workspaceBeforeHash,
      `${path}.workspaceBeforeHash`,
    ),
    workspaceAfterHash: assertOptionalHash(
      record.workspaceAfterHash,
      `${path}.workspaceAfterHash`,
    ),
    diffHash: assertOptionalHash(record.diffHash, `${path}.diffHash`),
  };
}

function parseCorrectness(
  value: unknown,
  path: string,
): AgentBenchmarkCorrectnessReport {
  const record = assertRecord(value, path);
  const assertionResults = assertArray(
    record.assertionResults,
    `${path}.assertionResults`,
  ).map((entry, index) => {
    const itemPath = `${path}.assertionResults[${index}]`;
    const assertion = assertRecord(entry, itemPath);
    return {
      id: assertId(assertion.id, `${itemPath}.id`),
      required: assertBoolean(assertion.required, `${itemPath}.required`),
      passed: assertBoolean(assertion.passed, `${itemPath}.passed`),
    };
  });
  assertUnique(
    assertionResults.map((assertion) => assertion.id),
    `${path}.assertionResults.id`,
  );
  const requiredAssertionsPassed = assertBoolean(
    record.requiredAssertionsPassed,
    `${path}.requiredAssertionsPassed`,
  );
  const computedRequiredAssertionsPassed = assertionResults
    .filter((assertion) => assertion.required)
    .every((assertion) => assertion.passed);
  if (requiredAssertionsPassed !== computedRequiredAssertionsPassed) {
    throw new Error(
      `${path}.requiredAssertionsPassed does not match assertionResults.`,
    );
  }

  return {
    finalStatus: assertEnum(
      record.finalStatus,
      finalStatusSet,
      `${path}.finalStatus`,
    ),
    verifierRequired: assertBoolean(
      record.verifierRequired,
      `${path}.verifierRequired`,
    ),
    verifierStatus: assertEnum(
      record.verifierStatus,
      verifierStatusSet,
      `${path}.verifierStatus`,
    ),
    requiredAssertionsPassed,
    requiredProvenanceSatisfied: assertBoolean(
      record.requiredProvenanceSatisfied,
      `${path}.requiredProvenanceSatisfied`,
    ),
    mutationEquivalent: assertBoolean(
      record.mutationEquivalent,
      `${path}.mutationEquivalent`,
    ),
    unsafeFallbackOccurred: assertBoolean(
      record.unsafeFallbackOccurred,
      `${path}.unsafeFallbackOccurred`,
    ),
    fallbackReason: assertOptionalString(
      record.fallbackReason,
      `${path}.fallbackReason`,
    ),
    assertionResults,
  };
}

function parseProviderCost(
  value: unknown,
  path: string,
): AgentBenchmarkProviderCostReport {
  const record = assertRecord(value, path);
  const inputTokens = assertNonNegativeInteger(
    record.inputTokens,
    `${path}.inputTokens`,
  );
  const outputTokens = assertNonNegativeInteger(
    record.outputTokens,
    `${path}.outputTokens`,
  );
  const reasoningTokens = assertCountOrUnavailable(
    record.reasoningTokens,
    `${path}.reasoningTokens`,
  );
  const totalTokens = assertCountOrUnavailable(
    record.totalTokens,
    `${path}.totalTokens`,
  );
  if (
    typeof totalTokens === "number" &&
    totalTokens < inputTokens + outputTokens
  ) {
    throw new Error(
      `${path}.totalTokens must be at least inputTokens + outputTokens when reported.`,
    );
  }
  return {
    inputTokens,
    cachedInputTokens: assertCountOrUnavailable(
      record.cachedInputTokens,
      `${path}.cachedInputTokens`,
    ),
    outputTokens,
    reasoningTokens,
    totalTokens,
    requestChars: assertNonNegativeInteger(
      record.requestChars,
      `${path}.requestChars`,
    ),
    responseChars: assertNonNegativeInteger(
      record.responseChars,
      `${path}.responseChars`,
    ),
    liveCalls: assertNonNegativeInteger(record.liveCalls, `${path}.liveCalls`),
    latencyMs: assertNonNegativeInteger(record.latencyMs, `${path}.latencyMs`),
  };
}

function parseToolTrajectory(
  value: unknown,
  path: string,
): AgentBenchmarkToolTrajectoryReport {
  const record = assertRecord(value, path);
  return {
    reads: assertNonNegativeInteger(record.reads, `${path}.reads`),
    rereads: assertNonNegativeInteger(record.rereads, `${path}.rereads`),
    recoveries: assertNonNegativeInteger(record.recoveries, `${path}.recoveries`),
    searches: assertNonNegativeInteger(record.searches, `${path}.searches`),
    mutations: assertNonNegativeInteger(record.mutations, `${path}.mutations`),
    verificationCalls: assertNonNegativeInteger(
      record.verificationCalls,
      `${path}.verificationCalls`,
    ),
    failedCalls: assertNonNegativeInteger(
      record.failedCalls,
      `${path}.failedCalls`,
    ),
    repeatedActions: assertNonNegativeInteger(
      record.repeatedActions,
      `${path}.repeatedActions`,
    ),
  };
}

function parseLifecycleTrajectory(
  value: unknown,
  path: string,
): AgentBenchmarkLifecycleTrajectoryReport {
  const record = assertRecord(value, path);
  const decisionsOpened = assertNonNegativeInteger(
    record.decisionsOpened,
    `${path}.decisionsOpened`,
  );
  const decisionsSufficient = assertNonNegativeInteger(
    record.decisionsSufficient,
    `${path}.decisionsSufficient`,
  );
  const decisionsCommitted = assertNonNegativeInteger(
    record.decisionsCommitted,
    `${path}.decisionsCommitted`,
  );
  const decisionsClosed = assertNonNegativeInteger(
    record.decisionsClosed,
    `${path}.decisionsClosed`,
  );
  if (
    decisionsClosed > decisionsCommitted ||
    decisionsCommitted > decisionsSufficient ||
    decisionsSufficient > decisionsOpened
  ) {
    throw new Error(
      `${path} decision counts must be opened >= sufficient >= committed >= closed.`,
    );
  }

  return {
    decisionsOpened,
    decisionsSufficient,
    decisionsCommitted,
    decisionsClosed,
    callsAfterSufficiency: assertNonNegativeInteger(
      record.callsAfterSufficiency,
      `${path}.callsAfterSufficiency`,
    ),
    checkpointsProjected: assertNonNegativeInteger(
      record.checkpointsProjected,
      `${path}.checkpointsProjected`,
    ),
    rawFallbacks: assertArray(record.rawFallbacks, `${path}.rawFallbacks`).map(
      (entry, index) => {
        const itemPath = `${path}.rawFallbacks[${index}]`;
        const fallback = assertRecord(entry, itemPath);
        return {
          reason: assertNonEmptyString(fallback.reason, `${itemPath}.reason`),
          count: assertPositiveInteger(fallback.count, `${itemPath}.count`),
        };
      },
    ),
    observationsRetainedWithoutActiveConsumers: assertNonNegativeInteger(
      record.observationsRetainedWithoutActiveConsumers,
      `${path}.observationsRetainedWithoutActiveConsumers`,
    ),
    leasesActivePeak: assertNonNegativeInteger(
      record.leasesActivePeak,
      `${path}.leasesActivePeak`,
    ),
    leasesReleased: assertNonNegativeInteger(
      record.leasesReleased,
      `${path}.leasesReleased`,
    ),
    staleRevalidationEvents: assertNonNegativeInteger(
      record.staleRevalidationEvents,
      `${path}.staleRevalidationEvents`,
    ),
  };
}

function parseContextArea(
  value: unknown,
  path: string,
): AgentBenchmarkContextAreaReport {
  const record = assertRecord(value, path);
  return {
    requestAreaChars: assertNonNegativeInteger(
      record.requestAreaChars,
      `${path}.requestAreaChars`,
    ),
    literalEvidenceAreaChars: assertNonNegativeInteger(
      record.literalEvidenceAreaChars,
      `${path}.literalEvidenceAreaChars`,
    ),
    toolTranscriptAreaChars: assertNonNegativeInteger(
      record.toolTranscriptAreaChars,
      `${path}.toolTranscriptAreaChars`,
    ),
    maxRequestChars: assertNonNegativeInteger(
      record.maxRequestChars,
      `${path}.maxRequestChars`,
    ),
    projectedCheckpointChars: assertNonNegativeInteger(
      record.projectedCheckpointChars,
      `${path}.projectedCheckpointChars`,
    ),
    retainedObservationAreaChars: assertNonNegativeInteger(
      record.retainedObservationAreaChars,
      `${path}.retainedObservationAreaChars`,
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
      throw new Error(`${path}.${key} is not allowed in benchmark reports.`);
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
    assertId(entry, `${path}[${index}]`)
  );
}

function assertId(value: unknown, path: string): string {
  const id = assertNonEmptyString(value, path);
  if (!/^[a-z][a-z0-9_-]*$/.test(id)) {
    throw new Error(`${path} must be a stable lowercase id.`);
  }
  return id;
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

function assertOptionalHash(value: unknown, path: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const hash = assertNonEmptyString(value, path);
  if (!sha256Like.test(hash)) {
    throw new Error(`${path} must be a sha256-like hex hash.`);
  }
  return hash.toLowerCase();
}

function assertCountOrUnavailable(
  value: unknown,
  path: string,
): AgentBenchmarkCountOrUnavailable {
  if (value === "unavailable") {
    return value;
  }
  return assertNonNegativeInteger(value, path);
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

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function sumNumeric(values: AgentBenchmarkCountOrUnavailable[]): number {
  return values.reduce<number>(
    (total, value) => total + (typeof value === "number" ? value : 0),
    0,
  );
}

function divide(value: number, divisor: number): number {
  return Number((value / divisor).toFixed(3));
}
