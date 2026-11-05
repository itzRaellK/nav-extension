import { AgentTool } from "../agentTypes";
import { formatNavRunReport, NavRunRecord } from "../navRunLog";

export interface RunReportHost {
  logPath: string;
  workspace: string;
  read(): Promise<NavRunRecord[]>;
  writeReport(markdown: string): Promise<string>;
}

export function createRunReportTools(host: RunReportHost): AgentTool[] {
  return [{
    name: "diagnostics.runReport",
    description:
      "Build a Markdown report of Nav's recent real runs, separating internal Nav problems (provider failures, runtime limits, tool errors) from development flow problems (failed commands, tests, verification and review). Use it when the user asks what has been failing or going wrong. It is saved locally; summarize it and name the most frequent problem.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "metadata",
    inputSchema: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["workspace", "all"],
          description:
            "workspace reports the current workspace; all reports every workspace. Defaults to workspace.",
        },
      },
      additionalProperties: false,
    },
    getActivity: () => ({
      kind: "validation",
      label: "Montando relatório de execuções...",
    }),
    execute: async (input) => {
      const scope = (input as { scope?: unknown } | undefined)?.scope === "all"
        ? "all"
        : "workspace";
      const records = await host.read();
      const report = formatNavRunReport(
        scope === "all"
          ? records
          : records.filter((record) => record.workspace === host.workspace),
        host.logPath,
      );
      const reportPath = await host.writeReport(report);

      return {
        content: report,
        metadata: { reportPath, scope, runs: records.length },
      };
    },
  }];
}
