import { AIMessage, AIProvider } from "../../providers/aiProvider";
import { mergeAgentRunResults } from "./agentCorrection";
import { AgentPlan } from "./agentPlanner";
import { AgentRuntime } from "./agentRuntime";
import {
  AgentSubtask,
  AgentSubtaskReceipt,
  AgentTaskGraphState,
  AgentTaskGraph,
  buildAgentTaskGraphFromChangeSet,
  createAgentTaskGraphState,
  getChangeSetOperationPaths,
  isWorkspaceMutationOperation,
  markAgentTaskGraphActiveTask,
  PlannedOperation,
  recordAgentSubtaskReceipt,
} from "./agentSubtasks";
import {
  getAdaptiveArtifactsPerTask,
  getAdaptiveChildContextBudget,
  getAdaptiveChildStepBudget,
} from "./agentSubtaskBudget";
import {
  assessAgentSubtaskCompletion,
  buildAgentSubtaskReceipt,
} from "./agentSubtaskCompletion";
import { buildRootPlanningContext } from "./agentSubtaskPrompts";
import { markReceiptAndDependentsStale } from "./agentSubtaskResume";
import { runChildTaskWithVerification } from "./agentSubtaskRunner";
import { AgentSubtaskStateStore } from "./agentSubtaskStore";
import { AgentToolRegistry } from "./agentToolRegistry";
import {
  AgentActivity,
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentAutonomyPreset,
  AgentChangeSet,
  AgentChangeSetOperation,
  AgentRunResult,
} from "./agentTypes";
import {
  AgentVerificationReport,
  AgentVerifierOptions,
} from "./agentVerifier";
import { AgentPromptBudgetOptions } from "./agentWorkingMemory";
import { createAgentTurnDriver } from "./nativeAgentTurnDriver";

export interface AgentSubtaskOrchestratorRequest {
  runId: string;
  goal: string;
  provider: AIProvider;
  tools: AgentToolRegistry;
  modelContext?: string;
  recentMessages: AIMessage[];
  autonomy: AgentAutonomyPreset;
  signal: AbortSignal;
  promptBudget?: AgentPromptBudgetOptions;
  verifierPolicy?: Pick<
    AgentVerifierOptions,
    | "includeGitDiff"
    | "includeDiagnostics"
    | "includePreview"
    | "includeTests"
    | "packagePath"
    | "testScript"
  >;
  subtaskStateStore?: AgentSubtaskStateStore;
  plan?: AgentPlan;
  onActivity(activity: AgentActivity): void | Promise<void>;
  requestApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
}

export interface AgentSubtaskOrchestrationResult {
  result: AgentRunResult;
  state: AgentTaskGraphState;
}

const ROOT_PLAN_MAX_STEPS = 6;
const MAX_CHILD_CORRECTION_ATTEMPTS = 1;

