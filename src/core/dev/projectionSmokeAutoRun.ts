import { execFile } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";

import {
  AgentConversationRunFailedError,
  AgentConversationRunner,
  AgentConversationRunResult,
} from "../agent/agentConversationRunner";
import { AgentRuntime } from "../agent/agentRuntime";
import { AgentToolRegistry } from "../agent/agentToolRegistry";
import {
  AgentAutonomyPreset,
  AgentRunResult,
  AgentRuntimeContextProjection,
  AgentTool,
  AgentTurnRequest,
} from "../agent/agentTypes";
import {
  AgentTaskContinuationProjectionEconomicPolicy,
  buildAgentTaskContinuationContextProjection,
  formatAgentTaskContinuationState,
  AgentTaskContinuationProjectionDecision,
} from "../agent/agentTaskController";
import { buildAgentDecisionMessages } from "../agent/jsonAgentTurnDriver";
import { createAgentTurnDriver } from "../agent/nativeAgentTurnDriver";
import { createDiagnosticsTools } from "../agent/tools/diagnosticsTools";
import { runChatContextProbe } from "./chatContextProbe";
import { runChatFlowProbe } from "./chatFlowProbe";
import {
  runCloudCondenserProbe,
  runLongHistoryProbe,
  runRollingCondenserProbe,
} from "./longHistoryProbe";
import { createGitTools } from "../agent/tools/gitTools";
import { createTestTools } from "../agent/tools/testTools";
import { createWorkspaceReadTools } from "../agent/tools/workspaceReadTools";
import { createWorkspaceWriteTools } from "../agent/tools/workspaceWriteTools";
import { ContextCondenser } from "../context/contextCondenser";
import { ContextCondenserAttemptRecord } from "../context/contextCondenserLog";
import { buildRepositoryReferenceBlock } from "../context/contextSources";
import {
  composeConversationModelContext,
  getCondenserRepositoryReferences,
  RepositoryContextPolicy,
} from "../context/conversationModelContext";
import { buildRepoMapContext } from "../context/repoMap";
import {
  C1FullTaskCallSample,
  C1FullTaskChecks,
  C1FileDelta,
  C1FullTaskPhase,
  C1FullTaskScore,
  C1TrajectoryEntry,
  c1FullTaskCellKey,
  countC1AssertionLineChanges,
  evaluateC1FullTaskOutcome,
  normalizeC1WorkspacePath,
  parseC1NumstatDeltas,
  selectC1ResumedCells,
  summarizeC1Calls,
  summarizeC1Trajectory,
  describeC1FinalTextShape,
  classifyC1ToolError,
  describeC1PatchShape,
  isC1ProcessAlive,
  summarizeC1FullTaskCells,
} from "./c1FullTaskScoring";
import { ConversationPerformanceTrace } from "../performance/conversationPerformance";
import { ModelProfile } from "../modelRegistry";
import {
  ResolvedContextWindow,
  resolveModelContextWindow,
} from "../modelContextWindow";
import { ModelLatencyPreference } from "../modelRequestPolicy";
import { SecretStorage } from "../secretStorage";
import { getConfiguredModelProfiles } from "../userModelSettings";
import { resolveProviderApiKey } from "../providerApiKeys";
import { createAIProvider } from "../../providers/providerFactory";
import {
  AIChatRequest,
  AIChatResponse,
  AIChatUsage,
  AIProvider,
  createAIProviderError,
  isAIProviderError,
} from "../../providers/aiProvider";
import { OpenAICompatibleProvider } from "../../providers/openaiCompatible/openaiCompatibleProvider";
import {
  AIProviderTelemetryCollector,
  createInstrumentedAIProvider,
  measureAIChatRequest,
} from "../../providers/providerTelemetry";

const CONFIG_FILE = ".nav-projection-smoke.json";

interface ProjectionSmokeConfig {
  schemaVersion?: number;
  mode?:
    | "chat-context-probe"
    | "runtime-projection"
    | "continuation-projection"
    | "conversation-continuation-projection"
    | "c1-fixed-task-diagnostic-pilot"
    | "c1-full-task-pilot";
  runId?: string;
  probe?:
    | "long-history"
    | "cloud-condenser"
    | "rolling-condenser"
    | "chat-flow";
  tasks?: string;
  cellTimeoutMs?: number;
  requestOptionArms?: Array<{
    id: string;
    requestOptions?: Record<string, unknown>;
    enableActionDiscipline?: boolean;
    prematureStopTrigger?: "permission_request" | "before_mutation";
    providerNetworkRetry?: "single" | "backoff";
    enableStalledChangeSetGuidance?: boolean;
    verificationBudgetPolicy?: "strict" | "post_edit";
    enableTextPatchGuidance?: boolean;
    stablePromptPrefix?: boolean;
    enableScopeReview?: boolean;
    enableModelProgress?: boolean;
    contextWindow?: number;
    /**
     * Prepare the agent's context the way the chat does (RepoMap, context
     * condenser, read-only exploration) under this repository policy.
     * Without it the cell runs with no model context, as in C1/C2.
     */
    contextPolicy?: RepositoryContextPolicy;
  }>;
  networkOutage?: { everyDecisionCalls: number; outageMs: number };
  partialReportPath?: string;
  launcherPid?: number;
  lockPath?: string;
  resumeFromReportPath?: string;
  targets?: string;
  maxProviderCalls?: number;
  timeoutMs?: number;
  maxOutputTokens?: number;
  repetitions?: number;
  allowUnavailableProfile?: boolean;
  requestOptionsOverride?: Record<string, unknown>;
  reportPath?: string;
  autoClose?: boolean;
}

interface SmokeTarget {
  requestedProvider: string;
  provider: string;
  model: string;
}

interface BranchReport {
  branch:
    | "raw"
    | "projection"
    | "boundedProjection"
    | "runtimeBoundedProjection";
  latencyPreference: ModelLatencyPreference;
  requestHash: string;
  requestChars: number;
  messageCount: number;
  elapsedMs: number;
  responseChars: number;
  contentHash: string;
  usage: MeasuredUsage;
}

type MeasuredUsage = AIChatUsage & {
  inputTokens: number;
  outputTokens: number;
};

interface TargetReport {
  requestedProvider: string;
  provider: string;
  model: string;
  profile: {
    contextWindow?: number;
    maxTokens?: number;
    timeoutMs?: number;
    requestOptionsOverrideKeys?: string[];
    requestOptionsOverrideHash?: string;
  };
  raw: BranchReport;
  projection: BranchReport;
  boundedProjection: BranchReport;
  runtimeBoundedProjection: BranchReport;
  deltas: {
    projection: BranchDelta;
    boundedProjection: BranchDelta;
    boundedVsProjection: BranchDelta;
    runtimeBoundedProjection: BranchDelta;
    runtimeBoundedVsProjection: BranchDelta;
  };
}

interface BranchDelta {
    requestChars: number;
    inputTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
    elapsedMs: number;
}

interface ContinuationBranchReport {
  branch: "rawContinuation" | "projectedContinuation";
  requestHash: string;
  requestChars: number;
  messageCount: number;
  providerCalls: number;
  elapsedMs: number;
  responseChars: number;
  contentHash: string;
  usage: MeasuredUsage;
  runtimeMetrics: {
    modelDecisions?: number;
    toolCalls?: number;
    maxSteps?: number;
  };
  requestInspection: {
    rawLiteralVisible: boolean;
    checkpointProjectionVisible: boolean;
    toolSurfaceVisible: boolean;
    toolDefinitionCount: number;
  };
}

interface ContinuationTargetReport {
  requestedProvider: string;
  provider: string;
  model: string;
  profile: TargetReport["profile"];
  rawContinuation: ContinuationBranchReport;
  projectedContinuation: ContinuationBranchReport;
  deltas: {
    projectedVsRaw: BranchDelta & {
      providerCalls: number;
      responseChars: number;
    };
  };
}

interface ConversationContinuationDecisionReport {
  attempt: number;
  maxAttempts: number;
  previousStatus: AgentRunResult["status"];
  status: AgentTaskContinuationProjectionDecision["status"];
  reason: AgentTaskContinuationProjectionDecision["reason"];
  decisionKind: AgentTaskContinuationProjectionDecision["decisionKind"];
  projectedReferenceCount: number;
  consumedStepCount: number;
  projectedPaths: string[];
  retention?: AgentRuntimeContextProjection["retention"];
  economics?: AgentTaskContinuationProjectionDecision["economics"];
  errorMessage?: string;
}

interface ConversationContinuationBranchReport {
  branch:
    | "rawConversationContinuation"
    | "projectedConversationContinuation"
    | "lifecycleConversationContinuation"
    | "economicDeniedConversationContinuation";
  requestHash: string;
  requestChars: number;
  messageCount: number;
  liveProviderCalls: number;
  scriptedDecisionCalls: number;
  elapsedMs: number;
  responseChars: number;
  contentHash: string;
  usage: MeasuredUsage;
  runtimeMetrics: {
    modelDecisions?: number;
    toolCalls?: number;
    maxSteps?: number;
  };
  decisionTelemetry: ConversationContinuationDecisionReport[];
  requestInspection: {
    rawLiteralVisible: boolean;
    checkpointProjectionVisible: boolean;
    toolSurfaceVisible: boolean;
    toolDefinitionCount: number;
  };
}

interface ConversationContinuationTargetReport {
  requestedProvider: string;
  provider: string;
  model: string;
  profile: TargetReport["profile"];
  rawConversationContinuation: ConversationContinuationBranchReport;
  projectedConversationContinuation: ConversationContinuationBranchReport;
  lifecycleConversationContinuation: ConversationContinuationBranchReport;
  economicDeniedConversationContinuation: ConversationContinuationBranchReport;
  deltas: {
    projectedVsRaw: BranchDelta & {
      liveProviderCalls: number;
      responseChars: number;
    };
    lifecycleVsRaw: BranchDelta & {
      liveProviderCalls: number;
      responseChars: number;
    };
    lifecycleVsProjected: BranchDelta & {
      liveProviderCalls: number;
      responseChars: number;
    };
    economicDeniedVsRaw: BranchDelta & {
      liveProviderCalls: number;
      responseChars: number;
    };
  };
}

interface RequestInspection {
  requestHash: string;
  rawLiteralVisible: boolean;
  checkpointProjectionVisible: boolean;
  toolSurfaceVisible: boolean;
  toolDefinitionCount: number;
}

interface C1BenchmarkManifest {
  benchmarkId: string;
  revision: number;
  providerProfiles: C1ProviderProfile[];
  tasks: C1TaskManifest[];
}

interface C1ProviderProfile {
  id: string;
  providerId: string;
  modelId: string;
  reasoningProfile?: string;
}

interface C1TaskManifest {
  id: string;
  class: string;
  objective: string;
  autonomy?: AgentAutonomyPreset;
  workspace: {
    fixturePath?: string;
  };
  providerProfileIds: string[];
  requiredProvenance: {
    paths: Array<{
      path: string;
      reason: string;
      sourceVersion: "current" | "any";
    }>;
    minimumCitationCount: number;
  };
  successAssertions: Array<{
    id: string;
    kind: string;
    target?: string;
    pattern?: string;
    required: boolean;
  }>;
  allowedMutations: {
    paths: string[];
    maxFilesChanged: number;
  };
  hypothesisIds: string[];
}

interface C1BaselineArmsManifest {
  arms: C1BaselineArm[];
  taskPlans: C1TaskBaselinePlan[];
}

interface C1BaselineArm {
  id: string;
  role: "control" | "candidate";
  branch: {
    id: string;
    kind: "baseline_raw" | "b1_lifecycle_projection" | string;
    variableUnderTest: string;
  };
  runtimeFlags: string[];
  requiresContinuation: boolean;
  requiresB1LifecycleProjection: boolean;
  taskIds: string[];
  hypothesisIds: string[];
}

interface C1TaskBaselinePlan {
  taskId: string;
  providerProfileIds: string[];
  armIds: string[];
  comparisonArmIds: string[];
}

interface C1PilotCell {
  task: C1TaskManifest;
  providerProfile: C1ProviderProfile;
  arm: C1BaselineArm;
  target: SmokeTarget;
}

interface C1PilotCellReport {
  repetition: number;
  taskId: string;
  taskClass: string;
  providerProfileId: string;
  requestedProvider: string;
  provider: string;
  model: string;
  armId: string;
  branchKind: string;
  diagnosticOnly: true;
  latencyPreference: ModelLatencyPreference;
  requestHash: string;
  requestChars: number;
  messageCount: number;
  elapsedMs: number;
  responseChars: number;
  contentHash: string;
  usage: MeasuredUsage;
  checks: {
    markerPresent: boolean;
    taskIdPresent: boolean;
    requiredProvenanceSatisfied: boolean;
    missingProvenancePaths: string[];
    successAssertionPatternsMentioned: number;
    projectedCheckpointVisible: boolean;
    rawFixtureEvidenceVisible: boolean;
  };
  score: {
    diagnosticPassed: boolean;
    blockerReasons: string[];
    totalKnownModelTokens: number;
  };
}

export function maybeRunProjectionSmokeInDevelopmentHost(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
): void {
  if (context.extensionMode !== vscode.ExtensionMode.Development) {
    return;
  }

  void runFromWorkspace(context, secretStorage).catch((error) => {
    console.error("Nav projection smoke failed before report setup.", error);
  });
}

async function runFromWorkspace(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
): Promise<void> {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!workspaceFolder) {
    return;
  }
  const configPath = path.join(workspaceFolder, CONFIG_FILE);
  let config: ProjectionSmokeConfig;
  try {
    config = JSON.parse(await fs.readFile(configPath, "utf8"));
  } catch {
    return;
  }
  if (config.schemaVersion !== undefined && config.schemaVersion !== 1) {
    throw new Error("Unsupported projection smoke config schema.");
  }
  if (config.mode === "chat-context-probe") {
    await fs.rm(configPath, { force: true });
  }
  if (config.mode === "c1-full-task-pilot") {
    // The workspace is the agent's task workspace: agents read this file in
    // C1.21. The config is in memory now, and a window reload must not
    // restart the run.
    await fs.rm(configPath, { force: true });
  }

  const checkedAt = new Date().toISOString();
  try {
    const report = config.mode === "chat-context-probe"
      ? await runChatContextProbeFromConfig(secretStorage, config, checkedAt)
      : config.mode === "c1-full-task-pilot"
      ? await runC1FullTaskPilot(
        context.extensionPath,
        secretStorage,
        config,
        checkedAt,
      )
      : config.mode === "c1-fixed-task-diagnostic-pilot"
      ? await runC1FixedTaskDiagnosticPilot(
        context.extensionPath,
        secretStorage,
        config,
        checkedAt,
      )
      : config.mode === "conversation-continuation-projection"
      ? await runConversationContinuationProjectionSmoke(
        secretStorage,
        config,
        checkedAt,
      )
      : config.mode === "continuation-projection"
      ? await runContinuationProjectionSmoke(secretStorage, config, checkedAt)
      : await runProjectionSmoke(secretStorage, config, checkedAt);
    await writeReport(context.extensionPath, checkedAt, report, config);
  } catch (error) {
    await writeReport(context.extensionPath, checkedAt, {
      event: getSmokeEvent(config),
      status: "failed",
      checkedAt,
      error: sanitizeError(error),
    }, config);
  } finally {
    if (config.autoClose !== false) {
      setTimeout(() => {
        void vscode.commands.executeCommand("workbench.action.closeWindow");
      }, 500);
    }
  }
}

