// Invoked explicitly with --extensionTestsPath=out/test/configuredAgent.live.js.
// Uses the host's saved model/key; never exports credentials or selects fallbacks.
import * as vscode from "vscode";
import * as assert from "assert";
import * as fs from "fs/promises";
import * as path from "path";
import { createHash } from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import { AgentConversationRunner } from "../core/agent/agentConversationRunner";
import { summarizeAgentReadTelemetry } from "../core/agent/agentRunTelemetry";
import { runChildTaskWithVerification } from "../core/agent/agentSubtaskRunner";
import { assessAgentSubtaskCompletion } from "../core/agent/agentSubtaskCompletion";
import { buildAgentTaskGraphFromChangeSet } from "../core/agent/agentSubtasks";
import { getAdaptiveChildContextBudget, getAdaptiveChildStepBudget } from "../core/agent/agentSubtaskBudget";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import { AgentChangeSet } from "../core/agent/agentTypes";
import { createWorkspaceReadTools } from "../core/agent/tools/workspaceReadTools";
import { createWorkspaceWriteTools, createVsCodeWorkspacePatchHost } from "../core/agent/tools/workspaceWriteTools";
import { createTestTools } from "../core/agent/tools/testTools";
import { createTerminalTools } from "../core/agent/tools/terminalTools";
import { createGitTools } from "../core/agent/tools/gitTools";
import { createDiagnosticsTools } from "../core/agent/tools/diagnosticsTools";
import { createBrowserTools } from "../core/agent/tools/browserTools";
import { executeAgentUndo } from "../core/agent/agentUndo";
import { ConversationPerformanceTrace } from "../core/performance/conversationPerformance";
import { ModelProfile } from "../core/modelRegistry";
import { AIChatResponse, AIProvider, NativeToolCallingUnsupportedError, createAIProviderError, AIProviderErrorCategory } from "../providers/aiProvider";
import {
  AIProviderTelemetryCollector,
  createInstrumentedAIProvider,
} from "../providers/providerTelemetry";

