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
const { prepareNavBrainEvidenceCase } = require(
  "../../out/test/navBrainEvidenceAcquisitionHarness.js",
);
const repository = fileURLToPath(new URL("../../", import.meta.url));
const fixtureRoot = path.join(
  repository,
  "scripts",
  "test",
  "fixtures",
  "navbrain-discovery",
);
const sourceWorkspace = path.join(fixtureRoot, "workspace");
const artifactRoot = path.join(
  repository,
  "artifacts",
  "navbrain-discovery",
  "evidence-v1",
);
const protocolBase = {
  version: "navbrain-evidence-v1",
  maxOutputTokens: 2_048,
  callTimeoutMs: 120_000,
  attemptDeadlineMs: 360_000,
  maxProviderCalls: 3,
  maxCandidateReads: 5,
  maxCharsPerSnippet: 1_400,
};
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
  }),
});
const variants = new Set(["full-snippets", "locators"]);
const encoder = new TextEncoder();
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const canonicalHash = (value) => hash(JSON.stringify(value));

async function loadFixture() {
  const definition = JSON.parse(
    await readFile(path.join(fixtureRoot, "cases.json"), "utf8"),
  );
  return {
    definition,
    files: await readFiles(sourceWorkspace),
  };
}

async function validateFixtures() {
  const { definition, files } = await loadFixture();
  const reports = [];

  for (const testCase of definition.cases) {
    const full = prepareNavBrainEvidenceCase(
      definition,
      files,
      testCase.id,
      "full-snippets",
    );
    const locators = prepareNavBrainEvidenceCase(
      definition,
      files,
      testCase.id,
      "locators",
    );
    const fullIdentity = full.candidates.map(candidateIdentity);
    const locatorIdentity = locators.candidates.map(candidateIdentity);
    if (canonicalHash(fullIdentity) !== canonicalHash(locatorIdentity)) {
      throw new Error(`${testCase.id}: candidate identity differs by variant.`);
    }
    const rankedPaths = new Set(
      locators.candidates.map((candidate) => candidate.relativePath),
    );
    const missingRequiredPaths = testCase.requiredPaths.filter((requiredPath) =>
      !rankedPaths.has(requiredPath)
    );
    if (missingRequiredPaths.length) {
      throw new Error(
        `${testCase.id}: required paths are absent: ${missingRequiredPaths.join(", ")}.`,
      );
    }
    if (locators.initialContext.includes("current source:")) {
      throw new Error(`${testCase.id}: locator packet contains a source marker.`);
    }

    reports.push({
      caseId: testCase.id,
      candidateCount: locators.candidates.length,
      requiredPathCount: testCase.requiredPaths.length,
      fullSnippetChars: full.initialContext.length,
      locatorChars: locators.initialContext.length,
      initialCharacterReduction: 1 -
        locators.initialContext.length / full.initialContext.length,
    });
  }

  const medianReduction = median(
    reports.map((report) => report.initialCharacterReduction),
  );
  if (medianReduction < 0.6) {
    throw new Error("Evidence packet median reduction is below the 60% admission gate.");
  }

  console.log(json({
    passed: true,
    protocolVersion: protocolBase.version,
    medianInitialCharacterReduction: medianReduction,
    cases: reports,
  }));
}

async function prepare(
  caseId,
  variant,
  repetitionText,
  batchArgument,
  targetArgument,
) {
  const repetition = Number(repetitionText);
  const targetId = normalizeTargetId(targetArgument);
  const { definition, files } = await loadFixture();
  const testCase = definition.cases.find((candidate) => candidate.id === caseId);
  if (!testCase || !variants.has(variant) || ![1, 2, 3].includes(repetition)) {
    throw new Error(
      "Usage: prepare <case-id> <full-snippets|locators> <1|2|3> [batch-id] [deepseek|zai]",
    );
  }

  const batchId = normalizeBatchId(batchArgument) ??
    `calibration-${targetId}-${timestamp()}`;
  await prepareAttempt({
    definition,
    files,
    caseId,
    variant,
    repetition,
    batchId,
    targetId,
  });
}

async function prepareBatch(targetArgument, batchArgument) {
  const { definition, files } = await loadFixture();
  const targetId = normalizeTargetId(targetArgument);
  const batchId = normalizeBatchId(batchArgument) ??
    `main-${targetId}-${timestamp()}`;
  const repositoryState = gitState();
  if (repositoryState.dirty !== false) {
    throw new Error("A frozen main batch requires a clean Git checkout.");
  }
  for (const repetition of [1, 2, 3]) {
    for (const testCase of definition.cases) {
      for (const variant of variants) {
        await prepareAttempt({
          definition,
          files,
          caseId: testCase.id,
          variant,
          repetition,
          batchId,
          targetId,
        });
      }
    }
  }
  console.log(
    `Prepared frozen 24-cell ${targetId} batch (no provider call): ${batchId}`,
  );
}

