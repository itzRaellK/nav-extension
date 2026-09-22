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
  NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
  buildNavBrainDecisionForcedGapMessages,
  createNavBrainDecisionForcedGapState,
  prepareNavBrainDecisionForcedGapCase,
} = require("../../out/test/navBrainDecisionForcedGapHarness.js");
const repository = fileURLToPath(new URL("../../", import.meta.url));
const fixtureRoot = path.join(
  repository,
  "scripts",
  "test",
  "fixtures",
  "navbrain-discovery",
);
const sourceWorkspace = path.join(fixtureRoot, "workspace");
const publicFixturePath = path.join(
  fixtureRoot,
  "decision-state-forced-gap.public.json",
);
const evaluatorFixturePath = path.join(
  fixtureRoot,
  "decision-state-forced-gap.evaluator.json",
);
const artifactRoot = path.join(
  repository,
  "artifacts",
  "navbrain-discovery",
  "decision-state-forced-gap-v1",
);
const implementationFiles = Object.freeze([
  "src/test/navBrainDecisionStateHarness.ts",
  "src/test/navBrainDecisionForcedGapHarness.ts",
  "src/test/navBrainDecisionForcedGap.live.ts",
  "scripts/test/prepare-navbrain-decision-state-experiment.mjs",
  "scripts/test/run-navbrain-evidence-batch.mjs",
]);
const protocolBase = Object.freeze({
  version: NAVBRAIN_DECISION_FORCED_GAP_PROTOCOL,
  evaluatorRevision: 1,
  repetitions: 3,
  callTimeoutMs: 120_000,
  attemptDeadlineMs: 300_000,
  maxProviderCalls: 2,
  maxRecoveryCalls: 1,
});
const targets = Object.freeze({
  deepseek: Object.freeze({
    provider: "deepseek",
    model: "deepseek-v4-flash",
    expectedContextWindow: 64_000,
    maxOutputTokens: 2_048,
    allowUnavailableProfile: true,
  }),
  zai: Object.freeze({
    provider: "openai",
    model: "glm-5.3-flash",
    maxOutputTokens: 4_096,
  }),
});
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const canonicalHash = (value) => hash(JSON.stringify(value));

async function loadFixtures() {
  const [publicFixture, evaluatorFixture, files] = await Promise.all([
    readFile(publicFixturePath, "utf8").then(JSON.parse),
    readFile(evaluatorFixturePath, "utf8").then(JSON.parse),
    readFiles(sourceWorkspace),
  ]);
  return { publicFixture, evaluatorFixture, files };
}

async function validateFixtures() {
  const fixtures = await loadFixtures();
  const prepared = validateFixturePair(fixtures);
  const state = createNavBrainDecisionForcedGapState(prepared);
  const messages = buildNavBrainDecisionForcedGapMessages(prepared, state);
  console.log(json({
    passed: true,
    protocolVersion: protocolBase.version,
    evaluatorRevision: protocolBase.evaluatorRevision,
    caseId: prepared.caseId,
    decisionId: prepared.decisionId,
    initialStatus: state.decision.status,
    sufficiency: state.decision.sufficiency.result,
    mandatoryGaps: state.decision.sufficiency.openMandatoryGapIds,
    publicReferenceCount: prepared.references.length,
    publicProjectionChars: JSON.stringify(messages).length,
    evaluatorOnly: {
      requiredRecoveryReferenceCount:
        fixtures.evaluatorFixture.requiredRecoveryReferenceIds.length,
      requiredCitationPathCount:
        fixtures.evaluatorFixture.requiredCitationPaths.length,
      answerAssertionCount: fixtures.evaluatorFixture.answerAssertions.length,
      supportAssertionCount: fixtures.evaluatorFixture.supportAssertions.length,
    },
  }));
}

async function prepareSingle(repetitionText, batchArgument, targetArgument) {
  const repetition = Number(repetitionText);
  if (!Number.isInteger(repetition) || repetition < 1 || repetition > 3) {
    throw new Error("Usage: prepare <1|2|3> [batch-id] [deepseek|zai]");
  }
  const fixtures = await loadFixtures();
  validateFixturePair(fixtures);
  const targetId = normalizeTargetId(targetArgument);
  const batchId = normalizeBatchId(batchArgument) ??
    `calibration-${targetId}-${timestamp()}`;
  await prepareAttempt({ ...fixtures, repetition, batchId, targetId });
}

