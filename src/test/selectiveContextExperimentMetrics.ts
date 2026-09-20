import { AgentActivity, AgentRunEvaluation, AgentRunMetrics } from '../core/agent/agentTypes';
import { AgentReadTelemetry } from '../core/agent/agentRunTelemetry';

export interface SelectiveContextLifecycleMetrics {
  continuationAttempts: number;
  correctionAttempts: number;
  correctionContinuationAttempts: number;
}

export interface SelectiveContextGapMetrics {
  declarations: number;
  accepted: number;
  rejected: number;
  expandedChars: number;
  managedRetrievalCalls: number;
}

export interface SelectiveContextOperationalChild {
  taskId: string;
  runtimeMetrics?: AgentRunMetrics;
  runtimeEvaluation?: AgentRunEvaluation;
  readTelemetry: AgentReadTelemetry;
  contextGap?: SelectiveContextGapMetrics;
  lifecycle: SelectiveContextLifecycleMetrics;
}

export function createSelectiveContextLifecycleTracker(taskTitle: string): {
  observe(activity: AgentActivity): void;
  snapshot(): SelectiveContextLifecycleMetrics;
} {
  const metrics: SelectiveContextLifecycleMetrics = {
    continuationAttempts: 0,
    correctionAttempts: 0,
    correctionContinuationAttempts: 0,
  };

  return {
    observe: (activity) => recordLifecycleActivity(metrics, taskTitle, activity),
    snapshot: () => ({ ...metrics }),
  };
}

function recordLifecycleActivity(
  metrics: SelectiveContextLifecycleMetrics,
  taskTitle: string,
  activity: AgentActivity,
): void {
  if (activity.kind !== 'edit') {
    return;
  }
  if (activity.status !== 'running') {
    return;
  }
  if (activity.label === 'Continuando ' + taskTitle) {
    metrics.continuationAttempts += 1;
  } else if (activity.label === 'Corrigindo ' + taskTitle) {
    metrics.correctionAttempts += 1;
  } else if (activity.label === 'Continuando correção de ' + taskTitle) {
    metrics.correctionContinuationAttempts += 1;
  }
}

export function summarizeSelectiveContextAttempt(
  children: SelectiveContextOperationalChild[],
): Record<string, unknown> {
  const violations = children.flatMap((child) =>
    (child.runtimeEvaluation?.compliance.violations ?? []).map((message) => ({
      taskId: child.taskId,
      message,
    })),
  );
  const runtimeToolCalls = sum(children.map((child) => child.runtimeMetrics?.toolCalls));
  const managedRetrievalCalls = sum(children.map((child) => child.contextGap?.managedRetrievalCalls));

  return {
    children: children.length,
    runtime: {
      modelDecisions: sum(children.map((child) => child.runtimeMetrics?.modelDecisions)),
      toolCalls: runtimeToolCalls,
      managedRetrievalCalls,
      comparableToolCalls: runtimeToolCalls + managedRetrievalCalls,
      failedToolCalls: sum(children.map((child) => child.runtimeMetrics?.failedToolCalls)),
      repeatedToolLoopStops: sum(children.map((child) => child.runtimeMetrics?.repeatedToolLoopStops)),
      approvalRequests: sum(children.map((child) => child.runtimeMetrics?.approvalRequests)),
      reusedReadObservations: sum(children.map((child) => child.runtimeMetrics?.reusedReadObservations)),
      repeatedToolRecoveries: sum(children.map((child) => child.runtimeMetrics?.repeatedToolRecoveries)),
      budgetExhaustions: sum(children.map((child) => child.runtimeMetrics?.budgetExhaustions)),
      providerRetryCount: sum(children.map((child) => child.runtimeMetrics?.providerRetryCount)),
      providerFallbackCount: sum(children.map((child) => child.runtimeMetrics?.providerFallbackCount)),
    },
    lifecycle: {
      continuationAttempts: sum(children.map((child) => child.lifecycle.continuationAttempts)),
      correctionAttempts: sum(children.map((child) => child.lifecycle.correctionAttempts)),
      correctionContinuationAttempts: sum(children.map((child) => child.lifecycle.correctionContinuationAttempts)),
    },
    quality: {
      complianceStatuses: {
        passed: children.filter((child) => child.runtimeEvaluation?.compliance.status === 'passed').length,
        failed: children.filter((child) => child.runtimeEvaluation?.compliance.status === 'failed').length,
        unavailable: children.filter((child) => !child.runtimeEvaluation).length,
      },
      violationCount: violations.length,
      violations,
      redundantToolCalls: sum(children.map((child) => child.runtimeEvaluation?.efficiency.redundantToolCalls)),
      recoveryCycles: sum(children.map((child) => child.runtimeEvaluation?.efficiency.recoveryCycles)),
    },
    retrieval: {
      fileReadCalls: sum(children.map((child) => child.readTelemetry.fileReadCalls)),
      failedFileReadCalls: sum(children.map((child) => child.readTelemetry.failedFileReadCalls)),
      sameVersionRereads: sum(children.map((child) => child.readTelemetry.sameVersionRereads)),
      exactRepeatedReads: sum(children.map((child) => child.readTelemetry.exactRepeatedReads)),
      listFileCalls: sum(children.map((child) => child.readTelemetry.listFileCalls)),
      textSearchCalls: sum(children.map((child) => child.readTelemetry.textSearchCalls)),
      navBrainSearchCalls: sum(children.map((child) => child.readTelemetry.navBrainSearchCalls)),
      retrievalObservationChars: sum(children.map((child) => child.readTelemetry.retrievalObservationChars)),
    },
    contextManagement: {
      declarations: sum(children.map((child) => child.contextGap?.declarations)),
      accepted: sum(children.map((child) => child.contextGap?.accepted)),
      rejected: sum(children.map((child) => child.contextGap?.rejected)),
      expandedChars: sum(children.map((child) => child.contextGap?.expandedChars)),
      managedRetrievalCalls,
    },
  };
}

function sum(values: Array<number | undefined>): number {
  return values.reduce<number>((total, value) => total + (value ?? 0), 0);
}
