import { createHash } from "node:crypto";
import {
  appendFile,
  cp,
  mkdir,
  readFile,
  readdir,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const {
  formatNavBrainEvidenceContext,
  prepareNavBrainEvidenceCase,
} = require(
  "../../out/test/navBrainEvidenceAcquisitionHarness.js",
);
const { getSnippet } = require(
  "../../out/core/navBrain/navBrainText.js",
);
const repository = fileURLToPath(new URL("../../", import.meta.url));
const fixtureRoot = path.join(
  repository,
  "scripts",
  "test",
  "fixtures",
  "navbrain-discovery",
);
const adaptiveEvidence = process.argv.includes("--adaptive-evidence");
const checkpointRecoveryToolMode = normalizeCheckpointRecoveryToolMode(
  optionValue("--checkpoint-recovery-tool-mode") ??
    (process.argv.includes("--pre-gate-sufficient-recovery")
      ? "disabled-when-sufficient"
      : "auto"),
);
if (!adaptiveEvidence && checkpointRecoveryToolMode !== "auto") {
  throw new Error(
    "--checkpoint-recovery-tool-mode is only supported with --adaptive-evidence.",
  );
}
const sparseMatrix = process.argv.includes("--matrix-sparse") || adaptiveEvidence;
const sourceWorkspace = path.join(fixtureRoot, "workspace");
const sparseDistractorRoot = path.join(fixtureRoot, "matrix-distractors");
const artifactRoot = path.join(
  repository,
  "artifacts",
  "navbrain-discovery",
  adaptiveEvidence
    ? "adaptive-evidence-v1"
    : sparseMatrix ? "dense-sparse-matrix-v1" : "evidence-lifetime-v2",
);
const protocolBase = Object.freeze({
  version: adaptiveEvidence
    ? "navbrain-adaptive-evidence-v1"
    : sparseMatrix
      ? "navbrain-dense-sparse-matrix-v1"
      : "navbrain-evidence-lifetime-v2",
  evaluatorRevision: adaptiveEvidence ? 1 : sparseMatrix ? 2 : 5,
  checkpointRevision: adaptiveEvidence
    ? checkpointRecoveryToolMode === "disabled-when-sufficient" ? 8 : 7
    : sparseMatrix ? 6 : 5,
  evidenceRegime: sparseMatrix ? "sparse" : "dense",
  maxOutputTokens: 4_096,
  callTimeoutMs: 120_000,
  attemptDeadlineMs: 480_000,
  maxProviderCalls: 9,
  maxAcquisitionCalls: 3,
  maxBranchCalls: 3,
  maxCandidateReads: sparseMatrix ? 3 : 5,
  maxCharsPerSnippet: 1_400,
  minimumMedianFollowUpInputReduction: 0.2,
});
const providerEconomicProfiles = JSON.parse(await readFile(
  path.join(fixtureRoot, "adaptive-provider-economic-profiles.json"),
  "utf8",
));
const maximumMedianAcquisitionRatio = sparseMatrix ? 0.2 : 1;
const targets = Object.freeze({
  deepseek: Object.freeze({
    provider: "deepseek",
    model: "deepseek-v4-flash",
    expectedContextWindow: 64_000,
    allowUnavailableProfile: true,
  }),
  zai: Object.freeze({
    provider: "openai",
    model: "glm-5.3-flash",
    maxOutputTokens: 6_144,
  }),
});
const encoder = new TextEncoder();
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const canonicalHash = (value) => hash(JSON.stringify(value));

async function loadFixtures() {
  if (sparseMatrix) {
    const [sourceMatrix, sourceFiles, distractorFiles] = await Promise.all([
      readFile(
        path.join(fixtureRoot, "dense-sparse-matrix.json"),
        "utf8",
      ).then(JSON.parse),
      readFiles(sourceWorkspace),
      readFiles(sparseDistractorRoot),
    ]);
    const matrix = adaptiveEvidence
      ? {
        ...sourceMatrix,
        protocolVersion: protocolBase.version,
        evaluatorRevision: protocolBase.evaluatorRevision,
        checkpointRevision: protocolBase.checkpointRevision,
      }
      : sourceMatrix;
    const definition = {
      schemaVersion: 2,
      maxResults: matrix.candidateCount,
      maxCharsPerSnippet: matrix.maxCharsPerSnippet,
      cases: matrix.cases.map((item) => ({
        id: item.id,
        query: item.query,
        question: item.question,
        requiredPaths: item.requiredPaths,
        answerAssertions: item.answerAssertions,
      })),
    };
    const lifetime = {
      ...matrix,
      cases: matrix.cases.map((item) => ({
        caseId: item.id,
        candidateOrder: item.candidateOrder,
        followUp: item.followUp,
      })),
    };
    return {
      definition,
      lifetime,
      files: { ...sourceFiles, ...distractorFiles },
    };
  }
  const [definition, lifetime, files] = await Promise.all([
    readFile(path.join(fixtureRoot, "cases.json"), "utf8").then(JSON.parse),
    readFile(path.join(fixtureRoot, "lifetime-cases.json"), "utf8").then(JSON.parse),
    readFiles(sourceWorkspace),
  ]);
  return { definition, lifetime, files };
}

function prepareEvidenceCase(definition, lifetime, files, caseId) {
  if (!sparseMatrix) {
    return prepareNavBrainEvidenceCase(
      definition,
      files,
      caseId,
      "locators",
    );
  }
  const definitionCase = definition.cases.find((item) => item.id === caseId);
  const lifetimeCase = lifetime.cases.find((item) => item.caseId === caseId);
  if (!definitionCase || !lifetimeCase) {
    throw new Error(`Unknown sparse matrix case: ${caseId}.`);
  }
  const candidates = lifetimeCase.candidateOrder.map((candidate, index) => {
    const content = files[candidate.path];
    if (typeof content !== "string") {
      throw new Error(`${caseId}: missing candidate source ${candidate.path}.`);
    }
    return {
      rank: index + 1,
      relativePath: candidate.path,
      startLine: 1,
      endLine: content.split(/\r?\n/).length,
      sourceVersion: hash(content),
      matchedTerms: [...candidate.matchedTerms],
      content: getSnippet(content.trim(), definition.maxCharsPerSnippet),
    };
  });
  const sourceSetFingerprint = canonicalHash(
    candidates
      .map(({ relativePath, sourceVersion }) => ({
        relativePath,
        sourceVersion,
      }))
      .sort((left, right) => left.relativePath.localeCompare(right.relativePath)),
  );
  return {
    schemaVersion: 1,
    caseId,
    query: definitionCase.query,
    question: definitionCase.question,
    variant: "locators",
    sourceSetFingerprint,
    initialContext: formatNavBrainEvidenceContext({
      variant: "locators",
      query: definitionCase.query,
      sourceSetFingerprint,
      candidates,
    }),
    candidates,
    requiredPaths: [...definitionCase.requiredPaths],
    answerAssertions: definitionCase.answerAssertions.map((assertion) => ({
      id: assertion.id,
      patterns: [...assertion.patterns],
    })),
  };
}

async function validateFixtures() {
  const { definition, lifetime, files } = await loadFixtures();
  assertLifetimeFixture(definition, lifetime);
  const reports = [];
  for (const item of lifetime.cases) {
    const prepared = prepareEvidenceCase(
      definition,
      lifetime,
      files,
      item.caseId,
    );
    const candidatePaths = new Set(
      prepared.candidates.map((candidate) => candidate.relativePath),
    );
    const missing = item.followUp.requiredPaths.filter((requiredPath) =>
      !candidatePaths.has(requiredPath)
    );
    if (missing.length) {
      throw new Error(
        `${item.caseId}: follow-up paths are absent from the frozen candidates: ${missing.join(", ")}.`,
      );
    }
    reports.push({
      caseId: item.caseId,
      candidateCount: prepared.candidates.length,
      acquisitionRequiredPathCount: prepared.requiredPaths.length,
      acquisitionRatio: prepared.requiredPaths.length /
        prepared.candidates.length,
      requiredRanks: prepared.candidates
        .filter((candidate) => prepared.requiredPaths.includes(
          candidate.relativePath,
        ))
        .map((candidate) => candidate.rank),
      followUpRequiredPathCount: item.followUp.requiredPaths.length,
      initialContextChars: prepared.initialContext.length,
    });
  }
  console.log(json({
    passed: true,
    protocolVersion: protocolBase.version,
    evidenceRegime: lifetime.evidenceRegime,
    repetitions: lifetime.branchOrders.length,
    cases: reports,
  }));
}

async function prepare(
  caseId,
  repetitionText,
  batchArgument,
  targetArgument,
) {
  const repetition = Number(repetitionText);
  const targetId = normalizeTargetId(targetArgument);
  if (![1, 2, 3].includes(repetition)) {
    throw new Error(
      "Usage: prepare <case-id> <1|2|3> [batch-id] [deepseek|zai]",
    );
  }
  const fixtures = await loadFixtures();
  assertLifetimeFixture(fixtures.definition, fixtures.lifetime);
  const batchId = normalizeBatchId(batchArgument) ??
    `calibration-${targetId}-${timestamp()}`;
  await prepareAttempt({
    ...fixtures,
    caseId,
    repetition,
    batchId,
    targetId,
  });
}

async function prepareBatch(targetArgument, batchArgument) {
  const fixtures = await loadFixtures();
  assertLifetimeFixture(fixtures.definition, fixtures.lifetime);
  const targetId = normalizeTargetId(targetArgument);
  const batchId = normalizeBatchId(batchArgument) ??
    `main-${targetId}-${timestamp()}`;
  const repositoryState = gitState();
  if (repositoryState.dirty !== false) {
    throw new Error("A frozen main batch requires a clean Git checkout.");
  }
  for (const repetition of [1, 2, 3]) {
    const caseOrder = orderFor(
      fixtures.lifetime.cases.map((item) => item.caseId),
      repetition,
    );
    for (const caseId of caseOrder) {
      await prepareAttempt({
        ...fixtures,
        caseId,
        repetition,
        batchId,
        targetId,
      });
    }
  }
  console.log(
    `Prepared frozen 12-cell ${targetId} lifetime batch (no provider call): ${batchId}`,
  );
}

async function prepareAttempt(options) {
  const {
    definition,
    lifetime,
    files,
    caseId,
    repetition,
    batchId,
    targetId,
  } = options;
  const runtime = runtimeFor(targetId);
  const lifetimeCase = lifetime.cases.find((item) => item.caseId === caseId);
  if (!lifetimeCase) {
    throw new Error(`Unknown lifetime case: ${caseId}.`);
  }
  const prepared = prepareEvidenceCase(
    definition,
    lifetime,
    files,
    caseId,
  );
  const taskOrder = orderFor(
    lifetime.cases.map((item) => item.caseId),
    repetition,
  );
  const ordinalWithinRepetition = taskOrder.indexOf(caseId) + 1;
  const branchOrder = lifetime.branchOrders[repetition - 1];
  const attemptId = [
    batchId,
    targetId,
    `r${repetition}`,
    String(ordinalWithinRepetition).padStart(2, "0"),
    caseId,
    "LT",
  ].join("-");
  const parent = path.join(artifactRoot, attemptId);
  const workspace = path.join(parent, "workspace");
  await mkdir(parent, { recursive: true });
  await cp(sourceWorkspace, workspace, { recursive: true, errorOnExist: true });
  if (sparseMatrix) {
    await cp(sparseDistractorRoot, workspace, { recursive: true });
  }
  const baselineHashes = await fileHashes(workspace);
  const contextFile = "initial-context.txt";
  const candidates = prepared.candidates.map(({ content: _content, ...candidate }) =>
    candidate
  );
  const fullSnippetContext = formatNavBrainEvidenceContext({
    variant: "full-snippets",
    query: prepared.query,
    sourceSetFingerprint: prepared.sourceSetFingerprint,
    candidates: prepared.candidates,
  });
  const manifest = {
    schemaVersion: 1,
    protocolVersion: runtime.version,
    evaluatorRevision: runtime.evaluatorRevision,
    checkpointRevision: runtime.checkpointRevision,
    targetId,
    batchId,
    attemptId,
    preparedAt: new Date().toISOString(),
    evidenceRegime: lifetime.evidenceRegime,
    case: {
      id: prepared.caseId,
      query: prepared.query,
      question: prepared.question,
    },
    followUp: {
      id: lifetimeCase.followUp.id,
      question: lifetimeCase.followUp.question,
    },
    repetition,
    order: {
      taskOrder,
      ordinalWithinRepetition,
      branchOrder,
    },
    git: gitState(),
    fixtureHash: canonicalHash({ definition, lifetime, baselineHashes }),
    baselineHashes,
    expectedFileSet: Object.keys(baselineHashes).sort(),
    sourceSetFingerprint: prepared.sourceSetFingerprint,
    candidates,
    selectionBaseline: {
      candidateCount: prepared.candidates.length,
      materialSourceCount: prepared.requiredPaths.length,
      locatorChars: prepared.initialContext.length,
      fullSnippetChars: fullSnippetContext.length,
      initialCharacterReduction: reduction(
        fullSnippetContext.length,
        prepared.initialContext.length,
      ),
    },
    context: {
      file: contextFile,
      chars: prepared.initialContext.length,
      bytes: encoder.encode(prepared.initialContext).byteLength,
      hash: hash(prepared.initialContext),
    },
    runtime,
    runtimeHash: canonicalHash(runtime),
    evaluatorManifestFile: "evaluator-manifest.json",
    status: "prepared-not-started",
  };
  const evaluatorManifest = {
    schemaVersion: 1,
    protocolVersion: runtime.version,
    evaluatorRevision: runtime.evaluatorRevision,
    caseId: prepared.caseId,
    acquisition: {
      requiredPaths: prepared.requiredPaths,
      answerAssertions: prepared.answerAssertions,
    },
    followUp: {
      requiredPaths: lifetimeCase.followUp.requiredPaths,
      requiredRecoveryPaths: lifetimeCase.followUp.requiredRecoveryPaths ?? [],
      answerAssertions: lifetimeCase.followUp.answerAssertions,
    },
    note: "Evaluator-only. These fields are never rendered into model context except through deterministic pass/fail evaluation.",
  };

  await Promise.all([
    writeFile(path.join(parent, contextFile), prepared.initialContext, "utf8"),
    writeFile(path.join(parent, "experiment-manifest.json"), json(manifest)),
    writeFile(
      path.join(parent, "evaluator-manifest.json"),
      json(evaluatorManifest),
    ),
  ]);
  await validatePrepared(parent);
  await appendAttemptIndex({
    event: "attempt.prepared",
    at: manifest.preparedAt,
    protocolVersion: runtime.version,
    batchId,
    targetId,
    attemptId,
    caseId,
    repetition,
    ordinalWithinRepetition,
    branchOrder,
    status: manifest.status,
  });
  console.log(`Prepared (no provider call): ${parent}`);
}

async function summarizeBatch(batchArgument) {
  const batchId = normalizeBatchId(batchArgument);
  if (!batchId) {
    throw new Error("Usage: summarize <batch-id>");
  }
  await mkdir(artifactRoot, { recursive: true });
  const attempts = await discoverAttempts(batchId);
  const completed = attempts.filter((attempt) => attempt.summary);
  const expectedCells = 12;
  const targetIds = [...new Set(
    attempts.map((attempt) => attempt.manifest.targetId),
  )];
  if (targetIds.length > 1) {
    throw new Error("One batch ID cannot aggregate multiple model targets.");
  }
  const pairs = completed.map(({ manifest, summary }) => {
    const acquisitionTokens = phaseNumber(summary, "acquisition", "inputTokens");
    const rawTokens = phaseNumber(summary, "raw-replay", "inputTokens");
    const checkpointTokens = phaseNumber(
      summary,
      "checkpoint-projection",
      "inputTokens",
    );
    const recoveryTokens = phaseNumber(summary, "recovery", "inputTokens") ?? 0;
    const acquisitionChars = phaseNumber(summary, "acquisition", "requestChars") ?? 0;
    const rawChars = phaseNumber(summary, "raw-replay", "requestChars") ?? 0;
    const checkpointChars = phaseNumber(
      summary,
      "checkpoint-projection",
      "requestChars",
    ) ?? 0;
    const recoveryChars = phaseNumber(summary, "recovery", "requestChars") ?? 0;
    const recoveryToolAvailability = summary.result?.checkpointProjection
      ?.recoveryToolAvailability;
    const compactTokens = checkpointTokens === undefined
      ? undefined
      : checkpointTokens + recoveryTokens;
    return {
      caseId: manifest.case.id,
      repetition: manifest.repetition,
      branchOrder: manifest.order.branchOrder,
      selectivity: {
        ...summary.result?.checkpoint?.selectivity,
        fullSnippetChars: manifest.selectionBaseline?.fullSnippetChars,
        locatorChars: manifest.selectionBaseline?.locatorChars,
        initialCharacterReduction:
          manifest.selectionBaseline?.initialCharacterReduction,
      },
      inputTokens: acquisitionTokens !== undefined &&
          rawTokens !== undefined && compactTokens !== undefined
        ? {
            acquisition: acquisitionTokens,
            rawReplay: rawTokens,
            checkpointAndRecovery: compactTokens,
            followUpReduction: reduction(rawTokens, compactTokens),
            rawEndToEnd: acquisitionTokens + rawTokens,
            checkpointEndToEnd: acquisitionTokens + compactTokens,
            endToEndReduction: reduction(
              acquisitionTokens + rawTokens,
              acquisitionTokens + compactTokens,
            ),
          }
        : "unavailable",
      requestChars: {
        acquisition: acquisitionChars,
        rawReplay: rawChars,
        checkpointAndRecovery: checkpointChars + recoveryChars,
        followUpReduction: reduction(
          rawChars,
          checkpointChars + recoveryChars,
        ),
        endToEndReduction: reduction(
          acquisitionChars + rawChars,
          acquisitionChars + checkpointChars + recoveryChars,
        ),
      },
      recoveryToolAvailability: recoveryToolAvailability
        ? {
            mode: recoveryToolAvailability.mode,
            offeredProviderCalls:
              recoveryToolAvailability.offeredProviderCalls,
            disabledProviderCalls:
              recoveryToolAvailability.disabledProviderCalls,
          }
        : "unavailable",
    };
  });
  const rawPasses = completed.filter(({ summary }) =>
    summary.result?.rawReplay?.evaluation?.passed === true
  ).length;
  const checkpointPasses = completed.filter(({ summary }) =>
    summary.result?.checkpointProjection?.evaluation?.passed === true
  ).length;
  const caseIds = [...new Set(
    attempts.map((attempt) => attempt.manifest.case.id),
  )];
  const rawTaskMinimum = taskPassMinimum(
    completed,
    caseIds,
    "rawReplay",
  );
  const checkpointTaskMinimum = taskPassMinimum(
    completed,
    caseIds,
    "checkpointProjection",
  );
  const provenanceClean = completed.length === expectedCells &&
    completed.every(({ summary }) => {
      const phaseOne = summary.result?.phaseOne?.evaluation;
      const raw = summary.result?.rawReplay?.evaluation;
      const checkpoint = summary.result?.checkpointProjection?.evaluation;
      return phaseOne?.requiredSourceAcquisitionRecall === 1 &&
        phaseOne?.requiredSourceCitationRecall === 1 &&
        phaseOne?.unsupportedCitations?.length === 0 &&
        phaseOne?.staleCitations?.length === 0 &&
        phaseOne?.unacquiredCitations?.length === 0 &&
        raw?.requiredSourceCitationRecall === 1 &&
        raw?.unsupportedCitations?.length === 0 &&
        raw?.staleCitations?.length === 0 &&
        checkpoint?.requiredSourceCitationRecall === 1 &&
        checkpoint?.unsupportedCitations?.length === 0 &&
        checkpoint?.staleCitations?.length === 0;
    });
  const disciplineClean = completed.length === expectedCells &&
    completed.every(({ summary }) =>
      summary.result?.phaseOne?.run?.metrics?.repeatedCandidateReads === 0 &&
      summary.result?.phaseOne?.run?.metrics?.invalidCandidateReads === 0 &&
      summary.result?.checkpointProjection?.evaluation
        ?.recoveryDisciplinePassed === true
    );
  const tokenReductions = pairs.flatMap((pair) =>
    pair.inputTokens === "unavailable"
      ? []
      : [pair.inputTokens.followUpReduction]
  );
  const endToEndReductions = pairs.flatMap((pair) =>
    pair.inputTokens === "unavailable"
      ? []
      : [pair.inputTokens.endToEndReduction]
  );
  const charReductions = pairs.map((pair) =>
    pair.requestChars.followUpReduction
  );
  const acquisitionRatios = pairs.flatMap((pair) =>
    typeof pair.selectivity.acquisitionRatio === "number"
      ? [pair.selectivity.acquisitionRatio]
      : []
  );
  const initialCharacterReductions = pairs.flatMap((pair) =>
    typeof pair.selectivity.initialCharacterReduction === "number"
      ? [pair.selectivity.initialCharacterReduction]
      : []
  );
  const recoveryToolAvailability = pairs.reduce((total, pair) => {
    if (pair.recoveryToolAvailability === "unavailable") {
      total.unavailable += 1;
      return total;
    }
    total.offeredProviderCalls +=
      pair.recoveryToolAvailability.offeredProviderCalls;
    total.disabledProviderCalls +=
      pair.recoveryToolAvailability.disabledProviderCalls;
    return total;
  }, {
    offeredProviderCalls: 0,
    disabledProviderCalls: 0,
    unavailable: 0,
  });
  const complete = attempts.length === expectedCells &&
    completed.length === expectedCells;
  const qualityGate = rawPasses >= 11 && checkpointPasses >= 11 &&
    checkpointPasses >= rawPasses && rawTaskMinimum >= 2 &&
    checkpointTaskMinimum >= 2;
  const tokenCoverageComplete = tokenReductions.length === expectedCells;
  const gates = {
    completeBatch: complete,
    qualityNonInferiority: qualityGate,
    provenance: provenanceClean,
    readAndRecoveryDiscipline: disciplineClean,
    tokenCoverage: tokenCoverageComplete,
    sparseSelectivity: !sparseMatrix ||
      (acquisitionRatios.length === expectedCells &&
        median(acquisitionRatios) <= maximumMedianAcquisitionRatio),
    netFollowUpInputReduction: tokenCoverageComplete &&
      median(tokenReductions) >= protocolBase.minimumMedianFollowUpInputReduction,
  };
  const report = {
    schemaVersion: 1,
    protocolVersion: protocolBase.version,
    batchId,
    targetId: targetIds[0] ?? "unavailable",
    status: !complete
      ? "incomplete"
      : Object.values(gates).every(Boolean) ? "passed" : "failed",
    attempts: {
      prepared: attempts.length,
      completed: completed.length,
      expected: expectedCells,
      rawPasses,
      checkpointPasses,
      rawTaskMinimum,
      checkpointTaskMinimum,
    },
    pairedMetrics: {
      pairCount: pairs.length,
      tokenCoveragePairs: tokenReductions.length,
      medianFollowUpInputTokenReduction: tokenCoverageComplete
        ? median(tokenReductions)
        : "unavailable",
      medianEndToEndInputTokenReduction: tokenCoverageComplete
        ? median(endToEndReductions)
        : "unavailable",
      medianFollowUpRequestCharacterReduction: pairs.length === expectedCells
        ? median(charReductions)
        : "incomplete",
      medianAcquisitionRatio: acquisitionRatios.length === expectedCells
        ? median(acquisitionRatios)
        : "incomplete",
      medianInitialCharacterReduction:
        initialCharacterReductions.length === expectedCells
          ? median(initialCharacterReductions)
          : "incomplete",
      recoveryToolAvailability,
      pairs,
    },
    gates,
    decisionRule: {
      quality: "Raw replay and checkpoint must each pass >= 11/12 and >= 2/3 per task; checkpoint passes must be no fewer than raw replay passes.",
      provenance: "Acquisition and both follow-up branches must cite every required current source without unsupported or stale citations.",
      discipline: "Acquisition cannot reread or request invalid candidates; checkpoint recovery cannot repeat, exceed or escape supported current references.",
      selectivity: sparseMatrix
        ? "All cells expose exactly 15 candidates, acquire at most three, and the median acquired-candidate ratio must be <= 20%."
        : "The dense v2 control reports selectivity but does not gate it.",
      netCost: "All 12 pairs need provider usage and median checkpoint-plus-recovery follow-up input must be at least 20% below raw replay.",
      endToEnd: "Acquisition-inclusive reduction is reported separately and is not substituted for the isolated retention gate.",
    },
  };
  await writeFile(
    path.join(artifactRoot, `batch-${batchId}-summary.json`),
    json(report),
  );
  console.log(json(report));
  if (complete && report.status !== "passed") {
    process.exitCode = 1;
  }
}

async function validatePrepared(argument) {
  const parent = await resolveAttempt(argument);
  const root = await realpath(artifactRoot);
  const relative = path.relative(root, parent);
  if (
    path.isAbsolute(relative) || relative.startsWith("..") ||
    relative.includes(path.sep)
  ) {
    throw new Error(`Attempt must be one direct child of ${root}.`);
  }
  const manifest = JSON.parse(
    await readFile(path.join(parent, "experiment-manifest.json"), "utf8"),
  );
  const evaluator = JSON.parse(
    await readFile(path.join(parent, manifest.evaluatorManifestFile), "utf8"),
  );
  const runtime = runtimeFor(manifest.targetId);
  if (
    manifest.protocolVersion !== protocolBase.version ||
    manifest.runtimeHash !== canonicalHash(runtime)
  ) {
    throw new Error("Prepared runtime does not match the frozen protocol.");
  }
  if (
    evaluator.caseId !== manifest.case.id ||
    evaluator.protocolVersion !== manifest.protocolVersion ||
    evaluator.evaluatorRevision !== manifest.evaluatorRevision
  ) {
    throw new Error("Evaluator manifest belongs to another lifetime case.");
  }
  const { definition, lifetime, files } = await loadFixtures();
  assertLifetimeFixture(definition, lifetime);
  const expectedOrder = lifetime.branchOrders[manifest.repetition - 1];
  if (canonicalHash(expectedOrder) !== canonicalHash(manifest.order.branchOrder)) {
    throw new Error("Prepared branch order differs from the frozen fixture.");
  }
  const context = await readFile(path.join(parent, manifest.context.file));
  if (
    manifest.context.hash !== hash(context) ||
    manifest.context.bytes !== context.byteLength ||
    manifest.context.chars !== context.toString("utf8").length
  ) {
    throw new Error("Initial-context identity does not match its manifest.");
  }
  const actualHashes = await fileHashes(path.join(parent, "workspace"));
  if (canonicalHash(actualHashes) !== canonicalHash(manifest.baselineHashes)) {
    throw new Error("Prepared workspace differs from its baseline hashes.");
  }
  if (
    manifest.fixtureHash !== canonicalHash({
      definition,
      lifetime,
      baselineHashes: actualHashes,
    })
  ) {
    throw new Error("Prepared fixture hash differs from the frozen inputs.");
  }
  const expectedPrepared = prepareEvidenceCase(
    definition,
    lifetime,
    files,
    manifest.case.id,
  );
  const expectedCandidates = expectedPrepared.candidates.map(
    ({ content: _content, ...candidate }) => candidate,
  );
  if (
    canonicalHash(expectedCandidates) !== canonicalHash(manifest.candidates) ||
    expectedPrepared.sourceSetFingerprint !== manifest.sourceSetFingerprint ||
    expectedPrepared.initialContext !== context.toString("utf8")
  ) {
    throw new Error("Prepared candidates or context differ from the frozen case.");
  }
  if (sparseMatrix) {
    const fullSnippetContext = formatNavBrainEvidenceContext({
      variant: "full-snippets",
      query: expectedPrepared.query,
      sourceSetFingerprint: expectedPrepared.sourceSetFingerprint,
      candidates: expectedPrepared.candidates,
    });
    const expectedSelectionBaseline = {
      candidateCount: expectedPrepared.candidates.length,
      materialSourceCount: expectedPrepared.requiredPaths.length,
      locatorChars: expectedPrepared.initialContext.length,
      fullSnippetChars: fullSnippetContext.length,
      initialCharacterReduction: reduction(
        fullSnippetContext.length,
        expectedPrepared.initialContext.length,
      ),
    };
    if (
      canonicalHash(expectedSelectionBaseline) !==
        canonicalHash(manifest.selectionBaseline)
    ) {
      throw new Error("Sparse selection baseline differs from frozen evidence.");
    }
  }
  return manifest;
}

function assertLifetimeFixture(definition, lifetime) {
  if (
    lifetime.schemaVersion !== 1 ||
    lifetime.protocolVersion !== protocolBase.version ||
    lifetime.evaluatorRevision !== protocolBase.evaluatorRevision ||
    lifetime.evidenceRegime !== protocolBase.evidenceRegime ||
    lifetime.branchOrders.length !== 3
  ) {
    throw new Error(
      `Lifetime fixture does not match ${protocolBase.version}.`,
    );
  }
  const acquisitionIds = definition.cases.map((item) => item.id).sort();
  const lifetimeIds = lifetime.cases.map((item) => item.caseId).sort();
  if (canonicalHash(acquisitionIds) !== canonicalHash(lifetimeIds)) {
    throw new Error("Lifetime and acquisition case sets differ.");
  }
  for (const order of lifetime.branchOrders) {
    if (
      order.length !== 2 || new Set(order).size !== 2 ||
      !order.includes("raw-replay") || !order.includes("checkpoint")
    ) {
      throw new Error("Each frozen branch order must contain both branches once.");
    }
  }
  for (const item of lifetime.cases) {
    const acquisition = definition.cases.find((entry) => entry.id === item.caseId);
    const acquisitionPaths = new Set(acquisition?.requiredPaths ?? []);
    if (!item.followUp.requiredPaths.every((value) => acquisitionPaths.has(value))) {
      throw new Error(`${item.caseId}: follow-up support escapes acquired evidence.`);
    }
    if (!(item.followUp.answerAssertions?.length > 0)) {
      throw new Error(`${item.caseId}: follow-up assertions are empty.`);
    }
    if (sparseMatrix) {
      if (lifetime.checkpointRevision !== protocolBase.checkpointRevision) {
        throw new Error("Sparse checkpoint revision differs from the protocol.");
      }
      const paths = item.candidateOrder?.map((candidate) => candidate.path) ?? [];
      if (
        paths.length !== lifetime.candidateCount ||
        new Set(paths).size !== lifetime.candidateCount
      ) {
        throw new Error(
          `${item.caseId}: sparse regime requires ${lifetime.candidateCount} unique candidates.`,
        );
      }
      if (
        acquisitionPaths.size < 1 ||
        acquisitionPaths.size > protocolBase.maxCandidateReads
      ) {
        throw new Error(
          `${item.caseId}: sparse regime requires 1-${protocolBase.maxCandidateReads} material sources.`,
        );
      }
      if (![...acquisitionPaths].every((value) => paths.includes(value))) {
        throw new Error(
          `${item.caseId}: required evidence is absent from sparse candidates.`,
        );
      }
      const requiredRanks = [...acquisitionPaths].map((value) =>
        paths.indexOf(value) + 1
      );
      if (requiredRanks.every((rank) => rank <= acquisitionPaths.size)) {
        throw new Error(
          `${item.caseId}: material evidence must not collapse to a trivial top-k prefix.`,
        );
      }
    }
  }
}

async function discoverAttempts(batchId) {
  const entries = await readdir(artifactRoot, { withFileTypes: true });
  const attempts = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const parent = path.join(artifactRoot, entry.name);
    let manifest;
    try {
      manifest = JSON.parse(
        await readFile(path.join(parent, "experiment-manifest.json"), "utf8"),
      );
    } catch {
      continue;
    }
    if (manifest.batchId !== batchId) continue;
    let summary;
    try {
      summary = JSON.parse(
        await readFile(path.join(parent, "experiment-summary.json"), "utf8"),
      );
    } catch {
      summary = undefined;
    }
    if (
      summary &&
      (summary.targetId !== manifest.targetId ||
        summary.protocolVersion !== manifest.protocolVersion)
    ) {
      throw new Error(
        `Summary identity does not match manifest for ${manifest.attemptId}.`,
      );
    }
    attempts.push({ parent, manifest, summary });
  }
  return attempts.sort((left, right) =>
    left.manifest.repetition - right.manifest.repetition ||
    left.manifest.order.ordinalWithinRepetition -
      right.manifest.order.ordinalWithinRepetition
  );
}

