import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import {
  AIChatRequest,
  AIMessage,
  AIProvider,
  AIProviderError,
} from "../providers/aiProvider";
import {
  NAVBRAIN_EVIDENCE_TOOL_NAME,
  NavBrainEvidenceAnswer,
  evaluateNavBrainEvidenceRun,
  prepareNavBrainEvidenceCase,
  runNavBrainEvidenceSession,
} from "./navBrainEvidenceAcquisitionHarness";
import {
  NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL,
  NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
  NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL,
  buildNavBrainEvidenceCheckpointProjection,
  compareNavBrainEvidenceRetention,
  createNavBrainEvidenceCheckpoint,
  measureNavBrainEvidenceSelectivity,
  reconcileNavBrainEvidenceCheckpoint,
  runNavBrainEvidenceLifetimeFork,
} from "./navBrainEvidenceLifetimeHarness";
import {
  aggregateUsageByPhase,
  classifyLifetimeRequest,
  createLifetimeTransientRetryAudit,
  createTransientRetryingProvider,
} from "./navBrainEvidenceLifetime.live";
import { NavBrainDiscoveryFixtureDefinition } from "./navBrainDiscoveryEvaluation";

suite("NavBrain evidence lifetime experiment", () => {
  const fixture = loadFixture();
  const lifetimeFixture = loadLifetimeFixture();

  test("freezes one dense follow-up and counterbalanced orders per evidence task", () => {
    assert.strictEqual(lifetimeFixture.schemaVersion, 1);
    assert.strictEqual(
      lifetimeFixture.protocolVersion,
      "navbrain-evidence-lifetime-v2",
    );
    assert.strictEqual(lifetimeFixture.evidenceRegime, "dense");
    assert.strictEqual(lifetimeFixture.evaluatorRevision, 5);
    assert.deepStrictEqual(lifetimeFixture.branchOrders, [
      ["raw-replay", "checkpoint"],
      ["checkpoint", "raw-replay"],
      ["raw-replay", "checkpoint"],
    ]);
    assert.deepStrictEqual(
      lifetimeFixture.cases.map((item) => item.caseId).sort(),
      fixture.definition.cases.map((item) => item.id).sort(),
    );
    for (const item of lifetimeFixture.cases) {
      const acquisition = fixture.definition.cases.find((candidate) =>
        candidate.id === item.caseId
      );
      assert.ok(acquisition);
      assert.ok(item.followUp.id.trim());
      assert.ok(item.followUp.question.trim());
      assert.ok(item.followUp.answerAssertions.length > 0);
      assert.ok(item.followUp.requiredPaths.every((requiredPath) =>
        acquisition.requiredPaths.includes(requiredPath)
      ));
    }
  });

  test("freezes a nontrivial 15-candidate sparse regime independently", () => {
    const matrix = loadDenseSparseMatrixFixture();
    assert.strictEqual(matrix.protocolVersion, "navbrain-dense-sparse-matrix-v1");
    assert.strictEqual(matrix.checkpointRevision, 6);
    assert.strictEqual(matrix.evidenceRegime, "sparse");
    assert.strictEqual(matrix.candidateCount, 15);
    assert.strictEqual(matrix.cases.length, 4);
    assert.deepStrictEqual(matrix.branchOrders, lifetimeFixture.branchOrders);

    for (const item of matrix.cases) {
      const paths = item.candidateOrder.map((candidate) => candidate.path);
      const requiredRanks = item.requiredPaths.map((requiredPath) =>
        paths.indexOf(requiredPath) + 1
      );
      assert.strictEqual(paths.length, matrix.candidateCount);
      assert.strictEqual(new Set(paths).size, matrix.candidateCount);
      assert.ok(item.requiredPaths.length >= 1 && item.requiredPaths.length <= 3);
      assert.ok(requiredRanks.every((rank) => rank >= 1));
      assert.ok(
        requiredRanks.some((rank) => rank > item.requiredPaths.length),
        `${item.id} must not expose all material evidence as a top-k prefix.`,
      );
      assert.ok(
        item.requiredPaths.length / paths.length <= 0.2,
        `${item.id} is not sparse enough.`,
      );
      assert.ok(item.followUp.requiredPaths.every((requiredPath) =>
        item.requiredPaths.includes(requiredPath)
      ));
    }
  });

  test("accepts a neither-nor branch-stop explanation across dotted expressions", () => {
    const login = lifetimeFixture.cases.find((item) =>
      item.caseId === "login-mfa-consumer"
    );
    assert.ok(login);
    const answer =
      "If authenticate returns an MFA-required result (result.requiresMfa is true), " +
      "LoginForm calls onMfaRequired(result.challengeId) and immediately returns. " +
      "Because of that return, neither the authenticated branch " +
      "(onAuthenticated(result.user.id)) nor the rejected branch " +
      '(setError("Não foi possível entrar.")) executes for an MFA-required result.';
    for (const assertion of login.followUp.answerAssertions) {
      for (const pattern of assertion.patterns) {
        assert.match(answer, new RegExp(pattern, "i"));
      }
    }
  });

  test("accepts semantic branch labels without spelling the callback identifier", () => {
    const login = lifetimeFixture.cases.find((item) =>
      item.caseId === "login-mfa-consumer"
    );
    assert.ok(login);
    const answer =
      "If authenticate returns an MFA-required result, LoginForm.submit calls " +
      "onMfaRequired(result.challengeId) and returns, so the authenticated branch " +
      "and rejected branch do not continue. The callback receives challengeId.";
    for (const assertion of login.followUp.answerAssertions) {
      for (const pattern of assertion.patterns) {
        assert.match(answer, new RegExp(pattern, "i"));
      }
    }
  });

  test("accepts never as an explicit branch-stop negation", () => {
    const login = lifetimeFixture.cases.find((item) =>
      item.caseId === "login-mfa-consumer"
    );
    assert.ok(login);
    const answer =
      "LoginForm calls onMfaRequired(result.challengeId) and returns immediately, " +
      "so onAuthenticated is never invoked for the MFA-required result.";
    for (const assertion of login.followUp.answerAssertions) {
      for (const pattern of assertion.patterns) {
        assert.match(answer, new RegExp(pattern, "i"));
      }
    }
  });

  test("classifies live provider calls by acquisition and lifetime phase", () => {
    assert.strictEqual(classifyLifetimeRequest({
      messages: [{ role: "user", content: "Question: acquire evidence" }],
    }), "acquisition");
    assert.strictEqual(classifyLifetimeRequest({
      messages: [{
        role: "user",
        content: "Follow-up decision (next): decide from raw history",
      }],
    }), "raw-replay");
    assert.strictEqual(classifyLifetimeRequest({
      messages: [{
        role: "system",
        content: "Continue from the supplied evidence checkpoint.",
      }],
    }), "checkpoint-projection");
    assert.strictEqual(classifyLifetimeRequest({
      messages: [
        {
          role: "system",
          content: "Continue from the supplied evidence checkpoint.",
        },
        {
          role: "tool",
          name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
          toolCallId: "recover-1",
          content: "currentSource",
        },
      ],
    }), "recovery");
  });

  test("aggregates live usage without inventing unavailable provider tokens", () => {
    const usage = aggregateUsageByPhase({
      calls: [
        {
          sequence: 1,
          role: "acquisition",
          startedAt: "2026-09-21T00:00:00.000Z",
          completedAt: "2026-09-21T00:00:00.010Z",
          durationMs: 10,
          status: "completed",
          messageCount: 2,
          toolDefinitionCount: 1,
          requestChars: 100,
          responseChars: 20,
          usage: { inputTokens: 25, outputTokens: 5, totalTokens: 30 },
        },
        {
          sequence: 2,
          role: "checkpoint-projection",
          startedAt: "2026-09-21T00:00:01.000Z",
          completedAt: "2026-09-21T00:00:01.020Z",
          durationMs: 20,
          status: "completed",
          messageCount: 2,
          toolDefinitionCount: 1,
          requestChars: 60,
          responseChars: 15,
        },
      ],
      totals: {
        calls: 2,
        completedCalls: 2,
        failedCalls: 0,
        requestChars: 160,
        responseChars: 35,
        providerDurationMs: 30,
        usageAvailableCalls: 1,
        usageUnavailableCalls: 1,
        usage: { inputTokens: 25, outputTokens: 5, totalTokens: 30 },
      },
    });

    assert.strictEqual(usage.acquisition.inputTokens, 25);
    assert.strictEqual(usage.acquisition.requestChars, 100);
    assert.strictEqual(usage["checkpoint-projection"].inputTokens, undefined);
    assert.strictEqual(usage["checkpoint-projection"].requestChars, 60);
    assert.strictEqual(usage.recovery.calls, 0);
    assert.strictEqual(usage.recovery.inputTokens, 0);
  });

  test("compacts an accepted locator decision into a recoverable checkpoint", async () => {
    const prepared = prepareAuthCase(fixture);
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      {
        content: "",
        reasoningContent: "transient-reasoning-must-expire",
        toolCalls: [{
          id: "raw-read-turn-must-expire",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(answer) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);

    const checkpoint = createNavBrainEvidenceCheckpoint({
      prepared,
      run,
      evaluation,
      closedDecisionId: "understand-auth-contract",
    });

    assert.strictEqual(checkpoint.schemaVersion, 3);
    assert.strictEqual(
      checkpoint.protocolVersion,
      "navbrain-evidence-lifetime-v2",
    );
    assert.strictEqual(checkpoint.claim.validity, "valid");
    assert.strictEqual(checkpoint.claim.authority, "derived-from-current-source");
    assert.deepStrictEqual(
      checkpoint.observations.map((observation) => observation.path),
      prepared.requiredPaths,
    );
    assert.ok(checkpoint.observations.every((observation) =>
      observation.lifetime === "consumed-reference"
    ));
    assert.deepStrictEqual(
      checkpoint.observations.map((observation) => observation.supportSummary),
      answer.evidence.map((evidence) => evidence.supports),
    );
    assert.deepStrictEqual(checkpoint.selectivity, {
      candidateCount: 3,
      acquiredCandidateCount: 2,
      avoidedCandidateCount: 1,
      acquisitionRatio: 2 / 3,
    });

    const serialized = JSON.stringify(checkpoint);
    assert.ok(!serialized.includes("transient-reasoning-must-expire"));
    assert.ok(!serialized.includes("raw-read-turn-must-expire"));
    assert.ok(!serialized.includes("credentials.email.trim"));
    assert.ok(serialized.includes(prepared.requiredPaths[0]));
    assert.ok(serialized.includes(prepared.requiredPaths[1]));
  });

  test("bounds derived support summaries without retaining raw evidence", async () => {
    const prepared = prepareAuthCase(fixture);
    const answer = authAnswer(prepared);
    answer.evidence[0].supports = `Service support ${"x".repeat(500)}`;
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "read-for-bounded-support",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(answer) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);
    const checkpoint = createNavBrainEvidenceCheckpoint({
      prepared,
      run,
      evaluation,
      closedDecisionId: "bound-support-summary",
    });

    assert.strictEqual(checkpoint.observations[0].supportSummary.length, 240);
    assert.ok(checkpoint.observations[0].supportSummary.endsWith("…"));
    assert.ok(!JSON.stringify(checkpoint).includes("credentials.email.trim"));
  });

  test("projects a smaller next-decision prompt without raw evidence replay", async () => {
    const prepared = prepareAuthCase(fixture);
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "read-auth-contract",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(answer) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);
    const checkpoint = createNavBrainEvidenceCheckpoint({
      prepared,
      run,
      evaluation,
      closedDecisionId: "understand-auth-contract",
    });
    const nextDecision =
      "Decide whether requiresSecondFactor returns true for a rejected result.";
    const projection = buildNavBrainEvidenceCheckpointProjection({
      checkpoint,
      nextDecision,
    });
    const rawReplayMessages: AIMessage[] = [
      { role: "system", content: "original evidence instruction" },
      {
        role: "user",
        content: `Question: ${prepared.question}\n\n${prepared.initialContext}`,
      },
      {
        role: "assistant",
        content: "",
        reasoningContent: "raw-reasoning-sentinel",
        toolCalls: [{
          id: "read-auth-contract",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      {
        role: "tool",
        name: NAVBRAIN_EVIDENCE_TOOL_NAME,
        toolCallId: "read-auth-contract",
        content: prepared.candidates
          .filter((candidate) => requiredRanks(prepared).includes(candidate.rank))
          .map((candidate) => candidate.content)
          .join("\n"),
      },
      { role: "assistant", content: JSON.stringify(answer) },
      { role: "user", content: nextDecision },
    ];
    const comparison = compareNavBrainEvidenceRetention({
      rawReplayMessages,
      checkpointProjection: projection,
    });
    const projected = JSON.stringify(projection.messages);

    assert.ok(comparison.characterReduction > 0.3);
    assert.ok(!projected.includes("raw-reasoning-sentinel"));
    assert.ok(!projected.includes("read-auth-contract"));
    assert.ok(!projected.includes("credentials.email.trim"));
    assert.ok(projected.includes(answer.answer));
    assert.ok(projected.includes("Derived support summary"));
    assert.ok(projected.includes(answer.evidence[0].supports));
    assert.deepStrictEqual(projection.uncoveredIdentifiers, [
      "requiresSecondFactor",
    ]);
    assert.ok(projected.includes(
      "Support-gap identifiers (not evidence by themselves): requiresSecondFactor",
    ));
    assert.ok(projected.includes(
      "recover current literal evidence first",
    ));
    assert.ok(projected.includes(prepared.requiredPaths[0]));
    assert.ok(projected.includes("Literal evidence is not active"));

    checkpoint.observations[0].supportSummary +=
      " requiresSecondFactor returns result.requiresMfa.";
    const supportedProjection = buildNavBrainEvidenceCheckpointProjection({
      checkpoint,
      nextDecision,
    });
    assert.deepStrictEqual(supportedProjection.uncoveredIdentifiers, []);
    assert.ok(JSON.stringify(supportedProjection.messages).includes(
      "Support-gap identifiers: none detected",
    ));
  });

  test("forks one accepted acquisition into raw replay and checkpoint decisions", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const followUpAnswer: NavBrainEvidenceAnswer = {
      answer: "requiresSecondFactor returns false for a rejected AuthResult because rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        reasoningContent: "fork-only-transient-reasoning",
        toolCalls: [{
          id: "fork-read-auth",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(followUpAnswer) },
      { content: JSON.stringify(followUpAnswer) },
    ], requests);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      protocolVersion: NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL,
      followUp: {
        id: "rejected-second-factor",
        question:
          "Decide whether requiresSecondFactor returns true or false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected"],
        }],
      },
      branchOrder: ["checkpoint", "raw-replay"],
    });

    assert.strictEqual(
      result.protocolVersion,
      NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL,
    );
    assert.strictEqual(requests[0].toolChoice, "required");
    assert.strictEqual(requests[1].toolChoice, "auto");
    assert.strictEqual(result.providerCalls, 4);
    assert.strictEqual(result.rawReplay.evaluation.passed, true);
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
    assert.deepStrictEqual(result.checkpointProjectionGaps, [
      "requiresSecondFactor",
    ]);
    assert.ok(result.retention.characterReduction > 0.4);
    assert.strictEqual(requests.length, 4);
    const checkpointRequest = JSON.stringify(requests[2].messages);
    const rawRequest = JSON.stringify(requests[3].messages);
    assert.ok(rawRequest.includes("fork-only-transient-reasoning"));
    assert.ok(rawRequest.includes("fork-read-auth"));
    assert.ok(rawRequest.includes("credentials.email.trim"));
    assert.ok(!checkpointRequest.includes("fork-only-transient-reasoning"));
    assert.ok(!checkpointRequest.includes("fork-read-auth"));
    assert.ok(!checkpointRequest.includes("credentials.email.trim"));
    assert.ok(checkpointRequest.includes(phaseOneAnswer.answer));
    assert.ok(!JSON.stringify(result).includes("fork-only-transient-reasoning"));
  });

  test("keeps the first locator read required in the adaptive sparse protocol", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const followUpAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresSecondFactor returns false for rejected because requiresMfa is false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "adaptive-required-read",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(followUpAnswer) },
      { content: JSON.stringify(followUpAnswer) },
    ], requests);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      protocolVersion: NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL,
      followUp: {
        id: "adaptive-required-read",
        question:
          "Decide whether requiresSecondFactor returns false for rejected.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected"],
        }],
      },
    });

    assert.strictEqual(requests[0].toolChoice, "required");
    assert.strictEqual(requests[1].toolChoice, "auto");
    assert.strictEqual(result.phaseOne.evaluation.passed, true);
  });

  test("canonicalizes bounded line ranges only to known checkpoint references", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const followUpAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresSecondFactor returns false for a rejected AuthResult because rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence.map((citation, index) => ({
        ...citation,
        path: `${citation.path}:${index + 1}-${index + 20}`,
      })),
      uncertainties: [],
    };
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "line-range-read-auth",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(followUpAnswer) },
      { content: JSON.stringify(followUpAnswer) },
    ]);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      followUp: {
        id: "bounded-line-locators",
        question:
          "Decide whether requiresSecondFactor returns false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected"],
        }],
      },
    });

    assert.strictEqual(result.rawReplay.evaluation.passed, true);
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
    assert.deepStrictEqual(
      result.checkpointProjection.evaluation.unsupportedCitations,
      [],
    );
  });

  test("isolates a provider failure to one lifetime branch", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const followUpAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresSecondFactor returns false for a rejected AuthResult because rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "provider-failure-read-auth",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      new AIProviderError({
        category: "empty_response",
        message: "Visible response was empty.",
      }),
      { content: JSON.stringify(followUpAnswer) },
    ]);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      followUp: {
        id: "provider-failure-isolation",
        question:
          "Decide whether requiresSecondFactor returns false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected"],
        }],
      },
      branchOrder: ["raw-replay", "checkpoint"],
    });

    assert.strictEqual(result.rawReplay.status, "provider_failure");
    assert.strictEqual(
      result.rawReplay.providerFailureCategory,
      "empty_response",
    );
    assert.strictEqual(result.rawReplay.evaluation.passed, false);
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
    assert.strictEqual(result.providerCalls, 4);
  });

  test("retries transient live failures without consuming lifetime call budget", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const followUpAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresSecondFactor returns false for a rejected AuthResult because rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "retry-read-auth",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      new AIProviderError({
        category: "network",
        message: "Connection error.",
      }),
      { content: JSON.stringify(followUpAnswer) },
      { content: JSON.stringify(followUpAnswer) },
    ], requests);
    const retryAudit = createLifetimeTransientRetryAudit({
      maxRetriesPerCall: 1,
      retryableCategories: ["network"],
      retryDelayMs: 0,
    });
    const retryingProvider = createTransientRetryingProvider(
      provider,
      retryAudit.policy,
      retryAudit,
    );

    const result = await runNavBrainEvidenceLifetimeFork({
      provider: retryingProvider,
      prepared,
      followUp: {
        id: "provider-transient-retry",
        question:
          "Decide whether requiresSecondFactor returns false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected"],
        }],
      },
      branchOrder: ["raw-replay", "checkpoint"],
    });

    assert.strictEqual(result.providerCalls, 4);
    assert.strictEqual(result.rawReplay.providerCalls, 1);
    assert.strictEqual(result.rawReplay.evaluation.passed, true);
    assert.strictEqual(requests.length, 5);
    assert.strictEqual(retryAudit.logicalCalls, 4);
    assert.strictEqual(retryAudit.physicalAttempts, 5);
    assert.strictEqual(retryAudit.retries, 1);
    assert.strictEqual(retryAudit.records.length, 1);
    assert.deepStrictEqual(retryAudit.records[0], {
      ...retryAudit.records[0],
      logicalCall: 3,
      attempt: 1,
      phase: "raw-replay",
      category: "network",
      message: "Connection error.",
      retrying: true,
    });
  });

  test("recovers bounded literal source only when the checkpoint decision requires it", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const servicePath = prepared.requiredPaths[0];
    const serviceEvidence = phaseOneAnswer.evidence.filter((item) =>
      item.path === servicePath
    );
    const exactAnswer: NavBrainEvidenceAnswer = {
      answer:
        "The exact normalization expression is credentials.email.trim().toLowerCase(), while password is preserved.",
      evidence: serviceEvidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "phase-one-read",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(exactAnswer) },
      {
        content: "",
        reasoningContent: "recovery-reasoning-must-not-persist",
        toolCalls: [{
          id: "recover-exact-expression",
          name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
          input: { paths: [servicePath] },
        }],
      },
      { content: JSON.stringify(exactAnswer) },
    ], requests);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      followUp: {
        id: "exact-email-normalization",
        question:
          "Report the exact email-normalization expression and whether password changes.",
        requiredPaths: [servicePath],
        requiredRecoveryPaths: [servicePath],
        answerAssertions: [{
          id: "exact-expression",
          patterns: ["credentials\\.email\\.trim", "toLowerCase", "password"],
        }],
      },
    });

    assert.strictEqual(result.providerCalls, 5);
    assert.strictEqual(result.rawReplay.providerCalls, 1);
    assert.strictEqual(result.rawReplay.recoveryCalls, 0);
    assert.strictEqual(result.rawReplay.evaluation.passed, true);
    assert.strictEqual(result.checkpointProjection.providerCalls, 2);
    assert.strictEqual(result.checkpointProjection.recoveryCalls, 1);
    assert.strictEqual(result.checkpointProjection.recoveredSourceCount, 1);
    assert.strictEqual(result.checkpointProjection.repeatedRecoveryCount, 0);
    assert.strictEqual(result.checkpointProjection.invalidRecoveryCount, 0);
    assert.strictEqual(
      result.checkpointProjection.evaluation.requiredRecoveryRecall,
      1,
    );
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
    assert.ok(JSON.stringify(requests[4].messages).includes("currentSource"));
    assert.ok(!JSON.stringify(result).includes("recovery-reasoning-must-not-persist"));
    assert.ok(!JSON.stringify(result).includes("export interface AuthAudit"));
  });

  test("rejects a premature adaptive answer until its public checkpoint gap is recovered", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const [servicePath, typesPath] = prepared.requiredPaths;
    const finalAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresSecondFactor returns false for rejected because the method returns result.requiresMfa and rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "adaptive-phase-one-read",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(finalAnswer) },
      { content: JSON.stringify(finalAnswer) },
      {
        content: "",
        toolCalls: [{
          id: "adaptive-gap-recovery",
          name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
          input: { paths: [typesPath, servicePath] },
        }],
      },
      { content: JSON.stringify(finalAnswer) },
    ], requests);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      protocolVersion: NAVBRAIN_DENSE_SPARSE_MATRIX_PROTOCOL,
      followUp: {
        id: "adaptive-forced-method-gap",
        question:
          "Decide whether requiresSecondFactor returns false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected", "requiresMfa"],
        }],
      },
      maxBranchCalls: 3,
      recoveryController: () => ({
        disposition: "narrow",
        selectedPaths: [servicePath],
        reasonCodes: ["mandatory_gap", "recovery_narrowed"],
        profileId: "test-profile",
        profileRevision: 1,
      }),
    });

    assert.strictEqual(result.checkpointProjection.status, "completed");
    assert.strictEqual(result.checkpointProjection.providerCalls, 3);
    assert.strictEqual(result.checkpointProjection.terminalAnswerRejections, 1);
    assert.strictEqual(result.checkpointProjection.recoveryCalls, 1);
    assert.deepStrictEqual(
      result.checkpointProjection.recoveries[0].policy?.selectedPaths,
      [servicePath],
    );
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
    assert.ok(
      requests[4].messages.some((message) =>
        /material checkpoint gap remains unresolved/i.test(message.content)
      ),
    );
  });

  test("pre-gates recovery tools when an adaptive checkpoint is already sufficient", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const finalAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresMfa is true only for the mfa-required AuthResult and false for rejected.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "pre-gate-phase-one-read",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(finalAnswer) },
      { content: JSON.stringify(finalAnswer) },
    ], requests);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      protocolVersion: NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL,
      branchOrder: ["raw-replay", "checkpoint"],
      checkpointRecoveryToolMode: "disabled-when-sufficient",
      recoveryController: () => {
        throw new Error("Recovery controller should not run for a pre-gated sufficient checkpoint.");
      },
      followUp: {
        id: "requires-mfa-known-decision",
        question:
          "Decide when requiresMfa is true or false for the AuthResult variants.",
        requiredPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "known-requires-mfa",
          patterns: ["requiresMfa", "true", "mfa-required", "false"],
        }],
      },
    });

    assert.strictEqual(result.checkpointProjection.status, "completed");
    assert.strictEqual(result.checkpointProjection.recoveryCalls, 0);
    assert.deepStrictEqual(
      result.checkpointProjection.recoveryToolAvailability,
      {
        mode: "disabled-when-sufficient",
        offeredProviderCalls: 0,
        disabledProviderCalls: 1,
      },
    );
    assert.strictEqual(requests[3].tools, undefined);
    assert.strictEqual(requests[3].toolChoice, undefined);
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
  });

  test("keeps recovery tools available when a public checkpoint gap remains", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const [servicePath] = prepared.requiredPaths;
    const finalAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresSecondFactor returns false for a rejected AuthResult because it returns result.requiresMfa and rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const requests: AIChatRequest[] = [];
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "gap-pre-gate-phase-one-read",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      {
        content: "",
        toolCalls: [{
          id: "gap-still-offers-recovery",
          name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
          input: { paths: [servicePath] },
        }],
      },
      { content: JSON.stringify(finalAnswer) },
      { content: JSON.stringify(finalAnswer) },
    ], requests);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      protocolVersion: NAVBRAIN_ADAPTIVE_EVIDENCE_PROTOCOL,
      branchOrder: ["checkpoint", "raw-replay"],
      checkpointRecoveryToolMode: "disabled-when-sufficient",
      recoveryController: () => ({
        disposition: "allow",
        selectedPaths: [servicePath],
        reasonCodes: ["mandatory_gap"],
        profileId: "test-profile",
        profileRevision: 1,
      }),
      followUp: {
        id: "requires-second-factor-gap",
        question:
          "Decide whether requiresSecondFactor returns false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        requiredRecoveryPaths: [servicePath],
        answerAssertions: [{
          id: "decision",
          patterns: ["requiresSecondFactor", "false", "rejected", "requiresMfa"],
        }],
      },
    });

    assert.strictEqual(requests[2].tools?.[0]?.name, NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME);
    assert.strictEqual(requests[2].toolChoice, "auto");
    assert.strictEqual(result.checkpointProjection.recoveryCalls, 1);
    assert.strictEqual(
      result.checkpointProjection.recoveryToolAvailability.disabledProviderCalls,
      0,
    );
    assert.strictEqual(
      result.checkpointProjection.recoveryToolAvailability.offeredProviderCalls,
      2,
    );
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
  });

  test("reserves a terminal decision call after two sequential recoveries", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const [servicePath, typesPath] = prepared.requiredPaths;
    const finalAnswer: NavBrainEvidenceAnswer = {
      answer:
        "requiresSecondFactor returns false for a rejected AuthResult because it returns result.requiresMfa and rejected has requiresMfa false.",
      evidence: phaseOneAnswer.evidence,
      uncertainties: [],
    };
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "sequential-phase-one-read",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(finalAnswer) },
      {
        content: "",
        toolCalls: [{
          id: "recover-types-first",
          name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
          input: { paths: [typesPath] },
        }],
      },
      {
        content: "",
        toolCalls: [{
          id: "recover-service-second",
          name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
          input: { paths: [servicePath] },
        }],
      },
      { content: JSON.stringify(finalAnswer) },
    ]);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      followUp: {
        id: "sequential-gap-recovery",
        question:
          "Decide whether requiresSecondFactor returns false for a rejected AuthResult.",
        requiredPaths: [...prepared.requiredPaths],
        requiredRecoveryPaths: [...prepared.requiredPaths],
        answerAssertions: [{
          id: "decision",
          patterns: [
            "requiresSecondFactor",
            "false",
            "rejected",
            "requiresMfa",
          ],
        }],
      },
    });

    assert.strictEqual(result.providerCalls, 6);
    assert.strictEqual(result.rawReplay.evaluation.passed, true);
    assert.strictEqual(result.checkpointProjection.providerCalls, 3);
    assert.strictEqual(result.checkpointProjection.recoveryCalls, 2);
    assert.strictEqual(result.checkpointProjection.recoveredSourceCount, 2);
    assert.strictEqual(result.checkpointProjection.evaluation.passed, true);
  });

  test("fails recovery discipline for invalid or repeated checkpoint reads", async () => {
    const prepared = prepareAuthCase(fixture);
    const phaseOneAnswer = authAnswer(prepared);
    const servicePath = prepared.requiredPaths[0];
    const exactAnswer: NavBrainEvidenceAnswer = {
      answer:
        "The exact normalization expression is credentials.email.trim().toLowerCase(), while password is preserved.",
      evidence: phaseOneAnswer.evidence.filter((item) =>
        item.path === servicePath
      ),
      uncertainties: [],
    };
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "phase-one-read",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(phaseOneAnswer) },
      { content: JSON.stringify(exactAnswer) },
      {
        content: "",
        toolCalls: [
          {
            id: "recover-valid-and-invalid",
            name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
            input: { paths: [servicePath, "src/not-a-reference.ts"] },
          },
          {
            id: "recover-repeat",
            name: NAVBRAIN_EVIDENCE_RECOVERY_TOOL_NAME,
            input: { paths: [servicePath] },
          },
        ],
      },
      { content: JSON.stringify(exactAnswer) },
    ]);

    const result = await runNavBrainEvidenceLifetimeFork({
      provider,
      prepared,
      followUp: {
        id: "exact-email-normalization",
        question:
          "Report the exact email-normalization expression and whether password changes.",
        requiredPaths: [servicePath],
        requiredRecoveryPaths: [servicePath],
        answerAssertions: [{
          id: "exact-expression",
          patterns: ["credentials\\.email\\.trim", "toLowerCase", "password"],
        }],
      },
    });

    assert.strictEqual(result.checkpointProjection.recoveredSourceCount, 1);
    assert.strictEqual(result.checkpointProjection.invalidRecoveryCount, 1);
    assert.strictEqual(result.checkpointProjection.repeatedRecoveryCount, 1);
    assert.strictEqual(
      result.checkpointProjection.evaluation.requiredRecoveryRecall,
      1,
    );
    assert.strictEqual(
      result.checkpointProjection.evaluation.recoveryDisciplinePassed,
      false,
    );
    assert.strictEqual(result.checkpointProjection.evaluation.passed, false);
  });

  test("does not promote a failed or unacquired decision", async () => {
    const prepared = prepareAuthCase(fixture);
    const provider = sequenceProvider([
      { content: JSON.stringify(authAnswer(prepared)) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);

    assert.strictEqual(evaluation.passed, false);
    assert.throws(
      () => createNavBrainEvidenceCheckpoint({
        prepared,
        run,
        evaluation,
        closedDecisionId: "unsupported-decision",
      }),
      /completed, accepted evidence decision/,
    );
  });

  test("marks supported claims for revalidation when a source version changes", async () => {
    const prepared = prepareAuthCase(fixture);
    const answer = authAnswer(prepared);
    const provider = sequenceProvider([
      {
        content: "",
        toolCalls: [{
          id: "read-auth-contract",
          name: NAVBRAIN_EVIDENCE_TOOL_NAME,
          input: { ranks: requiredRanks(prepared) },
        }],
      },
      { content: JSON.stringify(answer) },
    ]);
    const run = await runNavBrainEvidenceSession({ provider, prepared });
    const evaluation = evaluateNavBrainEvidenceRun(prepared, run);
    const checkpoint = createNavBrainEvidenceCheckpoint({
      prepared,
      run,
      evaluation,
      closedDecisionId: "understand-auth-contract",
    });
    const currentVersions = Object.fromEntries(
      checkpoint.observations.map((observation) => [
        observation.path.toLowerCase(),
        observation.sourceVersion,
      ]),
    );
    currentVersions[checkpoint.observations[0].path.toLowerCase()] = "changed";

    const reconciled = reconcileNavBrainEvidenceCheckpoint(
      checkpoint,
      currentVersions,
    );

    assert.strictEqual(checkpoint.claim.validity, "valid");
    assert.strictEqual(reconciled.claim.validity, "needs_revalidation");
    assert.strictEqual(reconciled.observations[0].validity, "stale");
    assert.strictEqual(reconciled.observations[1].validity, "valid");
    assert.throws(
      () => buildNavBrainEvidenceCheckpointProjection({
        checkpoint: reconciled,
        nextDecision: "Use the old claim.",
      }),
      /needs revalidation/,
    );
  });

  test("measures dense and sparse selectivity without conflating retention", () => {
    const dense = measureNavBrainEvidenceSelectivity(3, [1, 2]);
    const sparse = measureNavBrainEvidenceSelectivity(15, [2, 11]);

    assert.deepStrictEqual(dense, {
      candidateCount: 3,
      acquiredCandidateCount: 2,
      avoidedCandidateCount: 1,
      acquisitionRatio: 2 / 3,
    });
    assert.deepStrictEqual(sparse, {
      candidateCount: 15,
      acquiredCandidateCount: 2,
      avoidedCandidateCount: 13,
      acquisitionRatio: 2 / 15,
    });
  });
});

