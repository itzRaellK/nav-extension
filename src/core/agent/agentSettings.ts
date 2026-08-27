import * as vscode from "vscode";
import { AgentAutonomyPreset } from "./agentTypes";
import {
  AgentCommandPolicy,
  getAgentCommandPolicy,
} from "./agentCommandPolicy";
import type { WebAccessPolicy } from "./tools/webTools";

export interface AgentVerifierPolicy {
  includeGitDiff: boolean;
  includeDiagnostics: boolean;
  includePreview: boolean;
  includeTests: boolean;
  testScript?: string;
}

export interface AgentSettings {
  defaultAutonomy: AgentAutonomyPreset;
  enableVscodeLmTools: boolean;
  web: WebAccessPolicy;
  commands: AgentCommandPolicy;
  verifier: AgentVerifierPolicy;
}

const DEFAULT_VERIFIER_POLICY: AgentVerifierPolicy = {
  includeGitDiff: true,
  includeDiagnostics: true,
  includePreview: true,
  includeTests: false,
};

const DEFAULT_WEB_POLICY: WebAccessPolicy = {
  enabled: false,
  allowedHosts: [],
  blockedHosts: [],
  timeoutMs: 15_000,
  maxResponseBytes: 1_000_000,
  maxObservationChars: 12_000,
  maxSearchResults: 5,
};

export function getAgentSettings(): AgentSettings {
  const agentConfig = vscode.workspace.getConfiguration("nav.agent");
  const verifierConfig = vscode.workspace.getConfiguration(
    "nav.agent.verifier",
  );
  const webConfig = vscode.workspace.getConfiguration("nav.agent.web");

  return {
    defaultAutonomy: normalizeAutonomy(
      agentConfig.get<AgentAutonomyPreset>("defaultAutonomy", "ask"),
    ),
    enableVscodeLmTools: agentConfig.get("enableVscodeLmTools", false),
    web: normalizeWebPolicy({
      enabled: webConfig.get("enabled", DEFAULT_WEB_POLICY.enabled),
      allowedHosts: webConfig.get(
        "allowedHosts",
        DEFAULT_WEB_POLICY.allowedHosts,
      ),
      blockedHosts: webConfig.get(
        "blockedHosts",
        DEFAULT_WEB_POLICY.blockedHosts,
      ),
      timeoutMs: webConfig.get("timeoutMs", DEFAULT_WEB_POLICY.timeoutMs),
      maxResponseBytes: webConfig.get(
        "maxResponseBytes",
        DEFAULT_WEB_POLICY.maxResponseBytes,
      ),
      maxObservationChars: webConfig.get(
        "maxObservationChars",
        DEFAULT_WEB_POLICY.maxObservationChars,
      ),
      maxSearchResults: webConfig.get(
        "maxSearchResults",
        DEFAULT_WEB_POLICY.maxSearchResults,
      ),
    }),
    commands: getAgentCommandPolicy(),
    verifier: {
      includeGitDiff: verifierConfig.get(
        "includeGitDiff",
        DEFAULT_VERIFIER_POLICY.includeGitDiff,
      ),
      includeDiagnostics: verifierConfig.get(
        "includeDiagnostics",
        DEFAULT_VERIFIER_POLICY.includeDiagnostics,
      ),
      includePreview: verifierConfig.get(
        "includePreview",
        DEFAULT_VERIFIER_POLICY.includePreview,
      ),
      includeTests: verifierConfig.get(
        "includeTests",
        DEFAULT_VERIFIER_POLICY.includeTests,
      ),
      testScript: normalizeOptionalString(verifierConfig.get("testScript")),
    },
  };
}