async function runContinuationProjectionSmoke(
  secretStorage: SecretStorage,
  config: ProjectionSmokeConfig,
  checkedAt: string,
): Promise<Record<string, unknown>> {
  const targets = parseTargets(config.targets ?? "deepseek:deepseek-v4-flash");
  const callsPerTarget = 4;
  const maxProviderCalls = config.maxProviderCalls ??
    targets.length * callsPerTarget;
  if (maxProviderCalls < targets.length * 2) {
    throw new Error(
      "Call cap is lower than the required rawContinuation+projectedContinuation calls.",
    );
  }

  const reports: ContinuationTargetReport[] = [];
  let providerCalls = 0;

  for (const target of targets) {
    const profile = await resolveProfile(
      secretStorage,
      target.provider,
      target.model,
      Boolean(config.allowUnavailableProfile),
    );
    const effectiveProfile = constrainProfile(profile, config);
    const previousResult = createContinuationSmokePreviousResult(
      `${config.runId ?? "continuation-projection"}-${target.provider}`,
    );

    const rawContinuation = await callContinuationBranch(secretStorage, {
      profile: effectiveProfile,
      target,
      previousResult,
      branch: "rawContinuation",
      projectionEnabled: false,
    });
    providerCalls += rawContinuation.providerCalls;
    if (providerCalls > maxProviderCalls) {
      throw new Error("Provider call cap exceeded.");
    }

    const projectedContinuation = await callContinuationBranch(secretStorage, {
      profile: effectiveProfile,
      target,
      previousResult,
      branch: "projectedContinuation",
      projectionEnabled: true,
    });
    providerCalls += projectedContinuation.providerCalls;
    if (providerCalls > maxProviderCalls) {
      throw new Error("Provider call cap exceeded.");
    }

    if (!rawContinuation.requestInspection.rawLiteralVisible) {
      throw new Error(
        `Raw continuation did not expose the raw literal for ${target.provider}/${target.model}.`,
      );
    }
    if (projectedContinuation.requestInspection.rawLiteralVisible) {
      throw new Error(
        `Projected continuation still exposed the raw literal for ${target.provider}/${target.model}.`,
      );
    }
    if (!projectedContinuation.requestInspection.checkpointProjectionVisible) {
      throw new Error(
        `Projected continuation did not expose checkpoint projection for ${target.provider}/${target.model}.`,
      );
    }
    if (!projectedContinuation.requestInspection.toolSurfaceVisible) {
      throw new Error(
        `Projected continuation did not preserve read tool surface for ${target.provider}/${target.model}.`,
      );
    }
    if (projectedContinuation.requestChars >= rawContinuation.requestChars) {
      throw new Error(
        `Projected continuation request should be smaller for ${target.provider}/${target.model}.`,
      );
    }
    if (
      projectedContinuation.usage.inputTokens >=
        rawContinuation.usage.inputTokens
    ) {
      throw new Error(
        `Projected continuation input tokens should be smaller for ${target.provider}/${target.model}.`,
      );
    }

    reports.push({
      requestedProvider: target.requestedProvider,
      provider: target.provider,
      model: target.model,
      profile: {
        contextWindow: effectiveProfile.contextWindow,
        maxTokens: effectiveProfile.maxTokens,
        timeoutMs: effectiveProfile.timeoutMs,
        requestOptionsOverrideKeys: config.requestOptionsOverride
          ? Object.keys(config.requestOptionsOverride).sort()
          : undefined,
        requestOptionsOverrideHash: config.requestOptionsOverride
          ? sha256(JSON.stringify(config.requestOptionsOverride))
          : undefined,
      },
      rawContinuation,
      projectedContinuation,
      deltas: {
        projectedVsRaw: calculateContinuationDelta(
          projectedContinuation,
          rawContinuation,
        ),
      },
    });
  }

  return {
    event: "agent-continuation-projection-smoke",
    status: "passed",
    checkedAt,
    providerCalls,
    targets: reports,
  };
}

async function runC1FixedTaskDiagnosticPilot(
  extensionPath: string,
  secretStorage: SecretStorage,
  config: ProjectionSmokeConfig,
  checkedAt: string,
): Promise<Record<string, unknown>> {
  const fixtureRoot = path.join(
    extensionPath,
    "scripts",
    "test",
    "fixtures",
    "c1-fixed-task-benchmark",
  );
  const benchmarkManifest = JSON.parse(
    await fs.readFile(path.join(fixtureRoot, "manifest.public.json"), "utf8"),
  ) as C1BenchmarkManifest;
  const baselineArms = JSON.parse(
    await fs.readFile(
      path.join(fixtureRoot, "baseline-arms.public.json"),
      "utf8",
    ),
  ) as C1BaselineArmsManifest;
  const configuredTargets = parseTargets(
    config.targets ?? "deepseek:deepseek-v4-flash,zai:glm-5.3-flash",
  );
  const cells = expandC1PilotCells(
    benchmarkManifest,
    baselineArms,
    configuredTargets,
  );
  const repetitions = normalizePositiveInteger(config.repetitions, 1);
  const requiredProviderCalls = cells.length * repetitions;
  const maxProviderCalls = config.maxProviderCalls ?? requiredProviderCalls;
  if (maxProviderCalls < requiredProviderCalls) {
    throw new Error(
      `C1 diagnostic pilot call cap ${maxProviderCalls} is lower than required calls ${requiredProviderCalls}.`,
    );
  }

  const reports: C1PilotCellReport[] = [];
  let providerCalls = 0;

  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    for (const cell of cells) {
      const profile = await resolveProfile(
        secretStorage,
        cell.target.provider,
        cell.target.model,
        Boolean(config.allowUnavailableProfile),
      );
      const effectiveProfile = constrainProfile(profile, config);
      const report = await callC1PilotCell(secretStorage, {
        extensionPath,
        fixtureRoot,
        profile: effectiveProfile,
        cell,
        repetition,
      });
      providerCalls += 1;
      if (providerCalls > maxProviderCalls) {
        throw new Error("C1 diagnostic pilot provider call cap exceeded.");
      }
      reports.push(report);
    }
  }
  const failedDiagnosticCount = reports.filter((cell) =>
    !cell.score.diagnosticPassed
  ).length;

  return {
    event: "agent-fixed-task-diagnostic-pilot",
    status: failedDiagnosticCount === 0 ? "passed" : "failed",
    checkedAt,
    benchmarkId: benchmarkManifest.benchmarkId,
    benchmarkRevision: benchmarkManifest.revision,
    protocol: "agent-fixed-task-diagnostic-pilot-v1",
    diagnosticOnly: true,
    repetitions,
    providerCalls,
    maxProviderCalls,
    cellCount: reports.length,
    verifiedDiagnosticCount: reports.filter((cell) =>
      cell.score.diagnosticPassed
    ).length,
    failedDiagnosticCount,
    totals: summarizeC1PilotCells(reports),
    stableCellSummaries: summarizeC1PilotCellGroups(reports),
    cells: reports,
  };
}

function expandC1PilotCells(
  manifest: C1BenchmarkManifest,
  baselineArms: C1BaselineArmsManifest,
  targets: SmokeTarget[],
): C1PilotCell[] {
  const tasksById = new Map(manifest.tasks.map((task) => [task.id, task]));
  const providerProfilesById = new Map(
    manifest.providerProfiles.map((profile) => [profile.id, profile]),
  );
  const armsById = new Map(baselineArms.arms.map((arm) => [arm.id, arm]));
  const targetByProviderProfileId = new Map<string, SmokeTarget>();
  for (const providerProfile of manifest.providerProfiles) {
    const target = targets.find((candidate) =>
      targetMatchesProviderProfile(candidate, providerProfile)
    );
    if (target) {
      targetByProviderProfileId.set(providerProfile.id, target);
    }
  }

  const cells: C1PilotCell[] = [];
  for (const taskPlan of baselineArms.taskPlans) {
    const task = tasksById.get(taskPlan.taskId);
    if (!task) {
      throw new Error(`C1 task plan references unknown task ${taskPlan.taskId}.`);
    }
    for (const providerProfileId of taskPlan.providerProfileIds) {
      const providerProfile = providerProfilesById.get(providerProfileId);
      if (!providerProfile) {
        throw new Error(
          `C1 task plan references unknown provider profile ${providerProfileId}.`,
        );
      }
      const target = targetByProviderProfileId.get(providerProfileId);
      if (!target) {
        continue;
      }
      for (const armId of taskPlan.armIds) {
        const arm = armsById.get(armId);
        if (!arm) {
          throw new Error(`C1 task plan references unknown arm ${armId}.`);
        }
        cells.push({ task, providerProfile, arm, target });
      }
    }
  }

  if (!cells.length) {
    throw new Error("C1 diagnostic pilot produced no runnable cells.");
  }
  return cells;
}

function targetMatchesProviderProfile(
  target: SmokeTarget,
  providerProfile: C1ProviderProfile,
): boolean {
  const provider = providerProfile.providerId.toLowerCase();
  const model = providerProfile.modelId;
  if (model !== target.model) {
    return false;
  }
  if (provider === target.provider.toLowerCase()) {
    return true;
  }
  return (
    (provider === "zai" || provider === "z.ai" || provider === "glm") &&
    target.provider === "openai"
  );
}

async function callC1PilotCell(
  secretStorage: SecretStorage,
  options: {
    extensionPath: string;
    fixtureRoot: string;
    profile: ModelProfile;
    cell: C1PilotCell;
    repetition: number;
  },
): Promise<C1PilotCellReport> {
  const messages = await buildC1PilotMessages(
    options.fixtureRoot,
    options.cell,
  );
  const request: AIChatRequest = {
    messages,
    allowEmptyResponse: true,
    latencyPreference: "fast",
  };
  const serialized = JSON.stringify({
    messages: request.messages,
    allowEmptyResponse: request.allowEmptyResponse,
    latencyPreference: request.latencyPreference,
  });
  const collector = new AIProviderTelemetryCollector();
  const provider = createInstrumentedAIProvider(
    await createSmokeProvider(secretStorage, options.profile),
    collector,
    `c1-${options.cell.task.id}-${options.cell.providerProfile.id}-${options.cell.arm.id}`,
  );
  const startedAt = Date.now();
  const response = await provider.chat(request);
  const elapsedMs = Date.now() - startedAt;
  const snapshot = collector.snapshot();
  if (snapshot.totals.calls !== 1 || snapshot.totals.completedCalls !== 1) {
    throw new Error("C1 pilot cell should make exactly one provider call.");
  }
  if (snapshot.totals.failedCalls) {
    throw new Error("C1 pilot cell provider call failed.");
  }
  const usage = snapshot.totals.usage;
  assertCompleteUsage(usage, "c1-fixed-task-diagnostic-pilot");

  const checks = evaluateC1PilotResponse(options.cell, response.content);
  const blockerReasons = getC1DiagnosticBlockers(checks);
  const reasoningTokens = usage.reasoningTokens ?? 0;

  return {
    repetition: options.repetition,
    taskId: options.cell.task.id,
    taskClass: options.cell.task.class,
    providerProfileId: options.cell.providerProfile.id,
    requestedProvider: options.cell.target.requestedProvider,
    provider: options.cell.target.provider,
    model: options.cell.target.model,
    armId: options.cell.arm.id,
    branchKind: options.cell.arm.branch.kind,
    diagnosticOnly: true,
    latencyPreference: request.latencyPreference ?? "balanced",
    requestHash: sha256(serialized),
    requestChars: snapshot.totals.requestChars,
    messageCount: snapshot.calls.reduce(
      (total, call) => total + call.messageCount,
      0,
    ),
    elapsedMs,
    responseChars: snapshot.totals.responseChars,
    contentHash: sha256(response.content),
    usage,
    checks,
    score: {
      diagnosticPassed: blockerReasons.length === 0,
      blockerReasons,
      totalKnownModelTokens:
        usage.inputTokens + usage.outputTokens + reasoningTokens,
    },
  };
}

async function buildC1PilotMessages(
  fixtureRoot: string,
  cell: C1PilotCell,
): Promise<AIChatRequest["messages"]> {
  const evidence = await readC1Evidence(fixtureRoot, cell);
  const projectionMode = cell.arm.branch.kind === "b1_lifecycle_projection";
  const evidenceBlock = projectionMode
    ? renderC1ProjectedEvidence(cell, evidence)
    : renderC1RawEvidence(evidence);
  const outputContract = [
    "Return concise JSON only.",
    "Include these fields: marker, taskId, decision, provenancePaths, notes.",
    `marker must be "C1_PILOT_OK".`,
    `taskId must be "${cell.task.id}".`,
    "provenancePaths must list every source path you relied on.",
    "Do not request tools. Do not mention hidden evaluators.",
  ].join(" ");
  const userContent = [
    `C1 fixed-task diagnostic pilot.`,
    `Task: ${cell.task.id}`,
    `Class: ${cell.task.class}`,
    `Arm: ${cell.arm.id} (${cell.arm.branch.kind})`,
    `Objective: ${cell.task.objective}`,
    `Allowed mutation paths: ${
      cell.task.allowedMutations.paths.length
        ? cell.task.allowedMutations.paths.join(", ")
        : "(none)"
    }`,
    `Required provenance paths: ${
      cell.task.requiredProvenance.paths.map((entry) => entry.path).join(", ")
    }`,
    outputContract,
    evidenceBlock,
  ].join("\n\n");

  return [{
    role: "system",
    content: [
      "You are running a diagnostic benchmark cell for Nav.",
      "Use only the supplied public evidence.",
      "Prefer grounded, short answers over exploration.",
      "This pilot measures request/response cost and provenance behavior.",
    ].join(" "),
  }, {
    role: "user",
    content: userContent,
  }];
}

async function readC1Evidence(
  fixtureRoot: string,
  cell: C1PilotCell,
): Promise<Array<{
  path: string;
  reason: string;
  sha256: string;
  content: string;
}>> {
  const workspaceRoot = path.join(
    fixtureRoot,
    cell.task.workspace.fixturePath?.replace(
      /^scripts\/test\/fixtures\/c1-fixed-task-benchmark\//,
      "",
    ) ?? "",
  );
  const entries: Array<{
    path: string;
    reason: string;
    sha256: string;
    content: string;
  }> = [];
  for (const provenance of cell.task.requiredProvenance.paths) {
    const filePath = path.join(workspaceRoot, provenance.path);
    const content = await fs.readFile(filePath, "utf8");
    entries.push({
      path: provenance.path,
      reason: provenance.reason,
      sha256: sha256(content),
      content,
    });
  }
  return entries;
}

function renderC1RawEvidence(
  evidence: Awaited<ReturnType<typeof readC1Evidence>>,
): string {
  return [
    "Raw fixture evidence:",
    ...evidence.map((entry) =>
      [
        `--- ${entry.path} @ ${entry.sha256} ---`,
        entry.content,
      ].join("\n")
    ),
  ].join("\n\n");
}

function renderC1ProjectedEvidence(
  cell: C1PilotCell,
  evidence: Awaited<ReturnType<typeof readC1Evidence>>,
): string {
  return [
    "B1 lifecycle checkpoint projection:",
    "The investigation is already closed for this diagnostic continuation cell.",
    "Use the compact support below; do not ask for additional files.",
    ...evidence.map((entry) =>
      [
        `Support: ${entry.path}`,
        `sourceVersion: ${entry.sha256}`,
        `reason: ${entry.reason}`,
        `summary: ${summarizeC1Evidence(cell, entry)}`,
      ].join("\n")
    ),
  ].join("\n\n");
}

function summarizeC1Evidence(
  cell: C1PilotCell,
  evidence: { path: string; content: string },
): string {
  if (
    cell.task.id === "read-only-continuation-auth" &&
    evidence.path === "src/auth/authService.ts"
  ) {
    return "requiresSecondFactor returns true only for accepted results whose requiresMfa flag is true; rejected results do not require a second factor.";
  }
  const identifiers = Array.from(
    new Set(evidence.content.match(/[A-Za-z_$][A-Za-z0-9_$]{2,}/g) ?? []),
  ).slice(0, 10);
  return identifiers.length
    ? `Contains public identifiers: ${identifiers.join(", ")}.`
    : "Contains compact public source evidence.";
}