export async function maybeRunSubtaskOrchestration(
  request: AgentSubtaskOrchestratorRequest,
): Promise<AgentSubtaskOrchestrationResult | undefined> {
  if (!shouldAttemptSubtaskOrchestration(request)) {
    return undefined;
  }

  const resumedState = await tryLoadResumableState(request);
  const rootPlanResult = resumedState
    ? undefined
    : await tryRunRootPlanningPass(request);

  const deterministicChangeSet = !resumedState
    ? buildDeterministicChangeSetFromGoal(request.goal, request.tools)
    : undefined;

  if (!resumedState && !rootPlanResult && !deterministicChangeSet) {
    return undefined;
  }

  const rootChangeSet = rootPlanResult?.changeSet ??
    rootPlanResult?.workingSet.changeSet;
  const changeSet = resumedState?.graph.changeSet
    ? normalizeChangeSetFromGoal(resumedState.graph.changeSet, request.goal)
    : chooseExecutableRootChangeSet(
      request.goal,
      rootChangeSet,
      deterministicChangeSet,
    );

  if (!changeSet || !shouldDecomposeChangeSet(changeSet)) {
    return undefined;
  }

  const graph = resumedState?.graph ?? buildAgentTaskGraphFromChangeSet(changeSet, {
    rootRunId: request.runId,
    rootGoal: request.goal,
    contextBudget: getAdaptiveChildContextBudget(request.promptBudget),
    maxRootSteps: ROOT_PLAN_MAX_STEPS,
    maxChildSteps: getAdaptiveChildStepBudget(request.promptBudget),
    maxArtifactsPerTask: getAdaptiveArtifactsPerTask(request.promptBudget),
  });
  const operationsById = new Map(
    graph.operations.map((operation) => [operation.id, operation]),
  );
  let state = resumedState ?? createAgentTaskGraphState(graph);
  let aggregateResult: AgentRunResult | undefined = rootPlanResult
    ? undefined
    : buildResumeBaseResult(request, state);

  await saveSubtaskState(request, state);

  for (const task of state.graph.tasks) {
    throwIfCanceled(request.signal);

    if (!isExecutableSubtask(task, operationsById)) {
      continue;
    }

    const completedReceipt = getCompletedReceipt(state, task.id);

    if (completedReceipt) {
      const staleIssues = await validateCompletedReceiptFreshness(
        request,
        completedReceipt,
      );

      if (!staleIssues.length) {
        continue;
      }

      state = markReceiptAndDependentsStale(state, task.id, staleIssues);
      await saveSubtaskState(request, state);
    }

    const dependencyInvalidation = await validateDependencyReceipts(
      request,
      task,
      state.receipts,
    );

    if (dependencyInvalidation) {
      const receipt = buildBlockedReceipt(task, dependencyInvalidation);
      state = recordAgentSubtaskReceipt(state, receipt);
      await saveSubtaskState(request, state);
      const failureResult = buildOrchestrationFailureResult(
        request,
        aggregateResult,
        changeSet,
        formatAggregateFailureFromReceipt(state.graph, state.receipts, receipt),
      );

      return {
        result: failureResult,
        state,
      };
    }

    state = markAgentTaskGraphActiveTask(state, task.id);
    await saveSubtaskState(request, state);

    await publishSubtaskActivity(
      request,
      task,
      "running",
      `Executando ${task.title}`,
    );

    const childExecution = await runChildTaskWithVerification({
      request,
      graph,
      task,
      operationsById,
      receipts: state.receipts,
      maxCorrectionAttempts: MAX_CHILD_CORRECTION_ATTEMPTS,
    });
    const childResult = childExecution.result;
    aggregateResult = aggregateResult
      ? mergeSubtaskResult(aggregateResult, childResult, changeSet)
      : withRootChangeSet(childResult, changeSet);
    const receipt = await buildReceipt(
      request,
      task,
      childResult,
      operationsById,
      childExecution.verification,
    );
    state = recordAgentSubtaskReceipt(state, receipt);
    await saveSubtaskState(request, state);

    await publishSubtaskActivity(
      request,
      task,
      receipt.status === "completed" ? "completed" : "failed",
      receipt.status === "completed"
        ? `Subtarefa concluida: ${task.title}`
        : `Subtarefa interrompida: ${task.title}`,
      receipt.summary.slice(0, 240),
    );

    if (receipt.status !== "completed") {
      const content = formatAggregateFailureFromReceipt(
        state.graph,
        state.receipts,
        receipt,
      );

      return {
        result: buildOrchestrationFailureResult(
          request,
          aggregateResult,
          changeSet,
          content,
        ),
        state,
      };
    }
  }

  if (!aggregateResult) {
    return undefined;
  }

  const result = withAggregateContent(
    aggregateResult,
    formatAggregateSuccess(state.graph, state.receipts),
  );

  await saveSubtaskState(request, state);

  return {
    result,
    state,
  };
}

