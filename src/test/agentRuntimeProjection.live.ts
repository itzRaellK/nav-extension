// Invoked explicitly with --extensionTestsPath=out/test/agentRuntimeProjection.live.js.
// Uses the configured VS Code Secret Storage bridge and never writes credentials
// or full provider prompts to artifacts.
import * as assert from "assert";
import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { ModelProfile } from "../core/modelRegistry";
import { AgentTurnRequest } from "../core/agent/agentTypes";
import { buildAgentDecisionMessages } from "../core/agent/jsonAgentTurnDriver";
import { AIChatRequest, AIChatResponse, AIChatUsage } from "../providers/aiProvider";
import { measureAIChatRequest } from "../providers/providerTelemetry";

interface SmokeTarget {
  provider: string;
  model: string;
}

interface BranchReport {
  branch: "raw" | "projection";
  requestHash: string;
  requestChars: number;
  messageCount: number;
  elapsedMs: number;
  responseChars: number;
  contentHash: string;
  usage: MeasuredUsage;
}

type MeasuredUsage = AIChatUsage & {
  inputTokens: number;
  outputTokens: number;
};

interface TargetReport {
  provider: string;
  model: string;
  profile: {
    contextWindow?: number;
    maxTokens?: number;
    timeoutMs?: number;
  };
  raw: BranchReport;
  projection: BranchReport;
  deltas: {
    requestChars: number;
    inputTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
    elapsedMs: number;
  };
}

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension("nav.nav");
  assert.ok(extension, "Nav extension is not available in the test host.");
  await extension.activate();

  const targets = parseTargets(
    process.env.NAV_RUNTIME_PROJECTION_SMOKE_TARGETS ??
      "deepseek:deepseek-v4-flash",
  );
  const maxProviderCalls = getPositiveIntegerEnv(
    "NAV_RUNTIME_PROJECTION_SMOKE_MAX_PROVIDER_CALLS",
    targets.length * 2,
  );
  assert.ok(
    maxProviderCalls >= targets.length * 2,
    "Call cap is lower than the required raw+projection calls.",
  );

  const checkedAt = new Date().toISOString();
  const reports: TargetReport[] = [];
  let providerCalls = 0;

  for (const target of targets) {
    const profile = await vscode.commands.executeCommand<ModelProfile>(
      "nav.internal.agentE2EConfiguredProfile",
      target.provider,
      target.model,
    );
    assert.ok(
      profile,
      `Configured profile not found for ${target.provider}/${target.model}.`,
    );
    const effectiveProfile = constrainProfile(profile);
    const rawRequest = createProjectionSmokeTurnRequest(false);
    const projectedRequest = createProjectionSmokeTurnRequest(true);
    const rawMessages = buildAgentDecisionMessages(rawRequest, {
      contextWindow: effectiveProfile.contextWindow,
      maxOutputTokens: effectiveProfile.maxTokens,
    });
    const projectedMessages = buildAgentDecisionMessages(projectedRequest, {
      contextWindow: effectiveProfile.contextWindow,
      maxOutputTokens: effectiveProfile.maxTokens,
    });
    const rawSerialized = JSON.stringify(rawMessages);
    const projectedSerialized = JSON.stringify(projectedMessages);

    assert.match(rawSerialized, /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/);
    assert.doesNotMatch(
      projectedSerialized,
      /RAW_AUTH_LITERAL_SHOULD_BE_OMITTED/,
    );
    assert.match(projectedSerialized, /checkpointProjection/);
    assert.match(projectedSerialized, /sha-auth-current/);
    assert.match(projectedSerialized, /RETAINED_LOGIN_LITERAL_SHOULD_STAY/);

    const raw = await callBranch({
      extensionPath: extension.extensionPath,
      profile: effectiveProfile,
      target,
      branch: "raw",
      messages: rawMessages,
    });
    providerCalls += 1;
    assert.ok(providerCalls <= maxProviderCalls, "Provider call cap exceeded.");

    const projection = await callBranch({
      extensionPath: extension.extensionPath,
      profile: effectiveProfile,
      target,
      branch: "projection",
      messages: projectedMessages,
    });
    providerCalls += 1;
    assert.ok(providerCalls <= maxProviderCalls, "Provider call cap exceeded.");

    assert.ok(
      projection.requestChars < raw.requestChars,
      `Projection request should be smaller for ${target.provider}/${target.model}.`,
    );
    assert.ok(
      projection.usage.inputTokens < raw.usage.inputTokens,
      `Projection input tokens should be smaller for ${target.provider}/${target.model}.`,
    );

    reports.push({
      provider: target.provider,
      model: target.model,
      profile: {
        contextWindow: effectiveProfile.contextWindow,
        maxTokens: effectiveProfile.maxTokens,
        timeoutMs: effectiveProfile.timeoutMs,
      },
      raw,
      projection,
      deltas: {
        requestChars: projection.requestChars - raw.requestChars,
        inputTokens: projection.usage.inputTokens - raw.usage.inputTokens,
        outputTokens: projection.usage.outputTokens - raw.usage.outputTokens,
        reasoningTokens: subtractOptional(
          projection.usage.reasoningTokens,
          raw.usage.reasoningTokens,
        ),
        elapsedMs: projection.elapsedMs - raw.elapsedMs,
      },
    });
  }

  const report = {
    event: "agent-runtime-projection-smoke",
    status: "passed",
    checkedAt,
    providerCalls,
    targets: reports,
  };
  const reportPath = path.join(
    extension.extensionPath,
    "artifacts",
    "agent-runtime-projection-smoke",
    `${checkedAt.replace(/[:.]/g, "-")}.json`,
  );
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    event: "agent-runtime-projection-smoke",
    status: "passed",
    providerCalls,
    reportPath,
    targets: reports.map((target) => ({
      provider: target.provider,
      model: target.model,
      requestCharsDelta: target.deltas.requestChars,
      inputTokensDelta: target.deltas.inputTokens,
      outputTokensDelta: target.deltas.outputTokens,
      reasoningTokensDelta: target.deltas.reasoningTokens,
      elapsedMsDelta: target.deltas.elapsedMs,
    })),
  }));
}