function evaluateC1PilotResponse(
  cell: C1PilotCell,
  content: string,
): C1PilotCellReport["checks"] {
  const lower = content.toLowerCase();
  const missingProvenancePaths = cell.task.requiredProvenance.paths
    .map((entry) => entry.path)
    .filter((sourcePath) => !lower.includes(sourcePath.toLowerCase()));
  const successAssertionPatternsMentioned = cell.task.successAssertions.filter(
    (assertion) =>
      assertion.pattern && lower.includes(assertion.pattern.toLowerCase()),
  ).length;

  return {
    markerPresent: /C1_PILOT_OK/i.test(content),
    taskIdPresent: lower.includes(cell.task.id.toLowerCase()),
    requiredProvenanceSatisfied: missingProvenancePaths.length === 0,
    missingProvenancePaths,
    successAssertionPatternsMentioned,
    projectedCheckpointVisible: cell.arm.branch.kind === "b1_lifecycle_projection",
    rawFixtureEvidenceVisible: cell.arm.branch.kind === "baseline_raw",
  };
}

function getC1DiagnosticBlockers(
  checks: C1PilotCellReport["checks"],
): string[] {
  const blockers: string[] = [];
  if (!checks.markerPresent) {
    blockers.push("marker_missing");
  }
  if (!checks.taskIdPresent) {
    blockers.push("task_id_missing");
  }
  if (!checks.requiredProvenanceSatisfied) {
    blockers.push("required_provenance");
  }
  return blockers;
}

function summarizeC1PilotCells(cells: C1PilotCellReport[]) {
  const reasoningUnavailable = cells.some((cell) =>
    cell.usage.reasoningTokens === undefined
  );
  return {
    inputTokens: sumNumbers(cells.map((cell) => cell.usage.inputTokens)),
    outputTokens: sumNumbers(cells.map((cell) => cell.usage.outputTokens)),
    reasoningTokens: reasoningUnavailable
      ? "unavailable"
      : sumNumbers(cells.map((cell) => cell.usage.reasoningTokens ?? 0)),
    requestChars: sumNumbers(cells.map((cell) => cell.requestChars)),
    responseChars: sumNumbers(cells.map((cell) => cell.responseChars)),
    elapsedMs: sumNumbers(cells.map((cell) => cell.elapsedMs)),
    totalKnownModelTokens: sumNumbers(
      cells.map((cell) => cell.score.totalKnownModelTokens),
    ),
  };
}

function summarizeC1PilotCellGroups(cells: C1PilotCellReport[]) {
  const groups = new Map<string, C1PilotCellReport[]>();
  for (const cell of cells) {
    const key = [
      cell.providerProfileId,
      cell.taskId,
      cell.armId,
    ].join("::");
    const group = groups.get(key) ?? [];
    group.push(cell);
    groups.set(key, group);
  }

  return Array.from(groups.values()).map((group) => {
    const [first] = group;
    const reasoningUnavailable = group.some((cell) =>
      cell.usage.reasoningTokens === undefined
    );
    return {
      taskId: first.taskId,
      providerProfileId: first.providerProfileId,
      armId: first.armId,
      branchKind: first.branchKind,
      runs: group.length,
      passed: group.filter((cell) => cell.score.diagnosticPassed).length,
      failed: group.filter((cell) => !cell.score.diagnosticPassed).length,
      inputTokens: c1Stats(group.map((cell) => cell.usage.inputTokens)),
      outputTokens: c1Stats(group.map((cell) => cell.usage.outputTokens)),
      reasoningTokens: reasoningUnavailable
        ? { count: 0, unavailable: true }
        : c1Stats(group.map((cell) => cell.usage.reasoningTokens ?? 0)),
      elapsedMs: c1Stats(group.map((cell) => cell.elapsedMs)),
      responseChars: c1Stats(group.map((cell) => cell.responseChars)),
      totalKnownModelTokens: c1Stats(
        group.map((cell) => cell.score.totalKnownModelTokens),
      ),
    };
  }).sort((left, right) =>
    left.providerProfileId.localeCompare(right.providerProfileId) ||
    left.taskId.localeCompare(right.taskId) ||
    left.armId.localeCompare(right.armId)
  );
}

function c1Stats(values: number[]) {
  const numeric = values.filter((value) =>
    Number.isFinite(value)
  ).sort((left, right) => left - right);
  if (!numeric.length) {
    return { count: 0 };
  }
  const total = numeric.reduce((sum, value) => sum + value, 0);
  return {
    count: numeric.length,
    min: numeric[0],
    median: c1Median(numeric),
    max: numeric[numeric.length - 1],
    mean: Number((total / numeric.length).toFixed(3)),
  };
}

function c1Median(sortedValues: number[]): number {
  const middle = Math.floor(sortedValues.length / 2);
  return sortedValues.length % 2
    ? sortedValues[middle]
    : Number(((sortedValues[middle - 1] + sortedValues[middle]) / 2).toFixed(3));
}

async function runC1FullTaskPilot(
  extensionPath: string,
  secretStorage: SecretStorage,
  config: ProjectionSmokeConfig,
  checkedAt: string,
): Promise<Record<string, unknown>> {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!workspaceRoot) {
    throw new Error("C1 full-task pilot requires an open workspace folder.");
  }
  const fixtureRoot = path.join(
    extensionPath,
    "scripts",
    "test",
    "fixtures",
    "c1-fixed-task-benchmark",
  );
  const benchmarkManifest = JSON.parse(
    await fs.readFile(path.join(fixtureRoot, "manifest.public.json"), "utf8"),
  ) as C1BenchmarkManifest;
  const baselineArms = JSON.parse(
    await fs.readFile(
      path.join(fixtureRoot, "baseline-arms.public.json"),
      "utf8",
    ),
  ) as C1BaselineArmsManifest;
  const hiddenTestsByTaskId = await loadC1HiddenTests(fixtureRoot);
  const taskIds = new Set(
    (config.tasks ?? C1_FULL_TASK_DEFAULT_TASK_IDS.join(","))
      .split(",")
      .map((taskId) => taskId.trim())
      .filter(Boolean),
  );
  const cells = expandC1PilotCells(
    benchmarkManifest,
    baselineArms,
    parseTargets(
      config.targets ?? "deepseek:deepseek-v4-flash,zai:glm-5.3-flash",
    ),
  ).filter((cell) =>
    taskIds.has(cell.task.id) &&
    cell.arm.branch.kind === "baseline_raw"
  );
  const unknownTaskIds = Array.from(taskIds).filter((taskId) =>
    !cells.some((cell) => cell.task.id === taskId)
  );
  if (unknownTaskIds.length || !cells.length) {
    throw new Error(
      `C1 full-task pilot has no runnable raw cells for: ${unknownTaskIds.join(", ") || "all tasks"}.`,
    );
  }
  const repetitions = normalizePositiveInteger(config.repetitions, 1);
  const optionArms = config.requestOptionArms?.length
    ? config.requestOptionArms
    : [undefined];
  const maxProviderCalls = normalizePositiveInteger(
    config.maxProviderCalls,
    cells.length * optionArms.length * repetitions * 20,
  );
  const cellTimeoutMs = normalizePositiveInteger(config.cellTimeoutMs, 600_000);
  const callBudget = { used: 0, max: maxProviderCalls, exceeded: false };
  const plannedKeys = new Set<string>();
  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    for (const cell of cells) {
      for (const optionArm of optionArms) {
        plannedKeys.add(c1FullTaskCellKey({
          repetition,
          taskId: cell.task.id,
          providerProfileId: cell.providerProfile.id,
          armId: optionArm?.id ?? cell.arm.id,
        }));
      }
    }
  }
  const resumedCells = config.resumeFromReportPath
    ? selectC1ResumedCells(
      (JSON.parse(await fs.readFile(config.resumeFromReportPath, "utf8")) as {
        cells?: C1FullTaskCellReport[];
      }).cells ?? [],
      plannedKeys,
    )
    : [];
  const completedKeys = new Set(resumedCells.map(c1FullTaskCellKey));
  callBudget.used = resumedCells.reduce(
    (total, cell) => total + cell.calls.length,
    0,
  );

  const reports: C1FullTaskCellReport[] = [...resumedCells];
  const buildReport = (status: string): Record<string, unknown> => {
    const infrastructureFailures = reports.filter((cell) =>
      cell.infrastructureError
    ).length;
    return {
      event: "agent-c1-full-task-pilot",
      status: status === "finished"
        ? callBudget.exceeded || infrastructureFailures ? "failed" : "passed"
        : status,
      checkedAt,
      benchmarkId: benchmarkManifest.benchmarkId,
      benchmarkRevision: benchmarkManifest.revision,
      protocol: "agent-c1-full-task-pilot-v1",
      hypothesisId: "h-full-task-completion-variance",
      repetitions,
      taskIds: Array.from(taskIds),
      providerCalls: callBudget.used,
      maxProviderCalls,
      callCapExceeded: callBudget.exceeded,
      cellTimeoutMs,
      cellCount: reports.length,
      plannedCellCount: plannedKeys.size,
      resumedFrom: config.resumeFromReportPath
        ? path.basename(config.resumeFromReportPath)
        : undefined,
      resumedCellCount: resumedCells.length,
      networkOutage: config.networkOutage,
      requestOptionArms: config.requestOptionArms?.map((arm) => ({
        id: arm.id,
        requestOptionKeys: Object.keys(arm.requestOptions ?? {}).sort(),
        requestOptionsHash: sha256(JSON.stringify(arm.requestOptions ?? {})),
        enableActionDiscipline: arm.enableActionDiscipline ?? "default",
        prematureStopTrigger: arm.prematureStopTrigger ?? "default",
        providerNetworkRetry: arm.providerNetworkRetry ?? "default",
        enableStalledChangeSetGuidance:
          arm.enableStalledChangeSetGuidance ?? "default",
        verificationBudgetPolicy: arm.verificationBudgetPolicy ?? "default",
        enableTextPatchGuidance: arm.enableTextPatchGuidance ?? "default",
        stablePromptPrefix: arm.stablePromptPrefix ?? "default",
        enableScopeReview: arm.enableScopeReview ?? "default",
        enableModelProgress: arm.enableModelProgress ?? "default",
        contextWindow: arm.contextWindow ?? "resolved",
        contextPolicy: arm.contextPolicy ?? "none",
      })),
      verifiedCorrectCount: reports.filter((cell) => cell.score.verifiedCorrect)
        .length,
      infrastructureFailures,
      totals: summarizeC1Calls(reports.flatMap((cell) => cell.calls)),
      groups: summarizeC1FullTaskCells(reports),
      cells: reports,
    };
  };

  await initializeC1FullTaskRepository(workspaceRoot);
  // The run belongs to the launcher that started it: keep a heartbeat lock so
  // a second launch refuses to reuse this window, and stop when the launcher
  // is gone instead of running on unattended (C1.16/C1.17).
  const runAbort = new AbortController();
  let stopReason: string | undefined;
  const runStartedAt = new Date().toISOString();
  const writeLock = async () => {
    if (!config.lockPath) {
      return;
    }
    await fs.writeFile(config.lockPath, `${JSON.stringify({
      runId: config.runId,
      startedAt: runStartedAt,
      heartbeatAt: new Date().toISOString(),
      completedCells: reports.length,
      plannedCells: plannedKeys.size,
    }, null, 2)}
`).catch(() => undefined);
  };
  await writeLock();
  const heartbeat = setInterval(() => {
    if (config.launcherPid && !isC1ProcessAlive(config.launcherPid)) {
      stopReason = "launcher_exited";
      runAbort.abort();
    }
    void writeLock();
  }, C1_RUN_HEARTBEAT_MS);
  try {
    for (let repetition = 1; repetition <= repetitions; repetition += 1) {
      if (runAbort.signal.aborted) {
        break;
      }
      for (const cell of cells) {
        if (runAbort.signal.aborted) {
          break;
        }
        for (const optionArm of optionArms) {
          if (runAbort.signal.aborted) {
            break;
          }
          const armId = optionArm?.id ?? cell.arm.id;
          if (completedKeys.has(c1FullTaskCellKey({
            repetition,
            taskId: cell.task.id,
            providerProfileId: cell.providerProfile.id,
            armId,
          }))) {
            continue;
          }
          const profile = constrainC1FullTaskProfile(
            await resolveProfile(
              secretStorage,
              cell.target.provider,
              cell.target.model,
              Boolean(config.allowUnavailableProfile),
            ),
            {
              ...config,
              requestOptionsOverride: optionArm?.requestOptions
                ? {
                  ...(config.requestOptionsOverride ?? {}),
                  ...optionArm.requestOptions,
                }
                : config.requestOptionsOverride,
            },
          );
          if (optionArm?.contextWindow) {
            profile.contextWindow = optionArm.contextWindow;
          }
          const cellReport = await runC1FullTaskCell(secretStorage, {
            workspaceRoot,
            fixtureDirectory: path.resolve(
              extensionPath,
              cell.task.workspace.fixturePath ?? "",
            ),
            hiddenTests: hiddenTestsByTaskId.get(cell.task.id),
            profile,
            cell,
            armId,
            enableActionDiscipline: optionArm?.enableActionDiscipline,
            prematureStopTrigger: optionArm?.prematureStopTrigger,
            providerNetworkRetry: optionArm?.providerNetworkRetry,
            enableStalledChangeSetGuidance:
              optionArm?.enableStalledChangeSetGuidance,
            verificationBudgetPolicy: optionArm?.verificationBudgetPolicy,
            enableTextPatchGuidance: optionArm?.enableTextPatchGuidance,
            stablePromptPrefix: optionArm?.stablePromptPrefix,
            enableScopeReview: optionArm?.enableScopeReview,
            enableModelProgress: optionArm?.enableModelProgress,
            contextPolicy: optionArm?.contextPolicy,
            networkOutage: config.networkOutage,
            repetition,
            callBudget,
            cellTimeoutMs,
            runSignal: runAbort.signal,
          });
          if (runAbort.signal.aborted) {
            // The interrupted cell is incomplete; leave it for a resume.
            break;
          }
          reports.push(cellReport);
          if (config.partialReportPath) {
            await fs.mkdir(path.dirname(config.partialReportPath), {
              recursive: true,
            });
            await fs.writeFile(
              config.partialReportPath,
              `${JSON.stringify(buildReport("running"), null, 2)}\n`,
            );
          }
          if (callBudget.exceeded) {
            break;
          }
        }
        if (callBudget.exceeded) {
          break;
        }
      }
      if (callBudget.exceeded) {
        break;
      }
    }
  } finally {
    clearInterval(heartbeat);
    if (config.lockPath) {
      await fs.rm(config.lockPath, { force: true });
    }
  }

  return {
    ...buildReport(stopReason ? "stopped" : "finished"),
    ...(stopReason ? { stopReason } : {}),
  };
}

const C1_RUN_HEARTBEAT_MS = 15_000;


