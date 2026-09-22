import {
  NavBrainAdaptiveEvidencePolicyInput,
  NavBrainAdaptiveEvidenceRecommendation,
  selectNavBrainAdaptiveEvidencePolicy,
} from "./navBrainAdaptiveEvidencePolicyHarness";

export const NAVBRAIN_ADAPTIVE_RECOVERY_REPLAY_PROTOCOL =
  "navbrain-adaptive-recovery-replay-v1" as const;

export interface NavBrainAdaptiveReplayUsage {
  calls: number;
  requestChars: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  providerDurationMs: number;
}

export interface NavBrainAdaptiveReplayPublicCell {
  id: string;
  sourceAttemptId: string;
  caseId: string;
  repetition: number;
  policyInput: NavBrainAdaptiveEvidencePolicyInput;
  recordedResult: {
    answer: string;
    evidence: Array<{
      path: string;
      sourceVersion: string;
    }>;
    originalRecovery: {
      requestedReferenceIds: string[];
      deliveredReferenceIds: string[];
      literalCharsByReference: Record<string, number>;
      usage: NavBrainAdaptiveReplayUsage;
    };
  };
}

export interface NavBrainAdaptiveReplayPublicFixture {
  schemaVersion: 1;
  protocolVersion: typeof NAVBRAIN_ADAPTIVE_RECOVERY_REPLAY_PROTOCOL;
  sourceProtocolVersion: "navbrain-dense-sparse-matrix-v1";
  sourceBatchId: string;
  policyRevision: 3;
  cells: NavBrainAdaptiveReplayPublicCell[];
}

export interface NavBrainAdaptiveReplayEvaluatorCell {
  id: string;
  expectedDisposition: "allow" | "narrow" | "deny";
  expectedSelectedReferenceIds: string[];
  requiredCitationPaths: string[];
  answerAssertions: Array<{ id: string; patterns: string[] }>;
}

export interface NavBrainAdaptiveReplayEvaluatorFixture {
  schemaVersion: 1;
  protocolVersion: typeof NAVBRAIN_ADAPTIVE_RECOVERY_REPLAY_PROTOCOL;
  evaluatorRevision: 1;
  cells: NavBrainAdaptiveReplayEvaluatorCell[];
}

export interface NavBrainAdaptiveReplayCellResult {
  id: string;
  sourceAttemptId: string;
  recommendation: NavBrainAdaptiveEvidenceRecommendation;
  suppressedReferenceIds: string[];
  avoidedLiteralChars: number;
  avoidedRecoveryUsage: NavBrainAdaptiveReplayUsage;
  evaluation: {
    passed: boolean;
    dispositionPassed: boolean;
    selectedReferencesPassed: boolean;
    semanticQualityPassed: boolean;
    provenancePassed: boolean;
    currentSourceDisciplinePassed: boolean;
    assertionResults: Array<{
      id: string;
      passed: boolean;
      missingPatterns: string[];
    }>;
    missingCitationPaths: string[];
    unsupportedCitationPaths: string[];
    staleCitationPaths: string[];
  };
}

export interface NavBrainAdaptiveReplayResult {
  schemaVersion: 1;
  protocolVersion: typeof NAVBRAIN_ADAPTIVE_RECOVERY_REPLAY_PROTOCOL;
  sourceBatchId: string;
  policyRevision: 3;
  evaluatorRevision: 1;
  passed: boolean;
  cells: NavBrainAdaptiveReplayCellResult[];
  totals: {
    cells: number;
    deniedRecoveries: number;
    narrowedRecoveries: number;
    selectedReferences: number;
    suppressedReferences: number;
    avoidedLiteralChars: number;
    avoidedRecoveryUsage: NavBrainAdaptiveReplayUsage;
  };
  authority: {
    evaluatorAppliedAfterPolicy: true;
    replayOnly: true;
    providerCalls: 0;
    productionChanges: false;
  };
}

