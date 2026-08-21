export type AgentRunStatus =
  | "completed"
  | "canceled"
  | "max_steps"
  | "failed";

export type AgentToolRisk = "read" | "write" | "execute" | "destructive";

export type AgentActivityKind =
  | "routing"
  | "retrieval"
  | "context"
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
    };

export interface AgentStep {
  index: number;
  decision: AgentDecision;
  observation?: AgentToolResult;
  startedAt: string;
  completedAt: string;
}

export interface AgentTurnRequest {
  runId: string;
  goal: string;
  context?: string;
  tools: AgentToolDescriptor[];
  steps: AgentStep[];
  signal?: AbortSignal;
}

export interface AgentTurnDriver {
  decide(request: AgentTurnRequest): Promise<AgentDecision>;
}

export interface AgentRunRequest {
  runId?: string;
  goal: string;
  context?: string;
  signal?: AbortSignal;
  maxSteps?: number;
  onActivity?(activity: AgentActivity): void | Promise<void>;
  requestApproval?(
    request: AgentApprovalRequest,
  ): Promise<AgentApprovalDecision>;
}

export interface AgentRunResult {
  runId: string;
  status: AgentRunStatus;
  content: string;
  steps: AgentStep[];
}
