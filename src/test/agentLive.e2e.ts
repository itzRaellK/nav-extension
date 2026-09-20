import * as assert from "assert";
import * as vscode from "vscode";
import {
  AgentConversationRunner,
  AgentConversationRunResult,
} from "../core/agent/agentConversationRunner";
import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentActivity,
  AgentApprovalRequest,
  AgentRunResult,
} from "../core/agent/agentTypes";
import { createAgentTurnDriver } from "../core/agent/nativeAgentTurnDriver";
import { createDiagnosticsTools } from "../core/agent/tools/diagnosticsTools";
import { createGitTools } from "../core/agent/tools/gitTools";
import { createTestTools } from "../core/agent/tools/testTools";
import { createWorkspaceReadTools } from "../core/agent/tools/workspaceReadTools";
import { createWorkspaceWriteTools } from "../core/agent/tools/workspaceWriteTools";
import {
  getSuggestedModelProfile,
  ModelProfile,
  ModelProvider,
} from "../core/modelRegistry";
import { ConversationPerformanceTrace } from "../core/performance/conversationPerformance";
import {
  AIChatRequest,
  AIChatResponse,
  AIProvider,
} from "../providers/aiProvider";
import { NvidiaProvider } from "../providers/nvidia/nvidiaProvider";
import { OllamaProvider } from "../providers/ollama/ollamaProvider";
import { OpenAICompatibleProvider } from "../providers/openaiCompatible/openaiCompatibleProvider";

type LiveE2EProvider = "ollama" | "nvidia" | "openai-compatible";

const LIVE_PROVIDER = (
  getAgentE2EEnv("PROVIDER") ?? "ollama"
) as LiveE2EProvider;
const MODEL_IDS = (
  getAgentE2EEnv("MODELS") ??
  getAgentE2EEnv("MODEL") ??
  getDefaultModelId(LIVE_PROVIDER)
)
  .split(",")
  .map((modelId) => modelId.trim())
  .filter(Boolean);
const OLLAMA_ENDPOINT =
  getAgentE2EEnv("OLLAMA_ENDPOINT") ?? "http://localhost:11434";