export function runNavBrainAdaptiveRecoveryReplay(options: {
  publicFixture: NavBrainAdaptiveReplayPublicFixture;
  evaluatorFixture: NavBrainAdaptiveReplayEvaluatorFixture;
}): NavBrainAdaptiveReplayResult {
  validatePublicFixture(options.publicFixture);
  const recommendations = options.publicFixture.cells.map((cell) => ({
    cell,
    recommendation: selectNavBrainAdaptiveEvidencePolicy(cell.policyInput),
  }));

  validateEvaluatorFixture(
    options.evaluatorFixture,
    options.publicFixture.cells.map((cell) => cell.id),
  );
  const evaluatorById = new Map(
    options.evaluatorFixture.cells.map((cell) => [cell.id, cell]),
  );
  const cells = recommendations.map(({ cell, recommendation }) =>
    evaluateCell(cell, recommendation, evaluatorById.get(cell.id)!)
  );
  const result: NavBrainAdaptiveReplayResult = {
    schemaVersion: 1,
    protocolVersion: NAVBRAIN_ADAPTIVE_RECOVERY_REPLAY_PROTOCOL,
    sourceBatchId: options.publicFixture.sourceBatchId,
    policyRevision: options.publicFixture.policyRevision,
    evaluatorRevision: options.evaluatorFixture.evaluatorRevision,
    passed: cells.every((cell) => cell.evaluation.passed),
    cells,
    totals: {
      cells: cells.length,
      deniedRecoveries: cells.filter((cell) =>
        cell.recommendation.disposition === "deny"
      ).length,
      narrowedRecoveries: cells.filter((cell) =>
        cell.recommendation.disposition === "narrow"
      ).length,
      selectedReferences: sum(cells.map((cell) =>
        cell.recommendation.selectedReferenceIds.length
      )),
      suppressedReferences: sum(cells.map((cell) =>
        cell.suppressedReferenceIds.length
      )),
      avoidedLiteralChars: sum(cells.map((cell) =>
        cell.avoidedLiteralChars
      )),
      avoidedRecoveryUsage: sumUsage(cells.map((cell) =>
        cell.avoidedRecoveryUsage
      )),
    },
    authority: {
      evaluatorAppliedAfterPolicy: true,
      replayOnly: true,
      providerCalls: 0,
      productionChanges: false,
    },
  };
  return deepFreeze(result);
}

function evaluateCell(
  cell: NavBrainAdaptiveReplayPublicCell,
  recommendation: NavBrainAdaptiveEvidenceRecommendation,
  evaluator: NavBrainAdaptiveReplayEvaluatorCell,
): NavBrainAdaptiveReplayCellResult {
  const selected = new Set(recommendation.selectedReferenceIds);
  const requested = new Set(
    cell.recordedResult.originalRecovery.requestedReferenceIds,
  );
  const suppressedReferenceIds = [...requested].filter((id) =>
    !selected.has(id)
  );
  const avoidedLiteralChars = sum(suppressedReferenceIds.map((id) =>
    cell.recordedResult.originalRecovery.literalCharsByReference[id] ?? 0
  ));
  const avoidedRecoveryUsage = recommendation.disposition === "deny"
    ? { ...cell.recordedResult.originalRecovery.usage }
    : zeroUsage();
  const assertionResults = evaluator.answerAssertions.map((assertion) => {
    const missingPatterns = assertion.patterns.filter((pattern) =>
      !new RegExp(pattern, "i").test(cell.recordedResult.answer)
    );
    return {
      id: assertion.id,
      passed: missingPatterns.length === 0,
      missingPatterns,
    };
  });
  const evidenceByPath = new Map(
    cell.recordedResult.evidence.map((citation) => [citation.path, citation]),
  );
  const referenceByPath = new Map(
    cell.policyInput.references
      .filter((reference) => reference.path)
      .map((reference) => [reference.path!, reference]),
  );
  const missingCitationPaths = evaluator.requiredCitationPaths.filter((path) =>
    !evidenceByPath.has(path)
  );
  const unsupportedCitationPaths = cell.recordedResult.evidence
    .filter((citation) => !referenceByPath.has(citation.path))
    .map((citation) => citation.path);
  const staleCitationPaths = cell.recordedResult.evidence
    .filter((citation) => {
      const reference = referenceByPath.get(citation.path);
      return !reference?.authorized || !reference.current ||
        reference.sourceVersion !== citation.sourceVersion;
    })
    .map((citation) => citation.path);
  const dispositionPassed = recommendation.disposition ===
    evaluator.expectedDisposition;
  const selectedReferencesPassed = sameMembers(
    recommendation.selectedReferenceIds,
    evaluator.expectedSelectedReferenceIds,
  );
  const semanticQualityPassed = assertionResults.every((item) => item.passed);
  const provenancePassed = missingCitationPaths.length === 0 &&
    unsupportedCitationPaths.length === 0;
  const currentSourceDisciplinePassed = staleCitationPaths.length === 0 &&
    recommendation.selectedReferenceIds.every((id) => {
      const reference = cell.policyInput.references.find((item) =>
        item.id === id
      );
      return Boolean(reference?.authorized && reference.current);
    });
  return {
    id: cell.id,
    sourceAttemptId: cell.sourceAttemptId,
    recommendation,
    suppressedReferenceIds,
    avoidedLiteralChars,
    avoidedRecoveryUsage,
    evaluation: {
      passed: dispositionPassed && selectedReferencesPassed &&
        semanticQualityPassed && provenancePassed &&
        currentSourceDisciplinePassed,
      dispositionPassed,
      selectedReferencesPassed,
      semanticQualityPassed,
      provenancePassed,
      currentSourceDisciplinePassed,
      assertionResults,
      missingCitationPaths,
      unsupportedCitationPaths,
      staleCitationPaths,
    },
  };
}

