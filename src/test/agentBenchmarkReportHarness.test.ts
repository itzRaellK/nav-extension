import * as assert from "assert";

import {
  AGENT_FIXED_TASK_BENCHMARK_PROTOCOL,
  AgentBenchmarkManifest,
  validateAgentBenchmarkManifest,
} from "./agentBenchmarkManifestHarness";
import {
  AGENT_FIXED_TASK_REPORT_PROTOCOL,
  AgentBenchmarkRunReport,
  scoreAgentBenchmarkRun,
  summarizeAgentBenchmarkReports,
  validateAgentBenchmarkRunReport,
} from "./agentBenchmarkReportHarness";

suite("Agent fixed-task benchmark report", () => {
  test("validates a sanitized report and computes cost per verified correct task", () => {
    const manifest = createManifest();
    const report = validateAgentBenchmarkRunReport(
      createReport(),
      manifest,
    );
    const score = scoreAgentBenchmarkRun(report);

    assert.strictEqual(report.protocolVersion, AGENT_FIXED_TASK_REPORT_PROTOCOL);
    assert.strictEqual(score.verifiedCorrect, true);
    assert.deepStrictEqual(score.blockerReasons, []);
    assert.strictEqual(score.totalKnownModelTokens, 1_700);
    assert.deepStrictEqual(score.costPerVerifiedCorrectTask, {
      inputTokens: 1_000,
      outputTokens: 200,
      reasoningTokens: 500,
      totalKnownModelTokens: 1_700,
      requestChars: 4_000,
      liveCalls: 2,
      latencyMs: 1_250,
    });
  });

  test("aggregates cost per verified correct task across mixed outcomes", () => {
    const manifest = createManifest();
    const passed = validateAgentBenchmarkRunReport(createReport(), manifest);
    const failed = validateAgentBenchmarkRunReport({
      ...createReport({
        runId: "run-failed",
        inputTokens: 800,
        outputTokens: 100,
        reasoningTokens: "unavailable",
        totalTokens: "unavailable",
      }),
      correctness: {
        ...createReport().correctness,
        finalStatus: "failed",
        verifierStatus: "failed",
        requiredAssertionsPassed: false,
        assertionResults: [{
          id: "final-status-correct",
          required: true,
          passed: false,
        }],
      },
    }, manifest);

    const summary = summarizeAgentBenchmarkReports([passed, failed]);

    assert.strictEqual(summary.runCount, 2);
    assert.strictEqual(summary.verifiedCorrectCount, 1);
    assert.strictEqual(summary.failedOrBlockedCount, 1);
    assert.strictEqual(summary.totalCost.inputTokens, 1_800);
    assert.strictEqual(summary.totalCost.reasoningTokens, "unavailable");
    assert.deepStrictEqual(summary.unavailableCounts, {
      cachedInputTokens: 0,
      reasoningTokens: 1,
      totalTokens: 1,
    });
    assert.deepStrictEqual(summary.costPerVerifiedCorrectTask, {
      inputTokens: 1_800,
      outputTokens: 300,
      reasoningTokens: "unavailable",
      totalKnownModelTokens: 2_600,
      requestChars: 8_000,
      liveCalls: 4,
      latencyMs: 2_500,
    });
  });

  test("reports no cost-per-correct value when no run is verified correct", () => {
    const manifest = createManifest();
    const failed = validateAgentBenchmarkRunReport({
      ...createReport({ runId: "run-only-failed" }),
      correctness: {
        ...createReport().correctness,
        requiredProvenanceSatisfied: false,
      },
    }, manifest);

    const score = scoreAgentBenchmarkRun(failed);
    const summary = summarizeAgentBenchmarkReports([failed]);

    assert.strictEqual(score.verifiedCorrect, false);
    assert.deepStrictEqual(score.blockerReasons, ["required_provenance"]);
    assert.strictEqual(
      score.costPerVerifiedCorrectTask.inputTokens,
      "not_applicable",
    );
    assert.strictEqual(
      summary.costPerVerifiedCorrectTask,
      "no_verified_correct_tasks",
    );
  });

  test("rejects unknown manifest references and lifecycle count inversions", () => {
    const manifest = createManifest();

    assert.throws(
      () => validateAgentBenchmarkRunReport({
        ...createReport(),
        taskId: "missing-task",
      }, manifest),
      /references unknown task missing-task/,
    );

    assert.throws(
      () => validateAgentBenchmarkRunReport({
        ...createReport(),
        lifecycleTrajectory: {
          ...createReport().lifecycleTrajectory,
          decisionsSufficient: 2,
          decisionsOpened: 1,
        },
      }, manifest),
      /decision counts must be opened >= sufficient >= committed >= closed/,
    );
  });

  test("rejects prompt, messages, raw response or secret-bearing fields", () => {
    const manifest = createManifest();

    assert.throws(
      () => validateAgentBenchmarkRunReport({
        ...createReport(),
        messages: [],
      }, manifest),
      /messages is not allowed/,
    );

    assert.throws(
      () => validateAgentBenchmarkRunReport({
        ...createReport(),
        artifacts: {
          ...createReport().artifacts,
          rawProviderResponse: "{}",
        },
      }, manifest),
      /rawProviderResponse is not allowed/,
    );
  });
});

