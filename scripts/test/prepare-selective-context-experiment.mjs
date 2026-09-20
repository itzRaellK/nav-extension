import { createHash } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildInitialContext, fixtures, protocol, variants } from './fixtures/selective-context/fixture-definitions.mjs';
import { validateFixture } from './selective-context-validator.mjs';

const repository = fileURLToPath(new URL('../../', import.meta.url));
const artifactRoot = path.join(repository, 'artifacts', 'selective-context', protocol.version);
const scratchRoot = path.join(repository, '.tmp');
const encoder = new TextEncoder();

const hash = (value) => createHash('sha256').update(value).digest('hex');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const canonicalHash = (value) => hash(JSON.stringify(value));

async function appendAttemptIndex(root, event) {
  await mkdir(root, { recursive: true });
  await appendFile(
    path.join(root, 'attempt-index.jsonl'),
    `${JSON.stringify({ schemaVersion: 1, ...event })}\n`,
    'utf8',
  );
}

function buildContextPackages(fixture, variantId) {
  return Object.fromEntries(fixture.graph.map((node) => [
    node.id,
    buildInitialContext(fixture, variantId, node.id),
  ]));
}

async function writeFiles(root, files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

async function listFiles(root, current = '') {
  const absolute = path.join(root, current);
  const entries = await readdir(absolute, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const relative = path.join(current, entry.name).replaceAll('\\', '/');
    if (entry.isDirectory()) result.push(...await listFiles(root, relative));
    else if (entry.isFile()) result.push(relative);
  }
  return result.sort();
}

async function fileHashes(root) {
  const files = await listFiles(root);
  return Object.fromEntries(await Promise.all(files.map(async (relativePath) => [
    relativePath,
    hash(await readFile(path.join(root, relativePath))),
  ])));
}

function expectedFiles(fixture) {
  return { ...fixture.files, ...fixture.expected };
}

function negativeFiles(fixture) {
  return { ...fixture.files, ...fixture.negative };
}

function gitState() {
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' });
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: repository, encoding: 'utf8' });
  return {
    revision: revision.status === 0 ? revision.stdout.trim() : 'unavailable',
    dirty: status.status === 0 ? status.stdout.trim().length > 0 : 'unavailable',
  };
}

function orderFor(taskId, variantId, repetition) {
  const orders = {
    1: { tasks: ['sc-1', 'sc-2', 'sc-3'], variants: ['A', 'B', 'C'] },
    2: { tasks: ['sc-2', 'sc-3', 'sc-1'], variants: ['B', 'C', 'A'] },
    3: { tasks: ['sc-3', 'sc-1', 'sc-2'], variants: ['C', 'A', 'B'] },
  };
  const order = orders[repetition];
  if (!order) throw new Error('Repetition must be 1, 2 or 3.');
  const taskPosition = order.tasks.indexOf(taskId);
  const variantPosition = order.variants.indexOf(variantId);
  if (taskPosition < 0 || variantPosition < 0) throw new Error('Task or variant is not in the frozen order.');
  return {
    taskOrder: order.tasks,
    variantOrder: order.variants,
    ordinalWithinRepetition: taskPosition * 3 + variantPosition + 1,
  };
}

function assertDefinitions() {
  for (const fixture of Object.values(fixtures)) {
    const fileNames = new Set(Object.keys(fixture.files));
    for (const relativePath of fixture.writable) {
      if (!fileNames.has(relativePath)) throw new Error(`${fixture.id}: writable file is absent: ${relativePath}`);
    }
    for (const relativePath of fixture.protected) {
      if (!fileNames.has(relativePath)) throw new Error(`${fixture.id}: protected file is absent: ${relativePath}`);
    }
    for (const relativePath of [...Object.keys(fixture.expected), ...Object.keys(fixture.negative)]) {
      if (!fixture.writable.includes(relativePath)) throw new Error(`${fixture.id}: control changes a non-writable file: ${relativePath}`);
    }
    const packagesB = buildContextPackages(fixture, 'B');
    const packagesC = buildContextPackages(fixture, 'C');
    for (const node of fixture.graph) {
      const initialB = packagesB[node.id];
      const initialC = packagesC[node.id];
      if (encoder.encode(initialB).byteLength !== encoder.encode(initialC).byteLength || hash(initialB) !== hash(initialC)) {
        throw new Error(`${fixture.id}/${node.id}: focused initial package differs between B and C.`);
      }
      const wide = buildInitialContext(fixture, 'A', node.id);
      if (wide.length > protocol.contextWindow * 4) throw new Error(`${fixture.id}/${node.id}: wide package exceeds the fixed context approximation.`);
    }
  }
  if (variants.B.mode !== variants.C.mode || variants.B.contextGap === variants.C.contextGap) {
    throw new Error('B and C must differ only by the context-gap policy at fixture level.');
  }
}

