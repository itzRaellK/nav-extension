import type {
  AgentSubtask,
  AgentSubtaskReceipt,
} from "./agentSubtasks";
import type { AgentToolRegistry } from "./agentToolRegistry";
import type {
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentRunResult,
} from "./agentTypes";
import {
  AgentVerificationReport,
  AgentVerifier,
  AgentVerifierOptions,
} from "./agentVerifier";

export interface AgentSubtaskVerificationContext {
  runId: string;
  tools: AgentToolRegistry;
  signal: AbortSignal;
  verifierPolicy?: Pick<
    AgentVerifierOptions,
    | "includeGitDiff"
    | "includeDiagnostics"
    | "includePreview"
    | "includeTests"
    | "packagePath"
    | "testScript"
  >;
  requestApproval(
    request: AgentApprovalRequest,
  ): Promise<AgentApprovalDecision>;
}

export async function verifyAgentSubtaskResult(
  request: AgentSubtaskVerificationContext,
  result: AgentRunResult,
): Promise<AgentVerificationReport | undefined> {
  if (!result.workingSet.files.some((file) => file.operation !== "read")) {
    return undefined;
  }

  const policy = request.verifierPolicy;

  if (
    policy &&
    !policy.includeGitDiff &&
    !policy.includeDiagnostics &&
    !policy.includePreview &&
    !policy.includeTests
  ) {
    return undefined;
  }

  return new AgentVerifier(request.tools).verify(result, {
    scope: "subtask",
    includeGitDiff: false,
    includeDiagnostics: policy?.includeDiagnostics ?? true,
    includePreview: false,
    includeTests: false,
    includeProjectStructure: false,
    signal: request.signal,
    requestApproval: request.requestApproval,
  });
}

export async function validateCompletedReceiptFreshness(
  request: AgentSubtaskVerificationContext,
  receipt: AgentSubtaskReceipt,
): Promise<string[]> {
  const issues: string[] = [];

  for (const [path, expectedSha] of Object.entries(getReceiptAfterShas(receipt))) {
    const currentSha = await readCurrentAgentSubtaskFileSha(request, path);

    if (!currentSha) {
      issues.push(`Could not revalidate completed receipt for ${path}.`);
    } else if (currentSha !== expectedSha) {
      issues.push(
        `${path} changed after ${receipt.taskId}; expected ${expectedSha}, found ${currentSha}.`,
      );
    }
  }

  return issues;
}

export async function validateDependencyReceipts(
  request: AgentSubtaskVerificationContext,
  task: AgentSubtask,
  receipts: AgentSubtaskReceipt[],
): Promise<
  | {
      status: "blocked" | "stale";
      issues: string[];
    }
  | undefined
> {
  const issues: string[] = [];

  for (const dependencyId of task.dependencyIds) {
    const receipt = receipts.find((item) => item.taskId === dependencyId);

    if (!receipt) {
      issues.push(`Missing dependency receipt: ${dependencyId}.`);
      continue;
    }

    if (receipt.status !== "completed") {
      issues.push(`Dependency ${dependencyId} is ${receipt.status}.`);
      continue;
    }

    for (const [path, expectedSha] of Object.entries(getReceiptAfterShas(receipt))) {
      const currentSha = await readCurrentAgentSubtaskFileSha(request, path);

      if (!currentSha) {
        issues.push(`Could not revalidate ${path} for ${dependencyId}.`);
      } else if (currentSha !== expectedSha) {
        return {
          status: "stale",
          issues: [
            `${path} changed after ${dependencyId}; expected ${expectedSha}, found ${currentSha}.`,
          ],
        };
      }
    }
  }

  return issues.length
    ? {
        status: "blocked",
        issues,
      }
    : undefined;
}

export async function readCurrentAgentSubtaskFileSha(
  request: Pick<
    AgentSubtaskVerificationContext,
    "runId" | "tools" | "signal"
  >,
  path: string,
): Promise<string | undefined> {
  if (!request.tools.get("workspace.readFile")) {
    return undefined;
  }

  try {
    const result = await request.tools.execute(
      "workspace.readFile",
      {
        path,
        maxChars: 1_000,
      },
      {
        runId: request.runId,
        signal: request.signal,
      },
    );

    return getString(result.metadata?.sha256);
  } catch {
    return undefined;
  }
}

function getReceiptAfterShas(
  receipt: AgentSubtaskReceipt,
): Record<string, string> {
  const afterShas = Object.fromEntries(
    Object.entries(receipt.fileShas)
      .flatMap(([path, sha]) => sha.after ? [[path, sha.after]] : []),
  );

  return Object.keys(afterShas).length
    ? afterShas
    : receipt.resultingSha256;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}