function shouldAttemptSubtaskOrchestration(
  request: AgentSubtaskOrchestratorRequest,
): boolean {
  if (request.autonomy === "planOnly") {
    return false;
  }

  if (!hasResumeSignal(request.goal) && hasSingleArtifactPlanSignal(request.plan)) {
    return false;
  }

  if (
    !hasResumeSignal(request.goal) &&
    !hasBroadTaskSignal(request.goal) &&
    !hasBroadPlanSignal(request.plan)
  ) {
    return false;
  }

  const toolNames = new Set(request.tools.list().map((tool) => tool.name));

  return toolNames.has("workspace.planChanges") &&
    (toolNames.has("workspace.applyPatch") ||
      toolNames.has("workspace.createFile") ||
      toolNames.has("workspace.renameFile") ||
      toolNames.has("workspace.deleteFile"));
}

function hasResumeSignal(goal: string): boolean {
  return /\b(resume|continue|retomar|continuar|onde paramos|where were we)\b/i
    .test(goal);
}

export function hasBroadTaskSignal(goal: string): boolean {
  const normalized = goal.toLowerCase();
  const pathMatches = new Set(
    extractGoalPathCandidates(goal).filter(isLikelyMutableFilePath),
  );

  if (pathMatches.size >= 2) {
    return true;
  }

  return /(multi-file|multiple files|several files|three files|3 files|v[áa]rios arquivos|m[uú]ltiplos arquivos|3 arquivos)/i
    .test(normalized);
}

function extractExplicitTargetPaths(goal: string): string[] {
  const candidates = extractGoalPathCandidates(goal);
  const targetSegment = findExplicitTargetSegment(goal);

  if (!targetSegment) {
    return candidates.filter(isLikelyMutableFilePath);
  }

  return [
    ...new Set(extractGoalPathCandidates(targetSegment)),
  ]
    .filter(isLikelyMutableFilePath);
}

function hasAlternativeTargetPaths(goal: string): boolean {
  // File names joined by and/or describe alternatives, not mandatory writes.
  // Keep sentence boundaries distinct from the dots inside file names.
  return goal.split(/[.!?](?=\s|$)|[;\r\n]/).some((clause) =>
    /\b(?:and\/or|e\/ou)\b/i.test(clause) &&
    extractGoalPathCandidates(clause).filter(isLikelyMutableFilePath).length >= 2
  );
}

function extractGoalPathCandidates(goal: string): string[] {
  return [
    ...new Set(
      goal.match(
        /(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+|[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8})/g,
      ) ?? [],
    ),
  ]
    .map((path) => path.replace(/\\/g, "/"))
    .map(stripTrailingPathPunctuation)
    .filter(Boolean);
}

function findExplicitTargetSegment(goal: string): string | undefined {
  const exactPaths = goal.match(/\bexactly these (?:paths|files)\b[\s\S]{0,300}/i);

  if (exactPaths) {
    return exactPaths[0];
  }

  const match = goal.match(
    /\b(?:edit(?:ing)? only|update(?:ing)? only|modify(?:ing)? only|edite apenas|editar apenas|altere apenas|alterar apenas)\b[\s\S]{0,260}?\bfiles?\b/i,
  );

  return match?.[0];
}

function hasStrictExplicitTargetScope(goal: string): boolean {
  return /\b(exactly these paths|exactly these files|only these paths|only these files|edit(?:ing)? only|update(?:ing)? only|modify(?:ing)? only|apenas estes arquivos|apenas esses arquivos|edite apenas|editar apenas|altere apenas|alterar apenas)\b/i
    .test(goal);
}

function isLikelyMutableFilePath(path: string): boolean {
  if (path !== stripTrailingPathPunctuation(path)) {
    return false;
  }

  const fileName = path.split("/").at(-1) ?? path;
  const extension = fileName.includes(".")
    ? fileName.split(".").at(-1)
    : undefined;

  if (
    !fileName ||
    fileName.endsWith(".") ||
    fileName.startsWith(".") ||
    !extension
  ) {
    return false;
  }

  if (path.includes("/") && !fileName.includes(".")) {
    return false;
  }

  if (/^(package-lock|pnpm-lock|yarn\.lock)$/i.test(fileName)) {
    return false;
  }

  return !/^package\.json$/i.test(fileName);
}