async function prepareAttempt(options) {
  const {
    definition,
    files,
    caseId,
    variant,
    repetition,
    batchId,
    targetId,
  } = options;
  const runtime = runtimeFor(targetId);
  const testCase = definition.cases.find((candidate) => candidate.id === caseId);
  if (!testCase) {
    throw new Error(`Unknown evidence case: ${caseId}.`);
  }

  const prepared = prepareNavBrainEvidenceCase(
    definition,
    files,
    caseId,
    variant,
  );
  const order = orderFor(
    definition.cases.map((candidate) => candidate.id),
    caseId,
    variant,
    repetition,
  );
  const compactVariant = variant === "full-snippets" ? "F" : "L";
  const attemptId = [
    batchId,
    targetId,
    `r${repetition}`,
    String(order.ordinalWithinRepetition).padStart(2, "0"),
    caseId,
    compactVariant,
  ].join("-");
  const parent = path.join(artifactRoot, attemptId);
  const workspace = path.join(parent, "workspace");
  await mkdir(parent, { recursive: true });
  await cp(sourceWorkspace, workspace, { recursive: true, errorOnExist: true });
  const baselineHashes = await fileHashes(workspace);
  const contextFile = "initial-context.txt";
  const candidates = prepared.candidates.map(({ content: _content, ...candidate }) =>
    candidate
  );
  const manifest = {
    schemaVersion: 1,
    protocolVersion: runtime.version,
    targetId,
    batchId,
    attemptId,
    preparedAt: new Date().toISOString(),
    case: {
      id: prepared.caseId,
      query: prepared.query,
      question: prepared.question,
    },
    variant,
    repetition,
    order,
    git: gitState(),
    fixtureHash: canonicalHash({ definition, baselineHashes }),
    baselineHashes,
    expectedFileSet: Object.keys(baselineHashes).sort(),
    sourceSetFingerprint: prepared.sourceSetFingerprint,
    candidates,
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
    caseId: prepared.caseId,
    requiredPaths: prepared.requiredPaths,
    answerAssertions: prepared.answerAssertions,
    note: "Evaluator-only. These fields are not included in model requests.",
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
    variant,
    repetition,
    ordinalWithinRepetition: order.ordinalWithinRepetition,
    status: manifest.status,
  });

  console.log(`Prepared (no provider call): ${parent}`);
  console.log(`Workspace: ${workspace}`);
  console.log(`Manifest: ${path.join(parent, "experiment-manifest.json")}`);
}