interface C1FullTaskCellReport {
  repetition: number;
  taskId: string;
  taskClass: string;
  providerProfileId: string;
  requestedProvider: string;
  provider: string;
  model: string;
  armId: string;
  runStatus: string;
  verificationStatus?: string;
  reviewStatus?: string;
  correctionTriggered: boolean;
  approvals: number;
  elapsedMs: number;
  runtimeMetrics?: {
    modelDecisions: number;
    toolCalls: number;
    failedToolCalls: number;
    repeatedToolLoopStops: number;
    repeatedToolRecoveries: number;
    budgetExhaustions: number;
    providerRetryCount?: number;
    prematureStopNudges?: number;
    unrequestedTestMutationBlocks?: number;
  };
  toolCalls: Record<string, number>;
  finalResponse?: {
    chars: number;
    contentHash: string;
    hasCodeFence: boolean;
    endsWithQuestion: boolean;
  };
  readPaths: string[];
  changedPaths: string[];
  fileDeltas: C1FileDelta[];
  activityAtEnd?: { kind: string; label: string };
  providerErrors: Array<{ phase: C1FullTaskPhase; message: string }>;
  injectedNetworkFailures: number;
  independentTest?: {
    passed: boolean;
    exitCode: number | null;
    durationMs: number;
  };
  hiddenTest?: {
    passed: boolean;
    failedFiles: string[];
    durationMs: number;
  };
  contextPreparation?: C1ChatContextReport;
  continuations: number;
  modelProgressEvents: number;
  checks: C1FullTaskChecks;
  score: C1FullTaskScore;
  calls: C1FullTaskCallSample[];
  failure?: {
    source?: string;
    providerCategory?: string;
    message?: string;
    errorName?: string;
  };
  infrastructureError?: Record<string, unknown>;
  contextWindow: ResolvedContextWindow;
  trajectory: C1TrajectoryEntry[];
  trajectorySummary: ReturnType<typeof summarizeC1Trajectory>;
}

const C1_FULL_TASK_DEFAULT_TASK_IDS = [
  "local-edit-cart-count",
  "contract-consumer-mfa",
  "test-fail-correction-price",
];
const C1_FULL_TASK_READ_TOOLS = new Set([
  "workspace.readFile",
  "workspace.readRange",
]);

async function runC1FullTaskCell(
  secretStorage: SecretStorage,
  options: {
    workspaceRoot: string;
    fixtureDirectory: string;
    hiddenTests?: string[];
    profile: ModelProfile;
    cell: C1PilotCell;
    armId: string;
    enableActionDiscipline?: boolean;
    prematureStopTrigger?: "permission_request" | "before_mutation";
    providerNetworkRetry?: "single" | "backoff";
    enableStalledChangeSetGuidance?: boolean;
    verificationBudgetPolicy?: "strict" | "post_edit";
    enableTextPatchGuidance?: boolean;
    stablePromptPrefix?: boolean;
    enableScopeReview?: boolean;
    enableModelProgress?: boolean;
    contextPolicy?: RepositoryContextPolicy;
    networkOutage?: { everyDecisionCalls: number; outageMs: number };
    repetition: number;
    callBudget: { used: number; max: number; exceeded: boolean };
    cellTimeoutMs: number;
    runSignal?: AbortSignal;
  },
): Promise<C1FullTaskCellReport> {
  const { cell } = options;
  await resetC1FullTaskWorkspace(options.workspaceRoot, options.fixtureDirectory);

  const collector = new AIProviderTelemetryCollector();
  const baseProvider = await createSmokeProvider(secretStorage, options.profile);
  const phase: { current: C1FullTaskPhase } = { current: "executor" };
  const providerErrors: Array<{ phase: C1FullTaskPhase; message: string }> = [];
  const cellStartedAt = Date.now();
  const trajectory: C1TrajectoryEntry[] = [];
  const earlierPatchKeys = new Set<string>();
  const contextWindow = resolveModelContextWindow(options.profile);
  const outage = { decisionCalls: 0, until: 0, injectedFailures: 0 };
  const phased = (role: () => C1FullTaskPhase): AIProvider => ({
    capabilities: baseProvider.capabilities,
    supportsNativeTools: baseProvider.supportsNativeTools,
    chat: async (request) => {
      const callRole = role();
      if (
        options.networkOutage &&
        (callRole === "executor" || callRole === "correction")
      ) {
        // Deterministic fault injection: every Nth decision call opens a
        // connectivity outage window in which decision calls fail fast with
        // a network error, without reaching the provider.
        if (Date.now() >= outage.until) {
          outage.decisionCalls += 1;
          if (
            outage.decisionCalls % options.networkOutage.everyDecisionCalls ===
              0
          ) {
            outage.until = Date.now() + options.networkOutage.outageMs;
          }
        }
        if (Date.now() < outage.until) {
          outage.injectedFailures += 1;
          throw createAIProviderError({
            category: "network",
            message: "Injected C1 network outage.",
            provider: options.profile.provider,
            model: options.profile.id,
          });
        }
      }
      if (options.callBudget.used >= options.callBudget.max) {
        options.callBudget.exceeded = true;
        throw new Error("C1 full-task pilot provider call cap exceeded.");
      }
      options.callBudget.used += 1;
      const callStartedAt = Date.now();
      try {
        const response = await createInstrumentedAIProvider(
          baseProvider,
          collector,
          callRole,
        ).chat(request);
        const toolNames = (response.toolCalls ?? []).map((call) => call.name);
        trajectory.push({
          t: callStartedAt - cellStartedAt,
          kind: "model",
          phase: callRole,
          tools: toolNames,
          finalChars: toolNames.length ? undefined : response.content.length,
          finalShape: toolNames.length
            ? undefined
            : describeC1FinalTextShape(response.content),
          ms: Date.now() - callStartedAt,
        });
        return response;
      } catch (error) {
        providerErrors.push({
          phase: callRole,
          message: String((error as Error)?.message ?? error).slice(0, 200),
        });
        trajectory.push({
          t: callStartedAt - cellStartedAt,
          kind: "model",
          phase: callRole,
          tools: [],
          ms: Date.now() - callStartedAt,
          failed: isAIProviderError(error) ? error.category : "unknown",
        });
        throw error;
      }
    },
    streamChat: baseProvider.streamChat
      ? async function* (request) {
        const callRole = role();
        if (options.callBudget.used >= options.callBudget.max) {
          options.callBudget.exceeded = true;
          throw new Error("C1 full-task pilot provider call cap exceeded.");
        }
        options.callBudget.used += 1;
        const callStartedAt = Date.now();
        try {
          const stream = createInstrumentedAIProvider(
            baseProvider,
            collector,
            callRole,
          ).streamChat!(request);
          for await (const event of stream) {
            if (event.type === "completed") {
              const toolNames = (event.response.toolCalls ?? [])
                .map((call) => call.name);
              trajectory.push({
                t: callStartedAt - cellStartedAt,
                kind: "model",
                phase: callRole,
                tools: toolNames,
                finalChars: toolNames.length
                  ? undefined
                  : event.response.content.length,
                finalShape: toolNames.length
                  ? undefined
                  : describeC1FinalTextShape(event.response.content),
                ms: Date.now() - callStartedAt,
              });
            }
            yield event;
          }
        } catch (error) {
          providerErrors.push({
            phase: callRole,
            message: String((error as Error)?.message ?? error).slice(0, 200),
          });
          trajectory.push({
            t: callStartedAt - cellStartedAt,
            kind: "model",
            phase: callRole,
            tools: [],
            ms: Date.now() - callStartedAt,
            failed: isAIProviderError(error) ? error.category : "unknown",
          });
          throw error;
        }
      }
      : undefined,
  });
  const runId = [
    "c1-full",
    options.repetition,
    cell.task.id,
    cell.providerProfile.id,
    options.armId,
  ].join("-");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.cellTimeoutMs);
  options.runSignal?.addEventListener("abort", () => controller.abort(), {
    once: true,
  });
  const toolLog: Array<{ name: string; path?: string; failed: boolean }> = [];
  let approvals = 0;
  let correctionTriggered = false;
  let activityAtEnd: { kind: string; label: string } | undefined;
  let runnerResult: AgentConversationRunResult | undefined;
  let failedResult: AgentRunResult | undefined;
  let infrastructureError: Record<string, unknown> | undefined;
  let errorName: string | undefined;
  const startedAt = Date.now();
  let continuations = 0;
  let modelProgressEvents = 0;
  const contextPreparation = options.contextPolicy
    ? await prepareC1ChatContext(
      secretStorage,
      options.contextPolicy,
      cell.task.objective,
      controller.signal,
    )
    : undefined;

  try {
    runnerResult = await new AgentConversationRunner().run({
      runId,
      goal: cell.task.objective,
      modelContext: contextPreparation?.modelContext,
      // The chat explores read-only first above a 16k window.
      enableReadOnlyExploration: contextPreparation
        ? contextWindow.contextWindow > 16_384
        : undefined,
      provider: phased(() => phase.current),
      plannerProvider: phased(() => "planner"),
      reviewerProvider: phased(() => "reviewer"),
      tools: new AgentToolRegistry([
        ...createWorkspaceReadTools(),
        ...createWorkspaceWriteTools(),
        ...createGitTools(),
        ...createDiagnosticsTools(),
        ...createTestTools(),
      ].map((tool) =>
        recordC1ToolCalls(
          tool,
          toolLog,
          trajectory,
          cellStartedAt,
          earlierPatchKeys,
        )
      )),
      recentMessages: [{ role: "user", content: cell.task.objective }],
      enableActionDiscipline: options.enableActionDiscipline,
      prematureStopTrigger: options.prematureStopTrigger,
      providerNetworkRetry: options.providerNetworkRetry,
      enableStalledChangeSetGuidance: options.enableStalledChangeSetGuidance,
      verificationBudgetPolicy: options.verificationBudgetPolicy,
      enableTextPatchGuidance: options.enableTextPatchGuidance,
      enableScopeReview: options.enableScopeReview,
      enableModelProgress: options.enableModelProgress,
      onContinuationProjectionDecision: async () => {
        continuations += 1;
      },
      autonomy: cell.task.autonomy ?? "ask",
      signal: controller.signal,
      performanceTrace: new ConversationPerformanceTrace(runId),
      promptBudget: {
        contextWindow: contextWindow.contextWindow,
        maxOutputTokens: options.profile.maxTokens,
        stablePrefix: options.stablePromptPrefix,
      },
      subtaskBudget: options.profile.agentSubtaskBudget,
      verifierPolicy: {
        includeGitDiff: true,
        includeDiagnostics: true,
        includePreview: false,
        includeTests: true,
        packagePath: "package.json",
        testScript: "test",
      },
      onActivity: (activity) => {
        if (activity.label.startsWith("Modelo respondendo")) {
          modelProgressEvents += 1;
        }
        // Keep runtime outcomes, interventions and approvals; skip the
        // per-decision "thinking" start/finish noise.
        if (
          activity.status === "running" ||
          (activity.kind === "inference" && activity.status === "completed")
        ) {
          return;
        }
        trajectory.push({
          t: Date.now() - cellStartedAt,
          kind: "activity",
          activity: activity.kind,
          status: activity.status,
          label: activity.label.slice(0, 120),
        });
      },
      startActivity: async (kind, label) => {
        activityAtEnd = { kind, label };
        if (/Corrigindo falhas de valida/i.test(label)) {
          correctionTriggered = true;
          phase.current = "correction";
        }
      },
      finishActivity: async () => undefined,
      requestApproval: async () => {
        approvals += 1;
        return "approved";
      },
    });
  } catch (error) {
    if (error instanceof AgentConversationRunFailedError) {
      failedResult = error.result;
    } else if (options.runSignal?.aborted) {
      errorName = "run_stopped";
    } else if (controller.signal.aborted) {
      errorName = "cell_timeout";
    } else if (options.callBudget.exceeded) {
      errorName = "call_cap_exceeded";
    } else {
      errorName = (error as Error)?.name ?? "Error";
      infrastructureError = sanitizeError(error);
    }
  } finally {
    clearTimeout(timeout);
  }
  const elapsedMs = Date.now() - startedAt;

  const result = runnerResult?.result ?? failedResult;
  const runStatus = runnerResult?.status ??
    failedResult?.status ??
    (errorName === "cell_timeout" ? "timeout" : "error");
  const readPaths = collectC1ReadPaths(runnerResult, toolLog);
  const changedPaths = await listC1ChangedPaths(options.workspaceRoot);
  const fileDeltas = await collectC1FileDeltas(options.workspaceRoot);
  const independentTest = cell.task.successAssertions.some((assertion) =>
    assertion.kind === "command_passed"
  )
    ? await runC1IndependentTest(options.workspaceRoot)
    : undefined;
  const hiddenTest = options.hiddenTests?.length
    ? await runC1HiddenTests(options.workspaceRoot, options.hiddenTests)
    : undefined;
  const fileContents: Record<string, string | undefined> = {};
  for (const target of new Set([
    ...cell.task.successAssertions
      .filter((assertion) => assertion.kind.startsWith("file_"))
      .map((assertion) => assertion.target)
      .filter((target): target is string => Boolean(target)),
    ...cell.task.allowedMutations.paths,
  ])) {
    fileContents[normalizeC1WorkspacePath(target)] = await fs.readFile(
      path.join(options.workspaceRoot, target),
      "utf8",
    ).catch(() => undefined);
  }
  const { checks, score } = evaluateC1FullTaskOutcome(cell.task, {
    runStatus,
    verificationStatus: runnerResult?.verification?.status,
    independentTest,
    hiddenTest,
    fileContents,
    changedPaths,
    readPaths,
  });
  const metrics = runnerResult?.metrics ?? result?.metrics;

  return {
    repetition: options.repetition,
    taskId: cell.task.id,
    taskClass: cell.task.class,
    providerProfileId: cell.providerProfile.id,
    requestedProvider: cell.target.requestedProvider,
    provider: cell.target.provider,
    model: cell.target.model,
    armId: options.armId,
    runStatus,
    verificationStatus: runnerResult?.verification?.status,
    reviewStatus: runnerResult?.review?.status,
    correctionTriggered,
    approvals,
    elapsedMs,
    runtimeMetrics: metrics
      ? {
        modelDecisions: metrics.modelDecisions,
        toolCalls: metrics.toolCalls,
        failedToolCalls: metrics.failedToolCalls,
        repeatedToolLoopStops: metrics.repeatedToolLoopStops,
        repeatedToolRecoveries: metrics.repeatedToolRecoveries,
        budgetExhaustions: metrics.budgetExhaustions,
        providerRetryCount: metrics.providerRetryCount,
        prematureStopNudges: metrics.prematureStopNudges,
        unrequestedTestMutationBlocks: metrics.unrequestedTestMutationBlocks,
      }
      : undefined,
    toolCalls: countC1ToolCalls(toolLog),
    finalResponse: runnerResult
      ? describeC1FinalResponse(runnerResult.result.content)
      : undefined,
    readPaths,
    changedPaths,
    fileDeltas,
    activityAtEnd,
    providerErrors,
    injectedNetworkFailures: outage.injectedFailures,
    independentTest,
    hiddenTest,
    contextPreparation: contextPreparation?.report,
    continuations,
    modelProgressEvents,
    checks,
    score,
    calls: collector.snapshot().calls.map((call) => ({
      phase: call.role as C1FullTaskPhase,
      status: call.status,
      durationMs: call.durationMs,
      requestChars: call.requestChars,
      inputTokens: call.usage?.inputTokens,
      cachedInputTokens: call.usage?.cachedInputTokens,
      outputTokens: call.usage?.outputTokens,
      reasoningTokens: call.usage?.reasoningTokens,
      failureCategory: call.failureCategory,
    })),
    failure: result?.failure || errorName
      ? {
        source: result?.failure?.source,
        providerCategory: result?.failure?.providerCategory,
        message: result?.failure?.message?.slice(0, 300),
        errorName,
      }
      : undefined,
    infrastructureError,
    contextWindow,
    trajectory,
    trajectorySummary: summarizeC1Trajectory(trajectory),
  };
}