suite("Live agent loop", () => {
  for (const modelId of MODEL_IDS) {
    test(`reads, proposes, receives approval and edits through ${modelId}`, async function () {
    this.timeout(600_000);

    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspaceFolder, "The live E2E requires an open workspace folder.");
    const liveProfile = await resolveLiveProfileOrSkip(modelId, this);

    const runSuffix = `${Date.now()}-${process.pid}`;
    const fixtureDirectoryName = `nav-agent-e2e-tmp/run-${runSuffix}`;
    const fixtureRelativePath = `${fixtureDirectoryName}/fixture.ts`;
    const fixtureRoot = vscode.Uri.joinPath(
      workspaceFolder.uri,
      "nav-agent-e2e-tmp",
    );
    const fixtureDirectory = vscode.Uri.joinPath(
      fixtureRoot,
      `run-${runSuffix}`,
    );
    const fixture = vscode.Uri.joinPath(fixtureDirectory, "fixture.ts");
    const initialContent = 'export const agentProbe = "before-agent";\n';
    const expectedContent = 'export const agentProbe = "after-agent";\n';
    const activities: AgentActivity[] = [];
    const approvals: AgentApprovalRequest[] = [];
    const startedAt = Date.now();

    try {
      await vscode.workspace.fs.createDirectory(fixtureDirectory);
      await vscode.workspace.fs.writeFile(fixture, Buffer.from(initialContent));

      const runtime = new AgentRuntime(
        createAgentTurnDriver(createLiveProvider(liveProfile), {
          contextWindow: liveProfile.contextWindow,
          maxOutputTokens: liveProfile.maxTokens,
        }),
        new AgentToolRegistry([
          ...createWorkspaceReadTools(),
          ...createWorkspaceWriteTools(),
        ]),
      );
      const result = await runtime.run({
        runId: `live-e2e-${runSuffix}`,
        goal: [
          `Edit only ${fixtureRelativePath}.`,
          'Replace the exact string "before-agent" with "after-agent".',
          `Mandatory sequence: first call workspace.readFile with path ${fixtureRelativePath}; then call workspace.planChanges for an edit operation covering ${fixtureRelativePath}; then use the sha256 returned in metadata to call workspace.applyPatch; after the tool confirms the edit, return a final response.`,
          "Do not call any other tool and do not stop before the confirmed edit.",
        ].join(" "),
        maxSteps: 7,
        onActivity: (activity) => {
          activities.push(activity);
        },
        requestApproval: async (request) => {
          approvals.push(request);
          return "approved";
        },
      });
      const toolNames = result.steps
        .map((step) => step.decision)
        .filter((decision) => decision.type === "tool")
        .map((decision) => decision.name);
      const elapsedMs = Date.now() - startedAt;

      console.log(
        `[agent-live-e2e] provider=${liveProfile.provider} model=${modelId} status=${result.status} elapsedMs=${elapsedMs} tools=${toolNames.join(",") || "none"} approvals=${approvals.length} ${formatEvaluationLog(result)} content=${JSON.stringify(result.content.slice(0, 240))}`,
      );

      assert.strictEqual(
        result.status,
        "completed",
        formatLiveResultFailure(result),
      );
      const finalContent = await readWorkspaceText(fixture);
      assert.deepStrictEqual(toolNames, [
        "workspace.readFile",
        "workspace.planChanges",
        "workspace.applyPatch",
      ]);
      assert.strictEqual(finalContent, expectedContent);
      assert.strictEqual(approvals.length, 1);
      assert.match(approvals[0].details ?? "", /before-agent/);
      assert.match(approvals[0].details ?? "", /after-agent/);
      assert.ok(
        activities.some(
          (activity) =>
            activity.kind === "approval" && activity.status === "waiting",
        ),
        "The runtime did not publish the waiting approval activity.",
      );
    } finally {
      await deleteWorkspaceUriIfExists(fixtureDirectory, {
        recursive: true,
        useTrash: false,
      });
      await deleteFixtureRootIfEmpty(fixtureRoot);
    }
    });

    test(`edits multiple files, verifies, reviews diff and summarizes through ${modelId}`, async function () {
      this.timeout(600_000);

      const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
      assert.ok(workspaceFolder, "The live E2E requires an open workspace folder.");
      const liveProfile = await resolveLiveProfileOrSkip(modelId, this);

      const runSuffix = `${Date.now()}-${process.pid}`;
      const fixtureDirectoryName = `nav-agent-e2e-tmp/multifile-${runSuffix}`;
      const fixtureRoot = vscode.Uri.joinPath(
        workspaceFolder.uri,
        "nav-agent-e2e-tmp",
      );
      const fixtureDirectory = vscode.Uri.joinPath(
        fixtureRoot,
        `multifile-${runSuffix}`,
      );
      const indexPath = `${fixtureDirectoryName}/index.html`;
      const stylesPath = `${fixtureDirectoryName}/styles.css`;
      const scriptPath = `${fixtureDirectoryName}/script.js`;
      const packagePath = `${fixtureDirectoryName}/package.json`;
      const runId = `live-e2e-multifile-${runSuffix}`;
      const activities: AgentActivity[] = [];
      const approvals: AgentApprovalRequest[] = [];
      const startedAt = Date.now();

      try {
        await vscode.workspace.fs.createDirectory(fixtureDirectory);
        await writeWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "index.html"),
          [
            "<!doctype html>",
            '<html lang="pt-BR">',
            "<head>",
            '  <meta charset="utf-8">',
            "  <title>LAN Draft</title>",
            '  <link rel="stylesheet" href="./styles.css">',
            '  <script defer src="./script.js"></script>',
            "</head>",
            "<body>",
            '  <main class="page-shell">',
            '    <section class="hero">',
            "      <h1>LAN Draft</h1>",
            '      <p id="sponsor">Sem patrocinador definido.</p>',
            "    </section>",
            '    <section id="team">',
            "      <h2>Monte seu time</h2>",
            "      <form>",
            '        <input name="player1" placeholder="Jogador 1">',
            "      </form>",
            "    </section>",
            "  </main>",
            "</body>",
            "</html>",
            "",
          ].join("\n"),
        );
        await writeWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "styles.css"),
          [
            ":root {",
            "  color-scheme: dark;",
            "}",
            "",
            "body {",
            "  margin: 0;",
            "  font-family: Arial, sans-serif;",
            "  background: #101114;",
            "  color: #f5f5f5;",
            "}",
            "",
            ".hero {",
            "  padding: 48px;",
            "}",
            "",
          ].join("\n"),
        );
        await writeWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "script.js"),
          [
            "document.body.dataset.ready = \"false\";",
            "",
          ].join("\n"),
        );
        await writeWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "package.json"),
          [
            "{",
            '  "name": "nav-agent-multifile-e2e",',
            '  "private": true,',
            '  "scripts": {',
            '    "test": "node validate.cjs"',
            "  }",
            "}",
            "",
          ].join("\n"),
        );
        await writeWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "validate.cjs"),
          [
            "const fs = require('fs');",
            "const index = fs.readFileSync('index.html', 'utf8');",
            "const css = fs.readFileSync('styles.css', 'utf8');",
            "const js = fs.readFileSync('script.js', 'utf8');",
            "if (!/Campeonato LAN CS2/i.test(index)) throw new Error('index missing title');",
            "if (!/HyperByte Arena/i.test(index)) throw new Error('index missing sponsor');",
            "if (!/Lorem ipsum/i.test(index)) throw new Error('index missing lorem ipsum');",
            "if (!/name=['\"]player5['\"]/i.test(index)) throw new Error('index missing player5 input');",
            "if (!/fade-in/i.test(index)) throw new Error('index missing fade-in class');",
            "for (const value of ['.fade-in', 'opacity', 'transition']) {",
            "  if (!css.includes(value)) throw new Error(`css missing ${value}`);",
            "}",
            "for (const value of ['IntersectionObserver', 'querySelectorAll', '.fade-in']) {",
            "  if (!js.includes(value)) throw new Error(`js missing ${value}`);",
            "}",
            "console.log('multi-file fixture validated');",
            "",
          ].join("\n"),
        );

        const provider = createLiveProvider(liveProfile);
        const runnerResult = await new AgentConversationRunner().run({
          runId,
          goal: [
            "Update the existing LAN landing page fixture by editing only the existing index.html, styles.css, and script.js files.",
            `Read these files first: ${indexPath}, ${stylesPath}, ${scriptPath}.`,
            `After reading, call workspace.planChanges with edit operations covering ${indexPath}, ${stylesPath}, and ${scriptPath}.`,
            "Then use workspace.applyPatch, passing the sha256 metadata returned by workspace.readFile for each changed file.",
            "Do not use workspace.createFile, workspace.deleteFile, workspace.renameFile, or terminal.run.",
            `If you choose to call tests.run during the main edit loop, use {"script":"test","packagePath":"${packagePath}"}.`,
            "index.html must become a Portuguese Campeonato LAN CS2 page, add fade-in to the hero and team sections, introduce sponsor HyperByte Arena, include the literal phrase Lorem ipsum, and include exactly five player inputs named player1 through player5.",
            "styles.css must add polished LAN/CS2 styling and a .fade-in class with opacity, transform, and transition.",
            "script.js must use IntersectionObserver and querySelectorAll to reveal .fade-in sections.",
            "After the patch tool confirms the edits, return a concise final summary naming the three changed files.",
          ].join(" "),
          provider,
          tools: new AgentToolRegistry([
            ...createWorkspaceReadTools(),
            ...createWorkspaceWriteTools(),
            ...createGitTools(),
            ...createDiagnosticsTools(),
            ...createTestTools(),
          ]),
          recentMessages: [{
            role: "user",
            content: "Transform this fixture into the LAN CS2 landing page.",
          }],
          autonomy: "autoEdit",
          signal: new AbortController().signal,
          performanceTrace: new ConversationPerformanceTrace(
            `live-e2e-multifile-${runSuffix}`,
          ),
          promptBudget: {
            contextWindow: liveProfile.contextWindow,
            maxOutputTokens: liveProfile.maxTokens,
          },
          subtaskBudget: liveProfile.agentSubtaskBudget,
          verifierPolicy: {
            includeGitDiff: true,
            includeDiagnostics: true,
            includePreview: false,
            includeTests: true,
            packagePath,
            testScript: "test",
          },
          onActivity: (activity) => {
            activities.push(activity);
          },
          startActivity: async (kind, label) => {
            activities.push({
              id: `${kind}-${activities.length}`,
              runId,
              kind,
              label,
              status: "running",
              startedAt: new Date().toISOString(),
            });
          },
          finishActivity: async (status, detail) => {
            activities.push({
              id: `finish-${activities.length}`,
              runId,
              kind: "validation",
              label: detail ?? status,
              status,
              startedAt: new Date().toISOString(),
            });
          },
          requestApproval: async (request) => {
            approvals.push(request);
            return "approved";
          },
        });
        const toolNames = runnerResult.result.steps
          .map((step) => step.decision)
          .filter((decision) => decision.type === "tool")
          .map((decision) => decision.name);
        const elapsedMs = Date.now() - startedAt;

        console.log(
          `[agent-live-e2e] provider=${liveProfile.provider} model=${modelId} scenario=multifile status=${runnerResult.status} elapsedMs=${elapsedMs} tools=${toolNames.join(",") || "none"} approvals=${approvals.length} verification=${runnerResult.verification?.status ?? "none"} review=${runnerResult.review?.status ?? "none"} ${formatEvaluationLog(runnerResult.result)} content=${JSON.stringify(runnerResult.responseContent.slice(0, 240))}`,
        );

        assert.strictEqual(
          runnerResult.status,
          "completed",
          formatLiveResultFailure(runnerResult.result),
        );
        assert.strictEqual(
          runnerResult.verification?.status,
          "passed",
          formatVerificationFailure(runnerResult),
        );
        assert.ok(
          runnerResult.verification.steps.some((step) => step.tool === "git.diff"),
          "Verifier did not read git.diff.",
        );
        assert.ok(
          runnerResult.verification.steps.some((step) => step.tool === "tests.run"),
          "Verifier did not run tests.run.",
        );
        assert.ok(runnerResult.review, "Reviewer did not run.");
        assert.notStrictEqual(runnerResult.review.status, "skipped");
        assert.ok(toolNames.includes("workspace.readFile"));
        assert.ok(toolNames.includes("workspace.planChanges"));
        assert.ok(toolNames.includes("workspace.applyPatch"));
        assert.ok(!toolNames.includes("workspace.createFile"));
        assert.strictEqual(runnerResult.history.verification?.status, "passed");
        assert.ok(
          runnerResult.history.verification.steps.some(
            (step) => step.tool === "git.diff",
          ),
          "Run history did not include verifier git.diff.",
        );
        assert.ok(
          runnerResult.history.verification.steps.some(
            (step) => step.tool === "tests.run",
          ),
          "Run history did not include verifier tests.run.",
        );

        const indexContent = await readWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "index.html"),
        );
        const stylesContent = await readWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "styles.css"),
        );
        const scriptContent = await readWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "script.js"),
        );

        assert.match(indexContent, /Campeonato LAN CS2/i);
        assert.match(indexContent, /HyperByte Arena/i);
        assert.match(indexContent, /Lorem ipsum/i);
        assert.match(indexContent, /name="player5"/i);
        assert.match(stylesContent, /\.fade-in/i);
        assert.match(stylesContent, /transition/i);
        assert.match(scriptContent, /IntersectionObserver/);
        assert.match(scriptContent, /querySelectorAll/);
        assert.match(runnerResult.responseContent, /index\.html/i);
        assert.match(runnerResult.responseContent, /styles\.css/i);
        assert.match(runnerResult.responseContent, /script\.js/i);
      } finally {
        await deleteWorkspaceUriIfExists(fixtureDirectory, {
          recursive: true,
          useTrash: false,
        });
        await deleteFixtureRootIfEmpty(fixtureRoot);
      }
    });

    test(`creates a LAN CS2 landing page through ${modelId}`, async function () {
      this.timeout(600_000);

      const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
      assert.ok(workspaceFolder, "The live E2E requires an open workspace folder.");
      const liveProfile = await resolveLiveProfileOrSkip(modelId, this);

      const runSuffix = `${Date.now()}-${process.pid}`;
      const fixtureDirectoryName = `nav-agent-e2e-tmp/landing-${runSuffix}`;
      const fixtureRoot = vscode.Uri.joinPath(
        workspaceFolder.uri,
        "nav-agent-e2e-tmp",
      );
      const fixtureDirectory = vscode.Uri.joinPath(
        fixtureRoot,
        `landing-${runSuffix}`,
      );
      const indexPath = `${fixtureDirectoryName}/index.html`;
      const stylesPath = `${fixtureDirectoryName}/styles.css`;
      const scriptPath = `${fixtureDirectoryName}/script.js`;
      const activities: AgentActivity[] = [];
      const approvals: AgentApprovalRequest[] = [];
      const startedAt = Date.now();

      try {
        await vscode.workspace.fs.createDirectory(fixtureDirectory);

        const provider = createLiveProvider(liveProfile);
        const runnerResult = await new AgentConversationRunner().run({
          runId: `live-e2e-landing-${runSuffix}`,
          goal: [
            "Create a small static landing page for the original user task.",
            `First call workspace.planChanges with create operations covering exactly these paths: ${indexPath}, ${stylesPath}, ${scriptPath}.`,
            "Use bounded creation subtasks so each child creates only one target file.",
            "index.html must be a complete Portuguese HTML page titled Campeonato LAN CS2, link styles.css, load script.js with defer, include multiple sections, introduce a fictional sponsor named HyperByte Arena, include the literal phrase \"Lorem ipsum\" in the sponsor copy, and include a form for five player names.",
            "styles.css must include polished CS2/LAN styling and a .fade-in class with opacity/transform transition.",
            "script.js must use IntersectionObserver and querySelectorAll to reveal .fade-in sections.",
            "After all createFile subtasks confirm creation, return a final response naming the three created files.",
          ].join(" "),
          provider,
          tools: new AgentToolRegistry([
            ...createWorkspaceWriteTools(),
            ...createGitTools(),
            ...createDiagnosticsTools(),
          ]),
          recentMessages: [{
            role: "user",
            content: "Create a LAN CS2 landing page with HTML, CSS, and JS.",
          }],
          autonomy: "autoEdit",
          signal: new AbortController().signal,
          performanceTrace: new ConversationPerformanceTrace(
            `live-e2e-landing-${runSuffix}`,
          ),
          promptBudget: {
            contextWindow: liveProfile.contextWindow,
            maxOutputTokens: liveProfile.maxTokens,
          },
          subtaskBudget: liveProfile.agentSubtaskBudget,
          verifierPolicy: {
            includeGitDiff: true,
            includeDiagnostics: true,
            includePreview: false,
            includeTests: false,
          },
          onActivity: (activity) => {
            activities.push(activity);
          },
          startActivity: async (kind, label) => {
            activities.push({
              id: `${kind}-${activities.length}`,
              runId: `live-e2e-landing-${runSuffix}`,
              kind,
              label,
              status: "running",
              startedAt: new Date().toISOString(),
            });
          },
          finishActivity: async (status, detail) => {
            activities.push({
              id: `finish-${activities.length}`,
              runId: `live-e2e-landing-${runSuffix}`,
              kind: "validation",
              label: detail ?? status,
              status,
              startedAt: new Date().toISOString(),
            });
          },
          requestApproval: async (request) => {
            approvals.push(request);
            return "approved";
          },
        });
        const toolNames = runnerResult.result.steps
          .map((step) => step.decision)
          .filter((decision) => decision.type === "tool")
          .map((decision) => decision.name);
        const elapsedMs = Date.now() - startedAt;

        console.log(
          `[agent-live-e2e] provider=${liveProfile.provider} model=${modelId} scenario=landing status=${runnerResult.status} elapsedMs=${elapsedMs} tools=${toolNames.join(",") || "none"} approvals=${approvals.length} verification=${runnerResult.verification?.status ?? "none"} ${formatEvaluationLog(runnerResult.result)} content=${JSON.stringify(runnerResult.responseContent.slice(0, 240))}`,
        );

        assert.strictEqual(
          runnerResult.status,
          "completed",
          formatLiveResultFailure(runnerResult.result),
        );
        assert.ok(
          toolNames.includes("workspace.planChanges"),
          "The agent did not declare a change set before creating files.",
        );
        assert.ok(
          toolNames.includes("workspace.createFile"),
          "The agent did not create files through the workspace gateway.",
        );
        assert.ok(
          toolNames.every((name) =>
            name === "workspace.planChanges" || name === "workspace.createFile"
          ),
          `Landing creation used unexpected tool(s): ${toolNames.join(", ")}`,
        );
        assert.strictEqual(
          runnerResult.verification?.status,
          "passed",
          formatVerificationFailure(runnerResult),
        );
        assert.strictEqual(
          runnerResult.result.evaluation?.compliance.status,
          "passed",
          `Compliance violations: ${runnerResult.result.evaluation?.compliance.violations.join(", ")}`,
        );
        const indexContent = await readWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "index.html"),
        );
        const stylesContent = await readWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "styles.css"),
        );
        const scriptContent = await readWorkspaceText(
          vscode.Uri.joinPath(fixtureDirectory, "script.js"),
        );
        assert.match(indexContent, /Campeonato LAN CS2/i);
        assert.match(indexContent, /HyperByte Arena/i);
        assert.match(indexContent, /lorem ipsum/i);
        assert.match(indexContent, /<form/i);
        assert.match(indexContent, /jogador/i);
        assert.match(indexContent, /styles\.css/i);
        assert.match(indexContent, /script\.js/i);
        assert.match(stylesContent, /\.fade-in/i);
        assert.match(stylesContent, /opacity/i);
        assert.match(stylesContent, /transition/i);
        assert.match(scriptContent, /IntersectionObserver/);
        assert.match(scriptContent, /querySelectorAll/);
        assert.match(scriptContent, /\.fade-in/);
        assert.deepStrictEqual(
          getMutatedWorkspacePaths(runnerResult.result),
          [indexPath, scriptPath, stylesPath].sort(),
        );
        assert.match(runnerResult.responseContent, /index\.html/i);
        assert.match(runnerResult.responseContent, /styles\.css/i);
        assert.match(runnerResult.responseContent, /script\.js/i);
      } finally {
        await deleteWorkspaceUriIfExists(fixtureDirectory, {
          recursive: true,
          useTrash: false,
        });
        await deleteFixtureRootIfEmpty(fixtureRoot);
      }
    });
  }
});

