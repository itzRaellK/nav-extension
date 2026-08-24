import * as vscode from "vscode";
import { AgentAutonomyPreset } from "./agentTypes";
import {
  AgentCommandPolicy,
  getAgentCommandPolicy,
} from "./agentCommandPolicy";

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
  commands: AgentCommandPolicy;
  verifier: AgentVerifierPolicy;
}

const DEFAULT_VERIFIER_POLICY: AgentVerifierPolicy = {
  includeGitDiff: true,
  includeDiagnostics: true,
  includePreview: true,
  includeTests: false,
};

export function getAgentSettings(): AgentSettings {
  const agentConfig = vscode.workspace.getConfiguration("nav.agent");
  const verifierConfig = vscode.workspace.getConfiguration(
    "nav.agent.verifier",
  );

  return {
    defaultAutonomy: normalizeAutonomy(
      agentConfig.get<AgentAutonomyPreset>("defaultAutonomy", "ask"),
    ),
    enableVscodeLmTools: agentConfig.get("enableVscodeLmTools", false),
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