function createProjectionSmokeTurnRequest(
  projectionEnabled: boolean,
): AgentTurnRequest {
  const rawAuthLiteral = [
    "RAW_AUTH_LITERAL_SHOULD_BE_OMITTED",
    "export interface AuthResult { requiresMfa: boolean; userId: string }",
    "function requiresSecondFactor(result: AuthResult) { return result.requiresMfa; }",
  ].join("\n").repeat(28);
  const retainedLoginLiteral = [
    "RETAINED_LOGIN_LITERAL_SHOULD_STAY",
    "LoginForm renders the MFA prompt after AuthResult.requiresMfa is true.",
  ].join("\n").repeat(10);

  return {
    runId: "projection-provider-smoke",
    goal: [
      "Return a final JSON decision.",
      "The final content must include PROJECTION_SMOKE_OK, src/auth.ts, sha-auth-current and LoginForm.",
      "Do not request tools; answer from the current agent state.",
    ].join(" "),
    context: "This is a bounded runtime projection smoke. Preserve provenance.",
    tools: [],
    steps: [
      {
        index: 0,
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/auth.ts" },
          callId: "call-auth",
        },
        observation: {
          content: rawAuthLiteral,
          metadata: {
            path: "src/auth.ts",
            sha256: "sha-auth-current",
          },
        },
        startedAt: "2026-09-23T00:00:00.000Z",
        completedAt: "2026-09-23T00:00:01.000Z",
      },
      {
        index: 1,
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/LoginForm.tsx" },
          callId: "call-login",
        },
        observation: {
          content: retainedLoginLiteral,
          metadata: {
            path: "src/LoginForm.tsx",
            sha256: "sha-login-current",
          },
        },
        startedAt: "2026-09-23T00:00:02.000Z",
        completedAt: "2026-09-23T00:00:03.000Z",
      },
    ],
    contextProjection: projectionEnabled
      ? {
          enabled: true,
          checkpoint: {
            id: "decision-auth-mfa",
            status: "sufficient",
            freshness: "fresh",
            summary: "AuthResult requires MFA support is already grounded.",
            provenance: [{
              path: "src/auth.ts",
              range: "1-12",
              sourceVersion: "sha-auth-current",
              summary: "AuthResult and requiresSecondFactor support MFA.",
            }],
            consumedStepIndexes: [0],
          },
        }
      : undefined,
  };
}