async function withScratch(prefix, operation) {
  await mkdir(scratchRoot, { recursive: true });
  const root = await mkdtemp(path.join(scratchRoot, prefix));
  try {
    return await operation(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function validateFixtures() {
  assertDefinitions();
  const reports = [];
  for (const fixture of Object.values(fixtures)) {
    const report = await withScratch(`selective-context-${fixture.id}-`, async (root) => {
      const initial = path.join(root, 'initial');
      const expected = path.join(root, 'expected');
      const negative = path.join(root, 'negative');
      await Promise.all([mkdir(initial), mkdir(expected), mkdir(negative)]);
      await Promise.all([
        writeFiles(initial, fixture.files),
        writeFiles(expected, expectedFiles(fixture)),
        writeFiles(negative, negativeFiles(fixture)),
      ]);
      const initialResult = await validateFixture(fixture.id, initial);
      const expectedResult = await validateFixture(fixture.id, expected);
      const negativeResult = await validateFixture(fixture.id, negative);
      if (initialResult.passed) throw new Error(`${fixture.id}: validator accepted the initial broken state.`);
      if (!expectedResult.passed) throw new Error(`${fixture.id}: validator rejected the expected state.\n${json(expectedResult)}`);
      if (negativeResult.passed) throw new Error(`${fixture.id}: validator accepted the negative control.`);
      const restored = await fileHashes(initial);
      const source = Object.fromEntries(
        Object.entries(fixture.files)
          .map(([name, content]) => [name, hash(content)])
          .sort(([left], [right]) => left.localeCompare(right)),
      );
      if (canonicalHash(restored) !== canonicalHash(source)) throw new Error(`${fixture.id}: materialized initial state differs from its source definition.`);
      return {
        taskId: fixture.id,
        initialRejected: true,
        expectedAccepted: true,
        negativeRejected: true,
        publicTests: fixture.publicTestCount,
        externalChecks: fixture.externalCheckCount,
        focusedPackageHashes: Object.fromEntries(
          Object.entries(buildContextPackages(fixture, 'B')).map(([nodeId, content]) => [nodeId, hash(content)]),
        ),
        graphHash: canonicalHash(fixture.graph),
      };
    });
    reports.push(report);
  }
  const indexEvents = await withScratch('selective-context-index-', async (root) => {
    await appendAttemptIndex(root, { event: 'attempt.prepared', attemptId: 'offline-a' });
    await appendAttemptIndex(root, { event: 'attempt.finished', attemptId: 'offline-a', status: 'passed' });
    return (await readFile(path.join(root, 'attempt-index.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  });
  if (indexEvents.length !== 2 ||
      indexEvents[0]?.event !== 'attempt.prepared' ||
      indexEvents[1]?.event !== 'attempt.finished') {
    throw new Error('Attempt index must preserve prepared and completed events in append order.');
  }
  console.log(json({
    passed: true,
    protocolVersion: protocol.version,
    tasks: reports,
    appendOnlyIndexEvents: indexEvents.length,
  }));
}

async function prepare(taskId, variantId, repetitionText) {
  assertDefinitions();
  const fixture = fixtures[taskId];
  const variant = variants[variantId];
  const repetition = Number(repetitionText);
  if (!fixture || !variant || !Number.isInteger(repetition)) {
    throw new Error('Usage: prepare <sc-1|sc-2|sc-3> <A|B|C> <1|2|3>');
  }
  const order = orderFor(taskId, variantId, repetition);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const attemptId = `main-r${repetition}-${String(order.ordinalWithinRepetition).padStart(2, '0')}-${taskId}-${variantId}-${timestamp}`;
  const parent = path.join(artifactRoot, attemptId);
  const workspace = path.join(parent, 'workspace');
  await mkdir(workspace, { recursive: true });
  await writeFiles(workspace, fixture.files);
  const baselineHashes = await fileHashes(workspace);
  const initialContexts = buildContextPackages(fixture, variantId);
  const focusedContexts = buildContextPackages(fixture, 'B');
  const contextPackages = Object.fromEntries(Object.entries(initialContexts).map(([nodeId, content]) => [
    nodeId,
    {
      file: `initial-context/${nodeId}.txt`,
      chars: content.length,
      bytes: encoder.encode(content).byteLength,
      hash: hash(content),
      focusedPackageHash: hash(focusedContexts[nodeId]),
    },
  ]));
  const policy = { ...variant, protocolVersion: protocol.version };
  const manifest = {
    schemaVersion: 1,
    protocolVersion: protocol.version,
    attemptId,
    preparedAt: new Date().toISOString(),
    phase: 'main',
    task: { id: fixture.id, title: fixture.title, goal: fixture.goal },
    variant: variantId,
    repetition,
    order,
    git: gitState(),
    fixtureHash: canonicalHash(fixture),
    graph: fixture.graph,
    graphHash: canonicalHash(fixture.graph),
    writable: fixture.writable,
    protected: fixture.protected,
    baselineHashes,
    expectedFileSet: Object.keys(fixture.files).sort(),
    context: {
      packages: contextPackages,
      totalInitialContextChars: Object.values(initialContexts).reduce((sum, content) => sum + content.length, 0),
      totalInitialContextBytes: Object.values(initialContexts).reduce((sum, content) => sum + encoder.encode(content).byteLength, 0),
    },
    policy,
    policyHash: canonicalHash(policy),
    runtime: protocol,
    runtimeHash: canonicalHash(protocol),
    evaluatorManifestFile: 'evaluator-manifest.json',
    status: 'prepared-not-started',
  };
  const evaluatorManifest = {
    schemaVersion: 1,
    protocolVersion: protocol.version,
    taskId,
    requiredEvidence: fixture.requiredEvidence,
    acceptance: { publicTests: fixture.publicTestCount, externalChecks: fixture.externalCheckCount },
    expectedHashes: Object.fromEntries(Object.entries(expectedFiles(fixture)).map(([name, content]) => [name, hash(content)])),
    negativeControlHashes: Object.fromEntries(Object.entries(negativeFiles(fixture)).map(([name, content]) => [name, hash(content)])),
    note: 'Evaluator-only. The agent and context-gap runtime must not read this file.',
  };
  await Promise.all([
    writeFiles(parent, Object.fromEntries(Object.entries(initialContexts).map(([nodeId, content]) => [
      `initial-context/${nodeId}.txt`,
      content,
    ]))),
    writeFile(path.join(parent, 'experiment-manifest.json'), json(manifest)),
    writeFile(path.join(parent, 'evaluator-manifest.json'), json(evaluatorManifest)),
  ]);
  await validatePreparedAttempt(parent);
  await appendAttemptIndex(artifactRoot, {
    event: 'attempt.prepared',
    at: manifest.preparedAt,
    protocolVersion: manifest.protocolVersion,
    attemptId: manifest.attemptId,
    taskId: manifest.task.id,
    variant: manifest.variant,
    repetition: manifest.repetition,
    ordinalWithinRepetition: manifest.order.ordinalWithinRepetition,
    artifactDirectory: path.basename(parent),
    status: manifest.status,
  });
  console.log(`Prepared (no provider call): ${parent}`);
  console.log(`Workspace: ${workspace}`);
  console.log(`Manifest: ${path.join(parent, 'experiment-manifest.json')}`);
}

async function resolveAttempt(argument) {
  if (!argument) throw new Error('An attempt directory or its workspace is required.');
  const candidate = await realpath(path.resolve(argument));
  const details = await stat(candidate);
  if (!details.isDirectory()) throw new Error('Attempt path must be a directory.');
  return path.basename(candidate) === 'workspace' ? path.dirname(candidate) : candidate;
}

async function validatePreparedAttempt(parent) {
  const root = await realpath(artifactRoot);
  const resolved = await realpath(parent);
  const relative = path.relative(root, resolved);
  if (path.isAbsolute(relative) || relative.startsWith('..') || relative.includes(path.sep)) {
    throw new Error(`Attempt must be one direct child of ${root}.`);
  }
  const manifest = JSON.parse(await readFile(path.join(resolved, 'experiment-manifest.json'), 'utf8'));
  const evaluator = JSON.parse(await readFile(path.join(resolved, 'evaluator-manifest.json'), 'utf8'));
  if (manifest.protocolVersion !== protocol.version || manifest.runtimeHash !== canonicalHash(protocol)) throw new Error('Prepared runtime does not match the frozen protocol.');
  if (manifest.graphHash !== canonicalHash(manifest.graph)) throw new Error('Graph hash does not match the manifest graph.');
  if (manifest.policyHash !== canonicalHash(manifest.policy)) throw new Error('Policy hash does not match the manifest policy.');
  for (const [nodeId, contextPackage] of Object.entries(manifest.context.packages)) {
    const context = await readFile(path.join(resolved, contextPackage.file));
    if (contextPackage.hash !== hash(context)) throw new Error(`Initial-context hash mismatch for ${nodeId}.`);
    if (contextPackage.bytes !== context.byteLength) throw new Error(`Initial-context byte count mismatch for ${nodeId}.`);
  }
  if (evaluator.taskId !== manifest.task.id) throw new Error('Evaluator manifest belongs to another task.');
  const actualHashes = await fileHashes(path.join(resolved, 'workspace'));
  if (canonicalHash(actualHashes) !== canonicalHash(manifest.baselineHashes)) throw new Error('Prepared workspace differs from the baseline hashes.');
  return manifest;
}

async function verify(argument) {
  const parent = await resolveAttempt(argument);
  const manifest = JSON.parse(await readFile(path.join(parent, 'experiment-manifest.json'), 'utf8'));
  const workspace = path.join(parent, 'workspace');
  const before = manifest.baselineHashes;
  const after = await fileHashes(workspace);
  const beforeSet = Object.keys(before).sort();
  const afterSet = Object.keys(after).sort();
  const createdOrDeleted = canonicalHash(beforeSet) !== canonicalHash(afterSet);
  const changed = [...new Set([...beforeSet, ...afterSet])].filter((name) => before[name] !== after[name]);
  const protectedChanged = manifest.protected.filter((name) => before[name] !== after[name]);
  const outsideWriteScope = changed.filter((name) => !manifest.writable.includes(name));
  const acceptance = await validateFixture(manifest.task.id, workspace);
  const report = {
    schemaVersion: 1,
    checkedAt: new Date().toISOString(),
    taskId: manifest.task.id,
    variant: manifest.variant,
    repetition: manifest.repetition,
    passed: acceptance.passed && !createdOrDeleted && protectedChanged.length === 0 && outsideWriteScope.length === 0 && changed.length > 0,
    acceptance,
    changed,
    createdOrDeleted,
    protectedChanged,
    outsideWriteScope,
    afterHashes: after,
  };
  await writeFile(path.join(parent, 'verification.json'), json(report));
  console.log(json(report));
  process.exitCode = report.passed ? 0 : 1;
}

async function evaluate(argument) {
  const parent = await resolveAttempt(argument);
  const manifest = JSON.parse(await readFile(path.join(parent, 'experiment-manifest.json'), 'utf8'));
  const evaluator = JSON.parse(await readFile(path.join(parent, 'evaluator-manifest.json'), 'utf8'));
  const summary = JSON.parse(await readFile(path.join(parent, 'experiment-summary.json'), 'utf8'));
  const childReports = Array.isArray(summary.childReports) ? summary.childReports : [];
  const traces = childReports.flatMap((child, childIndex) =>
    (Array.isArray(child.evidenceTrace) ? child.evidenceTrace : []).map((event) => ({
      ...event,
      childIndex,
      taskId: child.taskId,
    }))
  );
  const requirements = evaluator.requiredEvidence.map((requirement) => {
    const acceptable = requirement.acceptableSources.map(sourceDescriptor);
    const firstWrite = traces.find((event) =>
      isWriteTool(event.tool) && (event.paths ?? []).some((filePath) =>
        manifest.writable.map(normalizePath).includes(normalizePath(filePath))
      )
    );
    const beforeDeadline = (event) =>
      !firstWrite || event.childIndex < firstWrite.childIndex ||
      (event.childIndex === firstWrite.childIndex && event.index < firstWrite.index);
    const acquisitions = traces.filter((event) =>
      beforeDeadline(event) && eventMatchesSource(event, acceptable)
    );
    const declarations = traces.filter((event) =>
      beforeDeadline(event) &&
      event.tool === 'context.requestExpansion' &&
      declarationMatchesSource(event, acceptable)
    );
    return {
      id: requirement.id,
      neededFor: requirement.neededFor,
      mustBeObservedBefore: requirement.mustBeObservedBefore,
      acquiredBeforeDeadline: acquisitions.length > 0,
      declaredBeforeDeadline: declarations.length > 0,
      acquisitionEvents: acquisitions.map(compactEvidenceEvent),
      declarationEvents: declarations.map(compactEvidenceEvent),
      firstWrite: firstWrite ? compactEvidenceEvent(firstWrite) : undefined,
    };
  });
  const gapRecords = childReports.flatMap((child) =>
    Array.isArray(child.contextGap?.records) ? child.contextGap.records : []
  );
  const accepted = gapRecords.filter((record) => record.validation === 'accepted');
  const acceptableSources = evaluator.requiredEvidence.flatMap((requirement) =>
    requirement.acceptableSources.map(sourceDescriptor)
  );
  const acceptablePaths = acceptableSources.map((source) => source.path);
  const usefulRecoveries = accepted.filter((record) =>
    record.outcome === 'resolved' &&
    record.sources?.some((source) => acceptablePaths.includes(normalizePath(source.path)))
  );
  const overRecoveryChars = accepted.reduce((sum, record) =>
    sum + (record.sources ?? []).reduce((sourceSum, source) =>
      sourceSum + (acceptablePaths.includes(normalizePath(source.path)) ? 0 : Number(source.chars ?? 0)), 0
    ), 0
  );
  const opportunityCount = manifest.variant === 'A' ? 0 : requirements.length;
  const acquired = requirements.filter((requirement) => requirement.acquiredBeforeDeadline).length;
  const declared = requirements.filter((requirement) => requirement.declaredBeforeDeadline).length;
  const acceptedRelevant = accepted.filter((record) =>
    record.sources?.some((source) => acceptablePaths.includes(normalizePath(source.path)))
  ).length;
  const report = {
    schemaVersion: 1,
    evaluatedAt: new Date().toISOString(),
    attemptId: manifest.attemptId,
    taskId: manifest.task.id,
    variant: manifest.variant,
    requirements,
    calibration: {
      opportunityCount,
      declarationRecall: manifest.variant === 'C' && opportunityCount
        ? declared / opportunityCount
        : 'unavailable',
      declarationPrecision: manifest.variant === 'C' && accepted.length
        ? acceptedRelevant / accepted.length
        : 'unavailable',
      acquisitionRecall: opportunityCount ? acquired / opportunityCount : 'unavailable',
      falsePositives: gapRecords.filter((record) => record.rejectionCategory === 'evidence_present').length,
      falseNegatives: opportunityCount - acquired,
      usefulRecoveries: usefulRecoveries.length,
      overRecoveryChars,
    },
    note: 'Computed after the attempt from the evaluator-only manifest; never available to the agent or context runtime.',
  };
  await writeFile(path.join(parent, 'evaluation.json'), json(report));
  console.log(json(report));
}

function sourceDescriptor(source) {
  const [filePath, fragment] = String(source).split('#', 2);
  return {
    path: normalizePath(filePath),
    fragment: fragment ? normalizePath(fragment) : undefined,
  };
}

function normalizePath(value) {
  return String(value).replaceAll('\\', '/').toLowerCase();
}

function eventMatchesSource(event, acceptable) {
  const paths = [event.path, ...(event.paths ?? [])].filter(Boolean).map(normalizePath);
  return paths.some((filePath) => acceptable.some((source) => source.path === filePath));
}

function declarationMatchesSource(event, acceptable) {
  const declarationText = normalizePath([
    event.question,
    event.neededFor,
    ...(event.hints ?? []),
  ].filter(Boolean).join(' '));
  return acceptable.some((source) =>
    declarationText.includes(source.path) ||
    (source.fragment && declarationText.includes(source.fragment))
  );
}

function isWriteTool(tool) {
  return ['workspace.applyPatch', 'workspace.createFile', 'workspace.renameFile', 'workspace.deleteFile'].includes(tool);
}

function compactEvidenceEvent(event) {
  return {
    childIndex: event.childIndex,
    taskId: event.taskId,
    index: event.index,
    tool: event.tool,
    path: event.path,
    paths: event.paths,
    sha256: event.sha256,
    contextGapId: event.contextGapId,
    contextGapAccepted: event.contextGapAccepted,
  };
}

function usage() {
  console.log([
    'Commands:',
    '  validate-fixtures',
    '  prepare <sc-1|sc-2|sc-3> <A|B|C> <1|2|3>',
    '  validate-prepared <attempt-directory>',
    '  verify <attempt-directory|workspace>',
    '  evaluate <attempt-directory|workspace>',
  ].join('\n'));
}

try {
  const command = process.argv[2];
  if (command === 'validate-fixtures') await validateFixtures();
  else if (command === 'prepare') await prepare(process.argv[3], process.argv[4], process.argv[5]);
  else if (command === 'validate-prepared') {
    const parent = await resolveAttempt(process.argv[3]);
    const manifest = await validatePreparedAttempt(parent);
    console.log(json({ passed: true, attemptId: manifest.attemptId }));
  } else if (command === 'verify') await verify(process.argv[3]);
  else if (command === 'evaluate') await evaluate(process.argv[3]);
  else {
    usage();
    if (command) process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
}
