// Invoked explicitly with --extensionTestsPath=out/test/navBrainDecisionForcedGap.live.js.
// Runs one prepared forced-gap attempt through the configured Secret Storage
// bridge. Provider reasoning, raw responses and credentials are never persisted.
import * as assert from "assert";
import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { ModelProfile } from "../core/modelRegistry";
import {
  AIChatRequest,
  AIChatResponse,
  AIChatUsage,
  AIProvider,
  AIProviderErrorCategory,
  NativeToolCallingUnsupportedError,
  createAIProviderError,
} from "../providers/aiProvider";
import {
  AIProviderCallTelemetry,
  AIProviderTelemetryCollector,
  AIProviderTelemetrySnapshot,
  createInstrumentedAIProvider,
} from "../providers/providerTelemetry";
import {
  NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
  NavBrainDecisionForcedGapEvaluatorFixture,
  PreparedNavBrainDecisionForcedGapCase,
  buildNavBrainDecisionForcedGapMessages,
  createNavBrainDecisionForcedGapState,
  evaluateNavBrainDecisionForcedGap,
  finalizeNavBrainDecisionForcedGap,
  runNavBrainDecisionForcedGap,
} from "./navBrainDecisionForcedGapHarness";

type DecisionTelemetryPhase = "decision-projection" | "decision-recovery";

interface DecisionExperimentManifest {
  schemaVersion: 1;
  protocolVersion: string;
  evaluatorRevision: number;
  targetId: string;
  batchId: string;
  attemptId: string;
  repetition: number;
  baselineHashes: Record<string, string>;
  expectedFileSet: string[];
  case: Omit<PreparedNavBrainDecisionForcedGapCase, "references"> & {
    references: Array<
      Omit<PreparedNavBrainDecisionForcedGapCase["references"][number], "currentSource">
    >;
  };
  projection: { chars: number; hash: string };
  runtime: {
    version: string;
    evaluatorRevision: number;
    targetId: string;
    provider: string;
    model: string;
    expectedContextWindow?: number;
    allowUnavailableProfile: boolean;
    maxOutputTokens: number;
    callTimeoutMs: number;
    attemptDeadlineMs: number;
    maxProviderCalls: number;
    maxRecoveryCalls: number;
  };
  evaluatorManifestFile: string;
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

export async function run(): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(
    workspace && path.basename(workspace) === "workspace",
    "Open one prepared NavBrain decision-state workspace.",
  );
  const parent = path.dirname(workspace);
  const manifest = JSON.parse(
    await fs.readFile(path.join(parent, "experiment-manifest.json"), "utf8"),
  ) as DecisionExperimentManifest;
  assert.strictEqual(manifest.schemaVersion, 1);
  assert.strictEqual(
    manifest.protocolVersion,
    NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
  );
  assert.strictEqual(manifest.protocolVersion, manifest.runtime.version);
  assert.strictEqual(
    manifest.evaluatorRevision,
    manifest.runtime.evaluatorRevision,
  );
  assert.strictEqual(manifest.targetId, manifest.runtime.targetId);