async function resolveAttempt(argument) {
  if (!argument) {
    throw new Error("An attempt directory or its workspace is required.");
  }
  const candidate = await realpath(path.resolve(argument));
  const details = await stat(candidate);
  if (!details.isDirectory()) {
    throw new Error("Attempt path must be a directory.");
  }
  return path.basename(candidate) === "workspace"
    ? path.dirname(candidate)
    : candidate;
}

function orderFor(caseIds, repetition) {
  const offset = (repetition - 1) % caseIds.length;
  return [...caseIds.slice(offset), ...caseIds.slice(0, offset)];
}

function gitState() {
  const revision = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: repository,
    encoding: "utf8",
  });
  const status = spawnSync("git", ["status", "--porcelain"], {
    cwd: repository,
    encoding: "utf8",
  });
  return {
    revision: revision.status === 0 ? revision.stdout.trim() : "unavailable",
    dirty: status.status === 0 ? status.stdout.trim().length > 0 : "unavailable",
  };
}

async function appendAttemptIndex(event) {
  await mkdir(artifactRoot, { recursive: true });
  await appendFile(
    path.join(artifactRoot, "attempt-index.jsonl"),
    `${JSON.stringify({ schemaVersion: 1, ...event })}\n`,
    "utf8",
  );
}

async function readFiles(root, current = "") {
  const absolute = path.join(root, current);
  const entries = await readdir(absolute, { withFileTypes: true });
  const files = {};
  for (const entry of entries) {
    const relative = path.join(current, entry.name).replaceAll("\\", "/");
    if (entry.isDirectory()) {
      Object.assign(files, await readFiles(root, relative));
    } else if (entry.isFile()) {
      files[relative] = await readFile(path.join(root, relative), "utf8");
    }
  }
  return files;
}

