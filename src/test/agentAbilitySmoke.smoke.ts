import * as assert from "assert";
import * as path from "path";
import * as vscode from "vscode";
import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentActivity,
  AgentApprovalRequest,
  AgentRunResult,
} from "../core/agent/agentTypes";
import { createAgentTurnDriver } from "../core/agent/nativeAgentTurnDriver";
import { createWorkspaceReadTools } from "../core/agent/tools/workspaceReadTools";
import { createWorkspaceWriteTools } from "../core/agent/tools/workspaceWriteTools";
import { ModelProfile } from "../core/modelRegistry";
import { createNavBrainEmbeddingProvider } from "../core/navBrain/navBrainEmbeddingProfiles";
import {
  AIChatResponse,
  isAIProviderError,
} from "../providers/aiProvider";
import { OllamaProvider } from "../providers/ollama/ollamaProvider";

type SmokeStatus = "passed" | "failed" | "skipped";
type SmokeScenario = "embedding" | "chat" | "agent-edit";

interface SmokeScenarioResult {
  scenario: SmokeScenario;
  status: SmokeStatus;
  elapsedMs: number;
  summary: string;
  detail?: string;
}

interface ModelSmokeResult {
  modelId: string;
  provider: "ollama";
  endpoint: string;
  status: SmokeStatus;
  scenarios: SmokeScenarioResult[];
  recommendation: string;
  strongestUse: string;
}

interface OllamaTag {
  name?: unknown;
  model?: unknown;
}

const OLLAMA_ENDPOINT =
  getSmokeEnv("OLLAMA_ENDPOINT") ?? "http://localhost:11434";
const MODEL_IDS = getSmokeEnv("MODELS")
  ?.split(",")
  .map((model) => model.trim())
  .filter(Boolean);
const REPORT_RELATIVE_PATH =
  getSmokeEnv("REPORT") ?? "docs/diagnostics/agent-ability-smoke.md";
const REQUEST_TIMEOUT_MS = getPositiveInteger(
  getSmokeEnv("TIMEOUT_MS"),
  60_000,
);
const AGENT_RUN_TIMEOUT_MS = getPositiveInteger(
  getSmokeEnv("AGENT_RUN_TIMEOUT_MS"),
  120_000,
);
const CONTEXT_WINDOW = getPositiveInteger(
  getSmokeEnv("CONTEXT_WINDOW"),
  8_192,
);
const MAX_MODELS = getPositiveInteger(getSmokeEnv("MAX_MODELS"), 100);

suite("Agent ability smoke", () => {
  test("classifies installed Ollama models for Nav agent mode", async function () {
    this.timeout(Math.max(600_000, REQUEST_TIMEOUT_MS * MAX_MODELS * 2));

    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspaceFolder, "The smoke test requires an open workspace.");

    const installedModels = await listInstalledOllamaModels(OLLAMA_ENDPOINT);
    const selectedModels = (MODEL_IDS ?? installedModels)
      .filter((model) => installedModels.includes(model))
      .slice(0, MAX_MODELS);
    const missingModels = (MODEL_IDS ?? []).filter(
      (model) => !installedModels.includes(model),
    );

    if (!selectedModels.length) {
      console.warn(
        `[agent-ability-smoke] no matching Ollama models found. Installed: ${installedModels.join(", ") || "(none)"}`,
      );
      this.skip();
      return;
    }

    const results: ModelSmokeResult[] = [];

    for (const modelId of selectedModels) {
      console.log(`[agent-ability-smoke] testing ${modelId}`);
      results.push(await runModelSmoke(modelId, workspaceFolder.uri));
      console.log(
        `[agent-ability-smoke] ${modelId} => ${results.at(-1)?.status}`,
      );
    }

    const report = renderSmokeReport({
      results,
      missingModels,
      installedModels,
    });
    const reportUri = vscode.Uri.joinPath(
      workspaceFolder.uri,
      ...REPORT_RELATIVE_PATH.split(/[\\/]/),
    );

    await vscode.workspace.fs.writeFile(reportUri, Buffer.from(report, "utf8"));
    console.log(`[agent-ability-smoke] wrote ${REPORT_RELATIVE_PATH}`);
    console.log(
      `[agent-ability-smoke] ${results.map((result) =>
        `${result.modelId}:${result.status}`
      ).join(" ")}`,
    );
  });
});