function stripTrailingPathPunctuation(path: string): string {
  return path.replace(/[.,;:!?)]*$/g, "");
}

function hasSingleArtifactPlanSignal(plan: AgentPlan | undefined): boolean {
  return plan?.artifactScope?.mode === "single";
}

export function hasBroadPlanSignal(plan: AgentPlan | undefined): boolean {
  if (!plan) {
    return false;
  }

  if (plan.artifactScope?.mode === "single") {
    return false;
  }

  if (
    plan.artifactScope?.mode === "multiple" ||
    (plan.artifactScope?.paths.length ?? 0) >= 2
  ) {
    return true;
  }

  const planText = [
    plan.summary,
    ...plan.steps,
    ...plan.verification,
  ].join("\n")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  return /(multiple|several|multi-file|varios|muitos|multiplos|mais de um|dependency|dependencia|arquivos|files)/i
    .test(planText);
}

async function tryRunRootPlanningPass(
  request: AgentSubtaskOrchestratorRequest,
): Promise<AgentRunResult | undefined> {
  const runtime = new AgentRuntime(
    createAgentTurnDriver(request.provider, request.promptBudget),
    request.tools,
  );

  try {
    const result = await runtime.run({
      runId: `${request.runId}-root-plan`,
      goal: [
        "Plan the repository change before execution.",
        "Inspect only the files needed to identify concrete operations.",
        "Call workspace.planChanges with the complete root change set.",
        "Use one operation per file that actually needs a change. A list of allowed paths is not a requirement to edit every file; when the user says and/or, e/ou, or as needed, inspect the files and plan only necessary mutations. Cover every file when the user explicitly requires a change in each.",
        "If the user asks for a single-file deliverable, plan at most one file mutation and keep CSS/JavaScript inside that file when requested.",
        "Do not infer file paths from slash-separated product, domain, or UI terms such as CS2/esports, HTML/CSS/JS, hover/focus, client/server, or Next.js/React.",
        "For create operations, put the file-specific implementation requirements in each operation reason so the child executor can create that artifact without the whole repository task.",
        "For file operations, optionally include artifact.kind and artifact.role when they help downstream subtasks. These labels are open semantic hints, not language enums.",
        "Prefer the smallest coherent unit of responsibility. File boundaries are evidence for task boundaries, not task boundaries by themselves.",
        "After workspace.planChanges confirms the change set, return a final response.",
        "Do not attempt to apply edits in this planning pass.",
        "",
        "Original user goal:",
        request.goal,
      ].join("\n"),
      context: buildRootPlanningContext(request),
      signal: request.signal,
      autonomy: "planOnly",
      maxSteps: ROOT_PLAN_MAX_STEPS,
      onActivity: request.onActivity,
      requestApproval: request.requestApproval,
    });

    if (result.status === "canceled") {
      throw new Error("Request canceled.");
    }

    return result;
  } catch (error) {
    if (request.signal.aborted) {
      throw new Error("Request canceled.");
    }

    const message = error instanceof Error
      ? error.message
      : "Root task graph extraction failed.";
    console.warn(`Nav subtask orchestration fallback: ${message}`);
    return undefined;
  }
}

function shouldDecomposeChangeSet(changeSet: AgentChangeSet): boolean {
  const mutablePaths = new Set(
    changeSet.operations
      .filter(isWorkspaceMutationOperation)
      .flatMap(getChangeSetOperationPaths),
  );

  return mutablePaths.size > 1;
}

function chooseExecutableRootChangeSet(
  goal: string,
  rootChangeSet: AgentChangeSet | undefined,
  deterministicChangeSet: AgentChangeSet | undefined,
): AgentChangeSet | undefined {
  const normalizedRoot = rootChangeSet
    ? normalizeChangeSetFromGoal(rootChangeSet, goal)
    : undefined;

  if (normalizedRoot && shouldDecomposeChangeSet(normalizedRoot)) {
    return normalizedRoot;
  }

  const normalizedDeterministic = deterministicChangeSet
    ? normalizeChangeSetFromGoal(deterministicChangeSet, goal)
    : undefined;

  if (
    normalizedDeterministic &&
    shouldDecomposeChangeSet(normalizedDeterministic)
  ) {
    return normalizedDeterministic;
  }

  return normalizedRoot ?? normalizedDeterministic;
}