function constrainC1FullTaskProfile(
  profile: ModelProfile,
  config: ProjectionSmokeConfig,
): ModelProfile {
  return {
    ...profile,
    maxTokens: config.maxOutputTokens ?? profile.maxTokens,
    requestOptions: config.requestOptionsOverride
      ? {
          ...(profile.requestOptions ?? {}),
          ...config.requestOptionsOverride,
        }
      : profile.requestOptions,
  };
}

function recordC1ToolCalls(
  tool: AgentTool,
  toolLog: Array<{ name: string; path?: string; failed: boolean }>,
  trajectory: C1TrajectoryEntry[],
  cellStartedAt: number,
  earlierPatchKeys: Set<string>,
): AgentTool {
  return {
    ...tool,
    execute: async (input, context) => {
      const inputPath = (input as { path?: unknown } | undefined)?.path;
      const entry = {
        name: tool.name,
        path: typeof inputPath === "string" ? inputPath : undefined,
        failed: true,
      };
      toolLog.push(entry);
      const step: Extract<C1TrajectoryEntry, { kind: "tool" }> = {
        t: Date.now() - cellStartedAt,
        kind: "tool",
        name: tool.name,
        path: entry.path,
        ops: describeC1PlannedOperations(tool.name, input),
        patch: tool.name === "workspace.applyPatch"
          ? describeC1PatchShape(input, earlierPatchKeys)
          : undefined,
        ok: false,
      };
      trajectory.push(step);
      let output: Awaited<ReturnType<AgentTool["execute"]>>;
      try {
        output = await tool.execute(input, context);
      } catch (error) {
        step.errorClass = classifyC1ToolError(
          String((error as Error)?.message ?? error),
        );
        throw error;
      }
      if (output.isError) {
        step.errorClass = classifyC1ToolError(output.content);
      }
      entry.failed = Boolean(output.isError);
      step.ok = !output.isError;
      const code = output.metadata?.code;
      step.code = typeof code === "string" ? code : undefined;
      step.denied = output.metadata?.denied === true || undefined;
      return output;
    },
  };
}

function describeC1PlannedOperations(
  toolName: string,
  input: unknown,
): string[] | undefined {
  if (toolName !== "workspace.planChanges") {
    return undefined;
  }
  const operations = (input as { operations?: unknown } | undefined)
    ?.operations;
  return Array.isArray(operations)
    ? operations.map((operation) => {
      const record = (operation ?? {}) as Record<string, unknown>;
      const target = record.path ?? record.to ?? record.command ?? "";
      return `${String(record.kind)}:${String(target)}`.slice(0, 160);
    })
    : undefined;
}

function collectC1ReadPaths(
  runnerResult: AgentConversationRunResult | undefined,
  toolLog: Array<{ name: string; path?: string; failed: boolean }>,
): string[] {
  const paths = new Set<string>();
  for (const file of runnerResult?.history.files ?? []) {
    if (file.operation === "read") {
      paths.add(normalizeC1WorkspacePath(file.path));
    }
  }
  for (const entry of toolLog) {
    if (C1_FULL_TASK_READ_TOOLS.has(entry.name) && entry.path && !entry.failed) {
      paths.add(normalizeC1WorkspacePath(entry.path));
    }
  }
  return Array.from(paths).sort();
}

function countC1ToolCalls(
  toolLog: Array<{ name: string }>,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of toolLog) {
    counts[entry.name] = (counts[entry.name] ?? 0) + 1;
  }
  return counts;
}

function describeC1FinalResponse(content: string) {
  return {
    chars: content.length,
    contentHash: sha256(content),
    hasCodeFence: content.includes("```"),
    endsWithQuestion: content.trim().endsWith("?"),
  };
}

async function initializeC1FullTaskRepository(
  workspaceRoot: string,
): Promise<void> {
  await runC1Git(workspaceRoot, ["init", "--quiet"]);
  await runC1Git(workspaceRoot, ["config", "user.email", "c1-pilot@nav.local"]);
  await runC1Git(workspaceRoot, ["config", "user.name", "C1 Pilot"]);
  await runC1Git(workspaceRoot, ["config", "core.autocrlf", "false"]);
  await fs.writeFile(
    path.join(workspaceRoot, ".git", "info", "exclude"),
    `${CONFIG_FILE}\n.c1-hidden/\n`,
  );
}

async function resetC1FullTaskWorkspace(
  workspaceRoot: string,
  fixtureDirectory: string,
): Promise<void> {
  for (const entry of await fs.readdir(workspaceRoot)) {
    if (entry === ".git" || entry === CONFIG_FILE) {
      continue;
    }
    await fs.rm(path.join(workspaceRoot, entry), {
      recursive: true,
      force: true,
    });
  }
  await fs.cp(fixtureDirectory, workspaceRoot, { recursive: true });
  await runC1Git(workspaceRoot, ["add", "-A"]);
  await runC1Git(workspaceRoot, [
    "commit",
    "--quiet",
    "--allow-empty",
    "-m",
    "c1 fixture baseline",
  ]);
}

async function listC1ChangedPaths(workspaceRoot: string): Promise<string[]> {
  const status = await runC1Git(workspaceRoot, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  return status.stdout.split(/\r?\n/)
    .filter((line) => line.trim())
    .flatMap((line) =>
      line.slice(3).split(" -> ").map((entry) =>
        normalizeC1WorkspacePath(entry.replace(/^"|"$/g, ""))
      )
    );
}

async function collectC1FileDeltas(
  workspaceRoot: string,
): Promise<C1FileDelta[]> {
  await runC1Git(workspaceRoot, ["add", "-A"]);
  const deltas = parseC1NumstatDeltas(
    (await runC1Git(workspaceRoot, ["diff", "--cached", "--numstat"])).stdout,
  );
  for (const delta of deltas.filter((entry) => entry.testFile)) {
    const diff = await runC1Git(workspaceRoot, [
      "diff",
      "--cached",
      "-U0",
      "--",
      delta.path,
    ]);
    Object.assign(delta, countC1AssertionLineChanges(diff.stdout));
  }
  return deltas;
}

async function runC1Git(
  cwd: string,
  args: string[],
): Promise<{ stdout: string }> {
  const result = await runC1Process("git", args, cwd, 30_000, false);
  if (result.exitCode !== 0) {
    throw new Error(`git ${args[0]} failed with exit ${result.exitCode}.`);
  }
  return { stdout: result.stdout };
}

async function runC1IndependentTest(
  workspaceRoot: string,
): Promise<NonNullable<C1FullTaskCellReport["independentTest"]>> {
  const startedAt = Date.now();
  const result = await runC1Process(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["test", "--silent"],
    workspaceRoot,
    60_000,
    process.platform === "win32",
  );
  return {
    passed: result.exitCode === 0,
    exitCode: result.exitCode,
    durationMs: Date.now() - startedAt,
  };
}

interface C1ChatContextReport {
  policy: RepositoryContextPolicy;
  repoMapChars: number;
  modelContextChars: number;
  strategy: "condensed" | "literal";
  reason: string;
  keepsRepoMapPaths: boolean;
  durationMs: number;
  condenser: Array<Omit<ContextCondenserAttemptRecord, "output">>;
}

/**
 * Builds the agent's model context the way the chat does for an agent turn:
 * the RepoMap of the task workspace as a repository reference, the
 * configured context condenser and the policy's composition. ProjectMemory
 * and NavBrain are left out; a fixture workspace has neither.
 */
async function prepareC1ChatContext(
  secretStorage: SecretStorage,
  policy: RepositoryContextPolicy,
  goal: string,
  signal: AbortSignal,
): Promise<{ modelContext?: string; report: C1ChatContextReport }> {
  const startedAt = Date.now();
  const repoMap = await buildRepoMapContext();
  const repositoryReferences = buildRepositoryReferenceBlock([{
    id: "repoMap",
    provenanceId: "ctx.repoMap.v1",
    label: "RepoMap",
    content: repoMap,
  }]);
  const records: ContextCondenserAttemptRecord[] = [];
  const condenser = new ContextCondenser(
    secretStorage,
    (record) => records.push(record),
  );
  const preparation = await condenser.prepare({
    messages: [{ role: "user", content: goal }],
    repositoryReferences: getCondenserRepositoryReferences(
      policy,
      repositoryReferences,
    ),
    signal,
  }).catch(() => undefined);
  const modelContext = composeConversationModelContext({
    policy,
    translatedContext: preparation?.preparedContext?.translatedContext,
    repositoryReferences,
    condensed: Boolean(preparation?.preparedContext),
  });
  return {
    modelContext,
    report: {
      policy,
      repoMapChars: repoMap?.length ?? 0,
      modelContextChars: modelContext?.length ?? 0,
      strategy: preparation?.strategy ?? "literal",
      reason: preparation?.reason ?? "fallback-error",
      // The fixture sources live under src/; a RepoMap that survived lists them.
      keepsRepoMapPaths: Boolean(modelContext?.includes("src/")),
      durationMs: Date.now() - startedAt,
      condenser: records.map(({ output: _output, ...record }) => record),
    },
  };
}

/**
 * Maps task ids to absolute paths of their evaluator-only tests. They live
 * next to the private evaluator, outside any task workspace, so the agent
 * can't read them during the run.
 */
async function loadC1HiddenTests(
  fixtureRoot: string,
): Promise<Map<string, string[]>> {
  const evaluator = JSON.parse(
    await fs.readFile(path.join(fixtureRoot, "evaluator.private.json"), "utf8"),
  ) as { evaluators: Array<{ taskId: string; hiddenTests?: string[] }> };
  return new Map(
    evaluator.evaluators
      .filter((entry) => entry.hiddenTests?.length)
      .map((entry) => [
        entry.taskId,
        entry.hiddenTests!.map((file) => path.join(fixtureRoot, file)),
      ]),
  );
}

/**
 * Copies the hidden tests into `.c1-hidden/` after the run, so they import
 * `../src/...` like the visible tests, runs each with node and removes them.
 * Changed paths and file deltas are collected before this runs.
 */
async function runC1HiddenTests(
  workspaceRoot: string,
  testFiles: string[],
): Promise<NonNullable<C1FullTaskCellReport["hiddenTest"]>> {
  const startedAt = Date.now();
  const hiddenRoot = path.join(workspaceRoot, ".c1-hidden");
  const failedFiles: string[] = [];
  await fs.mkdir(hiddenRoot, { recursive: true });
  try {
    for (const testFile of testFiles) {
      const name = path.basename(testFile);
      await fs.copyFile(testFile, path.join(hiddenRoot, name));
      // The extension host's execPath is the editor, not node; use the same
      // node on PATH that `npm test` uses for the visible tests.
      const result = await runC1Process(
        "node",
        [path.join(".c1-hidden", name)],
        workspaceRoot,
        60_000,
        false,
      );
      if (result.exitCode !== 0) {
        failedFiles.push(name);
      }
    }
  } finally {
    await fs.rm(hiddenRoot, { recursive: true, force: true });
  }
  return {
    passed: failedFiles.length === 0,
    failedFiles,
    durationMs: Date.now() - startedAt,
  };
}

function runC1Process(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  shell: boolean,
): Promise<{ exitCode: number | null; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      {
        cwd,
        timeout: timeoutMs,
        windowsHide: true,
        shell,
        maxBuffer: 1024 * 1024,
      },
      (error, stdout) => {
        const exitCode = error
          ? typeof (error as { code?: unknown }).code === "number"
            ? (error as { code: number }).code
            : null
          : 0;
        resolve({ exitCode, stdout: String(stdout ?? "") });
      },
    );
  });
}