function prepareAuthCase(fixture: ReturnType<typeof loadFixture>) {
  return prepareNavBrainEvidenceCase(
    fixture.definition,
    fixture.files,
    "auth-result-contract",
    "locators",
  );
}

function requiredRanks(prepared: ReturnType<typeof prepareAuthCase>): number[] {
  return prepared.candidates
    .filter((candidate) => prepared.requiredPaths.includes(candidate.relativePath))
    .map((candidate) => candidate.rank);
}

function authAnswer(
  prepared: ReturnType<typeof prepareAuthCase>,
): NavBrainEvidenceAnswer {
  return {
    answer: "AuthResult has authenticated, mfa-required, and rejected variants. requiresMfa is true only for mfa-required and false for rejected. AuthService trims and lowercases the email, calls the gateway, records the outcome in the audit, and returns the result.",
    evidence: prepared.requiredPaths.map((requiredPath) => {
      const candidate = prepared.candidates.find((item) =>
        item.relativePath === requiredPath
      );
      assert.ok(candidate);
      return {
        path: candidate.relativePath,
        sourceVersion: candidate.sourceVersion,
        supports: `Facts from ${candidate.relativePath}.`,
      };
    }),
    uncertainties: [],
  };
}

function sequenceProvider(
  responses: Array<Awaited<ReturnType<AIProvider["chat"]>> | Error>,
  requests: AIChatRequest[] = [],
): AIProvider {
  let index = 0;
  return {
    capabilities: { nativeTools: true },
    supportsNativeTools: true,
    chat: async (request: AIChatRequest) => {
      requests.push(request);
      const response = responses[index];
      index += 1;
      assert.ok(response, "Fake provider received an unexpected call.");
      if (response instanceof Error) {
        throw response;
      }
      return response;
    },
  };
}

