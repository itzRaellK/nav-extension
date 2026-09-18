import {
  AgentStep,
  AgentRunResult,
  AgentWorkingSetFile,
} from "./agentTypes";
import {
  AgentSubtask,
  AgentSubtaskAcceptanceResult,
  AgentSubtaskFileSha,
  AgentSubtaskReceipt,
  AgentSubtaskReceiptStatus,
  PlannedOperation,
} from "./agentSubtasks";
import { AgentVerificationReport } from "./agentVerifier";
import { commandLinesEqual, parsePlannedCommand } from "./agentCommandLine";

export interface AgentSubtaskCompletionAssessment {
  status: AgentSubtaskReceiptStatus;
  issues: string[];
  summary: string;
  acceptance: AgentSubtaskAcceptanceResult[];
}

export function assessAgentSubtaskCompletion(options: {
  task: AgentSubtask;
  operationsById: Map<string, PlannedOperation>;
  result: AgentRunResult;
  verification?: AgentVerificationReport;
}): AgentSubtaskCompletionAssessment {
  const { task, operationsById, result, verification } = options;

  if (result.status !== "completed") {
    const issues = [...new Set([
      result.failure?.message ?? result.content,
      ...getLastDeclaredIssues(result),
    ])];
    return {
      status: result.status,
      issues,
      summary: issues.join(" "),
      acceptance: buildAcceptanceResults({
        task,
        issues,
      }),
    };
  }

  const reportedIssues = getSubtaskReportIssues(result);

  if (verification?.status === "failed") {
    const issues = [...new Set([verification.summary, ...reportedIssues])];

    return {
      status: "failed",
      issues,
      summary: `Verification failed: ${issues.join(" ")}`,
      acceptance: buildAcceptanceResults({
        task,
        issues,
      }),
    };
  }

  const operations = task.operationIds
    .map((id) => operationsById.get(id))
    .filter((operation): operation is PlannedOperation => Boolean(operation));
  const issues = [...reportedIssues, ...operations.flatMap((operation) =>
    findMissingOperationEvidence(operation, result)
  )];

  if (issues.length) {
    return {
      status: "failed",
      issues,
      summary: issues.join(" "),
      acceptance: buildAcceptanceResults({
        task,
        issues,
      }),
    };
  }

  return {
    status: "completed",
    issues: [],
    summary: result.content,
    acceptance: buildAcceptanceResults({
      task,
      issues: [],
      evidence: "Confirmed by child run evidence and subtask verification rules.",
    }),
  };
}

function isIssueReport(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.every(issue => typeof issue === "string" && issue.trim().length > 0);
}

function getLastDeclaredIssues(result: AgentRunResult): string[] {
  for (const step of [...result.steps].reverse()) {
    if (step.decision.type === "final" && isIssueReport(step.decision.unresolvedIssues)) {
      return step.decision.unresolvedIssues;
    }
  }
  return [];
}

function getSubtaskReportIssues(result: AgentRunResult): string[] {
  const final = result.steps.at(-1)?.decision;
  if (final?.type === "final" && isIssueReport(final.unresolvedIssues)) {
    return final.unresolvedIssues;
  }
  return [
    'The subtask final decision must include unresolvedIssues as an array of non-empty strings, or [] when no in-scope issues remain. Prose alone is not a completion report.',
    ...getLastDeclaredIssues(result),
  ];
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
  result: AgentRunResult,
): string[] {
  const files = result.workingSet.files;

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
      return requireCommandEvidence(operation, result);
    case "verify":
      return requireVerificationEvidence(operation, result);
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

function requireCommandEvidence(
  operation: PlannedOperation,
  result: AgentRunResult,
): string[] {
  const command = operation.command;

  if (!command) {
    return [];
  }

  const planned = parsePlannedCommand(command);
  // Corrections append observations: the latest matching attempt is authoritative.
  const matchingCommand = [...result.workingSet.commands].reverse().find((item) => {
    if (item.tool === "tests.run") {
      return item.script === command.trim();
    }

    return planned !== undefined && item.command !== undefined &&
      commandLinesEqual(planned, { executable: item.command, args: item.args ?? [] });
  });

  if (!matchingCommand) {
    return [`Expected command evidence for ${command}, but the child did not run it.`];
  }

  if (matchingCommand.timedOut) {
    return [`Command evidence for ${command} timed out.`];
  }

  if (typeof matchingCommand.exitCode !== "number") {
    return [`Command evidence for ${command} has no confirmed exit code.`];
  }

  if (matchingCommand.exitCode !== 0) {
    return [`Command evidence for ${command} failed with exit code ${matchingCommand.exitCode}.`];
  }

  return [];
}

function requireVerificationEvidence(
  operation: PlannedOperation,
  result: AgentRunResult,
): string[] {
  void operation;

  const verificationToolNames = new Set([
    "tests.run",
    "git.status",
    "git.diff",
    "diagnostics.get",
    "browser.preview",
  ]);
  const verificationSteps = result.steps.filter((step) =>
    step.decision.type === "tool" &&
    verificationToolNames.has(step.decision.name)
  );

  if (
    !verificationSteps.length &&
    !result.workingSet.git.statusRead &&
    !result.workingSet.git.diffRead &&
    !result.workingSet.diagnostics.read &&
    !result.workingSet.commands.some((command) => command.tool === "tests.run")
  ) {
    return [
      "Expected verification evidence, but the child did not run git, diagnostics, tests, or preview tools.",
    ];
  }

  const failedStep = verificationSteps.find((step) => step.observation?.isError);

  if (failedStep?.decision.type === "tool") {
    return [
      `Verification tool ${failedStep.decision.name} returned an error: ${failedStep.observation?.content ?? "No details."}`,
    ];
  }

  const failedCommand = result.workingSet.commands.find((command) =>
    command.tool === "tests.run" &&
    (command.timedOut ||
      (typeof command.exitCode === "number" && command.exitCode !== 0))
  );

  if (failedCommand) {
    return [
      failedCommand.timedOut
        ? "Verification command tests.run timed out."
        : `Verification command tests.run failed with exit code ${failedCommand.exitCode}.`,
    ];
  }

  return [];
}

function buildAcceptanceResults(options: {
  task: AgentSubtask;
  issues: string[];
  evidence?: string;
}): AgentSubtaskAcceptanceResult[] {
  const criteria = options.task.acceptanceCriteria.length
    ? options.task.acceptanceCriteria
    : options.issues;

  if (!criteria.length) {
    return [];
  }

  const status = options.issues.length ? "failed" : "passed";
  const evidence = options.issues.length
    ? options.issues.join(" ")
    : options.evidence;

  return criteria.map((criterion) => ({
    criterion,
    status,
    evidence,
  }));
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