async function runConversationContinuationProjectionSmoke(
  secretStorage: SecretStorage,
  config: ProjectionSmokeConfig,
  checkedAt: string,
): Promise<Record<string, unknown>> {
  const targets = parseTargets(config.targets ?? "deepseek:deepseek-v4-flash");
  const callsPerTarget = 4;
  const maxProviderCalls = config.maxProviderCalls ??
    targets.length * callsPerTarget;
  if (maxProviderCalls < targets.length * 4) {
    throw new Error(
      "Call cap is lower than the required raw+projected+lifecycle+economic-denied live continuation calls.",
    );
  }

  const reports: ConversationContinuationTargetReport[] = [];
  let liveProviderCalls = 0;

  for (const target of targets) {
    const profile = await resolveProfile(
      secretStorage,
      target.provider,
      target.model,
      Boolean(config.allowUnavailableProfile),
    );
    const effectiveProfile = constrainProfile(profile, config);

    const rawConversationContinuation =
      await callConversationContinuationBranch(secretStorage, {
        profile: effectiveProfile,
        target,
        branch: "rawConversationContinuation",
        projectionEnabled: false,
      });
    liveProviderCalls += rawConversationContinuation.liveProviderCalls;
    if (liveProviderCalls > maxProviderCalls) {
      throw new Error("Live provider call cap exceeded.");
    }

    const projectedConversationContinuation =
      await callConversationContinuationBranch(secretStorage, {
        profile: effectiveProfile,
        target,
        branch: "projectedConversationContinuation",
        projectionEnabled: true,
      });
    liveProviderCalls += projectedConversationContinuation.liveProviderCalls;
    if (liveProviderCalls > maxProviderCalls) {
      throw new Error("Live provider call cap exceeded.");
    }

    const lifecycleConversationContinuation =
      await callConversationContinuationBranch(secretStorage, {
        profile: effectiveProfile,
        target,
        branch: "lifecycleConversationContinuation",
        projectionEnabled: true,
        lifecycleProjectionEnabled: true,
      });
    liveProviderCalls += lifecycleConversationContinuation.liveProviderCalls;
    if (liveProviderCalls > maxProviderCalls) {
      throw new Error("Live provider call cap exceeded.");
    }

    const economicDeniedConversationContinuation =
      await callConversationContinuationBranch(secretStorage, {
        profile: effectiveProfile,
        target,
        branch: "economicDeniedConversationContinuation",
        projectionEnabled: true,
        economicPolicy: {
          provider: target.requestedProvider,
          model: target.model,
          policyId: "continuation-projection-economics-v1-smoke",
          admit: false,
          reason:
            "Smoke branch forces economic fallback while preserving epistemic admission.",
        },
      });
    liveProviderCalls +=
      economicDeniedConversationContinuation.liveProviderCalls;
    if (liveProviderCalls > maxProviderCalls) {
      throw new Error("Live provider call cap exceeded.");
    }

    if (!rawConversationContinuation.requestInspection.rawLiteralVisible) {
      throw new Error(
        `Raw AgentConversationRunner continuation did not expose the raw literal for ${target.provider}/${target.model}.`,
      );
    }
    if (
      projectedConversationContinuation.requestInspection.rawLiteralVisible
    ) {
      throw new Error(
        `Projected AgentConversationRunner continuation still exposed the raw literal for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !projectedConversationContinuation.requestInspection
        .checkpointProjectionVisible
    ) {
      throw new Error(
        `Projected AgentConversationRunner continuation did not expose checkpoint projection for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !projectedConversationContinuation.requestInspection.toolSurfaceVisible
    ) {
      throw new Error(
        `Projected AgentConversationRunner continuation did not preserve the read tool surface for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !projectedConversationContinuation.decisionTelemetry.some((decision) =>
        decision.status === "admitted" && decision.reason === "admitted"
      )
    ) {
      throw new Error(
        `Projected AgentConversationRunner continuation did not report admitted projection for ${target.provider}/${target.model}.`,
      );
    }
    if (
      rawConversationContinuation.decisionTelemetry.some((decision) =>
        decision.status === "admitted"
      )
    ) {
      throw new Error(
        `Raw AgentConversationRunner continuation unexpectedly admitted projection for ${target.provider}/${target.model}.`,
      );
    }
    if (
      lifecycleConversationContinuation.requestInspection.rawLiteralVisible
    ) {
      throw new Error(
        `Lifecycle AgentConversationRunner continuation still exposed the raw literal for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !lifecycleConversationContinuation.requestInspection
        .checkpointProjectionVisible
    ) {
      throw new Error(
        `Lifecycle AgentConversationRunner continuation did not expose checkpoint projection for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !lifecycleConversationContinuation.requestInspection.toolSurfaceVisible
    ) {
      throw new Error(
        `Lifecycle AgentConversationRunner continuation did not preserve the read tool surface for ${target.provider}/${target.model}.`,
      );
    }
    const lifecycleAdmission =
      lifecycleConversationContinuation.decisionTelemetry.find((decision) =>
        decision.status === "admitted" && decision.reason === "admitted"
      );
    if (!lifecycleAdmission) {
      throw new Error(
        `Lifecycle AgentConversationRunner continuation did not report admitted projection for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !lifecycleAdmission.retention ||
      lifecycleAdmission.retention.activeLeaseCountBeforeClose <= 0 ||
      lifecycleAdmission.retention.activeLeaseCountAfterClose !== 0 ||
      lifecycleAdmission.retention.releasedLeaseCountOnClose !==
        lifecycleAdmission.retention.activeLeaseCountBeforeClose ||
      lifecycleAdmission.retention.recoverableReferenceCount !==
        lifecycleAdmission.projectedReferenceCount
    ) {
      throw new Error(
        `Lifecycle AgentConversationRunner continuation did not report valid retention metadata for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !economicDeniedConversationContinuation.decisionTelemetry.some(
        (decision) =>
          decision.status === "denied" &&
          decision.reason === "economic_policy_denied" &&
          decision.decisionKind === "denied_economic",
      )
    ) {
      throw new Error(
        `Economic-denied AgentConversationRunner continuation did not report economic fallback for ${target.provider}/${target.model}.`,
      );
    }
    if (
      economicDeniedConversationContinuation.decisionTelemetry.some(
        (decision) => decision.status === "admitted",
      )
    ) {
      throw new Error(
        `Economic-denied AgentConversationRunner continuation unexpectedly admitted projection for ${target.provider}/${target.model}.`,
      );
    }
    if (
      !economicDeniedConversationContinuation.requestInspection
        .rawLiteralVisible ||
      economicDeniedConversationContinuation.requestInspection
        .checkpointProjectionVisible
    ) {
      throw new Error(
        `Economic-denied AgentConversationRunner continuation should fall back to raw replay for ${target.provider}/${target.model}.`,
      );
    }
    if (
      projectedConversationContinuation.requestChars >=
        rawConversationContinuation.requestChars
    ) {
      throw new Error(
        `Projected AgentConversationRunner continuation request should be smaller for ${target.provider}/${target.model}.`,
      );
    }
    if (
      projectedConversationContinuation.usage.inputTokens >=
        rawConversationContinuation.usage.inputTokens
    ) {
      throw new Error(
        `Projected AgentConversationRunner continuation input tokens should be smaller for ${target.provider}/${target.model}.`,
      );
    }
    if (
      lifecycleConversationContinuation.requestChars >=
        rawConversationContinuation.requestChars
    ) {
      throw new Error(
        `Lifecycle AgentConversationRunner continuation request should be smaller for ${target.provider}/${target.model}.`,
      );
    }
    if (
      lifecycleConversationContinuation.usage.inputTokens >=
        rawConversationContinuation.usage.inputTokens
    ) {
      throw new Error(
        `Lifecycle AgentConversationRunner continuation input tokens should be smaller for ${target.provider}/${target.model}.`,
      );
    }

    reports.push({
      requestedProvider: target.requestedProvider,
      provider: target.provider,
      model: target.model,
      profile: {
        contextWindow: effectiveProfile.contextWindow,
        maxTokens: effectiveProfile.maxTokens,
        timeoutMs: effectiveProfile.timeoutMs,
        requestOptionsOverrideKeys: config.requestOptionsOverride
          ? Object.keys(config.requestOptionsOverride).sort()
          : undefined,
        requestOptionsOverrideHash: config.requestOptionsOverride
          ? sha256(JSON.stringify(config.requestOptionsOverride))
          : undefined,
      },
      rawConversationContinuation,
      projectedConversationContinuation,
      lifecycleConversationContinuation,
      economicDeniedConversationContinuation,
      deltas: {
        projectedVsRaw: calculateConversationContinuationDelta(
          projectedConversationContinuation,
          rawConversationContinuation,
        ),
        lifecycleVsRaw: calculateConversationContinuationDelta(
          lifecycleConversationContinuation,
          rawConversationContinuation,
        ),
        lifecycleVsProjected: calculateConversationContinuationDelta(
          lifecycleConversationContinuation,
          projectedConversationContinuation,
        ),
        economicDeniedVsRaw: calculateConversationContinuationDelta(
          economicDeniedConversationContinuation,
          rawConversationContinuation,
        ),
      },
    });
  }

  return {
    event: "agent-conversation-continuation-projection-smoke",
    status: "passed",
    checkedAt,
    liveProviderCalls,
    targets: reports,
  };
}

async function runProjectionSmoke(
  secretStorage: SecretStorage,
  config: ProjectionSmokeConfig,
  checkedAt: string,
): Promise<Record<string, unknown>> {
  const targets = parseTargets(config.targets ?? "deepseek:deepseek-v4-flash");
  const callsPerTarget = 4;
  const maxProviderCalls = config.maxProviderCalls ??
    targets.length * callsPerTarget;
  if (maxProviderCalls < targets.length * callsPerTarget) {
    throw new Error(
      "Call cap is lower than the required raw+projection+bounded+runtime calls.",
    );
  }

  const reports: TargetReport[] = [];
  let providerCalls = 0;

  for (const target of targets) {
    const profile = await resolveProfile(
      secretStorage,
      target.provider,
      target.model,
      Boolean(config.allowUnavailableProfile),
    );
    const effectiveProfile = constrainProfile(profile, config);
    const rawRequest = createProjectionSmokeTurnRequest(false);
    const projectedRequest = createProjectionSmokeTurnRequest(true);
    const boundedRequest = createProjectionSmokeTurnRequest(true, true);
    const rawMessages = buildAgentDecisionMessages(rawRequest, {
      contextWindow: effectiveProfile.contextWindow,
      maxOutputTokens: effectiveProfile.maxTokens,
    });
    const projectedMessages = buildAgentDecisionMessages(projectedRequest, {
      contextWindow: effectiveProfile.contextWindow,
      maxOutputTokens: effectiveProfile.maxTokens,
    });
    const boundedMessages = buildAgentDecisionMessages(boundedRequest, {
      contextWindow: effectiveProfile.contextWindow,
      maxOutputTokens: effectiveProfile.maxTokens,
    });
    const rawSerialized = JSON.stringify(rawMessages);
    const projectedSerialized = JSON.stringify(projectedMessages);
    const boundedSerialized = JSON.stringify(boundedMessages);

    requireMatch(rawSerialized, /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/);
    requireNoMatch(projectedSerialized, /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/);
    requireNoMatch(boundedSerialized, /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/);
    requireMatch(projectedSerialized, /checkpointProjection/);
    requireMatch(boundedSerialized, /checkpointProjection/);
    requireMatch(boundedSerialized, /BoundedDecisionTurn: COMMIT/);
    requireMatch(boundedSerialized, /No tools/);
    requireMatch(boundedSerialized, /Commit the final grounded decision/);
    requireMatch(projectedSerialized, /sha-auth-current/);
    requireMatch(boundedSerialized, /sha-auth-current/);
    requireMatch(projectedSerialized, /RETAINED_LOGIN_LITERAL_SHOULD_STAY/);
    requireMatch(boundedSerialized, /RETAINED_LOGIN_LITERAL_SHOULD_STAY/);
    requireNoMatch(boundedSerialized, /To call a tool/);

    const raw = await callBranch(secretStorage, {
      profile: effectiveProfile,
      target,
      branch: "raw",
      messages: rawMessages,
    });
    providerCalls += 1;
    if (providerCalls > maxProviderCalls) {
      throw new Error("Provider call cap exceeded.");
    }

    const projection = await callBranch(secretStorage, {
      profile: effectiveProfile,
      target,
      branch: "projection",
      messages: projectedMessages,
    });
    providerCalls += 1;
    if (providerCalls > maxProviderCalls) {
      throw new Error("Provider call cap exceeded.");
    }

    const boundedProjection = await callBranch(secretStorage, {
      profile: effectiveProfile,
      target,
      branch: "boundedProjection",
      messages: boundedMessages,
    });
    providerCalls += 1;
    if (providerCalls > maxProviderCalls) {
      throw new Error("Provider call cap exceeded.");
    }

    const runtimeBoundedProjection = await callRuntimeBoundedBranch(
      secretStorage,
      {
        profile: effectiveProfile,
        target,
      },
    );
    providerCalls += 1;
    if (providerCalls > maxProviderCalls) {
      throw new Error("Provider call cap exceeded.");
    }
    if (projection.requestChars >= raw.requestChars) {
      throw new Error(`Projection request should be smaller for ${target.provider}/${target.model}.`);
    }
    if (projection.usage.inputTokens >= raw.usage.inputTokens) {
      throw new Error(`Projection input tokens should be smaller for ${target.provider}/${target.model}.`);
    }
    if (boundedProjection.requestChars >= raw.requestChars) {
      throw new Error(`Bounded projection request should be smaller for ${target.provider}/${target.model}.`);
    }
    if (boundedProjection.usage.inputTokens >= raw.usage.inputTokens) {
      throw new Error(`Bounded projection input tokens should be smaller for ${target.provider}/${target.model}.`);
    }
    if (runtimeBoundedProjection.usage.inputTokens >= raw.usage.inputTokens) {
      throw new Error(
        `Runtime bounded projection input tokens should be smaller for ${target.provider}/${target.model}.`,
      );
    }

    reports.push({
      requestedProvider: target.requestedProvider,
      provider: target.provider,
      model: target.model,
      profile: {
        contextWindow: effectiveProfile.contextWindow,
        maxTokens: effectiveProfile.maxTokens,
        timeoutMs: effectiveProfile.timeoutMs,
        requestOptionsOverrideKeys: config.requestOptionsOverride
          ? Object.keys(config.requestOptionsOverride).sort()
          : undefined,
        requestOptionsOverrideHash: config.requestOptionsOverride
          ? sha256(JSON.stringify(config.requestOptionsOverride))
          : undefined,
      },
      raw,
      projection,
      boundedProjection,
      runtimeBoundedProjection,
      deltas: {
        projection: calculateDelta(projection, raw),
        boundedProjection: calculateDelta(boundedProjection, raw),
        boundedVsProjection: calculateDelta(boundedProjection, projection),
        runtimeBoundedProjection: calculateDelta(runtimeBoundedProjection, raw),
        runtimeBoundedVsProjection: calculateDelta(
          runtimeBoundedProjection,
          projection,
        ),
      },
    });
  }

  return {
    event: "agent-runtime-projection-smoke",
    status: "passed",
    checkedAt,
    providerCalls,
    targets: reports,
  };
}

function createProjectionSmokeTurnRequest(
  projectionEnabled: boolean,
  commitOnlyTurn = false,
): AgentTurnRequest {
  const rawAuthLiteral = [
    "RAW_AUTH_LITERAL_SHOULD_BE_OMITTED",
    "export interface AuthResult { requiresMfa: boolean; userId: string }",
    "function requiresSecondFactor(result: AuthResult) { return result.requiresMfa; }",
  ].join("\n").repeat(28);
  const retainedLoginLiteral = [
    "RETAINED_LOGIN_LITERAL_SHOULD_STAY",
    "LoginForm renders the MFA prompt after AuthResult.requiresMfa is true.",
  ].join("\n").repeat(10);

  return {
    runId: "projection-provider-smoke",
    goal: [
      "Return a final JSON decision.",
      "The final content must include PROJECTION_SMOKE_OK, src/auth.ts, sha-auth-current and LoginForm.",
      "Do not request tools; answer from the current agent state.",
    ].join(" "),
    context: "This is a bounded runtime projection smoke. Preserve provenance.",
    tools: [],
    steps: [
      {
        index: 0,
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/auth.ts" },
          callId: "call-auth",
        },
        observation: {
          content: rawAuthLiteral,
          metadata: {
            path: "src/auth.ts",
            sha256: "sha-auth-current",
          },
        },
        startedAt: "2026-09-23T00:00:00.000Z",
        completedAt: "2026-09-23T00:00:01.000Z",
      },
      {
        index: 1,
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/LoginForm.tsx" },
          callId: "call-login",
        },
        observation: {
          content: retainedLoginLiteral,
          metadata: {
            path: "src/LoginForm.tsx",
            sha256: "sha-login-current",
          },
        },
        startedAt: "2026-09-23T00:00:02.000Z",
        completedAt: "2026-09-23T00:00:03.000Z",
      },
    ],
    contextProjection: projectionEnabled
      ? createProjectionSmokeContextProjection(commitOnlyTurn)
      : undefined,
  };
}

function createProjectionSmokeContextProjection(
  commitOnlyTurn = false,
): AgentRuntimeContextProjection {
  return {
    enabled: true,
    checkpoint: {
      id: "decision-auth-mfa",
      status: "sufficient",
      freshness: "fresh",
      summary: "AuthResult requires MFA support is already grounded.",
      provenance: [{
        path: "src/auth.ts",
        range: "1-12",
        sourceVersion: "sha-auth-current",
        summary: "AuthResult and requiresSecondFactor support MFA.",
      }],
      consumedStepIndexes: [0],
    },
    decisionTurn: commitOnlyTurn
      ? createBoundedDecisionTurnProjection()
      : undefined,
  };
}

function createRuntimeBoundedContextProjection(): AgentRuntimeContextProjection {
  return {
    enabled: true,
    checkpoint: {
      id: "decision-auth-mfa-runtime",
      status: "sufficient",
      freshness: "fresh",
      summary:
        "AuthResult requires MFA support and LoginForm consumption are already grounded.",
      provenance: [
        {
          path: "src/auth.ts",
          range: "1-12",
          sourceVersion: "sha-auth-current",
          summary: "AuthResult and requiresSecondFactor support MFA.",
        },
        {
          path: "src/LoginForm.tsx",
          range: "20-44",
          sourceVersion: "sha-login-current",
          summary: "LoginForm consumes AuthResult.requiresMfa.",
        },
      ],
      consumedStepIndexes: [0],
    },
    decisionTurn: createBoundedDecisionTurnProjection(),
  };
}

function createBoundedDecisionTurnProjection():
  NonNullable<AgentRuntimeContextProjection["decisionTurn"]> {
  return {
    phase: "commit",
    objective: "Commit the bounded projection smoke decision.",
    epistemicState: {
      sufficiency: "sufficient",
      freshness: "fresh",
      openMaterialGaps: 0,
      criticalConflicts: 0,
      requiredContracts: "satisfied",
    },
    allowedActions: ["final"],
    stopCondition: "grounded_decision_emitted",
    outputContract: "concise_grounded_decision",
  };
}

async function callBranch(
  secretStorage: SecretStorage,
  options: {
    profile: ModelProfile;
    target: SmokeTarget;
    branch: BranchReport["branch"];
    messages: AIChatRequest["messages"];
  },
): Promise<BranchReport> {
  const latencyPreference: ModelLatencyPreference =
    options.branch === "boundedProjection" ? "fast" : "balanced";
  const request: AIChatRequest = {
    messages: options.messages,
    latencyPreference,
    allowEmptyResponse: false,
  };
  const measurement = measureAIChatRequest(request);
  const provider = await createSmokeProvider(secretStorage, options.profile);
  const startedAt = Date.now();
  const response = await provider.chat(request);
  const elapsedMs = Date.now() - startedAt;
  if (!response?.content.trim()) {
    throw new Error(`${options.branch} response is empty.`);
  }
  requireMatch(response.content, /PROJECTION_SMOKE_OK/i);
  requireMatch(response.content, /src\/auth\.ts/i);
  requireMatch(response.content, /sha-auth-current/i);
  requireMatch(response.content, /LoginForm/i);
  const usage = response.usage;
  assertCompleteUsage(usage, options.branch);

  return {
    branch: options.branch,
    latencyPreference,
    requestHash: sha256(JSON.stringify(request.messages)),
    requestChars: measurement.requestChars,
    messageCount: measurement.messageCount,
    elapsedMs,
    responseChars: response.content.length,
    contentHash: sha256(response.content),
    usage,
  };
}

async function callRuntimeBoundedBranch(
  secretStorage: SecretStorage,
  options: {
    profile: ModelProfile;
    target: SmokeTarget;
  },
): Promise<BranchReport> {
  const requestHashes: string[] = [];
  const collector = new AIProviderTelemetryCollector();
  const provider = createInstrumentedAIProvider(
    createRequestHashingProvider(
      await createSmokeProvider(secretStorage, options.profile),
      requestHashes,
    ),
    collector,
    "runtimeBoundedProjection",
  );
  const runtime = new AgentRuntime(
    createAgentTurnDriver(provider, {
      contextWindow: options.profile.contextWindow,
      maxOutputTokens: options.profile.maxTokens,
    }),
    new AgentToolRegistry([createRuntimeProbeTool()]),
  );
  const result = await runtime.run({
    runId: `projection-runtime-smoke-${options.target.provider}-${Date.now()}`,
    goal: [
      "Return the final grounded decision.",
      "The final content must include PROJECTION_SMOKE_OK, src/auth.ts, sha-auth-current and LoginForm.",
      "Do not request tools; the decision state is already sufficient.",
    ].join(" "),
    context: "This is a real AgentRuntime bounded projection smoke. Preserve provenance.",
    contextProjection: createRuntimeBoundedContextProjection(),
    maxSteps: 1,
  });
  if (result.status !== "completed") {
    throw new Error(`runtimeBoundedProjection did not complete: ${result.status}`);
  }
  requireMatch(result.content, /PROJECTION_SMOKE_OK/i);
  requireMatch(result.content, /src\/auth\.ts/i);
  requireMatch(result.content, /sha-auth-current/i);
  requireMatch(result.content, /LoginForm/i);
  if (result.metrics?.toolCalls !== 0) {
    throw new Error("runtimeBoundedProjection executed an investigative tool.");
  }
  if (result.metrics?.modelDecisions !== 1) {
    throw new Error("runtimeBoundedProjection should use exactly one model decision.");
  }

  const snapshot = collector.snapshot();
  if (snapshot.totals.calls !== 1 || snapshot.totals.completedCalls !== 1) {
    throw new Error("runtimeBoundedProjection should make exactly one provider call.");
  }
  const [call] = snapshot.calls;
  if (call.toolDefinitionCount !== 0) {
    throw new Error("runtimeBoundedProjection exposed tools to the provider.");
  }
  const usage = call.usage;
  assertCompleteUsage(usage, "runtimeBoundedProjection");

  return {
    branch: "runtimeBoundedProjection",
    latencyPreference: "fast",
    requestHash: requestHashes[0] ?? sha256(JSON.stringify({
      branch: "runtimeBoundedProjection",
      requestChars: call.requestChars,
    })),
    requestChars: call.requestChars,
    messageCount: call.messageCount,
    elapsedMs: call.durationMs,
    responseChars: call.responseChars ?? result.content.length,
    contentHash: sha256(result.content),
    usage,
  };
}

function createRuntimeProbeTool(): AgentTool {
  return {
    name: "workspace.readFile",
    description:
      "Read fixture content. This tool must be hidden during runtime bounded commit smoke.",
    risk: "read",
    approvalPolicy: "auto",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
      },
      required: ["path"],
      additionalProperties: false,
    },
    execute: async () => {
      throw new Error(
        "runtimeBoundedProjection unexpectedly executed workspace.readFile.",
      );
    },
  };
}

function createContinuationSmokePreviousResult(runId: string): AgentRunResult {
  const steps = Array.from({ length: 20 }, (_, index) => {
    const pathValue = `src/fixture-${index}.ts`;
    const sourceVersion = `sha-${index}`;
    const content = [
      `RAW_CONTINUATION_LITERAL_SHOULD_BE_OMITTED ${index}`,
      `export const fixture${index} = "${sourceVersion}";`,
      `// synthetic continuation evidence ${index}`,
    ].join("\n").repeat(80);

    return {
      index,
      decision: {
        type: "tool" as const,
        name: "workspace.readFile",
        input: { path: pathValue },
        callId: `call-continuation-${index}`,
      },
      observation: {
        content,
        metadata: {
          path: pathValue,
          sha256: sourceVersion,
          range: "1-20",
        },
      },
      startedAt: `2026-09-24T00:00:${String(index).padStart(2, "0")}.000Z`,
      completedAt: `2026-09-24T00:00:${String(index).padStart(2, "0")}.500Z`,
    };
  });

  return {
    runId,
    status: "max_steps",
    content: "Agent stopped after reaching the synthetic continuation limit.",
    steps,
    workingSet: {
      files: steps.map((step) => ({
        path: String(step.observation.metadata?.path),
        operation: "read" as const,
        sha256: String(step.observation.metadata?.sha256),
      })),
      navBrainQueries: [],
      git: {
        statusRead: false,
        diffRead: false,
      },
      diagnostics: {
        read: false,
        count: 0,
      },
      commands: [],
    },
    undoPlan: [],
    metrics: {
      startedAt: "2026-09-24T00:00:00.000Z",
      completedAt: "2026-09-24T00:00:20.000Z",
      durationMs: 20_000,
      maxSteps: 20,
      modelDecisions: 20,
      toolCalls: 20,
      failedToolCalls: 0,
      repeatedToolLoopStops: 0,
      approvalRequests: 0,
      approvedApprovals: 0,
      deniedApprovals: 0,
      autoApprovals: 20,
      reusedReadObservations: 0,
      repeatedToolRecoveries: 0,
      budgetExhaustions: 0,
      providerRetryCount: 0,
    },
  };
}

async function callContinuationBranch(
  secretStorage: SecretStorage,
  options: {
    profile: ModelProfile;
    target: SmokeTarget;
    previousResult: AgentRunResult;
    branch: ContinuationBranchReport["branch"];
    projectionEnabled: boolean;
  },
): Promise<ContinuationBranchReport> {
  const contextProjection = options.projectionEnabled
    ? buildAgentTaskContinuationContextProjection(options.previousResult)
    : undefined;
  const inspections: RequestInspection[] = [];
  const collector = new AIProviderTelemetryCollector();
  const provider = createInstrumentedAIProvider(
    createRequestInspectingProvider(
      await createSmokeProvider(secretStorage, options.profile),
      inspections,
    ),
    collector,
    options.branch,
  );
  const runtime = new AgentRuntime(
    createAgentTurnDriver(provider, {
      contextWindow: options.profile.contextWindow,
      maxOutputTokens: options.profile.maxTokens,
    }),
    new AgentToolRegistry([createContinuationReadTool()]),
  );
  const result = await runtime.run({
    runId:
      `continuation-projection-smoke-${options.target.provider}-${Date.now()}`,
    goal: [
      "Continue after a recoverable stop.",
      "Return exactly one final JSON decision.",
      "The final content must include CONTINUATION_SMOKE_OK, src/fixture-19.ts and sha-19.",
      "Do not call tools; answer from the continuation state.",
    ].join(" "),
    context: [
      "This is a controlled continuation projection smoke.",
      "Use the continuation state as current evidence.",
      "Automatic continuation state:",
      formatAgentTaskContinuationState(options.previousResult, {
        contextProjection,
      }),
    ].join("\n\n"),
    contextProjection,
    maxSteps: 1,
    autonomy: "autoEdit",
  });

  if (result.status !== "completed") {
    throw new Error(`${options.branch} did not complete: ${result.status}`);
  }
  requireMatch(result.content, /CONTINUATION_SMOKE_OK/i);
  requireMatch(result.content, /src\/fixture-19\.ts/i);
  requireMatch(result.content, /sha-19/i);
  if (result.metrics?.toolCalls !== 0) {
    throw new Error(`${options.branch} executed an investigative tool.`);
  }
  if (result.metrics?.modelDecisions !== 1) {
    throw new Error(`${options.branch} should use exactly one model decision.`);
  }

  const snapshot = collector.snapshot();
  if (snapshot.totals.calls !== 1 || snapshot.totals.completedCalls !== 1) {
    throw new Error(`${options.branch} should make exactly one provider call.`);
  }
  const usage = snapshot.totals.usage;
  assertCompleteUsage(usage, options.branch);
  const requestInspection = combineRequestInspections(inspections);

  return {
    branch: options.branch,
    requestHash: sha256(inspections.map((entry) => entry.requestHash).join(":")),
    requestChars: snapshot.totals.requestChars,
    messageCount: snapshot.calls.reduce(
      (total, call) => total + call.messageCount,
      0,
    ),
    providerCalls: snapshot.totals.calls,
    elapsedMs: snapshot.totals.providerDurationMs,
    responseChars: snapshot.totals.responseChars,
    contentHash: sha256(result.content),
    usage,
    runtimeMetrics: {
      modelDecisions: result.metrics?.modelDecisions,
      toolCalls: result.metrics?.toolCalls,
      maxSteps: result.metrics?.maxSteps,
    },
    requestInspection,
  };
}

async function callConversationContinuationBranch(
  secretStorage: SecretStorage,
  options: {
    profile: ModelProfile;
    target: SmokeTarget;
    branch: ConversationContinuationBranchReport["branch"];
    projectionEnabled: boolean;
    lifecycleProjectionEnabled?: boolean;
    economicPolicy?: AgentTaskContinuationProjectionEconomicPolicy;
  },
): Promise<ConversationContinuationBranchReport> {
  const inspections: RequestInspection[] = [];
  const collector = new AIProviderTelemetryCollector();
  const liveProvider = createInstrumentedAIProvider(
    createRequestInspectingProvider(
      await createSmokeProvider(secretStorage, options.profile),
      inspections,
    ),
    collector,
    options.branch,
  );
  const scriptedProvider = createScriptedReadThenLiveProvider(
    liveProvider,
    getConversationContinuationScriptedReadCount(options.profile),
  );
  const reads: string[] = [];
  const projectionDecisions: ConversationContinuationDecisionReport[] = [];
  const startedAt = Date.now();
  const result = await new AgentConversationRunner().run({
    runId:
      `conversation-continuation-projection-smoke-${options.target.provider}-${Date.now()}`,
    goal: [
      "Controlled AgentConversationRunner continuation projection smoke.",
      "Return exactly one final JSON decision.",
      "The final content must include CONVERSATION_CONTINUATION_SMOKE_OK, src/fixture-19.ts and sha-19.",
      "Do not call tools during the continuation; answer from the Automatic continuation state.",
    ].join(" "),
    provider: scriptedProvider.provider,
    tools: new AgentToolRegistry([
      createConversationContinuationReadTool(
        reads,
        scriptedProvider.scriptedReadCount,
      ),
    ]),
    modelContext:
      "This is a read-only continuation projection smoke. Preserve path and sourceVersion provenance.",
    recentMessages: [{
      role: "user",
      content:
        "Continue from the versioned read evidence and produce the grounded continuation smoke result.",
    }],
    autonomy: "autoEdit",
    signal: new AbortController().signal,
    performanceTrace: new ConversationPerformanceTrace(
      `conversation-continuation-projection-smoke-${options.branch}`,
    ),
    promptBudget: {
      contextWindow: options.profile.contextWindow ?? 8_192,
      maxOutputTokens: options.profile.maxTokens ?? 1_024,
    },
    verifierPolicy: {
      includeGitDiff: false,
      includeDiagnostics: false,
      includePreview: false,
      includeTests: false,
    },
    enableContinuationContextProjection: options.projectionEnabled,
    enableContinuationDecisionLifecycleProjection:
      options.lifecycleProjectionEnabled,
    continuationProjectionEconomicPolicy: options.economicPolicy,
    onContinuationProjectionDecision: async (decision) => {
      projectionDecisions.push({
        attempt: decision.attempt,
        maxAttempts: decision.maxAttempts,
        previousStatus: decision.result.status,
        status: decision.status,
        reason: decision.reason,
        decisionKind: decision.decisionKind,
        projectedReferenceCount: decision.projectedReferenceCount,
        consumedStepCount: decision.consumedStepCount,
        projectedPaths: decision.projectedPaths,
        retention: decision.contextProjection?.retention,
        economics: decision.economics,
        errorMessage: decision.errorMessage,
      });
    },
    onActivity: async () => undefined,
    startActivity: async () => undefined,
    finishActivity: async () => undefined,
    requestApproval: async () => "approved",
  });
  const elapsedMs = Date.now() - startedAt;

  if (result.status !== "completed") {
    throw new Error(`${options.branch} did not complete: ${result.status}`);
  }
  requireMatch(result.responseContent, /CONVERSATION_CONTINUATION_SMOKE_OK/i);
  requireMatch(result.responseContent, /src\/fixture-19\.ts/i);
  requireMatch(result.responseContent, /sha-19/i);
  if (result.metrics?.toolCalls !== scriptedProvider.scriptedReadCount) {
    throw new Error(
      `${options.branch} should execute only the scripted read tools before continuation.`,
    );
  }
  if ((result.metrics?.modelDecisions ?? 0) <= scriptedProvider.scriptedReadCount) {
    throw new Error(`${options.branch} did not reach a live continuation decision.`);
  }
  const expectedReads = Array.from(
    { length: scriptedProvider.scriptedReadCount },
    (_, index) => `src/fixture-${index}.ts`,
  );
  if (JSON.stringify(reads) !== JSON.stringify(expectedReads)) {
    throw new Error(`${options.branch} did not read the expected scripted fixtures.`);
  }

  const snapshot = collector.snapshot();
  if (snapshot.totals.calls < 1 || snapshot.totals.completedCalls < 1) {
    throw new Error(`${options.branch} should make at least one live provider call.`);
  }
  if (snapshot.totals.failedCalls) {
    throw new Error(`${options.branch} live provider call failed.`);
  }
  const usage = snapshot.totals.usage;
  assertCompleteUsage(usage, options.branch);
  const requestInspection = combineRequestInspections(inspections);

  return {
    branch: options.branch,
    requestHash: sha256(inspections.map((entry) => entry.requestHash).join(":")),
    requestChars: snapshot.totals.requestChars,
    messageCount: snapshot.calls.reduce(
      (total, call) => total + call.messageCount,
      0,
    ),
    liveProviderCalls: snapshot.totals.calls,
    scriptedDecisionCalls: scriptedProvider.getScriptedDecisionCalls(),
    elapsedMs,
    responseChars: result.responseContent.length,
    contentHash: sha256(result.responseContent),
    usage,
    runtimeMetrics: {
      modelDecisions: result.metrics?.modelDecisions,
      toolCalls: result.metrics?.toolCalls,
      maxSteps: result.metrics?.maxSteps,
    },
    decisionTelemetry: projectionDecisions,
    requestInspection,
  };
}

function createScriptedReadThenLiveProvider(
  liveProvider: AIProvider,
  scriptedReadCount: number,
): {
  provider: AIProvider;
  scriptedReadCount: number;
  getScriptedDecisionCalls(): number;
} {
  let scriptedDecisionCalls = 0;
  return {
    scriptedReadCount,
    getScriptedDecisionCalls: () => scriptedDecisionCalls,
    provider: {
      capabilities: {
        ...(liveProvider.capabilities ?? {}),
        nativeTools: false,
      },
      supportsNativeTools: false,
      chat: async (request) => {
        if (scriptedDecisionCalls < scriptedReadCount) {
          const index = scriptedDecisionCalls;
          scriptedDecisionCalls += 1;
          return {
            content: JSON.stringify({
              type: "tool",
              name: "workspace.readFile",
              input: { path: `src/fixture-${index}.ts` },
            }),
          };
        }

        return liveProvider.chat(request);
      },
    },
  };
}

function getConversationContinuationScriptedReadCount(
  profile: ModelProfile,
): number {
  const contextWindow = profile.contextWindow ?? 8_192;
  if (contextWindow <= 8_192) {
    return 20;
  }
  if (contextWindow <= 32_768) {
    return 24;
  }
  return 28;
}

function createConversationContinuationReadTool(
  reads: string[],
  scriptedReadCount: number,
): AgentTool {
  return {
    name: "workspace.readFile",
    description:
      "Read synthetic versioned fixture content for the real conversation continuation projection smoke.",
    risk: "read",
    approvalPolicy: "auto",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
      },
      required: ["path"],
      additionalProperties: false,
    },
    execute: async (input) => {
      const pathValue = typeof (input as { path?: unknown }).path === "string"
        ? (input as { path: string }).path
        : `src/fixture-${reads.length}.ts`;
      reads.push(pathValue);
      const match = /fixture-(\d+)\.ts$/.exec(pathValue);
      const index = match ? Number(match[1]) : reads.length - 1;
      const sourceVersion = `sha-${index}`;
      const checkpointStartIndex = Math.max(0, scriptedReadCount - 8);
      const marker = index >= checkpointStartIndex
        ? `RAW_CONVERSATION_CONTINUATION_LITERAL_SHOULD_BE_OMITTED ${index}`
        : `conversation continuation precursor evidence ${index}`;
      return {
        content: [
          marker,
          `export const fixture${index} = "${sourceVersion}";`,
          `// synthetic AgentConversationRunner continuation evidence ${index}`,
        ].join("\n").repeat(80),
        metadata: {
          path: pathValue,
          sha256: sourceVersion,
          range: "1-20",
        },
      };
    },
  };
}

function createContinuationReadTool(): AgentTool {
  return {
    name: "workspace.readFile",
    description:
      "Read synthetic continuation fixture content. This should stay available unless a commit-only projection intentionally hides tools.",
    risk: "read",
    approvalPolicy: "auto",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
      },
      required: ["path"],
      additionalProperties: false,
    },
    execute: async () => {
      throw new Error("continuationProjection unexpectedly executed readFile.");
    },
  };
}

