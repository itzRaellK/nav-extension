import { AgentToolDescriptor } from "./agentTypes";
import { AgentToolRegistry } from "./agentToolRegistry";
import { createBrowserTools } from "./tools/browserTools";
import { createDiagnosticsTools } from "./tools/diagnosticsTools";
import { createGitTools } from "./tools/gitTools";
import { createTerminalTools } from "./tools/terminalTools";
import { createTestTools } from "./tools/testTools";
import { createWorkspaceReadTools } from "./tools/workspaceReadTools";
import { createWorkspaceWriteTools } from "./tools/workspaceWriteTools";

export function getCoreAgentToolContracts(): AgentToolDescriptor[] {
  return new AgentToolRegistry([
    ...createWorkspaceReadTools(),
    ...createWorkspaceWriteTools(),
    ...createTerminalTools(),
    ...createTestTools(),
    ...createGitTools(),
    ...createDiagnosticsTools(),
    ...createBrowserTools(),
  ]).list();
}