async function prepareGroup(targetArgument, batchArgument, frozen) {
  const fixtures = await loadFixtures();
  validateFixturePair(fixtures);
  const targetId = normalizeTargetId(targetArgument);
  const prefix = frozen ? "main" : "calibration";
  const batchId = normalizeBatchId(batchArgument) ??
    `${prefix}-${targetId}-${timestamp()}`;
  if (frozen && gitState().dirty !== false) {
    throw new Error("A frozen main batch requires a clean Git checkout.");
  }
  for (let repetition = 1; repetition <= protocolBase.repetitions; repetition += 1) {
    await prepareAttempt({ ...fixtures, repetition, batchId, targetId });
  }
  console.log(
    `Prepared ${frozen ? "frozen" : "calibration"} ${targetId} ` +
      `${protocolBase.repetitions}-cell decision-state batch (no provider call): ${batchId}`,
  );
}

async function prepareAttempt(options) {
  const {
    publicFixture,
    evaluatorFixture,
    files,
    repetition,
    batchId,
    targetId,
  } = options;
  const runtime = runtimeFor(targetId);
  const prepared = prepareNavBrainDecisionForcedGapCase(publicFixture, files);
  const state = createNavBrainDecisionForcedGapState(prepared);
  const messages = buildNavBrainDecisionForcedGapMessages(prepared, state);
  const attemptId = [
    batchId,
    targetId,
    `r${repetition}`,
    prepared.caseId,
    "DS",
  ].join("-");
  await mkdir(artifactRoot, { recursive: true });
  const parent = path.join(artifactRoot, attemptId);
  await mkdir(parent);
  const workspace = path.join(parent, "workspace");
  await cp(sourceWorkspace, workspace, { recursive: true, errorOnExist: true });
  const baselineHashes = await fileHashes(workspace);
  const publicCase = stripCurrentSource(prepared);
  const publicFixtureHash = canonicalHash(publicFixture);
  const evaluatorFixtureHash = canonicalHash(evaluatorFixture);
  const frozenImplementationHashes = await implementationHashes();
  const manifest = {
    schemaVersion: 1,
    protocolVersion: runtime.version,
    evaluatorRevision: runtime.evaluatorRevision,
    targetId,
    batchId,
    attemptId,
    preparedAt: new Date().toISOString(),
    repetition,
    git: gitState(),
    publicFixtureHash,
    implementationHashes: frozenImplementationHashes,
    baselineHashes,
    expectedFileSet: Object.keys(baselineHashes).sort(),
    case: publicCase,
    projection: {
      chars: JSON.stringify(messages).length,
      hash: canonicalHash(messages),
    },
    runtime,
    runtimeHash: canonicalHash(runtime),
    evaluatorManifestFile: "evaluator-manifest.json",
    status: "prepared-not-started",
  };
  const evaluatorManifest = {
    ...evaluatorFixture,
    publicFixtureHash,
    evaluatorFixtureHash,
    note:
      "Evaluator-only. Recovery requirements and semantic assertions are loaded only after the provider terminal response.",
  };
  await Promise.all([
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
    caseId: prepared.caseId,
    repetition,
    status: manifest.status,
  });
  console.log(`Prepared (no provider call): ${parent}`);
}

async function validatePrepared(argument) {
  const parent = await resolveAttempt(argument);
  const root = await realpath(artifactRoot);
  const relative = path.relative(root, parent);
  if (
    path.isAbsolute(relative) ||
    relative.startsWith("..") ||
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
    manifest.runtimeHash !== canonicalHash(runtime) ||
    manifest.evaluatorRevision !== protocolBase.evaluatorRevision
  ) {
    throw new Error("Prepared runtime does not match the frozen protocol.");
  }
  if (
    canonicalHash(manifest.implementationHashes) !==
      canonicalHash(await implementationHashes())
  ) {
    throw new Error("Prepared implementation hashes are stale.");
  }
  const fixtures = await loadFixtures();
  validateFixturePair(fixtures);
  if (
    manifest.publicFixtureHash !== canonicalHash(fixtures.publicFixture) ||
    evaluator.publicFixtureHash !== manifest.publicFixtureHash ||
    evaluator.evaluatorFixtureHash !== canonicalHash(fixtures.evaluatorFixture)
  ) {
    throw new Error("Prepared public/private fixture identity is stale.");
  }
  const evaluatorPayload = { ...evaluator };
  delete evaluatorPayload.publicFixtureHash;
  delete evaluatorPayload.evaluatorFixtureHash;
  delete evaluatorPayload.note;
  if (canonicalHash(evaluatorPayload) !== canonicalHash(fixtures.evaluatorFixture)) {
    throw new Error("Private evaluator manifest differs from the frozen fixture.");
  }
  const workspace = path.join(parent, "workspace");
  const actualHashes = await fileHashes(workspace);
  if (canonicalHash(actualHashes) !== canonicalHash(manifest.baselineHashes)) {
    throw new Error("Prepared workspace differs from its baseline hashes.");
  }
  const workspaceFiles = await readFiles(workspace);
  const prepared = prepareNavBrainDecisionForcedGapCase(
    fixtures.publicFixture,
    workspaceFiles,
  );
  if (canonicalHash(stripCurrentSource(prepared)) !== canonicalHash(manifest.case)) {
    throw new Error("Prepared public case differs from the frozen manifest.");
  }
  const state = createNavBrainDecisionForcedGapState(prepared);
  const messages = buildNavBrainDecisionForcedGapMessages(prepared, state);
  if (
    manifest.projection.hash !== canonicalHash(messages) ||
    manifest.projection.chars !== JSON.stringify(messages).length
  ) {
    throw new Error("Prepared public projection identity is stale.");
  }
  return manifest;
}