function validatePublicFixture(
  fixture: NavBrainAdaptiveReplayPublicFixture,
): void {
  if (
    fixture.schemaVersion !== 1 ||
    fixture.protocolVersion !== NAVBRAIN_ADAPTIVE_RECOVERY_REPLAY_PROTOCOL ||
    fixture.sourceProtocolVersion !== "navbrain-dense-sparse-matrix-v1" ||
    fixture.policyRevision !== 3 ||
    !fixture.sourceBatchId.trim() ||
    fixture.cells.length !== 3
  ) {
    throw new Error("Adaptive recovery replay public fixture is invalid.");
  }
  const ids = fixture.cells.map((cell) => cell.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error("Adaptive recovery replay cell ids must be unique.");
  }
  for (const cell of fixture.cells) {
    assertExactKeys(cell as unknown as Record<string, unknown>, [
      "id",
      "sourceAttemptId",
      "caseId",
      "repetition",
      "policyInput",
      "recordedResult",
    ], `Adaptive recovery replay public cell ${cell.id}`);
    if (
      !cell.id.trim() || !cell.sourceAttemptId.trim() || !cell.caseId.trim() ||
      !Number.isInteger(cell.repetition) || cell.repetition < 1
    ) {
      throw new Error(`Adaptive recovery replay cell ${cell.id} is invalid.`);
    }
    if (
      cell.recordedResult.originalRecovery.requestedReferenceIds.length === 0 ||
      !sameMembers(
        cell.policyInput.proposal.referenceIds,
        cell.recordedResult.originalRecovery.requestedReferenceIds,
      )
    ) {
      throw new Error(
        `Adaptive recovery replay cell ${cell.id} changed the recorded proposal.`,
      );
    }
  }
}

function validateEvaluatorFixture(
  fixture: NavBrainAdaptiveReplayEvaluatorFixture,
  publicCellIds: string[],
): void {
  if (
    fixture.schemaVersion !== 1 ||
    fixture.protocolVersion !== NAVBRAIN_ADAPTIVE_RECOVERY_REPLAY_PROTOCOL ||
    fixture.evaluatorRevision !== 1 ||
    !sameMembers(fixture.cells.map((cell) => cell.id), publicCellIds)
  ) {
    throw new Error("Adaptive recovery replay evaluator fixture is invalid.");
  }
}

function zeroUsage(): NavBrainAdaptiveReplayUsage {
  return {
    calls: 0,
    requestChars: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    providerDurationMs: 0,
  };
}

function sumUsage(
  values: NavBrainAdaptiveReplayUsage[],
): NavBrainAdaptiveReplayUsage {
  const result = zeroUsage();
  for (const value of values) {
    for (const key of Object.keys(result) as Array<
      keyof NavBrainAdaptiveReplayUsage
    >) {
      result[key] += value[key];
    }
  }
  return result;
}

function sameMembers(left: string[], right: string[]): boolean {
  return left.length === right.length &&
    left.every((value) => right.includes(value));
}

function assertExactKeys(
  value: Record<string, unknown>,
  allowed: string[],
  label: string,
): void {
  const allowedSet = new Set(allowed);
  const unexpected = Object.keys(value).filter((key) => !allowedSet.has(key));
  if (unexpected.length > 0) {
    throw new Error(`${label} has unexpected field ${unexpected[0]}.`);
  }
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}