  const beforeHashes = await fileHashes(workspace);
  assert.deepStrictEqual(beforeHashes, manifest.baselineHashes);
  assert.deepStrictEqual(Object.keys(beforeHashes).sort(), manifest.expectedFileSet);
  const prepared = await materializePreparedCase(workspace, manifest);
  const projection = buildNavBrainDecisionForcedGapMessages(
    prepared,
    createNavBrainDecisionForcedGapState(prepared),
  );
  assert.strictEqual(JSON.stringify(projection).length, manifest.projection.chars);
  assert.strictEqual(canonicalHash(projection), manifest.projection.hash);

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
  const telemetry = new AIProviderTelemetryCollector();
  const provider = createPhaseAwareProvider(
    createConfiguredBridgeProvider(effectiveProfile),
    telemetry,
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
    const result = await runNavBrainDecisionForcedGap({
      provider,
      prepared,
      maxProviderCalls: manifest.runtime.maxProviderCalls,
      signal: controller.signal,
    });
    assert.ok(
      result.metrics.providerCalls <= manifest.runtime.maxProviderCalls,
      "Decision-state run exceeded the frozen provider-call cap.",
    );
    assert.ok(
      result.metrics.recoveryCalls <= manifest.runtime.maxRecoveryCalls ||
        result.metrics.invalidRecoveries > 0,
      "Decision-state run exceeded recovery policy without recording rejection.",
    );

    // Private evaluator data is loaded only after the provider has returned
    // its terminal proposal. It is never present during projection/recovery.
    const evaluator = JSON.parse(
      await fs.readFile(
        path.join(parent, manifest.evaluatorManifestFile),
        "utf8",
      ),
    ) as NavBrainDecisionForcedGapEvaluatorFixture;
    assert.strictEqual(evaluator.protocolVersion, manifest.protocolVersion);
    assert.strictEqual(evaluator.evaluatorRevision, manifest.evaluatorRevision);
    assert.strictEqual(evaluator.caseId, manifest.case.caseId);
    const evaluation = evaluateNavBrainDecisionForcedGap(
      prepared,
      evaluator,
      result,
    );
    const finalDecision = finalizeNavBrainDecisionForcedGap(result, evaluation);
    const afterHashes = await fileHashes(workspace);
    const workspaceUnchanged = JSON.stringify(afterHashes) ===
      JSON.stringify(beforeHashes);
    const providerTelemetry = telemetry.snapshot();
    assert.strictEqual(
      providerTelemetry.totals.calls,
      result.metrics.providerCalls,
      "Telemetry did not classify every decision-state provider call.",
    );
    const usageByPhase = aggregateUsageByPhase(providerTelemetry);
    const completedAt = new Date().toISOString();
    const passed = evaluation.passed &&
      finalDecision.decision.status === "closed" &&
      workspaceUnchanged;
    const summary = {
      schemaVersion: 1,
      protocolVersion: manifest.protocolVersion,
      batchId: manifest.batchId,
      targetId: manifest.targetId,
      status: passed ? "passed" : "failed",
      attemptId: manifest.attemptId,
      caseId: manifest.case.caseId,
      repetition: manifest.repetition,
      timing: { startedAt, completedAt },
      result,
      evaluation,
      finalDecision,
      providerTelemetry,
      usageByPhase,
      workspace: {
        unchanged: workspaceUnchanged,
        beforeHashes,
        afterHashes,
      },
      note:
        "No provider reasoning, raw response, literal recovery source or credential material is persisted. The evaluator was applied only after the terminal proposal.",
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
    assert.strictEqual(workspaceUnchanged, true, "Experiment changed its fixture workspace.");
    assert.strictEqual(evaluation.passed, true, "Private forced-gap evaluation failed.");
    assert.strictEqual(finalDecision.decision.status, "closed");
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
        caseId: manifest.case.caseId,
        repetition: manifest.repetition,
        timing: { startedAt, completedAt },
        providerTelemetry,
        usageByPhase: aggregateUsageByPhase(providerTelemetry),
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

async function materializePreparedCase(
  workspace: string,
  manifest: DecisionExperimentManifest,
): Promise<PreparedNavBrainDecisionForcedGapCase> {
  const references = [];
  for (const reference of manifest.case.references) {
    const currentSource = await fs.readFile(
      path.join(workspace, reference.path),
      "utf8",
    );
    assert.strictEqual(
      sha256(currentSource),
      reference.sourceVersion,
      `Decision reference is stale: ${reference.path}.`,
    );
    references.push({ ...reference, currentSource: currentSource.trim() });
  }
  return { ...manifest.case, references };
}

function createPhaseAwareProvider(
  provider: AIProvider,
  telemetry: AIProviderTelemetryCollector,
): AIProvider {
  const projection = createInstrumentedAIProvider(
    provider,
    telemetry,
    "decision-projection",
  );
  const recovery = createInstrumentedAIProvider(
    provider,
    telemetry,
    "decision-recovery",
  );
  return {
    supportsNativeTools: provider.supportsNativeTools,
    capabilities: provider.capabilities,
    chat: (request) => classifyDecisionRequest(request) === "decision-recovery"
      ? recovery.chat(request)
      : projection.chat(request),
  };
}

export function classifyDecisionRequest(
  request: AIChatRequest,
): DecisionTelemetryPhase {
  return request.messages.some((message) =>
      message.role === "tool" &&
      message.name === "evidence.recoverDecisionSource"
    )
    ? "decision-recovery"
    : "decision-projection";
}

function aggregateUsageByPhase(
  snapshot: AIProviderTelemetrySnapshot,
): Record<DecisionTelemetryPhase, PhaseUsageSummary> {
  return Object.fromEntries(
    (["decision-projection", "decision-recovery"] as const).map((phase) => [
      phase,
      aggregatePhase(snapshot.calls.filter((call) => call.role === phase)),
    ]),
  ) as Record<DecisionTelemetryPhase, PhaseUsageSummary>;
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
      const requestId = `navbrain-decision-${Date.now()}-${++call}`;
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
        throw error;
      } finally {
        request.signal?.removeEventListener("abort", cancel);
      }
    },
  };
}

async function appendIndex(
  parent: string,
  manifest: DecisionExperimentManifest,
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
      caseId: manifest.case.caseId,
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
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await visit(root, absolute, result);
    } else if (entry.isFile()) {
      const relative = path.relative(root, absolute).replace(/\\/g, "/");
      result[relative] = sha256(await fs.readFile(absolute));
    }
  }
}

function canonicalHash(value: unknown): string {
  return sha256(JSON.stringify(value));
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
