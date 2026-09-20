import type { AgentSubtaskCompletionAssessment } from "./agentSubtaskCompletion";
import type {
  AgentSubtask,
  AgentSubtaskFileSha,
  AgentSubtaskReceipt,
} from "./agentSubtasks";
import {
  readCurrentAgentSubtaskFileSha,
  type AgentSubtaskVerificationContext,
} from "./agentSubtaskVerifier";
import type {
  AgentRunResult,
  AgentStep,
  AgentWorkingSetFile,
} from "./agentTypes";
import type { AgentVerificationReport } from "./agentVerifier";

export function buildAgentSubtaskReceipt(options: {
  task: AgentSubtask;
  result: AgentRunResult;
  assessment: AgentSubtaskCompletionAssessment;
  verification?: AgentVerificationReport;
}): AgentSubtaskReceipt {
  const { task, result, assessment, verification } = options;
  const changedFiles = result.workingSet.files
    .filter((file) => file.operation !== "read");
  const fileShas = buildSubtaskFileShas(result, changedFiles);
  const resultingSha256 = Object.fromEntries(
    changedFiles
      .filter((file) => Boolean(file.sha256))
      .map((file) => [file.path, file.sha256 as string]),
  );

  return {
    taskId: task.id,
    status: assessment.status,
    summary: assessment.summary.slice(0, 500),
    changedFiles,
    fileShas,
    resultingSha256,
    exportedContracts: assessment.status === "completed"
      ? task.exportedContracts
      : [],
    acceptance: assessment.acceptance,
    unresolvedIssues: assessment.issues,
    undoActions: result.undoPlan,
    verification,
    completedAt: new Date().toISOString(),
  };
}

export async function refreshAgentSubtaskResultFileShas(
  request: Pick<
    AgentSubtaskVerificationContext,
    "runId" | "tools" | "signal"
  >,
  result: AgentRunResult,
): Promise<AgentRunResult> {
  if (!request.tools.get("workspace.readFile")) {
    return result;
  }

  const files = await Promise.all(
    result.workingSet.files.map(async (file) => {
      if (file.operation === "read" || file.operation === "deleted") {
        return file;
      }

      const sha256 = await readCurrentAgentSubtaskFileSha(request, file.path);
      return sha256 ? { ...file, sha256 } : file;
    }),
  );

  return {
    ...result,
    workingSet: {
      ...result.workingSet,
      files,
    },
  };
}

export function buildBlockedAgentSubtaskReceipt(
  task: AgentSubtask,
  invalidation: {
    status: "blocked" | "stale";
    issues: string[];
  },
): AgentSubtaskReceipt {
  return {
    taskId: task.id,
    status: invalidation.status,
    summary: invalidation.issues.join(" "),
    changedFiles: [],
    fileShas: {},
    resultingSha256: {},
    exportedContracts: [],
    acceptance: invalidation.issues.map((issue) => ({
      criterion: "Dependency readiness",
      status: "failed",
      evidence: issue,
    })),
    unresolvedIssues: invalidation.issues,
    undoActions: [],
    completedAt: new Date().toISOString(),
  };
}

export function buildStaleSubtaskReceipt(options: {
  taskId: string;
  issues: string[];
}): AgentSubtaskReceipt {
  return {
    taskId: options.taskId,
    status: "stale",
    summary: options.issues.join(" "),
    changedFiles: [],
    fileShas: {},
    resultingSha256: {},
    exportedContracts: [],
    acceptance: options.issues.map((issue) => ({
      criterion: "Receipt freshness",
      status: "failed",
      evidence: issue,
    })),
    unresolvedIssues: options.issues,
    undoActions: [],
    completedAt: new Date().toISOString(),
  };
}

function buildSubtaskFileShas(
  result: AgentRunResult,
  changedFiles: AgentWorkingSetFile[],
): Record<string, AgentSubtaskFileSha> {
  const beforeByPath = collectBeforeShas(result.steps);

  return Object.fromEntries(
    changedFiles.map((file) => {
      const beforePath = file.from ?? file.path;
      const sha: AgentSubtaskFileSha = {
        before: beforeByPath.get(beforePath),
        after: file.operation === "deleted" ? undefined : file.sha256,
        from: file.from,
        to: file.to,
      };

      return [file.path, compactFileSha(sha)];
    }),
  );
}

function collectBeforeShas(steps: AgentStep[]): Map<string, string> {
  const beforeByPath = new Map<string, string>();

  for (const step of steps) {
    if (step.decision.type !== "tool") {
      continue;
    }

    const metadata = step.observation?.metadata;
    const input = getObject(step.decision.input);

    if (
      (step.decision.name === "workspace.readFile" ||
        step.decision.name === "workspace.readRange") &&
      metadata
    ) {
      const path = getString(metadata.path) ?? getString(input?.path);
      const sha256 = getString(metadata.sha256);

      if (path && sha256 && !beforeByPath.has(path)) {
        beforeByPath.set(path, sha256);
      }
    }

    if (step.decision.name === "workspace.applyPatch" && input) {
      for (const change of getObjectArray(input.changes)) {
        rememberExpectedSha(beforeByPath, change.path, change.expectedSha256);
      }
    }

    if (step.decision.name === "workspace.deleteFile" && input) {
      for (const file of getObjectArray(input.files)) {
        rememberExpectedSha(beforeByPath, file.path, file.expectedSha256);
      }
    }

    if (step.decision.name === "workspace.renameFile" && input) {
      for (const file of getObjectArray(input.files)) {
        rememberExpectedSha(beforeByPath, file.from, file.expectedSha256);
      }
    }
  }

  return beforeByPath;
}

function rememberExpectedSha(
  beforeByPath: Map<string, string>,
  pathValue: unknown,
  shaValue: unknown,
): void {
  const path = getString(pathValue);
  const sha256 = getString(shaValue);

  if (path && sha256 && !beforeByPath.has(path)) {
    beforeByPath.set(path, sha256);
  }
}

function compactFileSha(value: AgentSubtaskFileSha): AgentSubtaskFileSha {
  return {
    ...(value.before ? { before: value.before } : {}),
    ...(value.after ? { after: value.after } : {}),
    ...(value.from ? { from: value.from } : {}),
    ...(value.to ? { to: value.to } : {}),
  };
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getObjectArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) &&
        typeof item === "object" &&
        !Array.isArray(item),
    )
    : [];
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}