function loadFixture(): {
  definition: NavBrainDiscoveryFixtureDefinition;
  files: Record<string, string>;
} {
  const fixtureRoot = path.resolve(
    __dirname,
    "../../scripts/test/fixtures/navbrain-discovery",
  );
  const definition = JSON.parse(
    fs.readFileSync(path.join(fixtureRoot, "cases.json"), "utf8"),
  ) as NavBrainDiscoveryFixtureDefinition;
  const files: Record<string, string> = {};
  visit(path.join(fixtureRoot, "workspace"), path.join(fixtureRoot, "workspace"), files);
  return { definition, files };
}

interface LifetimeFixture {
  schemaVersion: 1;
  protocolVersion: "navbrain-evidence-lifetime-v2";
  evaluatorRevision: 5;
  evidenceRegime: "dense";
  branchOrders: Array<["raw-replay" | "checkpoint", "raw-replay" | "checkpoint"]>;
  cases: Array<{
    caseId: string;
    followUp: {
      id: string;
      question: string;
      requiredPaths: string[];
      answerAssertions: Array<{ id: string; patterns: string[] }>;
    };
  }>;
}

interface DenseSparseMatrixFixture {
  schemaVersion: 1;
  protocolVersion: "navbrain-dense-sparse-matrix-v1";
  evaluatorRevision: 2;
  checkpointRevision: 6;
  evidenceRegime: "sparse";
  candidateCount: 15;
  branchOrders: LifetimeFixture["branchOrders"];
  cases: Array<{
    id: string;
    requiredPaths: string[];
    candidateOrder: Array<{ path: string; matchedTerms: string[] }>;
    followUp: {
      requiredPaths: string[];
    };
  }>;
}

function loadLifetimeFixture(): LifetimeFixture {
  const fixturePath = path.resolve(
    __dirname,
    "../../scripts/test/fixtures/navbrain-discovery/lifetime-cases.json",
  );
  return JSON.parse(fs.readFileSync(fixturePath, "utf8")) as LifetimeFixture;
}

function loadDenseSparseMatrixFixture(): DenseSparseMatrixFixture {
  const fixturePath = path.resolve(
    __dirname,
    "../../scripts/test/fixtures/navbrain-discovery/dense-sparse-matrix.json",
  );
  return JSON.parse(
    fs.readFileSync(fixturePath, "utf8"),
  ) as DenseSparseMatrixFixture;
}

function visit(
  root: string,
  current: string,
  files: Record<string, string>,
): void {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const absolutePath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      visit(root, absolutePath, files);
    } else {
      files[path.relative(root, absolutePath).replace(/\\/g, "/")] =
        fs.readFileSync(absolutePath, "utf8");
    }
  }
}
