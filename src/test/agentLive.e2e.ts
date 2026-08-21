import * as assert from "assert";
import * as vscode from "vscode";
import { AgentRuntime } from "../core/agent/agentRuntime";
import { AgentToolRegistry } from "../core/agent/agentToolRegistry";
import {
  AgentActivity,
  AgentApprovalRequest,
} from "../core/agent/agentTypes";
import { createAgentTurnDriver } from "../core/agent/nativeAgentTurnDriver";
import { createWorkspaceReadTools } from "../core/agent/tools/workspaceReadTools";
import { createWorkspaceWriteTools } from "../core/agent/tools/workspaceWriteTools";
import { ModelProfile } from "../core/modelRegistry";
import { OllamaProvider } from "../providers/ollama/ollamaProvider";

const MODEL_IDS = (
  process.env.NEXTDEV_AGENT_E2E_MODELS ??
  process.env.NEXTDEV_AGENT_E2E_MODEL ??
  "qwen2.5-coder:7b"
)
  .split(",")
  .map((modelId) => modelId.trim())
  .filter(Boolean);
const OLLAMA_ENDPOINT =
  process.env.NEXTDEV_AGENT_E2E_OLLAMA_ENDPOINT ?? "http://localhost:11434";

suite("Live agent loop", () => {
  for (const modelId of MODEL_IDS) {
    test(`reads, proposes, receives approval and edits through ${modelId}`, async function () {
    this.timeout(600_000);

    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspaceFolder, "The live E2E requires an open workspace folder.");

    const runSuffix = `${Date.now()}-${process.pid}`;
    const fixtureDirectoryName = `.nextdev-agent-e2e/run-${runSuffix}`;
    const fixtureRelativePath = `${fixtureDirectoryName}/fixture.ts`;
    const fixtureRoot = vscode.Uri.joinPath(
      workspaceFolder.uri,
      ".nextdev-agent-e2e",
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

      const profile: ModelProfile = {
        id: modelId,
        label: `Live E2E (${modelId})`,
        provider: "ollama",
        capabilities: ["chat", "coder", "agent", "tool-use"],
        maxTokens: 1_024,
        timeoutMs: 180_000,
        endpoint: OLLAMA_ENDPOINT,
        requestOptions: {
          temperature: 0,
          top_p: 0.9,
          think: false,
          keep_alive: "10m",
        },
      };
      const runtime = new AgentRuntime(
        createAgentTurnDriver(new OllamaProvider(profile)),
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
          `Mandatory sequence: first call workspace.readFile with path ${fixtureRelativePath}; then use the sha256 returned in metadata to call workspace.applyPatch; after the tool confirms the edit, return a final response.`,
          "Do not call any other tool and do not stop before the confirmed edit.",
        ].join(" "),
        maxSteps: 6,
        onActivity: (activity) => {
          activities.push(activity);
        },
        requestApproval: async (request) => {
          approvals.push(request);
          return "approved";
        },
      });
      const finalContent = Buffer.from(
        await vscode.workspace.fs.readFile(fixture),
      ).toString("utf8");
      const toolNames = result.steps
        .map((step) => step.decision)
        .filter((decision) => decision.type === "tool")
        .map((decision) => decision.name);
      const elapsedMs = Date.now() - startedAt;

      console.log(
        `[agent-live-e2e] model=${modelId} status=${result.status} elapsedMs=${elapsedMs} tools=${toolNames.join(",") || "none"} approvals=${approvals.length} content=${JSON.stringify(result.content.slice(0, 240))}`,
      );

      assert.strictEqual(
        result.status,
        "completed",
        `Agent did not complete: ${result.content}`,
      );
      assert.deepStrictEqual(toolNames, [
        "workspace.readFile",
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
      await vscode.workspace.fs.delete(fixtureDirectory, {
        recursive: true,
        useTrash: false,
      });

      if ((await vscode.workspace.fs.readDirectory(fixtureRoot)).length === 0) {
        await vscode.workspace.fs.delete(fixtureRoot, {
          recursive: false,
          useTrash: false,
        });
      }
    }
    });
  }
});