function buildDeterministicChangeSetFromGoal(
  goal: string,
  tools: AgentToolRegistry,
): AgentChangeSet | undefined {
  const paths = extractExplicitTargetPaths(goal);

  if (paths.length < 2 || hasAlternativeTargetPaths(goal)) {
    return undefined;
  }

  const toolNames = new Set(tools.list().map((tool) => tool.name));
  const kind = inferDeterministicOperationKind(goal, toolNames);

  if (!kind) {
    return undefined;
  }

  return {
    summary: summarizeDeterministicGoal(goal),
    operations: paths.map((path) => ({
      kind,
      path,
      reason: `The user explicitly requested ${kind} work for ${path}.`,
    })),
    risk: "medium",
    verification: ["Inspect diff and diagnostics after all subtasks complete."],
  };
}

function inferDeterministicOperationKind(
  goal: string,
  toolNames: Set<string>,
): "create" | "edit" | "delete" | undefined {
  // A prohibition is not evidence of a requested mutation. Conservatively
  // ignore the rest of its clause, including coordinated verbs ("do not
  // create or delete"). A later sentence can still request an edit.
  const normalized = goal.toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u2019/g, "'")
    .split(/[.!?](?=\s|$)|[;\r\n]/)
    .map((clause) => clause.split(
      /\b(?:nao|nunca|jamais|nem|sem|evite|not|never|without|avoid|don't)\b/,
    )[0])
    .join("\n");

  if (
    /\b(create|generate|scaffold|new file|crie|criar|gere|gerar)\b/i
      .test(normalized)
  ) {
    return toolNames.has("workspace.createFile") ? "create" : undefined;
  }

  if (
    /\b(delete|remove|excluir|remover|apagar)\b/i.test(normalized)
  ) {
    return toolNames.has("workspace.deleteFile") ? "delete" : undefined;
  }

  if (
    /\b(edit|update|modify|change|rewrite|edite|editar|atualize|alterar|altere|modificar)\b/i
      .test(normalized)
  ) {
    return toolNames.has("workspace.applyPatch") ? "edit" : undefined;
  }

  return undefined;
}

function summarizeDeterministicGoal(goal: string): string {
  const trimmed = goal.trim().replace(/\s+/g, " ");

  return trimmed.length <= 180
    ? trimmed
    : `${trimmed.slice(0, 177)}...`;
}

function normalizeChangeSetFromGoal(
  changeSet: AgentChangeSet,
  goal: string,
): AgentChangeSet {
  if (!hasBroadTaskSignal(goal)) {
    return changeSet;
  }

  const constrained = constrainChangeSetToExplicitTargets(changeSet, goal);
  return dedupeChangeSetOperations(
    completeChangeSetCoverageFromGoal(constrained, goal),
  );
}

function constrainChangeSetToExplicitTargets(
  changeSet: AgentChangeSet,
  goal: string,
): AgentChangeSet {
  const explicitPaths = new Set(extractExplicitTargetPaths(goal));

  if (!explicitPaths.size || !hasStrictExplicitTargetScope(goal)) {
    return changeSet;
  }

  return {
    ...changeSet,
    operations: changeSet.operations.filter((operation) => {
      if (!isWorkspaceMutationOperation(operation)) {
        return true;
      }

      const paths = getChangeSetOperationPaths(operation);
      return paths.length > 0 && paths.every((path) => explicitPaths.has(path));
    }),
  };
}

