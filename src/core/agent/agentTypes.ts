import type { AIProviderErrorCategory } from "../../providers/aiProvider";

export type AgentRunStatus =
  | "completed"
  | "canceled"
  | "max_steps"
  | "failed";

export type AgentToolRisk = "read" | "write" | "execute" | "destructive";
export type AgentAutonomyPreset = "ask" | "autoEdit" | "planOnly";
export type AgentToolApprovalPolicy = "auto" | "ask" | "destructive";
export type AgentToolConcurrency = "parallel" | "exclusive";
export type AgentToolObservationKind =
  | "metadata"
  | "file-list"
  | "file-snapshot"
  | "workspace-change"
  | "diff"
  | "diagnostics"
  | "stdout"
  | "preview"
  | "plan"
  | "web";

export interface AgentToolEffects {
  files?: "none" | "read" | "write" | "delete" | "rename";
  workspaceMutation?: boolean;
  command?: boolean;
  verification?: boolean;
  network?: boolean;
  packageInstall?: "none" | "possible" | "always";
}

export type AgentActivityKind =
  | "routing"
  | "retrieval"
  | "context"
  | "planning"
  | "review"
  | "inference"
  | "tool"
  | "edit"
  | "validation"
  | "approval";

export type AgentActivityStatus =
  | "running"
  | "completed"
  | "failed"
  | "waiting";

export interface AgentActivity {
  id: string;
  runId: string;
  kind: AgentActivityKind;
  status: AgentActivityStatus;
  label: string;
  detail?: string;
  startedAt: string;
  completedAt?: string;
}

export interface AgentToolDescriptor {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  risk: AgentToolRisk;
  effects?: AgentToolEffects;
  requiresChangeSet?: boolean;
  approvalPolicy?: AgentToolApprovalPolicy;
  idempotent?: boolean;
  timeoutMs?: number;
  concurrency?: AgentToolConcurrency;
  observationKind?: AgentToolObservationKind;
}

export interface AgentToolContext {
  runId: string;
  signal?: AbortSignal;
  requestApproval?(
    request: AgentApprovalPrompt,
  ): Promise<AgentApprovalDecision>;
}

export interface AgentApprovalPrompt {
  title: string;
  description: string;
  risk: Extract<AgentToolRisk, "write" | "execute" | "destructive">;
  details?: string;
}

export interface AgentApprovalRequest extends AgentApprovalPrompt {
  id: string;
  runId: string;
}

export type AgentApprovalDecision = "approved" | "denied";

export interface AgentToolResult {
  content: string;
  isError?: boolean;
  metadata?: Record<string, unknown>;
  undoActions?: AgentUndoAction[];
}

