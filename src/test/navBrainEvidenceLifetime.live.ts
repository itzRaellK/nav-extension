// Invoked explicitly with --extensionTestsPath=out/test/navBrainEvidenceLifetime.live.js.
// It runs one prepared lifetime attempt through the configured Secret Storage
// bridge and persists telemetry only; provider reasoning and credentials are not
// written to experiment artifacts.
import * as assert from "assert";
import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { ModelProfile } from "../core/modelRegistry";
import { getSnippet } from "../core/navBrain/navBrainText";
import {
  AIChatRequest,
  AIChatResponse,
  AIChatUsage,
  AIProvider,
  AIProviderErrorCategory,
  NativeToolCallingUnsupportedError,
  createAIProviderError,
  isAIProviderError,
  normalizeOpenAICompatibleError,
} from "../providers/aiProvider";
import {
  AIProviderCallTelemetry,
  AIProviderTelemetryCollector,
  AIProviderTelemetrySnapshot,
  createInstrumentedAIProvider,
} from "../providers/providerTelemetry";
import {
  NavBrainEvidenceCandidate,
  PreparedNavBrainEvidenceCase,
} from "./navBrainEvidenceAcquisitionHarness";
import {
  NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL,
  NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL,
  NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL,
  NavBrainEvidenceAcquisitionNotAcceptedError,
  NavBrainEvidenceLifetimeProtocol,
  NavBrainEvidenceLifetimeBranch,
  NavBrainEvidenceLifetimeFollowUp,
  NavBrainEvidenceRecoveryToolMode,
  runNavBrainEvidenceLifetimeFork,
} from "./navBrainEvidenceLifetimeHarness";
import {
  NavBrainAdaptiveEvidenceLiveConfig,
  createNavBrainAdaptiveEvidenceRecoveryController,
} from "./navBrainAdaptiveEvidenceLiveHarness";

type LifetimeTelemetryPhase =
  | "acquisition"
  | "raw-replay"
  | "checkpoint-projection"
  | "recovery";

interface LifetimeExperimentManifest {
  schemaVersion: 1;
  protocolVersion: string;
  evaluatorRevision: number;
  checkpointRevision: number;
  batchId: string;
  targetId: string;
  attemptId: string;
  evidenceRegime: "dense" | "sparse";
  case: { id: string; query: string; question: string };
  followUp: { id: string; question: string };
  repetition: number;
  order: {
    taskOrder: string[];
    ordinalWithinRepetition: number;
    branchOrder: [NavBrainEvidenceLifetimeBranch, NavBrainEvidenceLifetimeBranch];
  };
  baselineHashes: Record<string, string>;
  expectedFileSet: string[];
  sourceSetFingerprint: string;
  candidates: Array<Omit<NavBrainEvidenceCandidate, "content">>;
  selectionBaseline: {
    candidateCount: number;
    materialSourceCount: number;
    locatorChars: number;
    fullSnippetChars: number;
    initialCharacterReduction: number;
  };
  context: { file: string; chars: number; bytes: number; hash: string };
  runtime: {
    version: string;
    targetId: string;
    provider: string;
    model: string;
    expectedContextWindow?: number;
    allowUnavailableProfile: boolean;
    maxOutputTokens: number;
    callTimeoutMs: number;
    attemptDeadlineMs: number;
    maxProviderCalls: number;
    maxProviderAttempts?: number;
    maxAcquisitionCalls: number;
    maxBranchCalls: number;
    maxCandidateReads: number;
    maxCharsPerSnippet: number;
    checkpointRecoveryToolMode?: NavBrainEvidenceRecoveryToolMode;
    evaluatorRevision: number;
    checkpointRevision: number;
    adaptivePolicy?: Omit<
      NavBrainAdaptiveEvidenceLiveConfig,
      "locatorChars" | "estimatedSnippetChars" | "maximumRecoveries"
    > & {
      profileHash: string;
    };
    transientRetry?: LifetimeTransientRetryPolicy;
  };
  evaluatorManifestFile: string;
}

interface LifetimeEvaluatorManifest {
  schemaVersion: 1;
  protocolVersion: string;
  evaluatorRevision: number;
  caseId: string;
  acquisition: {
    requiredPaths: string[];
    answerAssertions: Array<{ id: string; patterns: string[] }>;
  };
  followUp: {
    requiredPaths: string[];
    requiredRecoveryPaths: string[];
    answerAssertions: Array<{ id: string; patterns: string[] }>;
  };
}