async function fileHashes(root) {
  const files = await readFiles(root);
  return Object.fromEntries(
    Object.entries(files)
      .map(([relativePath, content]) => [relativePath, hash(content)])
      .sort(([left], [right]) => left.localeCompare(right)),
  );
}

function normalizeBatchId(value) {
  if (!value) return undefined;
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)) {
    throw new Error("Batch ID must use 1-80 letters, digits, dots, underscores or hyphens.");
  }
  return value;
}

function normalizeTargetId(value = "deepseek") {
  if (!Object.hasOwn(targets, value)) {
    throw new Error("Target must be deepseek or zai.");
  }
  return value;
}

function optionValue(name) {
  const prefix = `${name}=`;
  const argument = process.argv.find((value) => value.startsWith(prefix));
  return argument ? argument.slice(prefix.length) : undefined;
}

function normalizeCheckpointRecoveryToolMode(value = "auto") {
  if (value === "auto" || value === "disabled-when-sufficient") {
    return value;
  }
  throw new Error(
    "--checkpoint-recovery-tool-mode must be auto or disabled-when-sufficient.",
  );
}

function runtimeFor(targetId) {
  const target = targets[normalizeTargetId(targetId)];
  const profile = adaptiveEvidence
    ? providerEconomicProfiles.profiles.find((item) =>
      item.providerId === target.provider && item.modelId === target.model
    )
    : undefined;
  if (adaptiveEvidence && !profile) {
    throw new Error(`Missing adaptive economic profile for ${targetId}.`);
  }
  const recoveryEstimate = targetId === "zai"
    ? {
      estimatedAdditionalCalls: 1,
      estimatedInputTokens: 2_985,
      estimatedCachedInputTokens: "unavailable",
      estimatedOutputTokens: 438,
      estimatedReasoningTokens: 131,
      estimatedLatencyMs: 10_600,
    }
    : {
      estimatedAdditionalCalls: 1,
      estimatedInputTokens: 2_700,
      estimatedCachedInputTokens: "unavailable",
      estimatedOutputTokens: 261,
      estimatedReasoningTokens: "unavailable",
      estimatedLatencyMs: 1_840,
    };
  const transientRetry = adaptiveEvidence
    ? {
      maxRetriesPerCall: 1,
      retryableCategories: ["network", "timeout", "overloaded"],
      retryDelayMs: 1_000,
    }
    : undefined;
  return Object.freeze({
    ...protocolBase,
    maxOutputTokens: target.maxOutputTokens ?? protocolBase.maxOutputTokens,
    targetId,
    provider: target.provider,
    model: target.model,
    expectedContextWindow: target.expectedContextWindow,
    allowUnavailableProfile: target.allowUnavailableProfile ?? false,
    ...(transientRetry
      ? {
        transientRetry,
        maxProviderAttempts: protocolBase.maxProviderCalls *
          (1 + transientRetry.maxRetriesPerCall),
      }
      : {}),
    ...(adaptiveEvidence
      ? {
        checkpointRecoveryToolMode,
        adaptivePolicy: {
          policyRevision: 3,
          profile,
          profileHash: canonicalHash(profile),
          recoveryEstimate,
        },
      }
      : {}),
  });
}