export interface AgentTool extends AgentToolDescriptor {
  getActivity?(input: unknown): {
    kind?: AgentActivityKind;
    label: string;
    detail?: string;
  };
  execute(
    input: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolResult>;
}

export type AgentDecision =
  | {
      type: "tool";
      name: string;
      input: unknown;
      callId?: string;
    }
  | {
      type: "final";
      content: string;
      unresolvedIssues?: string[];
    };

export interface AgentStep {
  index: number;
  provenanceId?: string;
  decision: AgentDecision;
  observation?: AgentToolResult;
  startedAt: string;
  completedAt: string;
}

export interface AgentWorkingSetFile {
  path: string;
  operation: "read" | "created" | "modified" | "renamed" | "deleted";
  sha256?: string;
  from?: string;
  to?: string;
}

export interface AgentWorkingSetCommand {
  tool: "terminal.run" | "tests.run";
  command?: string;
  args?: string[];
  script?: string;
  exitCode?: number | null;
  timedOut?: boolean;
}

export type AgentChangeSetOperationKind =
  | "create"
  | "edit"
  | "rename"
  | "delete"
  | "command"
  | "verify";

export interface AgentChangeSetArtifact {
  kind?: string;
  role?: string;
}

export interface AgentChangeSetOperation {
  kind: AgentChangeSetOperationKind;
  path?: string;
  from?: string;
  to?: string;
  command?: string;
  artifact?: AgentChangeSetArtifact;
  reason: string;
}

export interface AgentChangeSet {
  id?: string;
  summary: string;
  operations: AgentChangeSetOperation[];
  risk?: "low" | "medium" | "high";
  verification: string[];
}

export interface AgentRuntimeBudget {
  maxModelTurns?: number;
  maxReadOps?: number;
  maxMutations?: number;
  maxVerificationCycles?: number;
  maxRecoveries?: number;
  maxRepeatedEquivalentActions?: number;
}

export interface AgentWorkingSet {
  files: AgentWorkingSetFile[];
  navBrainQueries: string[];
  git: {
    statusRead: boolean;
    diffRead: boolean;
  };
  diagnostics: {
    read: boolean;
    count: number;
  };
  commands: AgentWorkingSetCommand[];
  changeSet?: AgentChangeSet;
}

export type AgentRunComplianceStatus = "passed" | "failed";

export interface AgentRunEvaluation {
  compliance: {
    status: AgentRunComplianceStatus;
    violations: string[];
  };
  efficiency: {
    score: number;
    redundantToolCalls: number;
    recoveryCycles: number;
    toolCalls: number;
    modelTurns: number;
  };
}

export type AgentUndoAction =
  | {
      type: "writeFile";
      path: string;
      content: string;
      expectedSha256?: string;
    }
  | {
      type: "deleteFile";
      path: string;
    }
  | {
      type: "renameFile";
      from: string;
      to: string;
    };

export interface AgentTurnRequest {
  runId: string;
  goal: string;
  context?: string;
  tools: AgentToolDescriptor[];
  steps: AgentStep[];
  contextProjection?: AgentRuntimeContextProjection;
  signal?: AbortSignal;
  /** Adds the "do not write patches as text" rule when writes are available. */
  textPatchGuidance?: boolean;
  /** `context` without this turn's guidance, for drivers that place it later. */
  stableContext?: string;
  runtimeGuidance?: string;
  /** Streams the model call and reports the characters received so far. */
  onModelProgress?(chars: number): void;
}

export interface AgentTurnDriver {
  decide(request: AgentTurnRequest): Promise<AgentDecision>;
}

export interface AgentRunRequest {
  runId?: string;
  goal: string;
  context?: string;
  contextProjection?: AgentRuntimeContextProjection;
  signal?: AbortSignal;
  maxSteps?: number;
  budget?: AgentRuntimeBudget;
  autonomy?: AgentAutonomyPreset;
  /** Action discipline guards (see agentActionDiscipline); on by default. */
  enableActionDiscipline?: boolean;
  /**
   * Enables the premature-stop guard for this run. Set by the conversation
   * runner on user-goal runs; subtasks and exploration leave it unset.
   */
  prematureStopTrigger?: "permission_request" | "before_mutation";
  /** Set on continuations whose earlier rounds already attempted a change. */
  priorMutationAttempted?: boolean;
  /**
   * The user's original request when `goal` is a runtime-built continuation
   * or correction goal; action discipline judges intent from this.
   */
  userGoal?: string;
  /**
   * Retry policy for `network` provider errors on model decisions: one quick
   * retry (`single`, the pre-C1.13 behavior) or exponential backoff
   * (`backoff`, default).
   */
  providerNetworkRetry?: "single" | "backoff";
  /**
   * Guidance that points a stalled agent back at an accepted change set
   * whose edits are still pending; on by default.
   */
  enableStalledChangeSetGuidance?: boolean;
  /**
   * How verification-cycle budget is counted: `strict` counts every status,
   * diff, diagnostics and test call and fails the run on overflow (pre-C1.18);
   * `post_edit` (default) counts only calls after an applied edit and lets
   * the agent finish when the budget runs out after its edit is applied.
   */
  verificationBudgetPolicy?: "strict" | "post_edit";
  /**
   * Tells the agent not to propose edits as diffs in text and, when a
   * rejected final answer carries one, says so explicitly; on by default.
   */
  enableTextPatchGuidance?: boolean;
  enableScopeReview?: boolean;
  enableModelProgress?: boolean;
  onActivity?(activity: AgentActivity): void | Promise<void>;
  requestApproval?(
    request: AgentApprovalRequest,
  ): Promise<AgentApprovalDecision>;
}

export interface AgentRuntimeContextProjection {
  enabled: boolean;
  checkpoint?: AgentRuntimeDecisionCheckpointProjection;
  maxProjectionChars?: number;
  decisionTurn?: AgentRuntimeDecisionTurnProjection;
  retention?: AgentRuntimeContextRetentionProjection;
}

export interface AgentRuntimeContextRetentionProjection {
  decisionId: string;
  activeLeaseCountBeforeClose: number;
  activeLeaseCountAfterClose: number;
  releasedLeaseCountOnClose: number;
  activeLeaseIdsBeforeClose: string[];
  releasedLeaseIdsOnClose: string[];
  recoverableReferenceCount: number;
}

export interface AgentRuntimeDecisionTurnProjection {
  phase: "commit";
  objective: string;
  epistemicState: AgentRuntimeDecisionTurnEpistemicState;
  allowedActions: ["final"];
  stopCondition: "grounded_decision_emitted";
  outputContract: "concise_grounded_decision";
}

export interface AgentRuntimeDecisionTurnEpistemicState {
  sufficiency: "sufficient";
  freshness: "fresh";
  openMaterialGaps: 0;
  criticalConflicts: 0;
  requiredContracts: "satisfied";
}

export interface AgentRuntimeDecisionCheckpointProjection {
  id: string;
  status: "sufficient" | "insufficient";
  freshness: "fresh" | "needs_revalidation" | "unsupported";
  summary: string;
  provenance: AgentRuntimeDecisionCheckpointReference[];
  consumedStepIndexes: number[];
  materialGaps?: string[];
}

export interface AgentRuntimeDecisionCheckpointReference {
  path: string;
  sourceVersion: string;
  range?: string;
  summary?: string;
}

export interface AgentRunResult {
  runId: string;
  status: AgentRunStatus;
  content: string;
  steps: AgentStep[];
  workingSet: AgentWorkingSet;
  undoPlan: AgentUndoAction[];
  changeSet?: AgentChangeSet;
  failure?: AgentRunFailure;
  metrics?: AgentRunMetrics;
  evaluation?: AgentRunEvaluation;
}

export interface AgentRunFailure {
  source: "provider" | "runtime";
  message: string;
  providerCategory?: AIProviderErrorCategory;
  provider?: string;
  model?: string;
  statusCode?: number;
  retryAfterMs?: number;
}

export interface AgentRunMetrics {
  startedAt: string;
  completedAt: string;
  durationMs: number;
  maxSteps: number;
  modelDecisions: number;
  toolCalls: number;
  failedToolCalls: number;
  repeatedToolLoopStops: number;
  approvalRequests: number;
  approvedApprovals: number;
  deniedApprovals: number;
  autoApprovals: number;
  reusedReadObservations: number;
  repeatedToolRecoveries: number;
  budgetExhaustions: number;
  providerErrorCategory?: AIProviderErrorCategory;
  providerErrorStatusCode?: number;
  providerRetryAfterMs?: number;
  providerRetryCount?: number;
  providerFallbackCount?: number;
  prematureStopNudges?: number;
  unrequestedTestMutationBlocks?: number;
}