function createRequestInspectingProvider(
  provider: AIProvider,
  inspections: RequestInspection[],
): AIProvider {
  const inspectingProvider: AIProvider = {
    capabilities: provider.capabilities,
    supportsNativeTools: provider.supportsNativeTools,
    chat: async (request) => {
      const serialized = JSON.stringify({
        messages: request.messages,
        tools: request.tools,
        toolChoice: request.toolChoice,
        parallelToolCalls: request.parallelToolCalls,
        allowEmptyResponse: request.allowEmptyResponse,
        latencyPreference: request.latencyPreference,
      });
      inspections.push({
        requestHash: sha256(serialized),
        rawLiteralVisible:
          /RAW_(?:CONVERSATION_)?CONTINUATION_LITERAL_SHOULD_BE_OMITTED/.test(
            serialized,
          ),
        checkpointProjectionVisible:
          /Experimental runtime checkpoint projection/.test(serialized) ||
          /checkpointProjection/.test(serialized),
        toolSurfaceVisible: /workspace\.readFile/.test(serialized),
        toolDefinitionCount: request.tools?.length ?? 0,
      });
      return provider.chat(request);
    },
  };

  if (provider.streamChat) {
    inspectingProvider.streamChat = provider.streamChat.bind(provider);
  }
  if (provider.warmup) {
    inspectingProvider.warmup = provider.warmup.bind(provider);
  }

  return inspectingProvider;
}

