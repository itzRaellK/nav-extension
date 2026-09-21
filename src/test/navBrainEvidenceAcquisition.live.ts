// Invoked explicitly with --extensionTestsPath=out/test/navBrainEvidenceAcquisition.live.js.
// It runs one prepared attempt, uses the configured Secret Storage bridge and
// never places evaluator-only requirements in a model request.
import * as assert from "assert";
import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { ModelProfile } from "../core/modelRegistry";
import { getSnippet } from "../core/navBrain/navBrainText";
import {
  AIChatResponse,
  AIProvider,
  AIProviderErrorCategory,
  NativeToolCallingUnsupportedError,
  createAIProviderError,
} from "../providers/aiProvider";
import {
  AIProviderTelemetryCollector,
  createInstrumentedAIProvider,
} from "../providers/providerTelemetry";
import {
  NavBrainEvidenceCandidate,
  NavBrainEvidenceVariant,
  PreparedNavBrainEvidenceCase,
  evaluateNavBrainEvidenceRun,
  runNavBrainEvidenceSession,
} from "./navBrainEvidenceAcquisitionHarness";

interface ExperimentManifest {
  schemaVersion: 1;
  protocolVersion: string;
  batchId: string;
  targetId: string;
  attemptId: string;
  case: { id: string; query: string; question: string };
  variant: NavBrainEvidenceVariant;
  repetition: number;
  baselineHashes: Record<string, string>;
  expectedFileSet: string[];
  sourceSetFingerprint: string;
  candidates: Array<Omit<NavBrainEvidenceCandidate, "content">>;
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
    maxCandidateReads: number;
    maxCharsPerSnippet: number;
  };
  evaluatorManifestFile: string;
}

interface EvaluatorManifest {
  schemaVersion: 1;
  protocolVersion: string;
  caseId: string;
  requiredPaths: string[];
  answerAssertions: Array<{ id: string; patterns: string[] }>;
}

export async function run(): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(
    workspace && path.basename(workspace) === "workspace",
    "Open one prepared NavBrain evidence workspace.",
  );
  const parent = path.dirname(workspace);
  const manifest = JSON.parse(
    await fs.readFile(path.join(parent, "experiment-manifest.json"), "utf8"),
  ) as ExperimentManifest;
  assert.strictEqual(manifest.schemaVersion, 1);
  assert.strictEqual(manifest.protocolVersion, manifest.runtime.version);
  assert.strictEqual(manifest.targetId, manifest.runtime.targetId);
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
    variant: manifest.variant,
    sourceSetFingerprint: manifest.sourceSetFingerprint,
    initialContext,
    candidates,
    requiredPaths: [],
    answerAssertions: [],
  };
  const telemetry = new AIProviderTelemetryCollector();
  const provider = createInstrumentedAIProvider(
    createConfiguredBridgeProvider(effectiveProfile),
    telemetry,
    "navbrain-evidence",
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
    const session = await runNavBrainEvidenceSession({
      provider,
      prepared,
      maxProviderCalls: manifest.runtime.maxProviderCalls,
      maxCandidateReads: manifest.runtime.maxCandidateReads,
      signal: controller.signal,
    });
    const afterHashes = await fileHashes(workspace);
    const evaluator = JSON.parse(
      await fs.readFile(
        path.join(parent, manifest.evaluatorManifestFile),
        "utf8",
      ),
    ) as EvaluatorManifest;
    assert.strictEqual(evaluator.caseId, manifest.case.id);
    const evaluation = evaluateNavBrainEvidenceRun(
      {
        ...prepared,
        requiredPaths: evaluator.requiredPaths,
        answerAssertions: evaluator.answerAssertions,
      },
      session,
    );
    const workspaceUnchanged = JSON.stringify(afterHashes) ===
      JSON.stringify(beforeHashes);
    const completedAt = new Date().toISOString();
    const passed = evaluation.passed && workspaceUnchanged;
    const summary = {
      schemaVersion: 1,
      protocolVersion: manifest.protocolVersion,
      batchId: manifest.batchId,
      targetId: manifest.targetId,
      status: passed ? "passed" : "failed",
      attemptId: manifest.attemptId,
      caseId: manifest.case.id,
      variant: manifest.variant,
      repetition: manifest.repetition,
      timing: { startedAt, completedAt },
      session,
      evaluation,
      providerTelemetry: telemetry.snapshot(),
      workspace: {
        unchanged: workspaceUnchanged,
        beforeHashes,
        afterHashes,
      },
      note: "No model reasoning or credential material is persisted.",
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
    assert.strictEqual(evaluation.passed, true, "Evidence answer failed the frozen evaluator.");
  } catch (error) {
    const completedAt = new Date().toISOString();
    const summaryPath = path.join(parent, "experiment-summary.json");
    try {
      await fs.access(summaryPath);
    } catch {
      await fs.writeFile(summaryPath, JSON.stringify({
        schemaVersion: 1,
        protocolVersion: manifest.protocolVersion,
        batchId: manifest.batchId,
        targetId: manifest.targetId,
        status: "failed",
        attemptId: manifest.attemptId,
        caseId: manifest.case.id,
        variant: manifest.variant,
        repetition: manifest.repetition,
        timing: { startedAt, completedAt },
        providerTelemetry: telemetry.snapshot(),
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

async function materializeCandidates(
  workspace: string,
  manifest: ExperimentManifest,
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

function createConfiguredBridgeProvider(profile: ModelProfile): AIProvider {
  let call = 0;
  return {
    supportsNativeTools: true,
    capabilities: { nativeTools: true, cancellation: true, usageMetrics: true },
    chat: async (request) => {
      const requestId = `navbrain-evidence-${Date.now()}-${++call}`;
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
  manifest: ExperimentManifest,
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
      variant: manifest.variant,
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