async function runModelSmoke(
  modelId: string,
  workspaceUri: vscode.Uri,
): Promise<ModelSmokeResult> {
  const scenarios: SmokeScenarioResult[] = [];

  if (isLikelyEmbeddingModel(modelId)) {
    scenarios.push(await runEmbeddingSmoke(modelId));
    return buildModelResult(modelId, scenarios);
  }

  scenarios.push(await runChatSmoke(modelId));

  if (scenarios.at(-1)?.status === "passed") {
    scenarios.push(await runAgentEditSmoke(modelId, workspaceUri));
  } else {
    scenarios.push({
      scenario: "agent-edit",
      status: "skipped",
      elapsedMs: 0,
      summary: "Skipped because the chat health check failed.",
    });
  }

  return buildModelResult(modelId, scenarios);
}

async function runEmbeddingSmoke(
  modelId: string,
): Promise<SmokeScenarioResult> {
  const startedAt = Date.now();
  console.log(`[agent-ability-smoke] ${modelId} embedding`);

  try {
    const provider = createNavBrainEmbeddingProvider({
      id: modelId,
      label: modelId,
      provider: "ollama",
      capabilities: ["embedding"],
      endpoint: OLLAMA_ENDPOINT,
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
    const vectors = await provider.embed([
      "Nav embedding smoke test for repository memory.",
    ]);

    return {
      scenario: "embedding",
      status: vectors.length ? "passed" : "failed",
      elapsedMs: Date.now() - startedAt,
      summary: vectors.length
        ? `Produced ${vectors.length} embedding vector(s).`
        : "The embedding provider returned no vectors.",
    };
  } catch (error) {
    return {
      scenario: "embedding",
      status: "failed",
      elapsedMs: Date.now() - startedAt,
      summary: "Embedding request failed.",
      detail: formatError(error),
    };
  }
}

async function runChatSmoke(modelId: string): Promise<SmokeScenarioResult> {
  const startedAt = Date.now();
  console.log(`[agent-ability-smoke] ${modelId} chat`);

  try {
    const response = await createOllamaProvider(modelId, {
      maxTokens: 24,
      timeoutMs: Math.min(REQUEST_TIMEOUT_MS, 180_000),
      requestOptions: {
        temperature: 0,
        top_p: 0.9,
        think: false,
        keep_alive: "10m",
        num_predict: 24,
      },
    }).chat({
      messages: [
        {
          role: "user",
          content: "Reply only with: OK",
        },
      ],
      allowEmptyResponse: true,
    });

    return {
      scenario: "chat",
      status: isOkResponse(response) ? "passed" : "failed",
      elapsedMs: Date.now() - startedAt,
      summary: isOkResponse(response)
        ? "Answered a minimal chat prompt."
        : "Answered, but did not follow the exact small-output instruction.",
      detail: response.content.slice(0, 400),
    };
  } catch (error) {
    return {
      scenario: "chat",
      status: "failed",
      elapsedMs: Date.now() - startedAt,
      summary: "Chat request failed.",
      detail: formatError(error),
    };
  }
}

async function runAgentEditSmoke(
  modelId: string,
  workspaceUri: vscode.Uri,
): Promise<SmokeScenarioResult> {
  const startedAt = Date.now();
  console.log(`[agent-ability-smoke] ${modelId} agent-edit`);
  const runSuffix = `${slugifyModelId(modelId)}-${Date.now()}-${process.pid}`;
  const fixtureRoot = vscode.Uri.joinPath(workspaceUri, ".nav-agent-smoke");
  const fixtureDirectory = vscode.Uri.joinPath(fixtureRoot, runSuffix);
  const fixtureRelativePath = `.nav-agent-smoke/${runSuffix}/fixture.ts`;
  const fixture = vscode.Uri.joinPath(fixtureDirectory, "fixture.ts");
  const initialContent = 'export const agentProbe = "before-agent";\n';
  const expectedContent = 'export const agentProbe = "after-agent";\n';
  const activities: AgentActivity[] = [];
  const approvals: AgentApprovalRequest[] = [];
  const abortController = new AbortController();
  const timeout = setTimeout(
    () => abortController.abort(),
    AGENT_RUN_TIMEOUT_MS,
  );

  try {
    await vscode.workspace.fs.createDirectory(fixtureDirectory);
    await vscode.workspace.fs.writeFile(fixture, Buffer.from(initialContent));

    const runtime = new AgentRuntime(
      createAgentTurnDriver(createOllamaProvider(modelId)),
      new AgentToolRegistry([
        ...createWorkspaceReadTools(),
        ...createWorkspaceWriteTools(),
      ]),
    );
    const result = await runtime.run({
      runId: `agent-smoke-${runSuffix}`,
      goal: [
        `Edit only ${fixtureRelativePath}.`,
        'Replace the exact string "before-agent" with "after-agent".',
        `Mandatory sequence: first call workspace.readFile with path ${fixtureRelativePath}; then call workspace.planChanges for an edit operation covering ${fixtureRelativePath}; then use the sha256 returned in metadata to call workspace.applyPatch; after the tool confirms the edit, return a final response.`,
        "Do not call any other tool and do not stop before the confirmed edit.",
      ].join(" "),
      maxSteps: 7,
      autonomy: "autoEdit",
      signal: abortController.signal,
      onActivity: (activity) => {
        activities.push(activity);
      },
      requestApproval: async (request) => {
        approvals.push(request);
        return "approved";
      },
    });
    const finalContent = await readWorkspaceText(fixture);
    const toolNames = getToolNames(result);
    const status = result.status === "completed" &&
      finalContent === expectedContent &&
      hasExpectedAgentToolSequence(toolNames)
      ? "passed"
      : "failed";

    return {
      scenario: "agent-edit",
      status,
      elapsedMs: Date.now() - startedAt,
      summary: status === "passed"
        ? `Completed read -> plan -> patch with ${approvals.length} approval(s).`
        : abortController.signal.aborted
          ? `Agent edit exceeded the ${Math.round(
              AGENT_RUN_TIMEOUT_MS / 1000,
            )}s practical run timeout.`
          : classifyAgentFailure(result, finalContent, toolNames),
      detail: [
        `Runtime status: ${result.status}`,
        `Tools: ${toolNames.join(", ") || "(none)"}`,
        `Approvals: ${approvals.length}`,
        `Activities: ${activities.length}`,
        result.failure ? `Failure: ${JSON.stringify(result.failure)}` : undefined,
        `Final response: ${result.content.slice(0, 500)}`,
      ].filter(Boolean).join("\n"),
    };
  } catch (error) {
    return {
      scenario: "agent-edit",
      status: "failed",
      elapsedMs: Date.now() - startedAt,
      summary: abortController.signal.aborted
        ? `Agent edit exceeded the ${Math.round(
            AGENT_RUN_TIMEOUT_MS / 1000,
          )}s practical run timeout.`
        : "Agent edit smoke failed before a complete result.",
      detail: formatError(error),
    };
  } finally {
    clearTimeout(timeout);
    await deleteWorkspaceUriIfExists(fixtureDirectory, {
      recursive: true,
      useTrash: false,
    });
    await deleteFixtureRootIfEmpty(fixtureRoot);
  }
}

function buildModelResult(
  modelId: string,
  scenarios: SmokeScenarioResult[],
): ModelSmokeResult {
  const agent = scenarios.find((scenario) => scenario.scenario === "agent-edit");
  const embedding = scenarios.find((scenario) => scenario.scenario === "embedding");
  const chat = scenarios.find((scenario) => scenario.scenario === "chat");
  const status: SmokeStatus =
    agent?.status === "passed" || embedding?.status === "passed"
      ? "passed"
      : chat?.status === "passed"
        ? "failed"
        : "failed";

  return {
    modelId,
    provider: "ollama",
    endpoint: OLLAMA_ENDPOINT,
    status,
    scenarios,
    recommendation: getRecommendation(modelId, scenarios),
    strongestUse: getStrongestUse(modelId, scenarios),
  };
}

function getRecommendation(
  modelId: string,
  scenarios: SmokeScenarioResult[],
): string {
  const agent = scenarios.find((scenario) => scenario.scenario === "agent-edit");
  const embedding = scenarios.find((scenario) => scenario.scenario === "embedding");
  const chat = scenarios.find((scenario) => scenario.scenario === "chat");

  if (agent?.status === "passed") {
    return "Mark as `agent` and `tool-use` for this PC; keep live E2E evidence before trusting it for larger multifile work.";
  }

  if (embedding?.status === "passed") {
    return "Use as `embedding` only. Do not route chat or agent work to it.";
  }

  if (hasSubscriptionFailure(scenarios)) {
    return "Unavailable through the current Ollama account. Do not route as a fallback unless the subscription/access issue is resolved.";
  }

  if (chat?.status === "passed") {
    return "Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.";
  }

  if (/ocr/i.test(modelId)) {
    return "Keep outside Nav agent routing; this is an OCR/document model, not a coding-agent candidate.";
  }

  if (isLikelyEmbeddingModel(modelId)) {
    return "Embedding candidate, but it failed the local embedding smoke. Check Ollama model health before using NavBrain.";
  }

  return "Do not use in Nav until the local model can answer a minimal chat prompt reliably.";
}

function getStrongestUse(
  modelId: string,
  scenarios: SmokeScenarioResult[],
): string {
  const lowered = modelId.toLowerCase();
  const agent = scenarios.find((scenario) => scenario.scenario === "agent-edit");
  const embedding = scenarios.find((scenario) => scenario.scenario === "embedding");

  if (embedding?.status === "passed" || isLikelyEmbeddingModel(modelId)) {
    return "Semantic embeddings for NavBrain and repository retrieval.";
  }

  if (agent?.status === "passed") {
    return "Small repository edits through Nav's agent loop.";
  }

  if (lowered.includes("ocr")) {
    return "OCR and document/image text extraction, not Nav repository-agent work.";
  }

  if (lowered.includes(":cloud")) {
    return "Cloud-hosted coding/reasoning if the Ollama account has access.";
  }

  if (lowered.includes("coder") || lowered.includes("code")) {
    return "Code suggestions, explanations, and focused single-file programming help.";
  }

  if (lowered.includes("deepseek") || lowered.includes("r1")) {
    return "Reasoning-heavy answers when latency is acceptable; not reliable as a tool loop unless proven.";
  }

  if (lowered.includes("gemma")) {
    return "Compact chat or context-condensation experiments, depending on observed output quality.";
  }

  if (lowered.includes("llama")) {
    return "General chat, summarization, and lightweight reasoning.";
  }

  if (lowered.includes("qwen")) {
    return "Coding/chat and planning; agent use depends heavily on model size and tool-call discipline.";
  }

  return "General local chat/coder experimentation; require more evidence before agent routing.";
}

function hasSubscriptionFailure(scenarios: SmokeScenarioResult[]): boolean {
  return scenarios.some((scenario) =>
    /requires a subscription|status=403|upgrade for access/i.test(
      scenario.detail ?? "",
    )
  );
}

function classifyAgentFailure(
  result: AgentRunResult,
  finalContent: string,
  toolNames: string[],
): string {
  if (result.failure?.source === "provider") {
    return `Provider ${result.failure.providerCategory ?? "unknown"} failure: ${result.failure.message}`;
  }

  if (result.status === "max_steps") {
    return "Reached the step limit before completing the required edit.";
  }

  if (/repeating the same tool call/i.test(result.content)) {
    return "Loop protection stopped repeated identical tool calls.";
  }

  if (!toolNames.length) {
    return "The model did not make a usable tool call.";
  }

  if (!hasExpectedAgentToolSequence(toolNames)) {
    return "The model used the wrong tool sequence for the agent contract.";
  }

  if (!finalContent.includes("after-agent")) {
    return "The run completed or advanced, but the expected file edit was not present.";
  }

  return result.content || "Agent edit failed without a specific runtime reason.";
}

function renderSmokeReport(input: {
  results: ModelSmokeResult[];
  missingModels: string[];
  installedModels: string[];
}): string {
  const lines = [
    "# Agent Ability Smoke Diagnostic",
    "",
    "Status: diagnostic",
    `Updated: ${new Date().toISOString()}`,
    "",
    "## Purpose",
    "",
    "Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.",
    "",
    "## Environment",
    "",
    `- Provider: Ollama`,
    `- Endpoint: ${OLLAMA_ENDPOINT}`,
    `- Request timeout: ${REQUEST_TIMEOUT_MS}ms`,
    `- Agent run timeout: ${AGENT_RUN_TIMEOUT_MS}ms`,
    `- Installed models: ${input.installedModels.join(", ") || "(none)"}`,
    input.missingModels.length
      ? `- Requested but missing: ${input.missingModels.join(", ")}`
      : undefined,
    "",
    "## Summary",
    "",
    "| Model | Result | Recommendation | Strongest Use |",
    "| --- | --- | --- | --- |",
    ...input.results.map((result) =>
      `| \`${escapeMarkdownTable(result.modelId)}\` | ${formatStatus(result.status)} | ${escapeMarkdownTable(result.recommendation)} | ${escapeMarkdownTable(result.strongestUse)} |`
    ),
    "",
    "## Details",
    "",
    ...input.results.flatMap(renderModelDetails),
    "## How To Rerun",
    "",
    "```powershell",
    "$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models",
    "$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'",
    "$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'",
    "npm run test:agent:smoke",
    "```",
    "",
  ].filter((line): line is string => line !== undefined);

  return `${lines.join("\n")}`;
}

function renderModelDetails(result: ModelSmokeResult): string[] {
  return [
    `### ${result.modelId}`,
    "",
    `Recommendation: ${result.recommendation}`,
    "",
    `Strongest use: ${result.strongestUse}`,
    "",
    "| Scenario | Status | Time | Summary |",
    "| --- | --- | ---: | --- |",
    ...result.scenarios.map((scenario) =>
      `| ${scenario.scenario} | ${formatStatus(scenario.status)} | ${formatDuration(scenario.elapsedMs)} | ${escapeMarkdownTable(scenario.summary)} |`
    ),
    "",
    ...result.scenarios.flatMap((scenario) =>
      scenario.detail
        ? [
            `<details><summary>${scenario.scenario} detail</summary>`,
            "",
            "```text",
            scenario.detail,
            "```",
            "",
            "</details>",
            "",
          ]
        : []
    ),
  ];
}

function createOllamaProvider(
  modelId: string,
  overrides: Partial<ModelProfile> = {},
): OllamaProvider {
  return new OllamaProvider({
    id: modelId,
    label: modelId,
    provider: "ollama",
    capabilities: ["chat", "coder", "agent", "tool-use"],
    contextWindow: CONTEXT_WINDOW,
    maxTokens: 4_096,
    timeoutMs: REQUEST_TIMEOUT_MS,
    endpoint: OLLAMA_ENDPOINT,
    requestOptions: {
      temperature: 0,
      top_p: 0.9,
      think: false,
      keep_alive: "10m",
    },
    ...overrides,
  });
}

async function listInstalledOllamaModels(endpoint: string): Promise<string[]> {
  const response = await fetch(`${endpoint.replace(/\/$/, "")}/api/tags`);

  if (!response.ok) {
    throw new Error(`Ollama returned HTTP ${response.status}.`);
  }

  const payload = (await response.json()) as {
    models?: OllamaTag[];
  };

  return (payload.models ?? [])
    .map((model) =>
      typeof model.name === "string"
        ? model.name
        : typeof model.model === "string"
          ? model.model
          : undefined,
    )
    .filter((model): model is string => Boolean(model))
    .sort((left, right) => left.localeCompare(right));
}

function getToolNames(result: AgentRunResult): string[] {
  return result.steps
    .map((step) => step.decision)
    .filter((decision) => decision.type === "tool")
    .map((decision) => decision.name);
}

function hasExpectedAgentToolSequence(toolNames: string[]): boolean {
  return (
    toolNames[0] === "workspace.readFile" &&
    toolNames[1] === "workspace.planChanges" &&
    toolNames.includes("workspace.applyPatch")
  );
}

function isOkResponse(response: AIChatResponse): boolean {
  return /\bOK\b/i.test(response.content);
}

function isLikelyEmbeddingModel(modelId: string): boolean {
  return /embed|embedding|nomic|bge|mxbai|e5-/i.test(modelId);
}

async function readWorkspaceText(uri: vscode.Uri): Promise<string> {
  return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8");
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

function formatError(error: unknown): string {
  if (isAIProviderError(error)) {
    return [
      `${error.category}: ${error.message}`,
      error.statusCode ? `status=${error.statusCode}` : undefined,
      error.retryAfterMs ? `retryAfterMs=${error.retryAfterMs}` : undefined,
    ].filter(Boolean).join("\n");
  }

  return error instanceof Error ? error.stack ?? error.message : String(error);
}

function formatStatus(status: SmokeStatus): string {
  if (status === "passed") {
    return "PASS";
  }

  if (status === "skipped") {
    return "SKIP";
  }

  return "FAIL";
}

function formatDuration(elapsedMs: number): string {
  if (elapsedMs <= 0) {
    return "-";
  }

  return `${(elapsedMs / 1000).toFixed(1)}s`;
}

function escapeMarkdownTable(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function slugifyModelId(modelId: string): string {
  return modelId.replace(/[^a-z0-9._-]+/gi, "-").slice(0, 80);
}

function getSmokeEnv(name: string): string | undefined {
  return process.env[`NAV_AGENT_SMOKE_${name}`];
}

function getPositiveInteger(
  value: string | undefined,
  defaultValue: number,
): number {
  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : defaultValue;
}
