// Invoked explicitly with --extensionTestsPath=out/test/selectiveContextExperiment.live.js.
// It reads one prepared attempt and never selects a fallback provider.
import * as assert from "assert";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { execFile } from "child_process";
import { promisify } from "util";
import { buildAgentSubtaskReceipt } from "../core/agent/agentSubtaskReceipts";
import { assessAgentSubtaskCompletion } from "../core/agent/agentSubtaskCompletion";
import { runChildTaskWithVerification } from "../core/agent/agentSubtaskRunner";
import {
  AgentSubtask,
  AgentSubtaskReceipt,
  AgentTaskGraph,
  buildAgentTaskGraphFromChangeSet,
} from "../core/agent/agentSubtasks";
import { summarizeAgentReadTelemetry } from "../core/agent/agentRunTelemetry";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import { AgentChangeSet, AgentTool } from "../core/agent/agentTypes";
import { createDiagnosticsTools } from "../core/agent/tools/diagnosticsTools";
import { createNavBrainTools } from "../core/agent/tools/navBrainTools";
import { createTestTools } from "../core/agent/tools/testTools";
import { createWorkspaceReadTools } from "../core/agent/tools/workspaceReadTools";
import { createWorkspaceWriteTools } from "../core/agent/tools/workspaceWriteTools";
import { ModelProfile } from "../core/modelRegistry";
import { NavBrainIndexer } from "../core/navBrain/navBrainIndexer";
import { NavBrainSearch } from "../core/navBrain/navBrainSearch";
import { NavBrainIndex } from "../core/navBrain/navBrainTypes";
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
  CONTEXT_GAP_TOOL_NAME,
  ContextExpansionCandidate,
  ContextGapDeclaration,
  ContextGapRetrievalHost,
  SelectiveContextVariant,
  createContextGapController,
  createExperimentalPolicyProvider,
  summarizeContextEvidenceTrace,
  wrapToolsForContextObservation,
} from "./selectiveContextExperimentHarness";

import {
  SelectiveContextOperationalChild,
  createSelectiveContextLifecycleTracker,
  summarizeSelectiveContextAttempt,
} from './selectiveContextExperimentMetrics';
import { AgentActivity } from '../core/agent/agentTypes';

interface ExperimentManifest {
  protocolVersion: string;
  attemptId: string;
  task: { id: string; title: string; goal: string };
  variant: SelectiveContextVariant;
  repetition: number;
  graph: Array<{
    id: string;
    operation: "edit";
    writable: string[];
    dependsOn: string[];
  }>;
  writable: string[];
  protected: string[];
  context: {
    packages: Record<string, {
      file: string;
      chars: number;
      bytes: number;
      hash: string;
      focusedPackageHash: string;
    }>;
  };
  runtime: {
    provider: string;
    model: string;
    contextWindow: number;
    maxOutputTokens: number;
    callTimeoutMs: number;
    attemptDeadlineMs: number;
    maxChildSteps: number;
    childRuntimeBudget: AgentSubtask["runtimeBudget"];
    contextManagement: {
      channel: string;
      maxDeclarations: number;
      maxExpansionChars: number;
      maxSourcesPerExpansion: number;
    };
  };
}