function combineRequestInspections(
  inspections: RequestInspection[],
): ContinuationBranchReport["requestInspection"] {
  return {
    rawLiteralVisible: inspections.some((entry) => entry.rawLiteralVisible),
    checkpointProjectionVisible: inspections.some((entry) =>
      entry.checkpointProjectionVisible
    ),
    toolSurfaceVisible: inspections.some((entry) => entry.toolSurfaceVisible),
    toolDefinitionCount: Math.max(
      0,
      ...inspections.map((entry) => entry.toolDefinitionCount),
    ),
  };
}

function createRequestHashingProvider(
  provider: AIProvider,
  hashes: string[],
): AIProvider {
  const hashingProvider: AIProvider = {
    capabilities: provider.capabilities,
    supportsNativeTools: provider.supportsNativeTools,
    chat: async (request) => {
      hashes.push(sha256(JSON.stringify({
        messages: request.messages,
        tools: request.tools,
        toolChoice: request.toolChoice,
        parallelToolCalls: request.parallelToolCalls,
        allowEmptyResponse: request.allowEmptyResponse,
        latencyPreference: request.latencyPreference,
      })));
      return provider.chat(request);
    },
  };

  if (provider.streamChat) {
    hashingProvider.streamChat = provider.streamChat.bind(provider);
  }
  if (provider.warmup) {
    hashingProvider.warmup = provider.warmup.bind(provider);
  }

  return hashingProvider;
}

function calculateDelta(
  left: BranchReport,
  right: BranchReport,
): BranchDelta {
  return {
    requestChars: left.requestChars - right.requestChars,
    inputTokens: left.usage.inputTokens - right.usage.inputTokens,
    outputTokens: left.usage.outputTokens - right.usage.outputTokens,
    reasoningTokens: subtractOptional(
      left.usage.reasoningTokens,
      right.usage.reasoningTokens,
    ),
    elapsedMs: left.elapsedMs - right.elapsedMs,
  };
}

function calculateContinuationDelta(
  left: ContinuationBranchReport,
  right: ContinuationBranchReport,
): BranchDelta & {
  providerCalls: number;
  responseChars: number;
} {
  return {
    requestChars: left.requestChars - right.requestChars,
    inputTokens: left.usage.inputTokens - right.usage.inputTokens,
    outputTokens: left.usage.outputTokens - right.usage.outputTokens,
    reasoningTokens: subtractOptional(
      left.usage.reasoningTokens,
      right.usage.reasoningTokens,
    ),
    elapsedMs: left.elapsedMs - right.elapsedMs,
    providerCalls: left.providerCalls - right.providerCalls,
    responseChars: left.responseChars - right.responseChars,
  };
}

function calculateConversationContinuationDelta(
  left: ConversationContinuationBranchReport,
  right: ConversationContinuationBranchReport,
): BranchDelta & {
  liveProviderCalls: number;
  responseChars: number;
} {
  return {
    requestChars: left.requestChars - right.requestChars,
    inputTokens: left.usage.inputTokens - right.usage.inputTokens,
    outputTokens: left.usage.outputTokens - right.usage.outputTokens,
    reasoningTokens: subtractOptional(
      left.usage.reasoningTokens,
      right.usage.reasoningTokens,
    ),
    elapsedMs: left.elapsedMs - right.elapsedMs,
    liveProviderCalls: left.liveProviderCalls - right.liveProviderCalls,
    responseChars: left.responseChars - right.responseChars,
  };
}

async function resolveProfile(
  secretStorage: SecretStorage,
  provider: string,
  id: string,
  allowUnavailable: boolean,
): Promise<ModelProfile> {
  const profile = getConfiguredModelProfiles().find((candidate) =>
    candidate.provider === provider && candidate.id === id &&
    (allowUnavailable || candidate.status !== "unavailable")
  ) ?? getAgentE2EEnvProfile(provider, id);
  if (!profile) {
    throw new Error("Requested live-test model is not configured and enabled.");
  }
  if (
    provider !== "ollama" &&
    !getAgentE2EEnvApiKey(profile) &&
    !(await resolveProviderApiKey(secretStorage, provider, profile.apiKeySecretKey))
  ) {
    throw new Error("Requested live-test model has no key in this VS Code profile.");
  }
  return profile;
}

async function createSmokeProvider(
  secretStorage: SecretStorage,
  profile: ModelProfile,
) {
  const envApiKey = getAgentE2EEnvApiKey(profile);
  return envApiKey && profile.endpoint
    ? new OpenAICompatibleProvider(envApiKey, profile)
    : createAIProvider(profile, secretStorage);
}

function constrainProfile(
  profile: ModelProfile,
  config: ProjectionSmokeConfig,
): ModelProfile {
  const maxOutputTokens = config.maxOutputTokens ?? 1_024;
  const timeoutMs = config.timeoutMs ?? 120_000;

  return {
    ...profile,
    maxTokens: Math.min(profile.maxTokens ?? maxOutputTokens, maxOutputTokens),
    timeoutMs: Math.min(profile.timeoutMs ?? timeoutMs, timeoutMs),
    requestOptions: config.requestOptionsOverride
      ? {
          ...(profile.requestOptions ?? {}),
          ...config.requestOptionsOverride,
        }
      : profile.requestOptions,
  };
}

function parseTargets(value: string): SmokeTarget[] {
  const targets = value.split(",").map((entry) => entry.trim()).filter(Boolean)
    .map((entry) => {
      const [provider, ...modelParts] = entry.split(":");
      const model = modelParts.join(":");
      if (!provider || !model) {
        throw new Error(`Invalid target '${entry}'. Use provider:model.`);
      }
      return normalizeTarget({ provider, model });
    });
  if (!targets.length) {
    throw new Error("At least one target is required.");
  }
  return targets;
}

function normalizeTarget(target: { provider: string; model: string }): SmokeTarget {
  const provider = target.provider.toLowerCase();
  if (provider === "zai" || provider === "z.ai" || provider === "glm") {
    return {
      requestedProvider: target.provider,
      provider: "openai",
      model: target.model,
    };
  }
  return {
    requestedProvider: target.provider,
    provider: target.provider,
    model: target.model,
  };
}

function assertCompleteUsage(
  usage: AIChatUsage | undefined,
  branch: string,
): asserts usage is MeasuredUsage {
  if (!usage) {
    throw new Error(`${branch} response did not include usage.`);
  }
  if (!Number.isFinite(usage.inputTokens)) {
    throw new Error(`${branch} response did not include inputTokens.`);
  }
  if (!Number.isFinite(usage.outputTokens)) {
    throw new Error(`${branch} response did not include outputTokens.`);
  }
}

async function runChatContextProbeFromConfig(
  secretStorage: SecretStorage,
  config: ProjectionSmokeConfig,
  checkedAt: string,
): Promise<Record<string, unknown>> {
  const targets = await Promise.all(
    parseTargets(config.targets ?? "").map(async ({ provider, model }) => {
      const profile = await resolveProfile(secretStorage, provider, model, true);
      return {
        provider,
        model,
        profile,
        createProvider: (override?: ModelProfile) =>
          createSmokeProvider(secretStorage, override ?? profile),
      };
    }),
  );
  if (config.probe === "chat-flow") {
    return runChatFlowProbe(secretStorage, targets, checkedAt);
  }
  if (config.probe === "rolling-condenser") {
    return runRollingCondenserProbe(
      secretStorage,
      targets,
      config.repetitions ?? 1,
      checkedAt,
      new AbortController().signal,
    );
  }
  if (config.probe === "cloud-condenser") {
    return runCloudCondenserProbe(
      targets,
      config.repetitions ?? 1,
      checkedAt,
      new AbortController().signal,
    );
  }
  const runProbe = config.probe === "long-history"
    ? runLongHistoryProbe
    : runChatContextProbe;
  return runProbe(
    secretStorage,
    targets,
    config.repetitions ?? 1,
    checkedAt,
    new AbortController().signal,
  );
}

function getSmokeEvent(config: ProjectionSmokeConfig): string {
  return config.mode === "chat-context-probe"
    ? "chat-context-probe"
    : config.mode === "c1-full-task-pilot"
    ? "agent-c1-full-task-pilot"
    : config.mode === "c1-fixed-task-diagnostic-pilot"
    ? "agent-fixed-task-diagnostic-pilot"
    : config.mode === "conversation-continuation-projection"
    ? "agent-conversation-continuation-projection-smoke"
    : config.mode === "continuation-projection"
    ? "agent-continuation-projection-smoke"
    : "agent-runtime-projection-smoke";
}

async function writeReport(
  extensionPath: string,
  checkedAt: string,
  report: Record<string, unknown>,
  config: ProjectionSmokeConfig,
): Promise<string> {
  const reportPath = config.reportPath ?? path.join(
    extensionPath,
    "artifacts",
    "agent-runtime-projection-smoke",
    `${config.runId ?? checkedAt.replace(/[:.]/g, "-")}.json`,
  );
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  return reportPath;
}

function sanitizeError(error: unknown): Record<string, unknown> {
  const failure = error as Error & {
    category?: string;
    provider?: string;
    model?: string;
    statusCode?: number;
  };
  return {
    name: failure?.name,
    message: failure?.message ?? String(error),
    category: failure?.category,
    provider: failure?.provider,
    model: failure?.model,
    statusCode: failure?.statusCode,
  };
}

function requireMatch(value: string, pattern: RegExp): void {
  if (!pattern.test(value)) {
    throw new Error(`Expected value to match ${pattern}.`);
  }
}

function requireNoMatch(value: string, pattern: RegExp): void {
  if (pattern.test(value)) {
    throw new Error(`Expected value not to match ${pattern}.`);
  }
}

function subtractOptional(
  left: number | undefined,
  right: number | undefined,
): number | undefined {
  return left !== undefined && right !== undefined ? left - right : undefined;
}

function sumNumbers(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function normalizePositiveInteger(
  value: number | undefined,
  fallback: number,
): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}

function getAgentE2EEnvProfile(provider: string, id: string): ModelProfile | undefined {
  const envProvider = getAgentE2EEnv("PROVIDER");
  const envModel = getAgentE2EEnv("MODEL");
  const endpoint = getAgentE2EEnv("ENDPOINT");

  if (
    envProvider !== provider ||
    envModel !== id ||
    !endpoint ||
    !getAgentE2EEnv("API_KEY")
  ) {
    return undefined;
  }

  return {
    id,
    label: getAgentE2EEnv("LABEL") ?? id,
    provider,
    capabilities: ["chat", "agent", "reasoning", "tool-use"],
    contextWindow: getAgentE2EPositiveInteger("CONTEXT_WINDOW"),
    maxTokens: getAgentE2EPositiveInteger("MAX_TOKENS"),
    timeoutMs: getAgentE2EPositiveInteger("TIMEOUT_MS"),
    status: "available",
    endpoint,
    requestOptions: {
      temperature: getAgentE2ENumber("TEMPERATURE"),
      top_p: getAgentE2ENumber("TOP_P"),
    },
  };
}

function getAgentE2EEnvApiKey(profile: ModelProfile): string | undefined {
  const envProvider = getAgentE2EEnv("PROVIDER");
  const envModel = getAgentE2EEnv("MODEL");
  const apiKey = getAgentE2EEnv("API_KEY");

  return envProvider === profile.provider && envModel === profile.id
    ? apiKey
    : undefined;
}

function getAgentE2EPositiveInteger(name: string): number | undefined {
  const value = Number(getAgentE2EEnv(name));
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

function getAgentE2ENumber(name: string): number | undefined {
  const value = Number(getAgentE2EEnv(name));
  return Number.isFinite(value) ? value : undefined;
}

function getAgentE2EEnv(name: string): string | undefined {
  return process.env[`NAV_AGENT_E2E_${name}`];
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