async function summarizeBatch(batchArgument) {
  const batchId = normalizeBatchId(batchArgument);
  if (!batchId) {
    throw new Error("Usage: summarize <batch-id>");
  }
  await mkdir(artifactRoot, { recursive: true });
  const entries = await readdir(artifactRoot, { withFileTypes: true });
  const attempts = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const parent = path.join(artifactRoot, entry.name);
    let manifest;
    try {
      manifest = JSON.parse(
        await readFile(path.join(parent, "experiment-manifest.json"), "utf8"),
      );
    } catch {
      continue;
    }
    if (manifest.batchId !== batchId) {
      continue;
    }
    let summary;
    try {
      summary = JSON.parse(
        await readFile(path.join(parent, "experiment-summary.json"), "utf8"),
      );
    } catch {
      summary = undefined;
    }
    if (summary && summary.targetId !== manifest.targetId) {
      throw new Error(
        `Summary target does not match manifest for ${manifest.attemptId}.`,
      );
    }
    attempts.push({ manifest, summary });
  }

  const expectedCells = 4 * 2 * 3;
  const completed = attempts.filter((attempt) => attempt.summary);
  const targetIds = [...new Set(
    attempts.map((attempt) => attempt.manifest.targetId),
  )];
  if (targetIds.length > 1) {
    throw new Error("One batch ID cannot aggregate multiple model targets.");
  }
  const targetId = targetIds[0] ?? "unavailable";
  const byVariant = Object.fromEntries(
    [...variants].map((variant) => [
      variant,
      completed.filter((attempt) => attempt.manifest.variant === variant),
    ]),
  );
  const pairs = [];
  for (const repetition of [1, 2, 3]) {
    for (const caseId of [
      "auth-result-contract",
      "login-mfa-consumer",
      "order-receipt-total",
      "checkout-rollout-flag",
    ]) {
      const full = completed.find((attempt) =>
        attempt.manifest.repetition === repetition &&
        attempt.manifest.case.id === caseId &&
        attempt.manifest.variant === "full-snippets"
      );
      const locators = completed.find((attempt) =>
        attempt.manifest.repetition === repetition &&
        attempt.manifest.case.id === caseId &&
        attempt.manifest.variant === "locators"
      );
      if (!full || !locators) {
        continue;
      }
      const fullTokens = inputTokens(full.summary);
      const locatorTokens = inputTokens(locators.summary);
      const fullChars = requestChars(full.summary);
      const locatorChars = requestChars(locators.summary);
      pairs.push({
        caseId,
        repetition,
        inputTokens: fullTokens !== undefined && locatorTokens !== undefined
          ? {
              full: fullTokens,
              locators: locatorTokens,
              reduction: reduction(fullTokens, locatorTokens),
            }
          : "unavailable",
        requestChars: {
          full: fullChars,
          locators: locatorChars,
          reduction: reduction(fullChars, locatorChars),
        },
      });
    }
  }

  const locatorAttempts = byVariant["locators"];
  const fullAttempts = byVariant["full-snippets"];
  const locatorPasses = locatorAttempts.filter((attempt) =>
    attempt.summary.status === "passed"
  ).length;
  const fullPasses = fullAttempts.filter((attempt) =>
    attempt.summary.status === "passed"
  ).length;
  const caseIds = [
    ...new Set(completed.map((attempt) => attempt.manifest.case.id)),
  ];
  const locatorTaskMinimum = caseIds.length
    ? Math.min(...caseIds.map((caseId) => locatorAttempts.filter((attempt) =>
        attempt.manifest.case.id === caseId && attempt.summary.status === "passed"
      ).length))
    : 0;
  const fullTaskMinimum = caseIds.length
    ? Math.min(...caseIds.map((caseId) => fullAttempts.filter((attempt) =>
        attempt.manifest.case.id === caseId && attempt.summary.status === "passed"
      ).length))
    : 0;
  const tokenReductions = pairs
    .map((pair) => pair.inputTokens === "unavailable"
      ? undefined
      : pair.inputTokens.reduction)
    .filter((value) => value !== undefined);
  const charReductions = pairs.map((pair) => pair.requestChars.reduction);
  const provenanceClean = locatorAttempts.length === 12 && locatorAttempts.every((attempt) =>
    attempt.summary.evaluation?.requiredSourceAcquisitionRecall === 1 &&
    attempt.summary.evaluation?.requiredSourceCitationRecall === 1 &&
    attempt.summary.evaluation?.unsupportedCitations?.length === 0 &&
    attempt.summary.evaluation?.staleCitations?.length === 0 &&
    attempt.summary.evaluation?.unacquiredCitations?.length === 0
  );
  const noRepeatedReads = locatorAttempts.length === 12 && locatorAttempts.every((attempt) =>
    attempt.summary.session?.metrics?.repeatedCandidateReads === 0
  );
  const readPrecisions = locatorAttempts
    .map((attempt) => attempt.summary.evaluation?.readPrecision)
    .filter((value) => typeof value === "number");
  const sparseReadGate = readPrecisions.length === 12 &&
    median(readPrecisions) >= 2 / 3;
  const qualityGate = locatorPasses >= fullPasses &&
    locatorPasses >= 11 &&
    fullPasses >= 11 &&
    locatorTaskMinimum >= 2 &&
    fullTaskMinimum >= 2;
  const complete = attempts.length === expectedCells &&
    completed.length === expectedCells &&
    pairs.length === 12;
  const tokenCoverageComplete = tokenReductions.length === 12;
  const netTokenGate = tokenCoverageComplete && median(tokenReductions) >= 0.2;
  const gates = {
    completeBatch: complete,
    qualityNonInferiority: qualityGate,
    provenance: provenanceClean,
    readDiscipline: noRepeatedReads && sparseReadGate,
    netInputTokenReduction: netTokenGate,
  };
  const report = {
    schemaVersion: 1,
    protocolVersion: protocolBase.version,
    batchId,
    targetId,
    status: !complete
      ? "incomplete"
      : Object.values(gates).every(Boolean) ? "passed" : "failed",
    attempts: {
      prepared: attempts.length,
      completed: completed.length,
      expected: expectedCells,
      fullPasses,
      locatorPasses,
      fullTaskMinimum,
      locatorTaskMinimum,
    },
    pairedMetrics: {
      pairCount: pairs.length,
      tokenCoveragePairs: tokenReductions.length,
      medianInputTokenReduction: tokenCoverageComplete
        ? median(tokenReductions)
        : "unavailable",
      medianRequestCharacterReduction: pairs.length === 12
        ? median(charReductions)
        : "incomplete",
      medianLocatorReadPrecision: readPrecisions.length === 12
        ? median(readPrecisions)
        : "incomplete",
      pairs,
    },
    gates,
    decisionRule: {
      quality: "Each arm must pass >= 11/12 and >= 2/3 per task; locator passes must also be >= control passes.",
      provenance: "Every locator attempt must acquire and cite all required current sources without unsupported or stale citations.",
      readDiscipline: "No same-candidate reread is allowed and median locator read precision must be >= 2/3.",
      netCost: "All 12 pairs need provider usage and median paired cumulative input-token reduction must be >= 20%.",
      proxy: "Request characters are reported separately and never substituted for missing token usage.",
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
  if (path.isAbsolute(relative) || relative.startsWith("..") || relative.includes(path.sep)) {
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
  if (evaluator.caseId !== manifest.case.id) {
    throw new Error("Evaluator manifest belongs to another case.");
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
  return manifest;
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

function orderFor(caseIds, caseId, variant, repetition) {
  const offset = (repetition - 1) % caseIds.length;
  const taskOrder = [...caseIds.slice(offset), ...caseIds.slice(0, offset)];
  const cells = [];
  for (const orderedCaseId of taskOrder) {
    const originalIndex = caseIds.indexOf(orderedCaseId);
    const locatorFirst = (originalIndex + repetition) % 2 === 0;
    const variantOrder = locatorFirst
      ? ["locators", "full-snippets"]
      : ["full-snippets", "locators"];
    for (const orderedVariant of variantOrder) {
      cells.push({ caseId: orderedCaseId, variant: orderedVariant });
    }
  }
  const ordinal = cells.findIndex((cell) =>
    cell.caseId === caseId && cell.variant === variant
  );
  if (ordinal < 0) {
    throw new Error("Attempt is absent from the frozen order.");
  }
  return {
    taskOrder,
    ordinalWithinRepetition: ordinal + 1,
  };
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

function candidateIdentity(candidate) {
  return {
    rank: candidate.rank,
    relativePath: candidate.relativePath,
    startLine: candidate.startLine,
    endLine: candidate.endLine,
    sourceVersion: candidate.sourceVersion,
  };
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function normalizeBatchId(value) {
  if (!value) {
    return undefined;
  }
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

function runtimeFor(targetId) {
  const target = targets[normalizeTargetId(targetId)];
  return Object.freeze({
    ...protocolBase,
    targetId,
    provider: target.provider,
    model: target.model,
    expectedContextWindow: target.expectedContextWindow,
    allowUnavailableProfile: target.allowUnavailableProfile ?? false,
  });
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function inputTokens(summary) {
  const value = summary.providerTelemetry?.totals?.usage?.inputTokens;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function requestChars(summary) {
  const value = summary.providerTelemetry?.totals?.requestChars;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function reduction(control, candidate) {
  return control > 0 ? 1 - candidate / control : 0;
}

function usage() {
  console.log([
    "Commands:",
    "  validate-fixtures",
    "  prepare <case-id> <full-snippets|locators> <1|2|3> [batch-id] [deepseek|zai]",
    "  prepare-batch <deepseek|zai> [batch-id]",
    "  validate-prepared <attempt-directory|workspace>",
    "  summarize <batch-id>",
  ].join("\n"));
}

try {
  const command = process.argv[2];
  if (command === "validate-fixtures") {
    await validateFixtures();
  } else if (command === "prepare") {
    await prepare(
      process.argv[3],
      process.argv[4],
      process.argv[5],
      process.argv[6],
      process.argv[7],
    );
  } else if (command === "prepare-batch") {
    await prepareBatch(process.argv[3], process.argv[4]);
  } else if (command === "validate-prepared") {
    const manifest = await validatePrepared(process.argv[3]);
    console.log(json({ passed: true, attemptId: manifest.attemptId }));
  } else if (command === "summarize") {
    await summarizeBatch(process.argv[3]);
  } else {
    usage();
    if (command) {
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
}