export async function run(): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(workspace && path.basename(workspace) === "workspace", "Open one prepared selective-context workspace.");
  const parent = path.dirname(workspace);
  const manifest = JSON.parse(await fs.readFile(path.join(parent, "experiment-manifest.json"), "utf8")) as ExperimentManifest;
  assert.deepStrictEqual([manifest.runtime.provider, manifest.runtime.model], ["deepseek", "deepseek-v4-flash"]);
  assert.ok(["A", "B", "C"].includes(manifest.variant));
  assert.strictEqual(manifest.runtime.contextManagement.channel, CONTEXT_GAP_TOOL_NAME);
  const eventsPath = path.join(parent, "experiment-events.jsonl");
  const activityEvents: Array<Record<string, unknown>> = [];
  const log = async (event: Record<string, unknown>) => {
    if (event.event === 'activity') {
      activityEvents.push(event);
    }
    await fs.appendFile(eventsPath, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
  };
  const extension = vscode.extensions.getExtension("nav.nav");
  assert.ok(extension);
  await extension.activate();
  await promisify(execFile)(process.execPath, [
    path.join(extension.extensionPath, "scripts", "test", "prepare-selective-context-experiment.mjs"),
    "validate-prepared",
    parent,
  ], { timeout: 30_000, windowsHide: true });
  const profile = await vscode.commands.executeCommand<ModelProfile>(
    "nav.internal.agentE2EConfiguredProfile",
    manifest.runtime.provider,
    manifest.runtime.model,
  );
  assert.ok(profile);
  assert.strictEqual(profile.contextWindow, manifest.runtime.contextWindow, "Configured context window diverged from the manifest.");
  assert.strictEqual(profile.maxTokens, manifest.runtime.maxOutputTokens, "Configured output limit diverged from the manifest.");
  assert.strictEqual(profile.timeoutMs, manifest.runtime.callTimeoutMs, "Configured call timeout diverged from the manifest.");
  const telemetry = new AIProviderTelemetryCollector();
  const bridge = createConfiguredBridgeProvider(profile, log);
  const instrumented = createInstrumentedAIProvider(bridge, telemetry, "executor");
  const provider = createExperimentalPolicyProvider(instrumented, manifest.variant);
  const attemptStartedAtMs = Date.now();
  const attemptStartedAt = new Date(attemptStartedAtMs).toISOString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), manifest.runtime.attemptDeadlineMs);
  const childReports: Array<SelectiveContextOperationalChild & Record<string, unknown>> = [];
  const receipts: AgentSubtaskReceipt[] = [];

  try {
    await appendAttemptIndex(parent, manifest, {
      event: 'attempt.started',
      at: attemptStartedAt,
    });
    await log({ event: 'attempt.started', startedAt: attemptStartedAt });
    const graph = buildFixedGraph(manifest);
    const operationsById = new Map(graph.operations.map((operation) => [operation.id, operation]));
    for (const node of manifest.graph) {
      if (!node.dependsOn.every((dependency) => receipts.some((receipt) => receipt.taskId === dependency && receipt.status === "completed"))) {
        throw new Error(`Dependencies are incomplete for ${node.id}.`);
      }
      const task = graph.tasks.find((candidate) => candidate.id === node.id);
      assert.ok(task, `Fixed graph is missing ${node.id}.`);
      const contextPackage = manifest.context.packages[node.id];
      assert.ok(contextPackage, `Manifest is missing the context package for ${node.id}.`);
      const initialContext = await fs.readFile(path.join(parent, contextPackage.file), "utf8");
      assert.strictEqual(initialContext.length, contextPackage.chars);
      if (manifest.variant !== "A") {
        assert.strictEqual(contextPackage.hash, contextPackage.focusedPackageHash, "B/C package must equal its frozen focused hash.");
      }

      const lexicalIndex = await new NavBrainIndexer().indexWorkspace();
      const rawTools = createCommonTools(lexicalIndex);
      const contextGap = manifest.variant === "C"
        ? createContextGapController({
            goal: task.goal,
            initialContext,
            host: createRetrievalHost(rawTools),
            maxDeclarations: manifest.runtime.contextManagement.maxDeclarations,
            maxExpansionChars: manifest.runtime.contextManagement.maxExpansionChars,
            maxSourcesPerExpansion: manifest.runtime.contextManagement.maxSourcesPerExpansion,
          })
        : undefined;
      const commonTools = contextGap
        ? wrapToolsForContextObservation(rawTools, contextGap)
        : rawTools;
      const tools = new AgentToolRegistry([
        ...commonTools,
        ...(contextGap ? [contextGap.tool] : []),
      ]);
      const started = Date.now();
      await log({
        event: "child.start",
        taskId: task.id,
        variant: manifest.variant,
        contextChars: initialContext.length,
        contextHash: contextPackage.hash,
      });
      const child = await runChildTaskWithVerification({
        request: {
          runId: `${manifest.attemptId}-${task.id}`,
          provider,
          tools,
          modelContext: initialContext,
          autonomy: "autoEdit",
          signal: controller.signal,
          verifierPolicy: {
            includeGitDiff: false,
            includeDiagnostics: false,
            includePreview: false,
            includeTests: false,
          },
          onActivity: (activity) => log({ event: "activity", taskId: task.id, ...activity }),
          requestApproval: async (approval) => {
            await log({ event: "approval", taskId: task.id, risk: approval.risk, decision: "approved", source: "isolated experiment workspace" });
            return "approved";
          },
        },
        graph,
        task,
        operationsById,
        receipts,
        maxCorrectionAttempts: 0,
      });
      contextGap?.finalize(child.result.steps);
      const assessment = assessAgentSubtaskCompletion({
        task,
        operationsById,
        result: child.result,
        verification: child.verification,
      });
      const receipt = buildAgentSubtaskReceipt({
        task,
        result: child.result,
        assessment,
        verification: child.verification,
      });
      receipts.push(receipt);
      const lifecycleTracker = createSelectiveContextLifecycleTracker(task.title);
      for (const activity of activityEvents.filter((event) => event.taskId === task.id)) {
        lifecycleTracker.observe(activity as unknown as AgentActivity);
      }
      const contextGapSnapshot = contextGap?.snapshot();
      const readTelemetry = summarizeAgentReadTelemetry(child.result.steps);
      const childReport = {
        taskId: task.id,
        status: child.result.status,
        assessment: assessment.status,
        elapsedMs: Date.now() - started,
        initialContext: {
          chars: contextPackage.chars,
          bytes: contextPackage.bytes,
          hash: contextPackage.hash,
        },
        contextGap: contextGapSnapshot,
        evidenceTrace: summarizeContextEvidenceTrace(child.result.steps),
        readTelemetry,
        runtimeMetrics: child.result.metrics,
        runtimeEvaluation: child.result.evaluation,
        lifecycle: lifecycleTracker.snapshot(),
      };
      childReports.push(childReport);
      await log({ event: "child.end", ...childReport });
      if (assessment.status !== "completed") {
        throw new Error(`Child ${task.id} did not complete: ${assessment.summary}`);
      }
    }

    let verificationError: string | undefined;
    try {
      await promisify(execFile)(process.execPath, [
        path.join(extension.extensionPath, "scripts", "test", "prepare-selective-context-experiment.mjs"),
        "verify",
        parent,
      ], { timeout: 60_000, windowsHide: true });
    } catch (error) {
      verificationError = error instanceof Error ? error.message : String(error);
    }
    const verification = JSON.parse(await fs.readFile(path.join(parent, "verification.json"), "utf8")) as { passed: boolean };
    const summary: Record<string, unknown> = {
      status: verification.passed ? "passed" : "failed",
      attemptId: manifest.attemptId,
      taskId: manifest.task.id,
      variant: manifest.variant,
      repetition: manifest.repetition,
      childReports,
      receipts,
      verification,
      verificationError,
      providerTelemetry: telemetry.snapshot(),
      operationalAggregate: summarizeSelectiveContextAttempt(childReports),
      timing: {
        startedAt: attemptStartedAt,
      },
    };
    summary.status = 'evaluating';
    await fs.writeFile(path.join(parent, "experiment-summary.json"), JSON.stringify(summary, null, 2));
    await promisify(execFile)(process.execPath, [
      path.join(extension.extensionPath, "scripts", "test", "prepare-selective-context-experiment.mjs"),
      "evaluate",
      parent,
    ], { timeout: 30_000, windowsHide: true });
    assert.strictEqual(verification.passed, true, verificationError ?? "External verification failed.");
    const timing = completeAttemptTiming(attemptStartedAt, attemptStartedAtMs);
    summary.status = 'passed';
    summary.timing = timing;
    await writeExperimentSummary(parent, summary);
    await log({ event: 'attempt.finished', status: 'passed', ...timing });
    await appendAttemptIndex(parent, manifest, {
      event: 'attempt.finished',
      at: timing.completedAt,
      status: 'passed',
      timing,
    });
  } catch (error) {
    const timing = completeAttemptTiming(attemptStartedAt, attemptStartedAtMs);
    await log({ event: "attempt.failed", error: error instanceof Error ? error.message : String(error) });
    await fs.writeFile(path.join(parent, "experiment-summary.json"), JSON.stringify({
      status: "failed",
      attemptId: manifest.attemptId,
      taskId: manifest.task.id,
      variant: manifest.variant,
      repetition: manifest.repetition,
      childReports,
      receipts,
      providerTelemetry: telemetry.snapshot(),
      operationalAggregate: summarizeSelectiveContextAttempt(childReports),
      timing,
      error: error instanceof Error ? error.message : String(error),
    }, null, 2));
    await appendAttemptIndex(parent, manifest, {
      event: 'attempt.finished',
      at: timing.completedAt,
      status: 'failed',
      timing,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function completeAttemptTiming(startedAt: string, startedAtMs: number): {
  startedAt: string;
  completedAt: string;
  elapsedMs: number;
} {
  const completedAtMs = Date.now();
  return {
    startedAt,
    completedAt: new Date(completedAtMs).toISOString(),
    elapsedMs: Math.max(0, completedAtMs - startedAtMs),
  };
}

async function writeExperimentSummary(
  parent: string,
  summary: Record<string, unknown>,
): Promise<void> {
  await fs.writeFile(
    path.join(parent, 'experiment-summary.json'),
    JSON.stringify(summary, null, 2),
  );
}

async function appendAttemptIndex(
  parent: string,
  manifest: ExperimentManifest,
  event: Record<string, unknown>,
): Promise<void> {
  const record = {
    schemaVersion: 1,
    protocolVersion: manifest.protocolVersion,
    attemptId: manifest.attemptId,
    taskId: manifest.task.id,
    variant: manifest.variant,
    repetition: manifest.repetition,
    artifactDirectory: path.basename(parent),
    ...event,
  };
  await fs.appendFile(
    path.join(path.dirname(parent), 'attempt-index.jsonl'),
    JSON.stringify(record) + '\n',
    'utf8',
  );
}

function buildFixedGraph(manifest: ExperimentManifest): AgentTaskGraph {
  const operations = manifest.graph.flatMap((node) => node.writable.map((file) => ({
    kind: "edit" as const,
    path: file,
    reason: `${manifest.task.goal} Child ${node.id} owns only ${file}.`,
  })));
  const changeSet: AgentChangeSet = {
    id: `${manifest.attemptId}-fixed-graph`,
    summary: manifest.task.goal,
    operations,
    verification: ["Run the fixture tests and external validator after all fixed children."],
  };
  const built = buildAgentTaskGraphFromChangeSet(changeSet, {
    rootRunId: manifest.attemptId,
    rootGoal: manifest.task.goal,
    contextBudget: {
      contextWindow: manifest.runtime.contextWindow,
      maxOutputTokens: manifest.runtime.maxOutputTokens,
    },
    maxChildSteps: manifest.runtime.maxChildSteps,
    maxArtifactsPerTask: 1,
  });
  assert.strictEqual(built.tasks.length, manifest.graph.length, "Frozen graph and generated operation count diverged.");
  return {
    ...built,
    tasks: built.tasks.map((task, index) => {
      const node = manifest.graph[index];
      assert.ok(node);
      return {
        ...task,
        id: node.id,
        title: `${node.id}: ${node.writable.join(", ")}`,
        goal: `${manifest.task.goal}\nCurrent fixed child: ${node.id}. Edit only: ${node.writable.join(", ")}.`,
        primaryArtifacts: node.writable.map((file) => ({ path: file })),
        writeSet: [...node.writable],
        dependencyIds: [...node.dependsOn],
        requiredContracts: node.dependsOn.map((id) => `${id}.result`),
        exportedContracts: [`${node.id}.result`],
        acceptanceCriteria: [
          `The required edit is completed for ${node.writable.join(", ")}.`,
          "The child reports changed paths, evidence and unresolved issues.",
        ],
        allowedTools: [
          "workspace.readFile",
          "workspace.readRange",
          "workspace.searchText",
          "navbrain.search",
          "workspace.planChanges",
          "workspace.applyPatch",
          ...(manifest.variant === "C" ? [CONTEXT_GAP_TOOL_NAME] : []),
        ],
        contextBudget: {
          contextWindow: manifest.runtime.contextWindow,
          maxOutputTokens: manifest.runtime.maxOutputTokens,
        },
        maxSteps: manifest.runtime.maxChildSteps,
        runtimeBudget: { ...manifest.runtime.childRuntimeBudget },
        status: node.dependsOn.length ? "pending" as const : "ready" as const,
      };
    }),
  };
}

function createCommonTools(index: NavBrainIndex): AgentTool[] {
  const readTools = createWorkspaceReadTools();
  const lexicalSearch = new NavBrainSearch();
  const navBrainTools = createNavBrainTools({
    getReferences: async (query) => {
      const results = lexicalSearch.search(index, query, 8);
      return results.length
        ? [
            "NavBrain lexical references from the isolated experiment workspace:",
            ...results.map((result, resultIndex) =>
              `Context ${resultIndex + 1}: ${result.chunk.relativePath}:${result.chunk.startLine}-${result.chunk.endLine}\n${result.chunk.text.slice(0, 1_400)}`
            ),
          ].join("\n\n")
        : undefined;
    },
  });
  return [
    ...readTools,
    ...navBrainTools,
    ...createWorkspaceWriteTools(),
    ...createTestTools(),
    ...createDiagnosticsTools(),
  ];
}

function createRetrievalHost(tools: AgentTool[]): ContextGapRetrievalHost {
  const search = getTool(tools, "workspace.searchText");
  const read = getTool(tools, "workspace.readFile");
  const navBrain = getTool(tools, "navbrain.search");
  return {
    retrieve: async (declaration, context) => {
      const query = chooseQuery(declaration);
      const paths = new Set(declaration.hints.map(hintedPath).filter((value): value is string => Boolean(value)));
      const lexicalResults = await Promise.all([
        navBrain.execute({ query }, context),
        search.execute({ query, limit: 20 }, context),
      ]);
      const operations: Array<{
        tool: "navbrain.search" | "workspace.searchText" | "workspace.readFile";
        query?: string;
        path?: string;
        isError: boolean;
      }> = [
        { tool: "navbrain.search", query, isError: lexicalResults[0].isError === true },
        { tool: "workspace.searchText", query, isError: lexicalResults[1].isError === true },
      ];
      for (const result of lexicalResults) {
        for (const candidate of parseSearchPaths(result.content)) {paths.add(candidate);}
      }
      const candidates: ContextExpansionCandidate[] = [];
      for (const filePath of [...paths].slice(0, 5)) {
        const result = await read.execute({ path: filePath, maxChars: 6_000 }, context);
        operations.push({ tool: "workspace.readFile", path: filePath, isError: result.isError === true });
        const resultPath = typeof result.metadata?.path === "string" ? result.metadata.path : filePath;
        const sha256 = typeof result.metadata?.sha256 === "string" ? result.metadata.sha256 : undefined;
        if (!result.isError && sha256) {
          candidates.push({ path: resultPath, sha256, content: result.content });
        }
      }
      return { query, candidates, operations };
    },
  };
}

function chooseQuery(declaration: ContextGapDeclaration): string {
  const symbolic = declaration.hints.find((hint) => !hintedPath(hint));
  return symbolic ?? declaration.question;
}

function hintedPath(value: string): string | undefined {
  const candidate = value.split("#", 1)[0]?.trim().replace(/\\/g, "/");
  return candidate && /(?:^|\/)[a-z0-9_.-]+\.[a-z0-9]+$/i.test(candidate)
    ? candidate
    : undefined;
}

function parseSearchPaths(content: string): string[] {
  const paths = new Set<string>();
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^([^:\r\n]+):\d+:/);
    if (match?.[1]) {paths.add(match[1]);}
  }
  return [...paths];
}

function getTool(tools: AgentTool[], name: string): AgentTool {
  const tool = tools.find((candidate) => candidate.name === name);
  assert.ok(tool, `Missing experimental tool: ${name}.`);
  return tool;
}

function createConfiguredBridgeProvider(
  profile: ModelProfile,
  log: (event: Record<string, unknown>) => Promise<void>,
): AIProvider {
  let call = 0;
  return {
    supportsNativeTools: true,
    capabilities: { nativeTools: true, cancellation: true, usageMetrics: true },
    chat: async (request) => {
      const requestId = `selective-context-${Date.now()}-${++call}`;
      const cancel = () => { void vscode.commands.executeCommand("nav.internal.agentE2ECancel", requestId); };
      request.signal?.addEventListener("abort", cancel, { once: true });
      const started = Date.now();
      await log({ event: "provider.start", requestId, toolCount: request.tools?.length ?? 0 });
      try {
        const response = await vscode.commands.executeCommand<AIChatResponse>("nav.internal.agentE2ECloudChat", {
          requestId,
          profile,
          request: { ...request, signal: undefined },
        });
        assert.ok(response);
        await log({ event: "provider.end", requestId, elapsedMs: Date.now() - started, usage: response.usage, toolNames: response.toolCalls?.map((tool) => tool.name) });
        return response;
      } catch (error) {
        const failure = error as Error & {
          category?: AIProviderErrorCategory;
          provider?: string;
          model?: string;
          statusCode?: number;
          retryAfterMs?: number;
          cause?: Error;
        };
        await log({ event: "provider.failed", requestId, elapsedMs: Date.now() - started, error: failure.message });
        if (failure.name === "NativeToolCallingUnsupportedError") {
          throw new NativeToolCallingUnsupportedError(failure.message, { cause: error });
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
