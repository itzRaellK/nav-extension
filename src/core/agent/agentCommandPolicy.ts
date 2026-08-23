import * as vscode from "vscode";

export interface AgentCommandPolicy {
  autoApproveTerminalCommands: string[];
  autoApprovePackageScripts: string[];
  requireApprovalForUnlistedCommands: boolean;
}

const DEFAULT_AUTO_APPROVE_PACKAGE_SCRIPTS = [
  "test",
  "lint",
  "check-types",
  "typecheck",
  "build",
  "compile",
];

const DEFAULT_AUTO_APPROVE_TERMINAL_COMMANDS = [
  "npm test",
  "npm run test",
  "npm run lint",
  "npm run check-types",
  "npm run typecheck",
  "npm run build",
  "npm run compile",
];

export const DEFAULT_AGENT_COMMAND_POLICY: AgentCommandPolicy = {
  autoApproveTerminalCommands: DEFAULT_AUTO_APPROVE_TERMINAL_COMMANDS,
  autoApprovePackageScripts: DEFAULT_AUTO_APPROVE_PACKAGE_SCRIPTS,
  requireApprovalForUnlistedCommands: true,
};

export function getAgentCommandPolicy(): AgentCommandPolicy {
  const config = vscode.workspace.getConfiguration("nav.agent.commands");

  return {
    autoApproveTerminalCommands: normalizeStringList(
      config.get<string[]>(
        "autoApproveTerminalCommands",
        DEFAULT_AGENT_COMMAND_POLICY.autoApproveTerminalCommands,
      ),
    ),
    autoApprovePackageScripts: normalizeStringList(
      config.get<string[]>(
        "autoApprovePackageScripts",
        DEFAULT_AGENT_COMMAND_POLICY.autoApprovePackageScripts,
      ),
    ),
    requireApprovalForUnlistedCommands: config.get<boolean>(
      "requireApprovalForUnlistedCommands",
      DEFAULT_AGENT_COMMAND_POLICY.requireApprovalForUnlistedCommands,
    ),
  };
}

export function isTerminalCommandAutoApproved(
  renderedCommand: string,
  policy: AgentCommandPolicy,
): boolean {
  const normalized = normalizeCommand(renderedCommand);

  return policy.autoApproveTerminalCommands
    .map(normalizeCommand)
    .includes(normalized);
}

export function isPackageScriptAutoApproved(
  script: string,
  policy: AgentCommandPolicy,
): boolean {
  const normalized = script.trim().toLowerCase();

  return policy.autoApprovePackageScripts
    .map((candidate) => candidate.trim().toLowerCase())
    .includes(normalized);
}

function normalizeStringList(values: string[] | undefined): string[] {
  return Array.isArray(values)
    ? values
      .map((value) => value.trim())
      .filter(Boolean)
    : [];
}

function normalizeCommand(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