async function readWorkspaceText(uri: vscode.Uri): Promise<string> {
  return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8");
}

async function writeWorkspaceText(
  uri: vscode.Uri,
  content: string,
): Promise<void> {
  await vscode.workspace.fs.writeFile(uri, Buffer.from(content, "utf8"));
}

function formatLiveResultFailure(result: AgentRunResult): string {
  const failure = result.failure
    ? ` failure=${JSON.stringify(result.failure)}`
    : "";

  return `Agent did not complete: ${result.content}${failure}`;
}

function formatVerificationFailure(
  result: AgentConversationRunResult,
): string {
  const verification = result.verification;

  if (!verification) {
    return "No verification report was produced.";
  }

  return [
    verification.summary,
    ...verification.steps.map((step) =>
      [
        `${step.tool}: ${step.status}`,
        step.content,
      ].join("\n"),
    ),
  ].join("\n\n");
}

function getMutatedWorkspacePaths(result: AgentRunResult): string[] {
  return [...new Set(
    result.workingSet.files
      .filter((file) => file.operation !== "read")
      .map((file) => file.path),
  )].sort();
}

function formatEvaluationLog(result: AgentRunResult): string {
  const evaluation = result.evaluation;

  if (!evaluation) {
    return "compliance=none efficiency=none";
  }

  return [
    `compliance=${evaluation.compliance.status}`,
    `efficiency=${evaluation.efficiency.score}`,
    `redundant=${evaluation.efficiency.redundantToolCalls}`,
    `recoveries=${evaluation.efficiency.recoveryCycles}`,
  ].join(" ");
}