export async function saveAgentSettings(
  settings: AgentSettings,
): Promise<void> {
  const target = vscode.ConfigurationTarget.Global;
  const agentConfig = vscode.workspace.getConfiguration("nav.agent");
  const commandConfig = vscode.workspace.getConfiguration(
    "nav.agent.commands",
  );
  const verifierConfig = vscode.workspace.getConfiguration(
    "nav.agent.verifier",
  );
  const webConfig = vscode.workspace.getConfiguration("nav.agent.web");
  const normalized = normalizeAgentSettings(settings);

  await agentConfig.update(
    "defaultAutonomy",
    normalized.defaultAutonomy,
    target,
  );
  await agentConfig.update(
    "enableVscodeLmTools",
    normalized.enableVscodeLmTools,
    target,
  );
  await webConfig.update("enabled", normalized.web.enabled, target);
  await webConfig.update("allowedHosts", normalized.web.allowedHosts, target);
  await webConfig.update("blockedHosts", normalized.web.blockedHosts, target);
  await webConfig.update("timeoutMs", normalized.web.timeoutMs, target);
  await webConfig.update(
    "maxResponseBytes",
    normalized.web.maxResponseBytes,
    target,
  );
  await webConfig.update(
    "maxObservationChars",
    normalized.web.maxObservationChars,
    target,
  );
  await webConfig.update(
    "maxSearchResults",
    normalized.web.maxSearchResults,
    target,
  );
  await commandConfig.update(
    "autoApproveTerminalCommands",
    normalized.commands.autoApproveTerminalCommands,
    target,
  );
  await commandConfig.update(
    "autoApprovePackageScripts",
    normalized.commands.autoApprovePackageScripts,
    target,
  );
  await commandConfig.update(
    "requireApprovalForUnlistedCommands",
    normalized.commands.requireApprovalForUnlistedCommands,
    target,
  );
  await verifierConfig.update(
    "includeGitDiff",
    normalized.verifier.includeGitDiff,
    target,
  );
  await verifierConfig.update(
    "includeDiagnostics",
    normalized.verifier.includeDiagnostics,
    target,
  );
  await verifierConfig.update(
    "includePreview",
    normalized.verifier.includePreview,
    target,
  );
  await verifierConfig.update(
    "includeTests",
    normalized.verifier.includeTests,
    target,
  );
  await verifierConfig.update("testScript", normalized.verifier.testScript, target);
}

function normalizeAgentSettings(settings: AgentSettings): AgentSettings {
  return {
    defaultAutonomy: normalizeAutonomy(settings.defaultAutonomy),
    enableVscodeLmTools: Boolean(settings.enableVscodeLmTools),
    web: normalizeWebPolicy(settings.web),
    commands: {
      autoApproveTerminalCommands: normalizeStringList(
        settings.commands.autoApproveTerminalCommands,
      ),
      autoApprovePackageScripts: normalizeStringList(
        settings.commands.autoApprovePackageScripts,
      ),
      requireApprovalForUnlistedCommands: Boolean(
        settings.commands.requireApprovalForUnlistedCommands,
      ),
    },
    verifier: {
      includeGitDiff: Boolean(settings.verifier.includeGitDiff),
      includeDiagnostics: Boolean(settings.verifier.includeDiagnostics),
      includePreview: Boolean(settings.verifier.includePreview),
      includeTests: Boolean(settings.verifier.includeTests),
      testScript: normalizeOptionalString(settings.verifier.testScript),
    },
  };
}

function normalizeWebPolicy(value: Partial<WebAccessPolicy> | undefined): WebAccessPolicy {
  const policy = value ?? {};

  return {
    enabled: Boolean(policy.enabled),
    allowedHosts: normalizeStringList(policy.allowedHosts),
    blockedHosts: normalizeStringList(policy.blockedHosts),
    timeoutMs: normalizePositiveInteger(
      policy.timeoutMs,
      DEFAULT_WEB_POLICY.timeoutMs,
    ),
    maxResponseBytes: normalizePositiveInteger(
      policy.maxResponseBytes,
      DEFAULT_WEB_POLICY.maxResponseBytes,
    ),
    maxObservationChars: normalizePositiveInteger(
      policy.maxObservationChars,
      DEFAULT_WEB_POLICY.maxObservationChars,
    ),
    maxSearchResults: Math.min(
      normalizePositiveInteger(
        policy.maxSearchResults,
        DEFAULT_WEB_POLICY.maxSearchResults,
      ),
      10,
    ),
  };
}

function normalizeAutonomy(value: unknown): AgentAutonomyPreset {
  return value === "autoEdit" || value === "planOnly" ? value : "ask";
}

function normalizeStringList(values: unknown): string[] {
  return Array.isArray(values)
    ? [...new Set(
        values
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim())
          .filter(Boolean),
      )]
    : [];
}

function normalizeOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : undefined;
}

function normalizePositiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}