export async function run(): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(workspace && path.basename(workspace) === "workspace", "Open a generated diagnostic workspace.");
  const parent = path.dirname(workspace);
  const baseline = JSON.parse(await fs.readFile(path.join(parent, "baseline.json"), "utf8")) as { hashes: Record<string, string> };
  const request = JSON.parse((await fs.readFile(path.join(parent, "live-request.json"), "utf8")).replace(/^\uFEFF/, "")) as {
    provider: string; model: string; stages: string[]; deadlineMs?: number; goal?: string;
  };
  assert.deepStrictEqual([request.provider, request.model], ["deepseek", "deepseek-v4-flash"]);
  const landing = request.stages.length === 1 && request.stages[0] === "landing";
  const correctionContinuation = request.stages.length === 1 && request.stages[0] === "correction-continuation";
  const mainContinuation = request.stages.length === 1 && request.stages[0] === "main-continuation";
  if (!landing && !correctionContinuation && !mainContinuation) { assert.deepStrictEqual(request.stages, ["smoke", "checkout", "followup"]); }
  const log = async (event: Record<string, unknown>) => {
    await fs.appendFile(path.join(parent, "live-events.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
  };
  const reports: Record<string, unknown>[] = [];
  const providerTelemetry = new AIProviderTelemetryCollector();
  try {
    const extension = vscode.extensions.getExtension("nav.nav");
    assert.ok(extension);
    await extension.activate();
    const verify = async (stage: string) => {
      if (stage === "landing") {
        const html = await fs.readFile(path.join(workspace, "index.html"), "utf8");
        assert.ok(html.length > 500, "Landing HTML must exist and contain the page.");
        const files = await fs.readdir(workspace, { recursive: true });
        const scripts = files.filter((file) => /\.(m?js)$/.test(file));
        assert.ok(scripts.length > 0 && files.some((file) => file.endsWith(".css")), "Expected local JS and CSS.");
        for (const script of scripts) {
          await promisify(execFile)("node", ["--check", path.join(workspace, script)], { timeout: 30_000, windowsHide: true });
        }
        await log({ event: "independent.verification", stage, scripts, htmlChars: html.length, note: "Syntax and artifacts only; no visual or interaction assertion." });
        return;
      }
      const result = await promisify(execFile)("node", [
        path.join(extension.extensionPath, "scripts", "test", "prepare-agent-diagnostic.mjs"),
        "verify", workspace, stage,
      ], { timeout: 45_000, windowsHide: true });
      await log({ event: "independent.verification", stage, stdout: result.stdout });
    };
    const profile = await vscode.commands.executeCommand<ModelProfile>("nav.internal.agentE2EConfiguredProfile", request.provider, request.model);
    assert.ok(profile);
    await log({ event: "profile", provider: profile.provider, model: profile.id, timeoutMs: profile.timeoutMs, contextWindow: profile.contextWindow, maxTokens: profile.maxTokens, extensionPath: extension.extensionPath });
    let call = 0;
    const bridgeProvider: AIProvider = {
      supportsNativeTools: true,
      capabilities: {
        nativeTools: true,
        cancellation: true,
        usageMetrics: true,
      },
      chat: async (chatRequest) => {
        const requestId = `diagnostic-${Date.now()}-${++call}`;
        if (chatRequest.signal?.aborted) { throw new Error("Request canceled."); }
        const cancel = () => { void vscode.commands.executeCommand("nav.internal.agentE2ECancel", requestId); };
        chatRequest.signal?.addEventListener("abort", cancel, { once: true });
        const started = Date.now();
        await log({ event: "provider.start", requestId, toolCount: chatRequest.tools?.length ?? 0 });
        try {
          const response = await vscode.commands.executeCommand<AIChatResponse>("nav.internal.agentE2ECloudChat", {
            requestId, profile, request: { ...chatRequest, signal: undefined },
          });
          assert.ok(response);
          await log({ event: "provider.end", requestId, elapsedMs: Date.now() - started, tools: response.toolCalls?.map((tool) => tool.name), contentChars: response.content.length, usage: response.usage });
          return response;
        } catch (error) {
          const failure = error as Error & { category?: AIProviderErrorCategory; provider?: string; model?: string; statusCode?: number; retryAfterMs?: number; cause?: Error };
          await log({ event: "provider.failed", requestId, elapsedMs: Date.now() - started, error: failure.message, cause: failure.cause?.message });
          // The extension bundle and test runner have distinct class identities.
          if (failure.name === "NativeToolCallingUnsupportedError") {
            throw new NativeToolCallingUnsupportedError(failure.message, { cause: error });
          }
          if (failure.category) {
            throw createAIProviderError({ category: failure.category, message: failure.message, provider: failure.provider, model: failure.model, statusCode: failure.statusCode, retryAfterMs: failure.retryAfterMs, cause: error });
          }
          throw error;
        } finally { chatRequest.signal?.removeEventListener("abort", cancel); }
      },
    };
    const provider = createInstrumentedAIProvider(
      bridgeProvider,
      providerTelemetry,
      "executor",
    );
    const plannerProvider = createInstrumentedAIProvider(
      bridgeProvider,
      providerTelemetry,
      "planner",
    );
    const reviewerProvider = createInstrumentedAIProvider(
      bridgeProvider,
      providerTelemetry,
      "reviewer",
    );
    if (correctionContinuation) {
      const controller = new AbortController();
      const deadlineMs = Math.min(request.deadlineMs ?? 300_000, 600_000);
      const timeout = setTimeout(() => controller.abort(), deadlineMs);
      try {
        const report = await runCorrectionContinuationDiagnostic({
          workspace,
          parent,
          provider,
          profile,
          signal: controller.signal,
          log,
        });
        reports.push(report);
        await fs.writeFile(path.join(parent, "live-summary.json"), JSON.stringify({ status: "passed", reports, providerTelemetry: providerTelemetry.snapshot() }, null, 2));
        return;
      } finally {
        clearTimeout(timeout);
      }
    }
    if (mainContinuation) {
      const controller = new AbortController();
      const deadlineMs = Math.min(request.deadlineMs ?? 300_000, 600_000);
      const timeout = setTimeout(() => controller.abort(), deadlineMs);
      try {
        const report = await runMainContinuationDiagnostic({
          workspace,
          parent,
          provider,
          profile,
          signal: controller.signal,
          log,
        });
        reports.push(report);
        await fs.writeFile(path.join(parent, "live-summary.json"), JSON.stringify({ status: "passed", reports, providerTelemetry: providerTelemetry.snapshot() }, null, 2));
        return;
      } finally {
        clearTimeout(timeout);
      }
    }
    const tasks = landing ? "" : await fs.readFile(path.join(workspace, "TASKS.md"), "utf8");
    const stages = landing ? [{ id: "landing", heading: "", script: "" }] : [
      { id: "smoke", heading: "## 1.", script: "test:smoke" },
      { id: "checkout", heading: "## 2.", script: "test" },
      { id: "followup", heading: "## 3.", script: "test:followup" },
    ];
    const recentMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (const stage of stages.filter((candidate) => request.stages.includes(candidate.id))) {
      const section = tasks.slice(tasks.indexOf(stage.heading)).split(/\r?\n/);
      const goal = landing ? request.goal : section.slice(2).find((line) => line.trim());
      assert.ok(goal);
      const runId = `configured-live-${stage.id}-${Date.now()}`;
      const controller = new AbortController();
      const deadlineMs = Math.min(request.deadlineMs ?? 300_000, 600_000);
      const timeout = setTimeout(() => controller.abort(), deadlineMs);
      const started = Date.now();
      await log({ event: "stage.start", stage: stage.id, deadlineMs });
      try {
        const result = await new AgentConversationRunner().run({
          runId, goal, provider, plannerProvider, reviewerProvider,
          tools: new AgentToolRegistry([
            ...createWorkspaceReadTools(), ...createWorkspaceWriteTools(),
            ...createTestTools(), ...createTerminalTools(), ...createGitTools(), ...createDiagnosticsTools(),
            ...(landing ? createBrowserTools() : []),
          ]),
          recentMessages, autonomy: "ask", signal: controller.signal,
          performanceTrace: new ConversationPerformanceTrace(runId),
          promptBudget: { contextWindow: profile.contextWindow, maxOutputTokens: profile.maxTokens },
          subtaskBudget: profile.agentSubtaskBudget,
          enableReadOnlyExploration: (profile.contextWindow ?? 8192) > 16384,
          verifierPolicy: { includeGitDiff: true, includeDiagnostics: true, includePreview: landing, includeTests: !landing, testScript: stage.script || undefined },
          onActivity: (activity) => log({ event: "activity", stage: stage.id, ...activity }),
          startActivity: (kind, label) => log({ event: "stage.activity", stage: stage.id, kind, label }),
          finishActivity: (status, detail) => log({ event: "stage.activity.end", stage: stage.id, status, detail }),
          requestApproval: async (approval) => {
            await log({ event: "approval", stage: stage.id, risk: approval.risk, decision: "approved", source: "automated isolated diagnostic" });
            return "approved";
          },
        });
        await fs.writeFile(path.join(parent, `live-${stage.id}.json`), JSON.stringify(result, null, 2));
        for (const [file, expected] of Object.entries(baseline.hashes).filter(([name]) => name.startsWith("test/") || name === "package.json")) {
          assert.strictEqual(createHash("sha256").update(await fs.readFile(path.join(workspace, file))).digest("hex"), expected, `Protected file changed: ${file}`);
        }
        assert.strictEqual(result.status, "completed", result.result.content);
        assert.strictEqual(result.verification?.status, "passed", result.verification?.summary);
        await verify(stage.id);
        recentMessages.push({ role: "user", content: goal }, { role: "assistant", content: result.responseContent });
        reports.push({
          stage: stage.id,
          status: result.status,
          elapsedMs: Date.now() - started,
          verification: result.verification?.status,
          readTelemetry: summarizeAgentReadTelemetry(result.result.steps),
        });
        if (stage.id === "followup") {
          const undo = await executeAgentUndo({ actions: result.result.undoPlan, host: createVsCodeWorkspacePatchHost(), requestApproval: async () => "approved" });
          await log({ event: "undo", applied: undo.applied });
          assert.ok(undo.applied > 0, "Followup must produce an undoable change.");
          await verify("undo");
          reports.push({ stage: "undo", applied: undo.applied });
        }
      } finally { clearTimeout(timeout); }
    }
    await fs.writeFile(path.join(parent, "live-summary.json"), JSON.stringify({ status: "passed", reports, providerTelemetry: providerTelemetry.snapshot() }, null, 2));
  } catch (error) {
    await log({ event: "failed", error: error instanceof Error ? error.message : String(error) });
    await fs.writeFile(path.join(parent, "live-summary.json"), JSON.stringify({ status: "failed", reports, providerTelemetry: providerTelemetry.snapshot(), error: error instanceof Error ? error.message : String(error) }, null, 2));
    throw error;
  }
}

async function runMainContinuationDiagnostic(options: {
  workspace: string;
  parent: string;
  provider: AIProvider;
  profile: ModelProfile;
  signal: AbortSignal;
  log(event: Record<string, unknown>): Promise<void>;
}): Promise<Record<string, unknown>> {
  assert.ok(
    (options.profile.contextWindow ?? 0) > 32_768,
    "The focused replay expects the configured 28-step cloud runtime budget.",
  );
  const htmlPath = path.join(options.workspace, "index.html");
  const protectedPath = path.join(options.workspace, "protected.txt");
  const initialHtml = await fs.readFile(htmlPath, "utf8");
  const initialProtected = await fs.readFile(protectedPath, "utf8");
  const finalHtml = initialHtml.replace(">pending<", ">ready<");
  assert.notStrictEqual(finalHtml, initialHtml, "Fixture must contain the pending status.");
  const initialSha = createHash("sha256").update(initialHtml).digest("hex");
  const changeSet = {
    id: "main-continuation-status",
    summary: "Update only the visible status text.",
    operations: [{
      kind: "edit" as const,
      path: "index.html",
      reason: "Replace pending with ready.",
    }],
    verification: ["Confirm that index.html contains ready exactly once."],
  };
  const toolResponse = (
    id: string,
    name: string,
    input: Record<string, unknown>,
  ): AIChatResponse => ({
    content: "",
    toolCalls: [{ id, name, input }],
  });
  const replay: AIChatResponse[] = [
    toolResponse("main-plan", "workspace.planChanges", changeSet),
    toolResponse("main-patch", "workspace.applyPatch", {
      changeSetId: changeSet.id,
      changes: [{
        path: "index.html",
        expectedSha256: initialSha,
        edits: [{ oldText: initialHtml, newText: finalHtml }],
      }],
    }),
    toolResponse("main-rejected-verification", "terminal.run", {
      command: "node",
      args: ["--check", "index.html"],
    }),
    ...Array.from({ length: 25 }, (_, index) =>
      toolResponse(
        `main-search-${index}`,
        "workspace.searchText",
        { query: `absent-diagnostic-token-${index}`, path: "index.html" },
      )
    ),
  ];
  let replayIndex = 0;
  let liveCalls = 0;
  let continuationStarts = 0;
  const hybridProvider: AIProvider = {
    supportsNativeTools: true,
    capabilities: options.provider.capabilities,
    chat: async (request) => {
      const deterministic = replay[replayIndex];
      if (deterministic) {
        replayIndex += 1;
        await options.log({
          event: "main.replay",
          replayIndex,
          tools: deterministic.toolCalls?.map((tool) => tool.name),
        });
        return deterministic;
      }
      liveCalls += 1;
      await options.log({ event: "main.live", liveCall: liveCalls });
      return options.provider.chat(request);
    },
  };
  const reviewerProvider: AIProvider = {
    chat: async () => ({
      content: JSON.stringify({
        summary: "No concrete issues found in the focused fixture.",
        findings: [],
      }),
    }),
  };
  const runId = "configured-main-continuation";
  const started = Date.now();
  const result = await new AgentConversationRunner().run({
    runId,
    goal: "Em index.html, altere somente o status visivel de pending para ready. Nao crie arquivos. Se uma verificacao de comando for rejeitada, use a evidencia disponivel e conclua sem explorar novamente o projeto.",
    provider: hybridProvider,
    reviewerProvider,
    tools: new AgentToolRegistry([
      ...createWorkspaceReadTools(),
      ...createWorkspaceWriteTools(),
      ...createTerminalTools(),
      ...createDiagnosticsTools(),
    ]),
    recentMessages: [{
      role: "user",
      content: "Em index.html, altere somente o status visivel de pending para ready.",
    }],
    autonomy: "autoEdit",
    signal: options.signal,
    performanceTrace: new ConversationPerformanceTrace(runId),
    promptBudget: {
      contextWindow: options.profile.contextWindow,
      maxOutputTokens: options.profile.maxTokens,
    },
    subtaskBudget: options.profile.agentSubtaskBudget,
    verifierPolicy: {
      includeGitDiff: false,
      includeDiagnostics: false,
      includePreview: false,
      includeTests: false,
    },
    onActivity: (activity) => options.log({ event: "main.activity", ...activity }),
    startActivity: (kind, label) => {
      if (label.startsWith("Continuando agente")) {
        continuationStarts += 1;
      }
      return options.log({ event: "main.stage", kind, label });
    },
    finishActivity: (status, detail) => options.log({ event: "main.stage.end", status, detail }),
    requestApproval: async (approval) => {
      await options.log({
        event: "approval",
        stage: "main-continuation",
        risk: approval.risk,
        decision: "approved",
        source: "automated isolated diagnostic",
      });
      return "approved";
    },
  });
  const deliveredHtml = await fs.readFile(htmlPath, "utf8");
  const deliveredProtected = await fs.readFile(protectedPath, "utf8");
  const rejectedVerification = result.result.steps.some(
    (step) => step.decision.type === "tool" &&
      step.decision.name === "terminal.run" &&
      step.observation?.isError,
  );
  assert.strictEqual(replayIndex, replay.length, "All deterministic replay decisions must be consumed.");
  assert.ok(continuationStarts > 0, "The deterministic block must enter an automatic continuation.");
  assert.ok(liveCalls > 0, "The main continuation must reach the real configured provider.");
  assert.ok(liveCalls <= 8, `Expected a bounded live continuation, received ${liveCalls} provider calls.`);
  assert.strictEqual(result.status, "completed", result.result.content);
  assert.strictEqual(result.result.changeSet?.id, changeSet.id);
  assert.strictEqual(result.result.workingSet.changeSet?.id, changeSet.id);
  assert.strictEqual(deliveredHtml, finalHtml, "The accepted status edit must be preserved.");
  assert.strictEqual(deliveredProtected, initialProtected, "The protected companion file must remain unchanged.");
  assert.ok(rejectedVerification, "The replay must contain the rejected command verification.");
  const report = {
    stage: "main-continuation",
    status: result.status,
    elapsedMs: Date.now() - started,
    replayDecisions: replayIndex,
    liveCalls,
    continuationStarts,
    rejectedVerification,
    finalHtmlSha256: createHash("sha256").update(deliveredHtml).digest("hex"),
    protectedUnchanged: deliveredProtected === initialProtected,
    responseContent: result.responseContent,
    readTelemetry: summarizeAgentReadTelemetry(result.result.steps),
  };
  await fs.writeFile(
    path.join(options.parent, "live-main-continuation.json"),
    JSON.stringify({ report, result }, null, 2),
  );
  await options.log({ event: "main.completed", ...report });
  return report;
}

async function runCorrectionContinuationDiagnostic(options: {
  workspace: string;
  parent: string;
  provider: AIProvider;
  profile: ModelProfile;
  signal: AbortSignal;
  log(event: Record<string, unknown>): Promise<void>;
}): Promise<Record<string, unknown>> {
  const appPath = path.join(options.workspace, "src", "app.js");
  const htmlPath = path.join(options.workspace, "index.html");
  const initialApp = await fs.readFile(appPath, "utf8");
  const initialHtml = await fs.readFile(htmlPath, "utf8");
  const assignment = "  counter.textContent = String(totalItems);";
  assert.strictEqual(initialApp.split(assignment).length - 1, 1, "Fixture must start with one counter assignment.");
  const duplicatedApp = initialApp.replace(assignment, `${assignment}\n${assignment}`);
  const initialSha = createHash("sha256").update(initialApp).digest("hex");
  const issue = "Remove the duplicate textContent assignment.";
  const childChangeSet = (summary: string, pathName: string) => ({
    id: "counter-child-correction",
    summary,
    operations: [{ kind: "edit" as const, path: pathName, reason: summary }],
    verification: [],
  });
  const toolResponse = (id: string, name: string, input: Record<string, unknown>): AIChatResponse => ({
    content: "",
    toolCalls: [{ id, name, input }],
  });
  const replay: Array<AIChatResponse | "dynamic-fix"> = [
    toolResponse("replay-plan-duplicate", "workspace.planChanges", childChangeSet("Reproduce the duplicate assignment.", "src/app.js")),
    toolResponse("replay-patch-duplicate", "workspace.applyPatch", {
      changeSetId: "counter-child-correction",
      changes: [{ path: "src/app.js", expectedSha256: initialSha, edits: [{ oldText: initialApp, newText: duplicatedApp }] }],
    }),
    { content: JSON.stringify({ type: "final", content: "The counter assignment is duplicated and remains unresolved.", unresolvedIssues: [issue] }) },
    toolResponse("replay-plan-fix", "workspace.planChanges", childChangeSet("Remove the duplicate assignment.", "src/app.js")),
    "dynamic-fix",
    toolResponse("replay-plan-outside", "workspace.planChanges", childChangeSet("Also revise the HTML.", "index.html")),
    toolResponse("replay-trigger-recovery-limit", "workspace.planChanges", childChangeSet("Reconfirm the JavaScript correction.", "src/app.js")),
  ];
  let replayIndex = 0;
  let liveCalls = 0;
  const hybridProvider: AIProvider = {
    supportsNativeTools: true,
    capabilities: options.provider.capabilities,
    chat: async (request) => {
      const replayEntry = replay[replayIndex];
      if (replayEntry) {
        replayIndex += 1;
        const deterministic = replayEntry === "dynamic-fix"
          ? await buildDynamicFixResponse(appPath, assignment, toolResponse)
          : replayEntry;
        await options.log({ event: "correction.replay", replayIndex, tools: deterministic.toolCalls?.map((tool) => tool.name), content: deterministic.content });
        return deterministic;
      }
      liveCalls += 1;
      await options.log({ event: "correction.live", liveCall: liveCalls });
      return options.provider.chat(request);
    },
  };
  const changeSet: AgentChangeSet = {
    id: "counter-root",
    summary: "Keep the counter markup and JavaScript aligned.",
    operations: [
      { kind: "edit", path: "index.html", reason: "Preserve the existing counter markup." },
      { kind: "edit", path: "src/app.js", reason: "Keep exactly one counter text assignment." },
    ],
    verification: [],
  };
  const promptBudget = {
    contextWindow: options.profile.contextWindow,
    maxOutputTokens: options.profile.maxTokens,
  };
  const graph = buildAgentTaskGraphFromChangeSet(changeSet, {
    rootRunId: "configured-correction-continuation",
    rootGoal: "Keep index.html unchanged and ensure src/app.js has exactly one counter text assignment.",
    contextBudget: getAdaptiveChildContextBudget(promptBudget),
    maxChildSteps: getAdaptiveChildStepBudget(promptBudget),
    maxArtifactsPerTask: 1,
  });
  const task = graph.tasks.find((candidate) => candidate.writeSet.includes("src/app.js"));
  assert.ok(task, "Expected a scoped src/app.js child task.");
  const operationsById = new Map(graph.operations.map((operation) => [operation.id, operation]));
  const started = Date.now();
  const child = await runChildTaskWithVerification({
    request: {
      runId: "configured-correction-continuation",
      provider: hybridProvider,
      tools: new AgentToolRegistry([
        ...createWorkspaceReadTools(),
        ...createWorkspaceWriteTools(),
        ...createDiagnosticsTools(),
      ]),
      autonomy: "ask",
      signal: options.signal,
      verifierPolicy: {
        includeGitDiff: false,
        includeDiagnostics: true,
        includePreview: false,
        includeTests: false,
      },
      onActivity: (activity) => options.log({ event: "correction.activity", ...activity }),
      requestApproval: async (approval) => {
        await options.log({ event: "approval", stage: "correction-continuation", risk: approval.risk, decision: "approved", source: "automated isolated diagnostic" });
        return "approved";
      },
    },
    graph,
    task,
    operationsById,
    receipts: [],
    maxCorrectionAttempts: 1,
  });
  const assessment = assessAgentSubtaskCompletion({
    task,
    operationsById,
    result: child.result,
    verification: child.verification,
  });
  const finalApp = await fs.readFile(appPath, "utf8");
  const finalHtml = await fs.readFile(htmlPath, "utf8");
  const scopeViolations = child.result.steps.filter((step) => step.observation?.metadata?.subtaskScopeViolation === true).length;
  const recoveryBudgetStops = child.result.steps.filter((step) => step.observation?.metadata?.code === "ERR_BUDGET_EXCEEDED").length;
  assert.strictEqual(replayIndex, replay.length, "All deterministic replay decisions must be consumed.");
  assert.ok(liveCalls > 0, "The corrected continuation must reach the real configured provider.");
  assert.strictEqual(child.result.status, "completed", child.result.content);
  assert.strictEqual(assessment.status, "completed", assessment.summary);
  assert.deepStrictEqual(assessment.issues, []);
  assert.strictEqual(finalApp.split(assignment).length - 1, 1, "The allowed JavaScript fix must leave exactly one assignment.");
  assert.strictEqual(finalHtml, initialHtml, "The out-of-scope HTML file must remain unchanged.");
  assert.ok(scopeViolations > 0, "The replay must exercise the out-of-scope rejection.");
  assert.ok(recoveryBudgetStops > 0, "The replay must enter correction continuation through the recovery limit.");
  const report = {
    stage: "correction-continuation",
    status: child.result.status,
    assessment: assessment.status,
    issues: assessment.issues,
    elapsedMs: Date.now() - started,
    replayDecisions: replayIndex,
    liveCalls,
    scopeViolations,
    recoveryBudgetStops,
    finalAppSha256: createHash("sha256").update(finalApp).digest("hex"),
    htmlUnchanged: finalHtml === initialHtml,
    readTelemetry: summarizeAgentReadTelemetry(child.result.steps),
  };
  await fs.writeFile(path.join(options.parent, "live-correction-continuation.json"), JSON.stringify({ report, result: child }, null, 2));
  await options.log({ event: "correction.completed", ...report });
  return report;
}

async function buildDynamicFixResponse(
  appPath: string,
  assignment: string,
  toolResponse: (id: string, name: string, input: Record<string, unknown>) => AIChatResponse,
): Promise<AIChatResponse> {
  const currentApp = await fs.readFile(appPath, "utf8");
  const duplicate = `${assignment}\n${assignment}`;
  assert.ok(currentApp.includes(duplicate), "Replay must observe the duplicate produced by the real workspace tool.");
  const fixedApp = currentApp.replace(duplicate, assignment);
  const currentSha = createHash("sha256").update(currentApp).digest("hex");
  return toolResponse("replay-patch-fix", "workspace.applyPatch", {
    changeSetId: "counter-child-correction",
    changes: [{
      path: "src/app.js",
      expectedSha256: currentSha,
      edits: [{ oldText: currentApp, newText: fixedApp }],
    }],
  });
}
