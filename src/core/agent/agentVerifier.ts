import {
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentRunResult,
  AgentToolContext,
  AgentToolResult,
} from "./agentTypes";
import { AgentToolRegistry } from "./agentToolRegistry";

export type AgentVerificationStatus = "passed" | "failed" | "skipped";

export interface AgentVerificationStep {
  tool:
    | "git.diff"
    | "diagnostics.get"
    | "tests.run"
    | "browser.preview"
    | "project.structure";
  status: AgentVerificationStatus;
  input: Record<string, unknown>;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface AgentVerificationReport {
  runId: string;
  status: AgentVerificationStatus;
  steps: AgentVerificationStep[];
  summary: string;
}

export interface AgentVerifierOptions {
  scope?: "subtask" | "final";
  includeGitDiff?: boolean;
  includeDiagnostics?: boolean;
  includeTests?: boolean;
  includePreview?: boolean;
  includeProjectStructure?: boolean;
  packagePath?: string;
  testScript?: string;
  signal?: AbortSignal;
  requestApproval?(
    request: AgentApprovalRequest,
  ): Promise<AgentApprovalDecision>;
}

const DEFAULT_OPTIONS: Required<
  Pick<
    AgentVerifierOptions,
    "includeGitDiff" | "includeDiagnostics" | "includeTests" | "includePreview"
  >
> = {
  includeGitDiff: true,
  includeDiagnostics: true,
  includeTests: true,
  includePreview: false,
};

export class AgentVerifier {
  constructor(private readonly tools: AgentToolRegistry) {}

  async verify(
    result: AgentRunResult,
    options: AgentVerifierOptions = {},
  ): Promise<AgentVerificationReport> {
    const resolvedOptions = {
      ...DEFAULT_OPTIONS,
      ...options,
    };
    const scope = resolvedOptions.scope ?? "final";
    const includeProjectStructure =
      resolvedOptions.includeProjectStructure ?? scope === "final";
    let approvalSequence = 0;
    const context: AgentToolContext = {
      runId: result.runId,
      signal: resolvedOptions.signal,
      requestApproval: resolvedOptions.requestApproval
        ? async (request) => {
            approvalSequence += 1;
            return resolvedOptions.requestApproval?.({
              ...request,
              id: `${result.runId}-verification-${approvalSequence}`,
              runId: result.runId,
            }) ?? "denied";
          }
        : undefined,
    };
    const changedPaths = getChangedPaths(result);
    const steps: AgentVerificationStep[] = [];

    throwIfCanceled(resolvedOptions.signal);
    if (resolvedOptions.includeGitDiff) {
      steps.push(
        await this.runStep("git.diff", {
          includeUntracked: true,
          paths: changedPaths,
        }, context),
      );
    }

    throwIfCanceled(resolvedOptions.signal);
    if (resolvedOptions.includeDiagnostics) {
      steps.push(
        await this.runStep("diagnostics.get", {
          severity: "error",
          limit: 100,
        }, context),
      );
    }

    throwIfCanceled(resolvedOptions.signal);
    if (resolvedOptions.includePreview) {
      for (const path of changedPaths.filter(isHtmlPath)) {
        throwIfCanceled(resolvedOptions.signal);
        steps.push(
          await this.runStep("browser.preview", {
            path,
            open: true,
          }, context),
        );
      }
    }

    throwIfCanceled(resolvedOptions.signal);
    if (resolvedOptions.includeTests) {
      steps.push(
        await this.runStep("tests.run", {
          script: resolvedOptions.testScript,
          packagePath: resolvedOptions.packagePath,
        }, context),
      );
    }
    const structureStep = includeProjectStructure
      ? verifyProjectStructure(result)
      : undefined;

    if (structureStep) {
      steps.push(structureStep);
    }
    throwIfCanceled(resolvedOptions.signal);

    const status = summarizeStatus(steps);

    return {
      runId: result.runId,
      status,
      steps,
      summary: formatVerificationSummary(status, steps),
    };
  }