async function deleteFixtureRootIfEmpty(fixtureRoot: vscode.Uri): Promise<void> {
  let entries: [string, vscode.FileType][];

  try {
    entries = await vscode.workspace.fs.readDirectory(fixtureRoot);
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return;
    }

    throw error;
  }

  if (entries.length) {
    return;
  }

  await deleteWorkspaceUriIfExists(fixtureRoot, {
    recursive: false,
    useTrash: false,
  });
}

async function deleteWorkspaceUriIfExists(
  uri: vscode.Uri,
  options: {
    recursive: boolean;
    useTrash: boolean;
  },
): Promise<void> {
  try {
    await vscode.workspace.fs.delete(uri, options);
  } catch (error) {
    if (!isFileNotFoundError(error)) {
      throw error;
    }
  }
}

function isFileNotFoundError(error: unknown): boolean {
  return error instanceof vscode.FileSystemError && error.code === "FileNotFound";
}

async function resolveLiveProfileOrSkip(
  modelId: string,
  context: Mocha.Context,
): Promise<ModelProfile> {
  if (LIVE_PROVIDER === "ollama") {
    const installedModels = await getInstalledOllamaModels(OLLAMA_ENDPOINT);

    if (!installedModels.includes(modelId)) {
      console.warn(
        `[agent-live-e2e] skipping ${modelId}; installed Ollama models: ${installedModels.join(", ") || "(none)"}`,
      );
      context.skip();
    }

    return buildOllamaProfile(modelId);
  }

  if (LIVE_PROVIDER === "nvidia") {
    if (!getNvidiaApiKey() && !(await hasExtensionNvidiaApiKey())) {
      console.warn(
        `[agent-live-e2e] skipping ${modelId}; set NAV_AGENT_E2E_NVIDIA_API_KEY/NVIDIA_API_KEY or save provider.nvidia.apiKey in this VS Code test host to run cloud write E2E.`,
      );
      context.skip();
    }

    return buildNvidiaProfile(modelId);
  }

  if (LIVE_PROVIDER === "openai-compatible") {
    if (!getOpenAICompatibleApiKey() || !getOpenAICompatibleEndpoint()) {
      console.warn(
        `[agent-live-e2e] skipping ${modelId}; set NAV_AGENT_E2E_API_KEY and NAV_AGENT_E2E_ENDPOINT to run OpenAI-compatible cloud write E2E.`,
      );
      context.skip();
    }

    return buildOpenAICompatibleProfile(modelId);
  }

  throw new Error(
    `Unsupported NAV_AGENT_E2E_PROVIDER: ${LIVE_PROVIDER}.`,
  );
}

