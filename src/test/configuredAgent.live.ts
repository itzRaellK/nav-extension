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
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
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
  if (!landing) { assert.deepStrictEqual(request.stages, ["smoke", "checkout", "followup"]); }
  const log = async (event: Record<string, unknown>) => {
    await fs.appendFile(path.join(parent, "live-events.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
  };
  const reports: Record<string, unknown>[] = [];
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
    const provider: AIProvider = {
      supportsNativeTools: true,
      capabilities: { nativeTools: true, cancellation: true },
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
          await log({ event: "provider.end", requestId, elapsedMs: Date.now() - started, tools: response.toolCalls?.map((tool) => tool.name), contentChars: response.content.length });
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
          runId, goal, provider, plannerProvider: provider, reviewerProvider: provider,
          tools: new AgentToolRegistry([
            ...createWorkspaceReadTools(), ...createWorkspaceWriteTools(),
            ...createTestTools(), ...createTerminalTools(), ...createGitTools(), ...createDiagnosticsTools(),
            ...(landing ? createBrowserTools() : []),
          ]),
          recentMessages, autonomy: "ask", signal: controller.signal,
          performanceTrace: new ConversationPerformanceTrace(runId),
          promptBudget: { contextWindow: profile.contextWindow, maxOutputTokens: profile.maxTokens },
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
        reports.push({ stage: stage.id, status: result.status, elapsedMs: Date.now() - started, verification: result.verification?.status });
        if (stage.id === "followup") {
          const undo = await executeAgentUndo({ actions: result.result.undoPlan, host: createVsCodeWorkspacePatchHost(), requestApproval: async () => "approved" });
          await log({ event: "undo", applied: undo.applied });
          assert.ok(undo.applied > 0, "Followup must produce an undoable change.");
          await verify("undo");
          reports.push({ stage: "undo", applied: undo.applied });
        }
      } finally { clearTimeout(timeout); }
    }
    await fs.writeFile(path.join(parent, "live-summary.json"), JSON.stringify({ status: "passed", reports }, null, 2));
  } catch (error) {
    await log({ event: "failed", error: error instanceof Error ? error.message : String(error) });
    await fs.writeFile(path.join(parent, "live-summary.json"), JSON.stringify({ status: "failed", reports, error: error instanceof Error ? error.message : String(error) }, null, 2));
    throw error;
  }
}
