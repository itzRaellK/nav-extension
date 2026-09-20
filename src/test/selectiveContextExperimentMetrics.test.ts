import * as assert from 'assert';
import {
  SelectiveContextOperationalChild,
  createSelectiveContextLifecycleTracker,
  summarizeSelectiveContextAttempt,
} from './selectiveContextExperimentMetrics';

suite('Selective-context experiment metrics', () => {
  test('counts explicit continuation and correction activities', () => {
    const tracker = createSelectiveContextLifecycleTracker('child title');
    const activity = {
      id: 'activity',
      runId: 'run',
      kind: 'edit' as const,
      status: 'running' as const,
      startedAt: new Date(0).toISOString(),
    };

    tracker.observe({ ...activity, label: 'Continuando child title' });
    tracker.observe({ ...activity, label: 'Corrigindo child title' });
    tracker.observe({ ...activity, label: 'Continuando correção de child title' });
    tracker.observe({ ...activity, kind: 'tool', label: 'Continuando child title' });

    assert.deepStrictEqual(tracker.snapshot(), {
      continuationAttempts: 1,
      correctionAttempts: 1,
      correctionContinuationAttempts: 1,
    });
  });

  test('aggregates comparable tool calls, quality and retrieval', () => {
    const summary = summarizeSelectiveContextAttempt([child()]);
    assert.deepStrictEqual(summary, {
      children: 1,
      runtime: {
        modelDecisions: 4,
        toolCalls: 7,
        managedRetrievalCalls: 3,
        comparableToolCalls: 10,
        failedToolCalls: 1,
        repeatedToolLoopStops: 2,
        approvalRequests: 1,
        reusedReadObservations: 2,
        repeatedToolRecoveries: 3,
        budgetExhaustions: 1,
        providerRetryCount: 2,
        providerFallbackCount: 0,
      },
      lifecycle: {
        continuationAttempts: 1,
        correctionAttempts: 0,
        correctionContinuationAttempts: 0,
      },
      quality: {
        complianceStatuses: { passed: 0, failed: 1, unavailable: 0 },
        violationCount: 1,
        violations: [{ taskId: 'child-1', message: 'scope violation' }],
        redundantToolCalls: 2,
        recoveryCycles: 3,
      },
      retrieval: {
        fileReadCalls: 5,
        failedFileReadCalls: 1,
        sameVersionRereads: 2,
        exactRepeatedReads: 1,
        listFileCalls: 1,
        textSearchCalls: 2,
        navBrainSearchCalls: 3,
        retrievalObservationChars: 400,
      },
      contextManagement: {
        declarations: 2,
        accepted: 1,
        rejected: 1,
        expandedChars: 120,
        managedRetrievalCalls: 3,
      },
    });
  });
});

function child(): SelectiveContextOperationalChild {
  return {
    taskId: 'child-1',
    runtimeMetrics: {
      startedAt: new Date(0).toISOString(),
      completedAt: new Date(1).toISOString(),
      durationMs: 1,
      maxSteps: 10,
      modelDecisions: 4,
      toolCalls: 7,
      failedToolCalls: 1,
      repeatedToolLoopStops: 2,
      approvalRequests: 1,
      approvedApprovals: 1,
      deniedApprovals: 0,
      autoApprovals: 1,
      reusedReadObservations: 2,
      repeatedToolRecoveries: 3,
      budgetExhaustions: 1,
      providerRetryCount: 2,
      providerFallbackCount: 0,
    },
    runtimeEvaluation: {
      compliance: {
        status: 'failed',
        violations: ['scope violation'],
      },
      efficiency: {
        score: 0.5,
        redundantToolCalls: 2,
        recoveryCycles: 3,
        toolCalls: 7,
        modelTurns: 4,
      },
    },
    readTelemetry: {
      fileReadCalls: 5,
      successfulFileReadCalls: 4,
      failedFileReadCalls: 1,
      fullFileReadCalls: 3,
      rangeReadCalls: 2,
      uniqueFilesRead: 3,
      uniqueFileVersionsRead: 3,
      sameVersionRereads: 2,
      exactRepeatedReads: 1,
      listFileCalls: 1,
      textSearchCalls: 2,
      navBrainSearchCalls: 3,
      retrievalObservationChars: 400,
    },
    contextGap: {
      declarations: 2,
      accepted: 1,
      rejected: 1,
      expandedChars: 120,
      managedRetrievalCalls: 3,
    },
    lifecycle: {
      continuationAttempts: 1,
      correctionAttempts: 0,
      correctionContinuationAttempts: 0,
    },
  };
}