function createLiveProvider(profile: ModelProfile): AIProvider {
  if (profile.provider === "ollama") {
    return new OllamaProvider(profile);
  }

  if (profile.provider === "nvidia") {
    const apiKey = getNvidiaApiKey();

    if (apiKey) {
      return new NvidiaProvider(apiKey, profile);
    }

    return new CommandBackedProvider(profile);
  }

  const apiKey = getOpenAICompatibleApiKey();

  if (!apiKey) {
    throw new Error("Missing OpenAI-compatible cloud E2E API key.");
  }

  return new OpenAICompatibleProvider(apiKey, profile);
}

class CommandBackedProvider implements AIProvider {
  readonly capabilities = {
    nativeTools: true,
    streaming: false,
    structuredOutput: false,
    usageMetrics: false,
    warmup: false,
    cancellation: true,
  } as const;
  readonly supportsNativeTools = true;

  constructor(private readonly profile: ModelProfile) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    const response = await vscode.commands.executeCommand<AIChatResponse>(
      "nav.internal.agentE2ECloudChat",
      {
        profile: this.profile,
        request: {
          ...request,
          signal: undefined,
        },
      },
    );

    if (!response) {
      throw new Error("Internal cloud E2E chat command returned no response.");
    }

    return response;
  }
}

function buildOllamaProfile(modelId: string): ModelProfile {
  const suggested = getSuggestedModelProfile(modelId);
  const contextWindow = getLiveContextWindow(
    suggested?.contextWindow ?? 8_192,
  );

  return {
    ...suggested,
    id: modelId,
    label: `Live E2E (${modelId})`,
    provider: "ollama",
    capabilities: suggested?.capabilities ?? [
      "chat",
      "coder",
      "agent",
      "tool-use",
    ],
    contextWindow,
    maxTokens: getLiveMaxTokens(suggested?.maxTokens ?? 2_048),
    timeoutMs: getLiveTimeoutMs(suggested?.timeoutMs ?? 240_000),
    endpoint: OLLAMA_ENDPOINT,
    requestOptions: {
      ...(suggested?.requestOptions ?? {}),
      temperature: 0,
      top_p: 0.9,
      think: false,
      num_ctx: contextWindow,
      keep_alive: "10m",
    },
  };
}