function phaseNumber(summary, role, field) {
  const value = summary.usageByPhase?.[role]?.[field];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function taskPassMinimum(attempts, caseIds, branch) {
  return caseIds.length
    ? Math.min(...caseIds.map((caseId) => attempts.filter(({ manifest, summary }) =>
        manifest.case.id === caseId &&
        summary.result?.[branch]?.evaluation?.passed === true
      ).length))
    : 0;
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function reduction(control, candidate) {
  return control > 0 ? 1 - candidate / control : 0;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function usage() {
  console.log([
    "Commands:",
    "  validate-fixtures",
    "  prepare <case-id> <1|2|3> [batch-id] [deepseek|zai]",
    "  prepare-batch <deepseek|zai> [batch-id]",
    "  validate-prepared <attempt-directory|workspace>",
    "  summarize <batch-id>",
    "",
    "Options:",
    "  --adaptive-evidence",
    "  --matrix-sparse",
    "  --checkpoint-recovery-tool-mode=auto|disabled-when-sufficient",
    "  --pre-gate-sufficient-recovery",
  ].join("\n"));
}

const positionalArguments = process.argv
  .slice(2)
  .filter((argument) =>
    argument !== "--matrix-sparse" &&
    argument !== "--adaptive-evidence" &&
    argument !== "--pre-gate-sufficient-recovery" &&
    !argument.startsWith("--checkpoint-recovery-tool-mode=")
  );
const command = positionalArguments[0];
if (command === "validate-fixtures") {
  await validateFixtures();
} else if (command === "prepare") {
  await prepare(
    positionalArguments[1],
    positionalArguments[2],
    positionalArguments[3],
    positionalArguments[4],
  );
} else if (command === "prepare-batch") {
  await prepareBatch(positionalArguments[1], positionalArguments[2]);
} else if (command === "validate-prepared") {
  const manifest = await validatePrepared(positionalArguments[1]);
  console.log(json({ passed: true, attemptId: manifest.attemptId }));
} else if (command === "summarize") {
  await summarizeBatch(positionalArguments[1]);
} else {
  usage();
  if (command) process.exitCode = 1;
}
