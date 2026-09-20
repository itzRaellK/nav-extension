// Invoked explicitly with --extensionTestsPath.
// Uses the host profile's Secret Storage and never reads or prints credentials.
import * as assert from "assert";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import type { ModelProfile } from "../core/modelRegistry";
import type { AIChatResponse } from "../providers/aiProvider";

const PROVIDER = "deepseek";
const MODEL = "deepseek-v4-flash";

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension("nav.nav");
  assert.ok(extension, "Nav extension is not available in the test host.");
  await extension.activate();
  const reportPath = path.join(
    extension.extensionPath,
    "artifacts",
    "agent-diagnostics",
    "provider-health-deepseek.json",
  );

  try {
    const profile = await vscode.commands.executeCommand<ModelProfile>(
      "nav.internal.agentE2EConfiguredProfile",
      PROVIDER,
      MODEL,
    );
    assert.ok(profile, "Configured DeepSeek profile was not found.");
    assert.strictEqual(profile.provider, PROVIDER);
    assert.strictEqual(profile.id, MODEL);
    assert.ok(profile.endpoint, "DeepSeek profile needs an endpoint.");

    const startedAt = Date.now();
    const response = await vscode.commands.executeCommand<AIChatResponse>(
      "nav.internal.agentE2ECloudChat",
      {
        requestId: `provider-health-${Date.now()}`,
        profile: {
          ...profile,
          maxTokens: 32,
          timeoutMs: Math.min(profile.timeoutMs ?? 60_000, 60_000),
        },
        request: {
          messages: [
            {
              role: "user",
              content: "Reply only with: OK",
            },
          ],
          latencyPreference: "fast",
          allowEmptyResponse: false,
        },
      },
    );

    assert.ok(response?.content.trim(), "DeepSeek returned no visible content.");
    assert.match(response.content.trim(), /\bOK\b/i);

    const report = {
      event: "nav.provider-health",
      status: "passed",
      checkedAt: new Date().toISOString(),
      provider: profile.provider,
      model: profile.id,
      endpoint: profile.endpoint,
      elapsedMs: Date.now() - startedAt,
      responseChars: response.content.length,
    };
    await writeReport(reportPath, report);
    console.log(JSON.stringify(report));
  } catch (error) {
    const failure = error as Error & {
      category?: string;
      statusCode?: number;
    };
    await writeReport(reportPath, {
      event: "nav.provider-health",
      status: "failed",
      checkedAt: new Date().toISOString(),
      provider: PROVIDER,
      model: MODEL,
      category: failure.category,
      statusCode: failure.statusCode,
      message: failure.message,
    });
    throw error;
  }
}

async function writeReport(
  reportPath: string,
  report: Record<string, unknown>,
): Promise<void> {
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
}