function buildNvidiaProfile(modelId: string): ModelProfile {
  const suggested = getSuggestedModelProfile(modelId);
  const contextWindow = getLiveContextWindow(
    suggested?.contextWindow ?? 262_144,
  );

  return {
    ...suggested,
    id: modelId,
    label: suggested?.label ?? `Live Cloud E2E (${modelId})`,
    provider: "nvidia",
    capabilities: suggested?.capabilities ?? [
      "chat",
      "coder",
      "agent",
      "tool-use",
    ],
    contextWindow,
    maxTokens: getLiveMaxTokens(suggested?.maxTokens ?? 4_096),
    timeoutMs: getLiveTimeoutMs(240_000),
    requestOptions: {
      ...(suggested?.requestOptions ?? {}),
      temperature: 0,
    },
  };
}

function buildOpenAICompatibleProfile(modelId: string): ModelProfile {
  const provider =
    getAgentE2EEnv("PROVIDER_NAME") ?? "openai-compatible";

  return {
    id: modelId,
    label: `Live Cloud E2E (${modelId})`,
    provider: provider as ModelProvider,
    capabilities: ["chat", "coder", "agent", "tool-use"],
    contextWindow: getLiveContextWindow(8_192),
    maxTokens: getLiveMaxTokens(4_096),
    timeoutMs: getLiveTimeoutMs(240_000),
    endpoint: getOpenAICompatibleEndpoint(),
    requestOptions: {
      temperature: 0,
    },
  };
}