function completeChangeSetCoverageFromGoal(
  changeSet: AgentChangeSet,
  goal: string,
): AgentChangeSet {
  if (hasAlternativeTargetPaths(goal)) {
    return changeSet;
  }

  const mutableOperations = changeSet.operations.filter(
    isWorkspaceMutationOperation,
  );
  const existingPaths = new Set(
    mutableOperations.flatMap(getChangeSetOperationPaths),
  );
  const explicitPaths = extractExplicitTargetPaths(goal);
  const missingPaths = explicitPaths.filter((path) => !existingPaths.has(path));

  if (!missingPaths.length || !mutableOperations.length) {
    return changeSet;
  }

  const dominantKind = mutableOperations[0].kind;

  if (
    dominantKind !== "create" &&
    dominantKind !== "edit" &&
    dominantKind !== "delete"
  ) {
    return changeSet;
  }

  return {
    ...changeSet,
    operations: [
      ...changeSet.operations,
      ...missingPaths.map((path): AgentChangeSetOperation => ({
        kind: dominantKind,
        path,
        reason:
          "The user explicitly named this file in the broad request, but the root plan omitted it.",
      })),
    ],
  };
}

function dedupeChangeSetOperations(changeSet: AgentChangeSet): AgentChangeSet {
  const seen = new Set<string>();
  const operations = changeSet.operations.filter((operation) => {
    const key = [
      operation.kind,
      operation.path,
      operation.from,
      operation.to,
      operation.command,
    ].join(":");

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });

  return {
    ...changeSet,
    operations,
  };
}

function isExecutableSubtask(
  task: AgentSubtask,
  operationsById: Map<string, PlannedOperation>,
): boolean {
  return task.operationIds
    .map((id) => operationsById.get(id))
    .some((operation) =>
      operation &&
      (isWorkspaceMutationOperation(operation.source) ||
        operation.kind === "command" ||
        operation.kind === "verify")
    );
}

function getCompletedReceipt(
  state: AgentTaskGraphState,
  taskId: string,
): AgentSubtaskReceipt | undefined {
  return state.receipts.find((receipt) =>
    receipt.taskId === taskId && receipt.status === "completed"
  );
}