async function callBranch(options: {
  extensionPath: string;
  profile: ModelProfile;
  target: SmokeTarget;
  branch: BranchReport["branch"];
  messages: AIChatRequest["messages"];
}): Promise<BranchReport> {
  const request: AIChatRequest = {
    messages: options.messages,
    latencyPreference: "balanced",
    allowEmptyResponse: false,
  };
  const measurement = measureAIChatRequest(request);
  const startedAt = Date.now();
  const response = await vscode.commands.executeCommand<AIChatResponse>(
    "nav.internal.agentE2ECloudChat",
    {
      requestId: `projection-smoke-${options.target.provider}-${options.branch}-${Date.now()}`,
      profile: options.profile,
      request,
    },
  );
  const elapsedMs = Date.now() - startedAt;
  assert.ok(response?.content.trim(), `${options.branch} response is empty.`);
  assert.match(response.content, /PROJECTION_SMOKE_OK/i);
  assert.match(response.content, /src\/auth\.ts/i);
  assert.match(response.content, /sha-auth-current/i);
  assert.match(response.content, /LoginForm/i);
  const usage = response.usage;
  assertCompleteUsage(usage, options.branch);

  return {
    branch: options.branch,
    requestHash: sha256(JSON.stringify(request.messages)),
    requestChars: measurement.requestChars,
    messageCount: measurement.messageCount,
    elapsedMs,
    responseChars: response.content.length,
    contentHash: sha256(response.content),
    usage,
  };
}

function constrainProfile(profile: ModelProfile): ModelProfile {
  const maxOutputTokens = getPositiveIntegerEnv(
    "NAV_RUNTIME_PROJECTION_SMOKE_MAX_OUTPUT_TOKENS",
    1_024,
  );
  const timeoutMs = getPositiveIntegerEnv(
    "NAV_RUNTIME_PROJECTION_SMOKE_TIMEOUT_MS",
    120_000,
  );

  return {
    ...profile,
    maxTokens: Math.min(profile.maxTokens ?? maxOutputTokens, maxOutputTokens),
    timeoutMs: Math.min(profile.timeoutMs ?? timeoutMs, timeoutMs),
  };
}

function parseTargets(value: string): SmokeTarget[] {
  const targets = value.split(",").map((entry) => entry.trim()).filter(Boolean)
    .map((entry) => {
      const [provider, model] = entry.split(":");
      assert.ok(provider && model, `Invalid target '${entry}'. Use provider:model.`);
      return { provider, model };
    });
  assert.ok(targets.length, "At least one target is required.");
  return targets;
}

function assertCompleteUsage(
  usage: AIChatUsage | undefined,
  branch: string,
): asserts usage is MeasuredUsage {
  assert.ok(usage, `${branch} response did not include usage.`);
  assert.ok(
    Number.isFinite(usage.inputTokens),
    `${branch} response did not include inputTokens.`,
  );
  assert.ok(
    Number.isFinite(usage.outputTokens),
    `${branch} response did not include outputTokens.`,
  );
}

function subtractOptional(
  left: number | undefined,
  right: number | undefined,
): number | undefined {
  return left !== undefined && right !== undefined ? left - right : undefined;
}

function getPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
