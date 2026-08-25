import {
  AgentRunResult,
  AgentWorkingSetFile,
} from "./agentTypes";
import {
  AgentSubtask,
  AgentSubtaskReceipt,
  AgentSubtaskReceiptStatus,
  PlannedOperation,
} from "./agentSubtasks";
import { AgentVerificationReport } from "./agentVerifier";

export interface AgentSubtaskCompletionAssessment {
  status: AgentSubtaskReceiptStatus;
  issues: string[];
  summary: string;
}

export function assessAgentSubtaskCompletion(options: {
  task: AgentSubtask;
  operationsById: Map<string, PlannedOperation>;
  result: AgentRunResult;
  verification?: AgentVerificationReport;
}): AgentSubtaskCompletionAssessment {
  const { task, operationsById, result, verification } = options;

  if (result.status !== "completed") {
    return {
      status: result.status,
      issues: [result.failure?.message ?? result.content],
      summary: result.failure?.message ?? result.content,
    };
  }

  if (verification?.status === "failed") {
    return {
      status: "failed",
      issues: [verification.summary],
      summary: `Verification failed: ${verification.summary}`,
    };
  }

  const operations = task.operationIds
    .map((id) => operationsById.get(id))
    .filter((operation): operation is PlannedOperation => Boolean(operation));
  const issues = operations.flatMap((operation) =>
    findMissingOperationEvidence(operation, result.workingSet.files)
  );

  if (issues.length) {
    return {
      status: "failed",
      issues,
      summary: issues.join(" "),
    };
  }

  return {
    status: "completed",
    issues: [],
    summary: result.content,
  };
}

export function buildAgentSubtaskReceipt(options: {
  task: AgentSubtask;
  result: AgentRunResult;
  assessment: AgentSubtaskCompletionAssessment;
  verification?: AgentVerificationReport;
}): AgentSubtaskReceipt {
  const { task, result, assessment, verification } = options;
  const changedFiles = result.workingSet.files
    .filter((file) => file.operation !== "read");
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
    resultingSha256,
    exportedContracts: assessment.status === "completed"
      ? task.exportedContracts
      : [],
    unresolvedIssues: assessment.issues,
    undoActions: result.undoPlan,
    verification,
    completedAt: new Date().toISOString(),
  };
}

export function buildSyntheticSubtaskVerification(options: {
  runId: string;
  issues: string[];
}): AgentVerificationReport {
  return {
    runId: options.runId,
    status: "failed",
    steps: [],
    summary: options.issues.join(" "),
  };
}

function findMissingOperationEvidence(
  operation: PlannedOperation,
  files: AgentWorkingSetFile[],
): string[] {
  switch (operation.kind) {
    case "create":
      return requireFileOperation(operation.target?.path, "created", files);
    case "edit":
      return requireFileOperation(operation.target?.path, "modified", files);
    case "delete":
      return requireFileOperation(operation.target?.path, "deleted", files);
    case "rename":
      return requireRenameOperation(operation, files);
    case "command":
    case "verify":
    case "inspect":
      return [];
  }
}

function requireFileOperation(
  path: string | undefined,
  operation: AgentWorkingSetFile["operation"],
  files: AgentWorkingSetFile[],
): string[] {
  if (!path) {
    return [];
  }

  return files.some((file) => file.path === path && file.operation === operation)
    ? []
    : [`Expected ${operation} evidence for ${path}, but the child did not complete that write.`];
}

function requireRenameOperation(
  operation: PlannedOperation,
  files: AgentWorkingSetFile[],
): string[] {
  const from = operation.source.from;
  const to = operation.source.to;

  if (!from || !to) {
    return [];
  }

  return files.some((file) =>
    file.operation === "renamed" && file.from === from && file.to === to
  )
    ? []
    : [`Expected renamed evidence for ${from} -> ${to}, but the child did not complete that write.`];
}