async function validateCompletedReceiptFreshness(
  request: AgentSubtaskOrchestratorRequest,
  receipt: AgentSubtaskReceipt,
): Promise<string[]> {
  const issues: string[] = [];

  for (const [path, expectedSha] of Object.entries(getReceiptAfterShas(receipt))) {
    const currentSha = await readCurrentSha(request, path);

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

async function validateDependencyReceipts(
  request: AgentSubtaskOrchestratorRequest,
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
      const currentSha = await readCurrentSha(request, path);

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

async function readCurrentSha(
  request: AgentSubtaskOrchestratorRequest,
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

function mergeSubtaskResult(
  previous: AgentRunResult,
  next: AgentRunResult,
  rootChangeSet: AgentChangeSet,
): AgentRunResult {
  return withRootChangeSet(mergeAgentRunResults(previous, next), rootChangeSet);
}

function withRootChangeSet(
  result: AgentRunResult,
  rootChangeSet: AgentChangeSet,
): AgentRunResult {
  return {
    ...result,
    changeSet: rootChangeSet,
    workingSet: {
      ...result.workingSet,
      changeSet: rootChangeSet,
    },
  };
}

function withAggregateContent(
  result: AgentRunResult,
  content: string,
): AgentRunResult {
  return {
    ...result,
    content,
  };
}

function buildBlockedReceipt(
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

function buildOrchestrationFailureResult(
  request: AgentSubtaskOrchestratorRequest,
  previous: AgentRunResult | undefined,
  rootChangeSet: AgentChangeSet,
  content: string,
): AgentRunResult {
  if (previous) {
    return withAggregateContent({
      ...previous,
      status: "failed",
      failure: {
        source: "runtime",
        message: content,
      },
    }, content);
  }

  return {
    runId: request.runId,
    status: "failed",
    content,
    steps: [],
    workingSet: {
      files: [],
      navBrainQueries: [],
      git: {
        statusRead: false,
        diffRead: false,
      },
      diagnostics: {
        read: false,
        count: 0,
      },
      commands: [],
      changeSet: rootChangeSet,
    },
    undoPlan: [],
    changeSet: rootChangeSet,
    failure: {
      source: "runtime",
      message: content,
    },
  };
}

async function buildReceipt(
  request: AgentSubtaskOrchestratorRequest,
  task: AgentSubtask,
  result: AgentRunResult,
  operationsById: Map<string, PlannedOperation>,
  verification?: AgentVerificationReport,
): Promise<AgentSubtaskReceipt> {
  const resultWithCurrentSha = await refreshChangedFileSha(request, result);
  const assessment = assessAgentSubtaskCompletion({
    task,
    operationsById,
    result: resultWithCurrentSha,
    verification,
  });

  return buildAgentSubtaskReceipt({
    task,
    result: resultWithCurrentSha,
    assessment,
    verification,
  });
}

async function refreshChangedFileSha(
  request: AgentSubtaskOrchestratorRequest,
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

      const sha256 = await readCurrentSha(request, file.path);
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

function formatAggregateFailureFromReceipt(
  graph: AgentTaskGraph,
  receipts: AgentSubtaskReceipt[],
  failedReceipt: AgentSubtaskReceipt,
): string {
  return [
    `Subtask orchestration did not complete for: ${graph.rootGoalSummary}`,
    `Completed subtasks: ${receipts.filter((receipt) => receipt.status === "completed").length}/${graph.tasks.length}.`,
    `Failure: ${failedReceipt.summary}`,
  ].join("\n");
}

function formatAggregateSuccess(
  graph: AgentTaskGraph,
  receipts: AgentSubtaskReceipt[],
): string {
  const files = [
    ...new Set(
      receipts.flatMap((receipt) =>
        receipt.changedFiles.map((file) => file.path)
      ),
    ),
  ];

  return [
    `Completed ${receipts.length} bounded subtask(s) for: ${graph.rootGoalSummary}`,
    files.length ? `Changed files: ${files.join(", ")}` : undefined,
  ].filter(Boolean).join("\n");
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function throwIfCanceled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Request canceled.");
  }
}

async function publishSubtaskActivity(
  request: AgentSubtaskOrchestratorRequest,
  task: AgentSubtask,
  status: AgentActivity["status"],
  label: string,
  detail?: string,
): Promise<void> {
  const now = new Date().toISOString();

  await request.onActivity({
    id: `${request.runId}-${task.id}-${status}`,
    runId: request.runId,
    kind: "edit",
    status,
    label,
    detail,
    startedAt: now,
    completedAt: status === "running" ? undefined : now,
  });
}

async function tryLoadResumableState(
  request: AgentSubtaskOrchestratorRequest,
): Promise<AgentTaskGraphState | undefined> {
  if (!request.subtaskStateStore || !hasResumeSignal(request.goal)) {
    return undefined;
  }

  const state = await request.subtaskStateStore.loadLatest();

  if (!state || state.status === "completed") {
    return undefined;
  }

  await request.onActivity({
    id: `${request.runId}-subtask-resume`,
    runId: request.runId,
    kind: "planning",
    status: "completed",
    label: "Retomando grafo de subtarefas",
    detail: `${state.receipts.length} receipt(s) carregado(s)`,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
  });

  return state;
}

async function saveSubtaskState(
  request: AgentSubtaskOrchestratorRequest,
  state: AgentTaskGraphState,
): Promise<void> {
  await request.subtaskStateStore?.saveState(state);
}

function buildResumeBaseResult(
  request: AgentSubtaskOrchestratorRequest,
  state: AgentTaskGraphState,
): AgentRunResult {
  return {
    runId: request.runId,
    status: "completed",
    content: `Resuming ${state.receipts.length} completed subtask receipt(s).`,
    steps: [],
    workingSet: {
      files: state.receipts.flatMap((receipt) => receipt.changedFiles),
      navBrainQueries: [],
      git: {
        statusRead: false,
        diffRead: false,
      },
      diagnostics: {
        read: false,
        count: 0,
      },
      commands: [],
      changeSet: state.graph.changeSet,
    },
    undoPlan: state.receipts.flatMap((receipt) => receipt.undoActions),
    changeSet: state.graph.changeSet,
  };
}