function getDefaultModelId(provider: LiveE2EProvider): string {
  if (provider === "nvidia") {
    return "minimaxai/minimax-m3";
  }

  if (provider === "openai-compatible") {
    return getAgentE2EEnv("MODEL") ?? "gpt-4.1-mini";
  }

  return "qwen2.5-coder:7b";
}

function getNvidiaApiKey(): string | undefined {
  return getAgentE2EEnv("NVIDIA_API_KEY") ??
    process.env.NVIDIA_API_KEY;
}

async function hasExtensionNvidiaApiKey(): Promise<boolean> {
  try {
    return Boolean(
      await vscode.commands.executeCommand<boolean>(
        "nav.internal.agentE2EHasNvidiaApiKey",
      ),
    );
  } catch {
    return false;
  }
}

function getOpenAICompatibleApiKey(): string | undefined {
  return getAgentE2EEnv("API_KEY") ??
    process.env.OPENAI_API_KEY;
}

function getOpenAICompatibleEndpoint(): string | undefined {
  return getAgentE2EEnv("ENDPOINT") ??
    process.env.OPENAI_BASE_URL;
}

function getLiveMaxTokens(defaultValue: number): number {
  return getPositiveInteger(
    getAgentE2EEnv("MAX_TOKENS"),
    defaultValue,
  );
}

function getLiveContextWindow(defaultValue: number): number {
  return getPositiveInteger(
    getAgentE2EEnv("CONTEXT_WINDOW"),
    defaultValue,
  );
}

function getLiveTimeoutMs(defaultValue: number): number {
  return getPositiveInteger(
    getAgentE2EEnv("TIMEOUT_MS"),
    defaultValue,
  );
}

function getPositiveInteger(
  value: string | undefined,
  defaultValue: number,
): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : defaultValue;
}

function getAgentE2EEnv(name: string): string | undefined {
  return process.env[`NAV_AGENT_E2E_${name}`];
}

async function getInstalledOllamaModels(endpoint: string): Promise<string[]> {
  try {
    const response = await fetch(`${endpoint.replace(/\/$/, "")}/api/tags`);

    if (!response.ok) {
      return [];
    }

    const body = await response.json() as {
      models?: Array<{ name?: unknown; model?: unknown }>;
    };

    return (body.models ?? [])
      .map((model) =>
        typeof model.name === "string"
          ? model.name
          : typeof model.model === "string"
            ? model.model
            : undefined,
      )
      .filter((model): model is string => Boolean(model));
  } catch {
    return [];
  }
}