async function summarizeBatch(batchArgument) {
  const batchId = normalizeBatchId(batchArgument);
  if (!batchId) {
    throw new Error("Usage: summarize <batch-id>");
  }
  const attempts = await discoverAttempts(batchId);
  const completed = attempts.filter((attempt) => attempt.summary);
  const expected = protocolBase.repetitions;
  const targetIds = [...new Set(attempts.map(({ manifest }) => manifest.targetId))];
  if (targetIds.length > 1) {
    throw new Error("One batch ID cannot aggregate multiple model targets.");
  }
  const passed = completed.filter(({ summary }) => summary.status === "passed");
  const complete = attempts.length === expected && completed.length === expected;
  const exactRecovery = complete && completed.every(({ summary }) =>
    summary.evaluation?.exactRecoveryPassed === true &&
    summary.evaluation?.recoveryDisciplinePassed === true
  );
  const supportAndProvenance = complete && completed.every(({ summary }) =>
    summary.evaluation?.supportLinkagePassed === true &&
    summary.evaluation?.requiredSourceCitationRecall === 1 &&
    summary.evaluation?.unsupportedCitations?.length === 0 &&
    summary.evaluation?.staleCitations?.length === 0
  );
  const lifecycleClosed = complete && completed.every(({ summary }) =>
    summary.finalDecision?.decision?.status === "closed"
  );
  const workspaceUnchanged = complete && completed.every(({ summary }) =>
    summary.workspace?.unchanged === true
  );
  const inputTokens = completed.map(({ summary }) =>
    summary.providerTelemetry?.totals?.usage?.inputTokens
  );
  const outputTokens = completed.map(({ summary }) =>
    summary.providerTelemetry?.totals?.usage?.outputTokens
  );
  const tokenCoverage = complete &&
    inputTokens.every(isFiniteNumber) &&
    outputTokens.every(isFiniteNumber);
  const gates = {
    completeBatch: complete,
    quality: passed.length === expected,
    exactSingleRecovery: exactRecovery,
    supportAndProvenance,
    lifecycleClosed,
    workspaceUnchanged,
    tokenCoverage,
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
      expected,
      passed: passed.length,
    },
    metrics: {
      providerCalls: completed.map(({ summary }) =>
        summary.providerTelemetry?.totals?.calls ?? 0
      ),
      medianInputTokens: tokenCoverage ? median(inputTokens) : "unavailable",
      medianOutputTokens: tokenCoverage ? median(outputTokens) : "unavailable",
      medianRequestChars: completed.length
        ? median(completed.map(({ summary }) => summary.result?.metrics?.requestChars ?? 0))
        : "unavailable",
      medianProviderDurationMs: completed.length
        ? median(completed.map(({ summary }) =>
            summary.providerTelemetry?.totals?.providerDurationMs ?? 0
          ))
        : "unavailable",
    },
    gates,
    decisionRule: {
      quality: "All 3 repetitions must pass the private semantic evaluator.",
      recovery: "Exactly one authorized authService reference must be recovered with no invalid or repeated request.",
      support: "The recovered observation must become current DecisionSupport linked to the mandatory gap.",
      closure: "The decision closes only after private semantic, provenance and recovery verification passes.",
      tokens: "Every provider call must report input and output usage; cost is reported without a Raw comparison in this causal gate.",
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

function validateFixturePair({ publicFixture, evaluatorFixture, files }) {
  if (
    publicFixture.protocolVersion !== protocolBase.version ||
    evaluatorFixture.protocolVersion !== protocolBase.version ||
    evaluatorFixture.evaluatorRevision !== protocolBase.evaluatorRevision ||
    evaluatorFixture.caseId !== publicFixture.case?.id
  ) {
    throw new Error("Public and evaluator fixtures do not match protocol v1.");
  }
  const prepared = prepareNavBrainDecisionForcedGapCase(publicFixture, files);
  const referenceById = new Map(
    prepared.references.map((reference) => [reference.id, reference]),
  );
  for (const referenceId of evaluatorFixture.requiredRecoveryReferenceIds) {
    if (!referenceById.has(referenceId)) {
      throw new Error(`Evaluator requires unknown reference ${referenceId}.`);
    }
  }
  const publicPaths = new Set(prepared.references.map((reference) => reference.path));
  for (const requiredPath of [
    ...evaluatorFixture.requiredRecoveryPaths,
    ...evaluatorFixture.requiredCitationPaths,
  ]) {
    if (!publicPaths.has(requiredPath)) {
      throw new Error(`Evaluator requires unknown public path ${requiredPath}.`);
    }
  }
  if (
    !evaluatorFixture.answerAssertions?.length ||
    !evaluatorFixture.supportAssertions?.length
  ) {
    throw new Error("Private evaluator assertions must not be empty.");
  }
  return prepared;
}

function stripCurrentSource(prepared) {
  return {
    ...prepared,
    references: prepared.references.map(({ currentSource: _source, ...reference }) =>
      reference
    ),
  };
}

async function discoverAttempts(batchId) {
  await mkdir(artifactRoot, { recursive: true });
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
    attempts.push({ parent, manifest, summary });
  }
  return attempts.sort((left, right) =>
    left.manifest.repetition - right.manifest.repetition
  );
}

async function resolveAttempt(argument) {
  if (!argument) {
    throw new Error("An attempt directory or workspace is required.");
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

function runtimeFor(targetId) {
  const target = targets[normalizeTargetId(targetId)];
  if (!Number.isInteger(target.maxOutputTokens) || target.maxOutputTokens <= 0) {
    throw new Error(`Target ${targetId} must define a positive output-token ceiling.`);
  }
  return Object.freeze({
    ...protocolBase,
    targetId,
    provider: target.provider,
    model: target.model,
    expectedContextWindow: target.expectedContextWindow,
    maxOutputTokens: target.maxOutputTokens,
    allowUnavailableProfile: target.allowUnavailableProfile ?? false,
  });
}

function normalizeTargetId(value = "deepseek") {
  if (!Object.hasOwn(targets, value)) {
    throw new Error("Target must be deepseek or zai.");
  }
  return value;
}

function normalizeBatchId(value) {
  if (!value) return undefined;
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)) {
    throw new Error("Batch ID must use 1-80 letters, digits, dots, underscores or hyphens.");
  }
  return value;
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

async function implementationHashes() {
  return Object.fromEntries(await Promise.all(
    implementationFiles.map(async (relativePath) => [
      relativePath,
      hash(await readFile(path.join(repository, relativePath))),
    ]),
  ));
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function usage() {
  console.log([
    "Commands:",
    "  validate-fixtures",
    "  prepare <1|2|3> [batch-id] [deepseek|zai]",
    "  prepare-calibration <deepseek|zai> [batch-id]",
    "  prepare-batch <deepseek|zai> [batch-id]",
    "  validate-prepared <attempt-directory|workspace>",
    "  summarize <batch-id>",
  ].join("\n"));
}

const command = process.argv[2];
if (command === "validate-fixtures") {
  await validateFixtures();
} else if (command === "prepare") {
  await prepareSingle(process.argv[3], process.argv[4], process.argv[5]);
} else if (command === "prepare-calibration") {
  await prepareGroup(process.argv[3], process.argv[4], false);
} else if (command === "prepare-batch") {
  await prepareGroup(process.argv[3], process.argv[4], true);
} else if (command === "validate-prepared") {
  const manifest = await validatePrepared(process.argv[3]);
  console.log(json({ passed: true, attemptId: manifest.attemptId }));
} else if (command === "summarize") {
  await summarizeBatch(process.argv[3]);
} else {
  usage();
  if (command) process.exitCode = 1;
}