interface PhaseUsageSummary {
  calls: number;
  requestChars: number;
  responseChars: number;
  providerDurationMs: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  cacheMissInputTokens?: number;
  reasoningTokens?: number;
}

export interface LifetimeTransientRetryPolicy {
  maxRetriesPerCall: number;
  retryableCategories: AIProviderErrorCategory[];
  retryDelayMs: number;
}

export interface LifetimeTransientRetryRecord {
  logicalCall: number;
  attempt: number;
  phase: LifetimeTelemetryPhase;
  category: AIProviderErrorCategory | "unknown";
  message: string;
  retrying: boolean;
  at: string;
}

export interface LifetimeTransientRetryAudit {
  policy?: LifetimeTransientRetryPolicy;
  logicalCalls: number;
  physicalAttempts: number;
  retries: number;
  records: LifetimeTransientRetryRecord[];
}

export async function run(): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(
    workspace && path.basename(workspace) === "workspace",
    "Open one prepared NavBrain lifetime workspace.",
  );
  const parent = path.dirname(workspace);
  const manifest = JSON.parse(
    await fs.readFile(path.join(parent, "experiment-manifest.json"), "utf8"),
  ) as LifetimeExperimentManifest;
  const evaluator = JSON.parse(
    await fs.readFile(
      path.join(parent, manifest.evaluatorManifestFile),
      "utf8",
    ),
  ) as LifetimeEvaluatorManifest;
  assert.strictEqual(manifest.schemaVersion, 1);
  assert.ok(
    manifest.protocolVersion === NAVBRAIN_EVIDENCE_LIFETIME_PROTOCOL ||
      manifest.protocolVersion === NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL ||
      manifest.protocolVersion === NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL,
    "Unknown evidence lifetime protocol.",
  );
  assert.strictEqual(manifest.protocolVersion, manifest.runtime.version);
  assert.strictEqual(
    manifest.evaluatorRevision,
    manifest.runtime.evaluatorRevision,
  );
  assert.strictEqual(
    manifest.checkpointRevision,
    manifest.runtime.checkpointRevision,
  );
  assert.strictEqual(manifest.targetId, manifest.runtime.targetId);
  if (manifest.protocolVersion === NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL) {
    assert.ok(manifest.runtime.adaptivePolicy);
    assert.ok(
      manifest.runtime.checkpointRecoveryToolMode === undefined ||
        manifest.runtime.checkpointRecoveryToolMode === "auto" ||
        manifest.runtime.checkpointRecoveryToolMode ===
          "disabled-when-sufficient",
      "Unknown checkpoint recovery tool mode.",
    );
    assert.strictEqual(
      sha256(canonicalJson(manifest.runtime.adaptivePolicy.profile)),
      manifest.runtime.adaptivePolicy.profileHash,
      "Adaptive provider profile hash is stale.",
    );
  } else {
    assert.strictEqual(manifest.runtime.adaptivePolicy, undefined);
  }
  assert.strictEqual(evaluator.protocolVersion, manifest.protocolVersion);
  assert.strictEqual(
    evaluator.evaluatorRevision,
    manifest.evaluatorRevision,
  );
  assert.strictEqual(evaluator.caseId, manifest.case.id);

  const initialContext = await fs.readFile(
    path.join(parent, manifest.context.file),
    "utf8",
  );
  assert.strictEqual(initialContext.length, manifest.context.chars);
  assert.strictEqual(Buffer.byteLength(initialContext), manifest.context.bytes);
  assert.strictEqual(sha256(initialContext), manifest.context.hash);
  const beforeHashes = await fileHashes(workspace);
  assert.deepStrictEqual(beforeHashes, manifest.baselineHashes);

  const extension = vscode.extensions.getExtension("nav.nav");
  assert.ok(extension, "Nav extension is not available in the test host.");
  await extension.activate();
  const profile = await vscode.commands.executeCommand<ModelProfile>(
    "nav.internal.agentE2EConfiguredProfile",
    manifest.runtime.provider,
    manifest.runtime.model,
    manifest.runtime.allowUnavailableProfile,
  );
  assert.ok(profile, "The frozen provider profile is unavailable.");
  assert.ok(
    profile.capabilities.includes("tool-use"),
    "The frozen provider profile does not declare tool-use capability.",
  );
  if (manifest.runtime.expectedContextWindow !== undefined) {
    assert.strictEqual(
      profile.contextWindow,
      manifest.runtime.expectedContextWindow,
    );
  }
  const effectiveProfile: ModelProfile = {
    ...profile,
    maxTokens: manifest.runtime.maxOutputTokens,
    timeoutMs: manifest.runtime.callTimeoutMs,
  };
  const candidates = await materializeCandidates(workspace, manifest);
  const prepared: PreparedNavBrainEvidenceCase = {
    schemaVersion: 1,
    caseId: manifest.case.id,
    query: manifest.case.query,
    question: manifest.case.question,
    variant: "locators",
    sourceSetFingerprint: manifest.sourceSetFingerprint,
    initialContext,
    candidates,
    requiredPaths: evaluator.acquisition.requiredPaths,
    answerAssertions: evaluator.acquisition.answerAssertions,
  };
  const followUp: NavBrainEvidenceLifetimeFollowUp = {
    id: manifest.followUp.id,
    question: manifest.followUp.question,
    requiredPaths: evaluator.followUp.requiredPaths,
    requiredRecoveryPaths: evaluator.followUp.requiredRecoveryPaths,
    answerAssertions: evaluator.followUp.answerAssertions,
  };
  const telemetry = new AIProviderTelemetryCollector();
  const retryAudit = createLifetimeTransientRetryAudit(
    manifest.runtime.transientRetry,
  );
  const provider = createTransientRetryingProvider(
    createPhaseAwareProvider(
      createConfiguredBridgeProvider(effectiveProfile),
      telemetry,
    ),
    manifest.runtime.transientRetry,
    retryAudit,
  );
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    manifest.runtime.attemptDeadlineMs,
  );
  const startedAt = new Date().toISOString();

  try {
    await appendIndex(parent, manifest, {
      event: "attempt.started",
      at: startedAt,
    });
    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      followUp,
      protocolVersion: manifest.protocolVersion as NavBrainEvidenceLifetimeProtocol,
      branchOrder: manifest.order.branchOrder,
      maxAcquisitionCalls: manifest.runtime.maxAcquisitionCalls,
      maxCandidateReads: manifest.runtime.maxCandidateReads,
      maxBranchCalls: manifest.runtime.maxBranchCalls,
      checkpointRecoveryToolMode:
        manifest.runtime.checkpointRecoveryToolMode ?? "auto",
      recoveryController: manifest.runtime.adaptivePolicy
        ? createNavBrainAdaptiveEvidenceRecoveryController({
          ...manifest.runtime.adaptivePolicy,
          locatorChars: manifest.selectionBaseline.locatorChars,
          estimatedSnippetChars: manifest.selectionBaseline.fullSnippetChars,
          maximumRecoveries: manifest.runtime.maxCandidateReads,
        })
        : undefined,
      signal: controller.signal,
    });
    assert.ok(
      result.providerCalls <= manifest.runtime.maxProviderCalls,
      "Lifetime fork exceeded the frozen provider-call cap.",
    );
    assert.ok(
      result.rawReplay.providerCalls <= manifest.runtime.maxBranchCalls &&
        result.checkpointProjection.providerCalls <=
          manifest.runtime.maxBranchCalls,
      "A lifetime branch exceeded its frozen provider-call cap.",
    );
    const afterHashes = await fileHashes(workspace);
    const workspaceUnchanged = JSON.stringify(afterHashes) ===
      JSON.stringify(beforeHashes);
    const completedAt = new Date().toISOString();
    const passed = result.phaseOne.evaluation.passed &&
      result.rawReplay.evaluation.passed &&
      result.checkpointProjection.evaluation.passed &&
      workspaceUnchanged;
    const providerTelemetry = telemetry.snapshot();
    const maxProviderAttempts = manifest.runtime.maxProviderAttempts ??
      manifest.runtime.maxProviderCalls;
    const terminalFailedLogicalCalls = new Set(
      retryAudit.records
        .filter((record) => !record.retrying)
        .map((record) => record.logicalCall),
    ).size;
    assert.ok(
      providerTelemetry.totals.calls <= maxProviderAttempts,
      "Lifetime fork exceeded the frozen provider-attempt cap.",
    );
    assert.strictEqual(
      providerTelemetry.totals.completedCalls + terminalFailedLogicalCalls,
      result.providerCalls,
      "Completed phase telemetry did not match lifetime logical provider calls.",
    );
    assert.strictEqual(
      providerTelemetry.totals.failedCalls,
      retryAudit.records.length,
      "Transient retry audit did not account for every failed provider attempt.",
    );
    const usageByPhase = aggregateUsageByPhase(providerTelemetry);
    assert.strictEqual(
      Object.values(usageByPhase).reduce(
        (total, phase) => total + phase.calls,
        0,
      ),
      providerTelemetry.totals.calls,
      "Phase usage totals do not match provider attempts.",
    );
    const summary = {
      schemaVersion: 1,
      protocolVersion: manifest.protocolVersion,
      batchId: manifest.batchId,
      targetId: manifest.targetId,
      status: passed ? "passed" : "failed",
      attemptId: manifest.attemptId,
      caseId: manifest.case.id,
      repetition: manifest.repetition,
      branchOrder: manifest.order.branchOrder,
      timing: { startedAt, completedAt },
      result,
      providerTelemetry,
      transientRetry: retryAudit,
      usageByPhase,
      workspace: {
        unchanged: workspaceUnchanged,
        beforeHashes,
        afterHashes,
      },
      note:
        "No provider reasoning, raw provider response or credential material is persisted. Literal recovery output remains transient inside the harness.",
    };
    await fs.writeFile(
      path.join(parent, "experiment-summary.json"),
      JSON.stringify(summary, null, 2),
    );
    await appendIndex(parent, manifest, {
      event: "attempt.finished",
      at: completedAt,
      status: summary.status,
    });
    assert.strictEqual(
      workspaceUnchanged,
      true,
      "Experiment changed its fixture workspace.",
    );
    assert.strictEqual(
      result.phaseOne.evaluation.passed,
      true,
      "Acquisition failed the frozen evaluator.",
    );
    assert.strictEqual(
      result.rawReplay.evaluation.passed,
      true,
      "Raw replay failed the frozen follow-up evaluator.",
    );
    assert.strictEqual(
      result.checkpointProjection.evaluation.passed,
      true,
      "Checkpoint projection failed the frozen follow-up evaluator.",
    );
  } catch (error) {
    const completedAt = new Date().toISOString();
    const summaryPath = path.join(parent, "experiment-summary.json");
    try {
      await fs.access(summaryPath);
    } catch {
      const providerTelemetry = telemetry.snapshot();
      await fs.writeFile(summaryPath, JSON.stringify({
        schemaVersion: 1,
        protocolVersion: manifest.protocolVersion,
        batchId: manifest.batchId,
        targetId: manifest.targetId,
        status: "failed",
        attemptId: manifest.attemptId,
        caseId: manifest.case.id,
        repetition: manifest.repetition,
        branchOrder: manifest.order.branchOrder,
        timing: { startedAt, completedAt },
        providerTelemetry,
        transientRetry: retryAudit,
        usageByPhase: aggregateUsageByPhase(providerTelemetry),
        acquisitionFailure: error instanceof
            NavBrainEvidenceAcquisitionNotAcceptedError
          ? {
            run: error.phaseOneRun,
            evaluation: error.phaseOneEvaluation,
          }
          : undefined,
        error: error instanceof Error ? error.message : String(error),
      }, null, 2));
      await appendIndex(parent, manifest, {
        event: "attempt.finished",
        at: completedAt,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value);
}

async function materializeCandidates(
  workspace: string,
  manifest: LifetimeExperimentManifest,
): Promise<NavBrainEvidenceCandidate[]> {
  const result: NavBrainEvidenceCandidate[] = [];
  for (const candidate of manifest.candidates) {
    const content = await fs.readFile(
      path.join(workspace, candidate.relativePath),
      "utf8",
    );
    assert.strictEqual(
      sha256(content),
      candidate.sourceVersion,
      `Candidate source version is stale: ${candidate.relativePath}.`,
    );
    result.push({
      ...candidate,
      content: getSnippet(content.trim(), manifest.runtime.maxCharsPerSnippet),
    });
  }
  return result;
}

function createPhaseAwareProvider(
  provider: AIProvider,
  telemetry: AIProviderTelemetryCollector,
): AIProvider {
  const phases: LifetimeTelemetryPhase[] = [
    "acquisition",
    "raw-replay",
    "checkpoint-projection",
    "recovery",
  ];
  const instruments = new Map(
    phases.map((phase) => [
      phase,
      createInstrumentedAIProvider(provider, telemetry, phase),
    ]),
  );
  return {
    supportsNativeTools: provider.supportsNativeTools,
    capabilities: provider.capabilities,
    chat: (request) => {
      const phase = classifyLifetimeRequest(request);
      const instrumented = instruments.get(phase);
      assert.ok(instrumented);
      return instrumented.chat(request);
    },
  };
}

export function createLifetimeTransientRetryAudit(
  policy?: LifetimeTransientRetryPolicy,
): LifetimeTransientRetryAudit {
  return {
    policy: policy
      ? {
        maxRetriesPerCall: policy.maxRetriesPerCall,
        retryableCategories: [...policy.retryableCategories],
        retryDelayMs: policy.retryDelayMs,
      }
      : undefined,
    logicalCalls: 0,
    physicalAttempts: 0,
    retries: 0,
    records: [],
  };
}

export function createTransientRetryingProvider(
  provider: AIProvider,
  policy: LifetimeTransientRetryPolicy | undefined,
  audit = createLifetimeTransientRetryAudit(policy),
): AIProvider {
  const normalizedPolicy = normalizeTransientRetryPolicy(policy);
  return {
    supportsNativeTools: provider.supportsNativeTools,
    capabilities: provider.capabilities,
    chat: async (request) => {
      audit.logicalCalls += 1;
      const logicalCall = audit.logicalCalls;
      let attempt = 0;

      while (true) {
        attempt += 1;
        audit.physicalAttempts += 1;
        try {
          return await provider.chat(request);
        } catch (error) {
          if (request.signal?.aborted) {
            throw error;
          }
          const category = isAIProviderError(error)
            ? error.category
            : "unknown";
          const retrying = Boolean(
            normalizedPolicy &&
              attempt <= normalizedPolicy.maxRetriesPerCall &&
              normalizedPolicy.retryableCategories.has(category),
          );
          audit.records.push({
            logicalCall,
            attempt,
            phase: classifyLifetimeRequest(request),
            category,
            message: error instanceof Error ? error.message : String(error),
            retrying,
            at: new Date().toISOString(),
          });

          if (!retrying || !normalizedPolicy) {
            throw error;
          }

          audit.retries += 1;
          await delayTransientRetry(
            normalizedPolicy.retryDelayMs,
            request.signal,
          );
        }
      }
    },
  };
}

function normalizeTransientRetryPolicy(
  policy: LifetimeTransientRetryPolicy | undefined,
): {
  maxRetriesPerCall: number;
  retryableCategories: Set<AIProviderErrorCategory | "unknown">;
  retryDelayMs: number;
} | undefined {
  if (!policy || policy.maxRetriesPerCall <= 0) {
    return undefined;
  }
  return {
    maxRetriesPerCall: Math.max(0, Math.floor(policy.maxRetriesPerCall)),
    retryableCategories: new Set(policy.retryableCategories),
    retryDelayMs: Math.max(0, Math.floor(policy.retryDelayMs)),
  };
}

async function delayTransientRetry(
  ms: number,
  signal?: AbortSignal,
): Promise<void> {
  if (ms <= 0) {
    return;
  }
  if (signal?.aborted) {
    throw createAIProviderError({
      category: "canceled",
      message: "Request canceled.",
    });
  }
  await new Promise<void>((resolve, reject) => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
      signal?.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      cleanup();
      reject(createAIProviderError({
        category: "canceled",
        message: "Request canceled.",
      }));
    };
    timeout = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

export function classifyLifetimeRequest(
  request: AIChatRequest,
): LifetimeTelemetryPhase {
  const hasCheckpointSystem = request.messages.some((message) =>
    message.role === "system" &&
    message.content.includes("Continue from the supplied evidence checkpoint.")
  );
  if (hasCheckpointSystem) {
    return request.messages.some((message) =>
        message.role === "tool" &&
        message.name === "evidence.recoverSources"
      )
      ? "recovery"
      : "checkpoint-projection";
  }
  return request.messages.some((message) =>
      message.role === "user" &&
      message.content.includes("Follow-up decision (")
    )
    ? "raw-replay"
    : "acquisition";
}

export function aggregateUsageByPhase(
  snapshot: AIProviderTelemetrySnapshot,
): Record<LifetimeTelemetryPhase, PhaseUsageSummary> {
  return Object.fromEntries(
    ([
      "acquisition",
      "raw-replay",
      "checkpoint-projection",
      "recovery",
    ] as LifetimeTelemetryPhase[]).map((phase) => [
      phase,
      aggregatePhase(snapshot.calls.filter((call) => call.role === phase)),
    ]),
  ) as Record<LifetimeTelemetryPhase, PhaseUsageSummary>;
}

function aggregatePhase(calls: AIProviderCallTelemetry[]): PhaseUsageSummary {
  const result: PhaseUsageSummary = {
    calls: calls.length,
    requestChars: sum(calls.map((call) => call.requestChars)),
    responseChars: sum(calls.map((call) => call.responseChars ?? 0)),
    providerDurationMs: sum(calls.map((call) => call.durationMs)),
  };
  for (const key of [
    "inputTokens",
    "outputTokens",
    "totalTokens",
    "cachedInputTokens",
    "cacheMissInputTokens",
    "reasoningTokens",
  ] as const satisfies ReadonlyArray<keyof AIChatUsage>) {
    const values = calls.map((call) => call.usage?.[key]);
    if (!calls.length) {
      result[key] = 0;
    } else if (values.every((value): value is number => value !== undefined)) {
      result[key] = sum(values);
    }
  }
  return result;
}

function createConfiguredBridgeProvider(profile: ModelProfile): AIProvider {
  let call = 0;
  return {
    supportsNativeTools: true,
    capabilities: { nativeTools: true, cancellation: true, usageMetrics: true },
    chat: async (request) => {
      const requestId = `navbrain-lifetime-${Date.now()}-${++call}`;
      const cancel = () => {
        void vscode.commands.executeCommand(
          "nav.internal.agentE2ECancel",
          requestId,
        );
      };
      request.signal?.addEventListener("abort", cancel, { once: true });
      try {
        const response = await vscode.commands.executeCommand<AIChatResponse>(
          "nav.internal.agentE2ECloudChat",
          {
            requestId,
            profile,
            request: { ...request, signal: undefined },
          },
        );
        assert.ok(response);
        return response;
      } catch (error) {
        const failure = error as Error & {
          category?: AIProviderErrorCategory;
          provider?: string;
          model?: string;
          statusCode?: number;
          retryAfterMs?: number;
        };
        if (failure.name === "NativeToolCallingUnsupportedError") {
          throw new NativeToolCallingUnsupportedError(failure.message, {
            cause: error,
          });
        }
        if (failure.category) {
          throw createAIProviderError({
            category: failure.category,
            message: failure.message,
            provider: failure.provider,
            model: failure.model,
            statusCode: failure.statusCode,
            retryAfterMs: failure.retryAfterMs,
            cause: error,
          });
        }
        throw normalizeOpenAICompatibleError(error, {
          provider: profile.provider,
          model: profile.id,
          label: profile.label,
          timeoutMs: profile.timeoutMs ?? 120_000,
        });
      } finally {
        request.signal?.removeEventListener("abort", cancel);
      }
    },
  };
}

async function appendIndex(
  parent: string,
  manifest: LifetimeExperimentManifest,
  event: Record<string, unknown>,
): Promise<void> {
  await fs.appendFile(
    path.join(path.dirname(parent), "attempt-index.jsonl"),
    `${JSON.stringify({
      schemaVersion: 1,
      protocolVersion: manifest.protocolVersion,
      batchId: manifest.batchId,
      targetId: manifest.targetId,
      attemptId: manifest.attemptId,
      caseId: manifest.case.id,
      repetition: manifest.repetition,
      artifactDirectory: path.basename(parent),
      ...event,
    })}\n`,
    "utf8",
  );
}

async function fileHashes(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  await visit(root, root, result);
  return Object.fromEntries(
    Object.entries(result).sort(([left], [right]) => left.localeCompare(right)),
  );
}

async function visit(
  root: string,
  current: string,
  result: Record<string, string>,
): Promise<void> {
  for (const entry of await fs.readdir(current, { withFileTypes: true })) {
    const absolutePath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await visit(root, absolutePath, result);
    } else if (entry.isFile()) {
      const relativePath = path.relative(root, absolutePath).replace(/\\/g, "/");
      result[relativePath] = sha256(await fs.readFile(absolutePath));
    }
  }
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