  private async runStep(
    tool: AgentVerificationStep["tool"],
    input: Record<string, unknown>,
    context: AgentToolContext,
  ): Promise<AgentVerificationStep> {
    throwIfCanceled(context.signal);

    if (!this.tools.get(tool)) {
      return {
        tool,
        status: "skipped",
        input,
        content: `${tool} is not registered.`,
      };
    }

    const sanitizedInput = removeUndefined(input);
    const observation = await this.tools.execute(tool, sanitizedInput, context);
    throwIfCanceled(context.signal);

    return {
      tool,
      status: getStepStatus(tool, observation),
      input: sanitizedInput,
      content: observation.content,
      metadata: observation.metadata,
    };
  }
}

function verifyProjectStructure(
  result: AgentRunResult,
): AgentVerificationStep | undefined {
  if (
    !hasViteProjectSignal(result) ||
    !hasChangedPath(result, "src/index.html") ||
    hasRootViteIndex(result)
  ) {
    return undefined;
  }

  return {
    tool: "project.structure",
    status: "failed",
    input: {
      framework: "vite",
      path: "src/index.html",
      expectedPath: "index.html",
    },
    content:
      "Vite project structure issue: index.html must be in the workspace root next to package.json and vite.config.*, not inside src. Move src/index.html to index.html and keep the React entry in src/main.tsx.",
    metadata: {
      code: "ERR_VITE_INDEX_LOCATION",
      path: "src/index.html",
      expectedPath: "index.html",
    },
  };
}

function hasViteProjectSignal(result: AgentRunResult): boolean {
  const files = result.workingSet.files.map((file) => file.path.toLowerCase());
  const commands = result.workingSet.commands
    .map((command) => [
      command.command,
      ...(command.args ?? []),
      command.script,
    ].filter(Boolean).join(" ").toLowerCase());

  return files.some((path) =>
    path === "vite.config.ts" ||
    path === "vite.config.js" ||
    path === "vite.config.mts" ||
    path === "package.json" ||
    path === "src/main.tsx" ||
    path === "src/main.jsx"
  ) || commands.some((command) => /\b(?:create-vite|vite@latest|vite)\b/.test(command));
}

function hasChangedPath(result: AgentRunResult, expected: string): boolean {
  return result.workingSet.files.some((file) =>
    file.operation !== "read" && file.path.toLowerCase() === expected
  );
}

function hasRootViteIndex(result: AgentRunResult): boolean {
  return result.workingSet.files.some((file) =>
    file.operation !== "read" &&
    (file.path.toLowerCase() === "index.html" ||
      (file.from?.toLowerCase() === "src/index.html" &&
        file.to?.toLowerCase() === "index.html"))
  );
}

function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new Error("Request canceled.");
  }
}

function isHtmlPath(path: string): boolean {
  return /\.(?:html|htm)$/i.test(path);
}

function getChangedPaths(result: AgentRunResult): string[] {
  return result.workingSet.files
    .filter((file) => file.operation !== "read")
    .map((file) => file.path)
    .slice(0, 20);
}

function getStepStatus(
  tool: AgentVerificationStep["tool"],
  observation: AgentToolResult,
): AgentVerificationStatus {
  if (observation.metadata?.skipped === true) {
    return "skipped";
  }

  if (observation.isError) {
    return "failed";
  }

  if (
    tool === "diagnostics.get" &&
    typeof observation.metadata?.count === "number" &&
    observation.metadata.count > 0
  ) {
    return "failed";
  }

  return "passed";
}

function summarizeStatus(
  steps: AgentVerificationStep[],
): AgentVerificationStatus {
  if (steps.some((step) => step.status === "failed")) {
    return "failed";
  }

  if (steps.length && steps.every((step) => step.status === "skipped")) {
    return "skipped";
  }

  return "passed";
}

function formatVerificationSummary(
  status: AgentVerificationStatus,
  steps: AgentVerificationStep[],
): string {
  const detail = steps
    .map((step) => `${step.tool}: ${step.status}`)
    .join("; ");

  return `Verification ${status}${detail ? ` (${detail})` : ""}.`;
}

function removeUndefined(
  input: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  );
}