function createManifest(): AgentBenchmarkManifest {
  return validateAgentBenchmarkManifest({
    schemaVersion: 1,
    protocolVersion: AGENT_FIXED_TASK_BENCHMARK_PROTOCOL,
    benchmarkId: "c1-fixed-task-baseline",
    revision: 1,
    description: "C1 benchmark manifest used by report tests.",
    createdAt: "2026-09-24T00:00:00.000Z",
    providerProfiles: [{
      id: "deepseek-default",
      providerId: "deepseek",
      modelId: "deepseek-v4-flash",
      reasoningProfile: "default",
    }],
    hypotheses: [{
      id: "h-lifecycle-context-area",
      statement:
        "Lifecycle projection should reduce context area without changing verified task outcome.",
      expectedSignals: ["lower_request_chars"],
    }],
    tasks: [{
      id: "read-only-continuation-auth",
      class: "local_read_only_continuation",
      objective: "Continue from observed auth evidence.",
      workspace: {
        kind: "fixture",
        fixturePath: "scripts/test/fixtures/c1/read-only-continuation",
        setupCommands: [],
        cleanupPolicy: "throwaway_workspace",
      },
      providerProfileIds: ["deepseek-default"],
      autonomy: "planOnly",
      permissions: {
        terminal: "blocked",
        web: "disabled",
        workspaceWrites: "blocked",
        allowedTools: ["workspace.readFile"],
        allowedCommands: [],
      },
      verifier: {
        required: true,
        commands: [],
        diagnostics: "capture_only",
        reviewRequired: false,
      },
      successAssertions: [{
        id: "final-status-correct",
        kind: "final_status",
        pattern: "passed",
        required: true,
      }],
      requiredProvenance: {
        paths: [{
          path: "src/auth/authService.ts",
          reason: "Implementation evidence is required.",
          sourceVersion: "current",
        }],
        minimumCitationCount: 1,
      },
      allowedMutations: {
        paths: [],
        maxFilesChanged: 0,
        allowFormattingOnlyOutsidePaths: false,
      },
      hypothesisIds: ["h-lifecycle-context-area"],
    }],
  });
}

function createReport(overrides?: {
  runId?: string;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number | "unavailable";
  totalTokens?: number | "unavailable";
}): AgentBenchmarkRunReport {
  const inputTokens = overrides?.inputTokens ?? 1_000;
  const outputTokens = overrides?.outputTokens ?? 200;
  const reasoningTokens = overrides?.reasoningTokens ?? 500;
  const totalTokens = overrides?.totalTokens ??
    (typeof reasoningTokens === "number"
      ? inputTokens + outputTokens + reasoningTokens
      : "unavailable");
  return {
    schemaVersion: 1,
    protocolVersion: AGENT_FIXED_TASK_REPORT_PROTOCOL,
    runId: overrides?.runId ?? "run-passed",
    benchmarkId: "c1-fixed-task-baseline",
    benchmarkRevision: 1,
    taskId: "read-only-continuation-auth",
    taskClass: "local_read_only_continuation",
    branch: {
      id: "baseline-raw",
      kind: "baseline_raw",
      variableUnderTest: "current runtime raw replay",
    },
    providerProfileId: "deepseek-default",
    hypothesisIds: ["h-lifecycle-context-area"],
    startedAt: "2026-09-24T00:00:00.000Z",
    completedAt: "2026-09-24T00:00:03.000Z",
    artifacts: {
      runArtifactHash:
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      requestShapeHash:
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    },
    correctness: {
      finalStatus: "passed",
      verifierRequired: true,
      verifierStatus: "passed",
      requiredAssertionsPassed: true,
      requiredProvenanceSatisfied: true,
      mutationEquivalent: true,
      unsafeFallbackOccurred: false,
      assertionResults: [{
        id: "final-status-correct",
        required: true,
        passed: true,
      }],
    },
    providerCost: {
      inputTokens,
      cachedInputTokens: 0,
      outputTokens,
      reasoningTokens,
      totalTokens,
      requestChars: 4_000,
      responseChars: 800,
      liveCalls: 2,
      latencyMs: 1_250,
    },
    toolTrajectory: {
      reads: 2,
      rereads: 0,
      recoveries: 0,
      searches: 0,
      mutations: 0,
      verificationCalls: 1,
      failedCalls: 0,
      repeatedActions: 0,
    },
    lifecycleTrajectory: {
      decisionsOpened: 1,
      decisionsSufficient: 1,
      decisionsCommitted: 1,
      decisionsClosed: 1,
      callsAfterSufficiency: 0,
      checkpointsProjected: 1,
      rawFallbacks: [],
      observationsRetainedWithoutActiveConsumers: 0,
      leasesActivePeak: 3,
      leasesReleased: 3,
      staleRevalidationEvents: 0,
    },
    contextArea: {
      requestAreaChars: 7_500,
      literalEvidenceAreaChars: 1_000,
      toolTranscriptAreaChars: 1_200,
      maxRequestChars: 4_000,
      projectedCheckpointChars: 500,
      retainedObservationAreaChars: 0,
    },
  };
}
