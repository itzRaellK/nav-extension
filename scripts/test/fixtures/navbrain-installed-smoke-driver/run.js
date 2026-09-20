const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const vscode = require("vscode");

const ARTIFACT_NAMES = ["navbrain-index.json", "navbrain-sources.json", "navbrain-vectors.json", "navbrain-vectors.bin"];

async function run() {
  const phase = requiredEnv("NAV_NAVBRAIN_SMOKE_PHASE");
  const smokeRoot = requiredEnv("NAV_NAVBRAIN_SMOKE_ROOT");
  const extensionsDir = requiredEnv("NAV_NAVBRAIN_SMOKE_EXTENSIONS_DIR");
  const expectedVersion = requiredEnv("NAV_NAVBRAIN_SMOKE_EXPECTED_VERSION");
  const extension = vscode.extensions.getExtension("nav.nav");
  assert.ok(extension, "The installed nav.nav extension was not discovered.");
  assert.equal(extension.packageJSON.version, expectedVersion);
  assert.ok(isInside(extension.extensionPath, extensionsDir), `Nav loaded outside the isolated installed-extension directory: ${extension.extensionPath}`);
  assert.equal(path.basename(extension.extensionPath).toLowerCase(), `nav.nav-${expectedVersion}`.toLowerCase());

  const api = await extension.activate();
  assert.equal(api?.schemaVersion, 1);
  assert.equal(typeof api?.navBrain?.onDidReconcileSources, "function");
  const sourceEvents = [];
  const sourceEventSubscription = api.navBrain.onDidReconcileSources((event) => {
    sourceEvents.push(event);
  });
  const commands = await vscode.commands.getCommands(true);
  assert.ok(commands.includes("nav.navBrainStatus"));
  await vscode.commands.executeCommand("nav.navBrainStatus");

  const storageDir = await waitForStorage(smokeRoot);
  const snapshot = await waitForSettledArtifacts(storageDir, phase, smokeRoot, expectedVersion);
  snapshot.sourceEvents = sourceEvents;
  if (phase === "phase1") {
    assert.ok(snapshot.index.chunks.some((chunk) => chunk.relativePath === "src/a.ts"));
    assert.ok(snapshot.index.chunks.some((chunk) => chunk.relativePath === "src/b.ts"));
    assert.equal(snapshot.vectorManifest.sourceIndexIndexedAt, snapshot.index.indexedAt);
    assert.equal(snapshot.vectorManifest.schemaVersion, 2);
    assert.equal(snapshot.vectorManifest.embeddingInputHashes.length, snapshot.index.chunks.length);
    assert.equal(sourceEvents.length, 1);
    assert.equal(sourceEvents[0].baseline, true);
    assert.deepEqual(sourceEvents[0].changes.map((change) => change.kind), ["added", "added", "added"]);
  } else {
    const previousPhase = phase === "phase2" ? "phase1" : "phase2";
    const previous = JSON.parse(await fs.readFile(path.join(smokeRoot, `state-${previousPhase}.json`), "utf8"));
    if (phase === "phase2") {
      assert.notEqual(snapshot.artifacts["navbrain-index.json"].sha256, previous.artifacts["navbrain-index.json"].sha256);
      assert.notEqual(snapshot.artifacts["navbrain-sources.json"].sha256, previous.artifacts["navbrain-sources.json"].sha256);
      assert.ok(snapshot.index.chunks.some((chunk) => chunk.relativePath === "src/a.ts" && chunk.text.includes("offlineRevision = 2")));
      assert.equal(snapshot.vectorManifest.sourceIndexIndexedAt, snapshot.index.indexedAt);
      assert.equal(snapshot.vectorManifest.schemaVersion, 2);
      const previousHashes = new Set(previous.vectorManifest.embeddingInputHashes);
      const reusedHashes = snapshot.vectorManifest.embeddingInputHashes.filter((hash) => previousHashes.has(hash));
      assert.equal(reusedHashes.length, snapshot.vectorManifest.embeddingInputHashes.length - 1);
      assert.equal(sourceEvents.length, 1);
      assert.equal(sourceEvents[0].baseline, false);
      assert.equal(sourceEvents[0].scopeChanged, false);
      assert.deepEqual(sourceEvents[0].changes.map((change) => ({
        kind: change.kind,
        path: change.kind === "added" ? change.current.relativePath : change.previous.relativePath,
      })), [{ kind: "updated", path: "src/a.ts" }]);
    } else {
      for (const name of ARTIFACT_NAMES) {
        assert.equal(snapshot.artifacts[name].sha256, previous.artifacts[name].sha256, `${name} content changed on an unchanged reopen.`);
        assert.equal(snapshot.artifacts[name].mtimeMs, previous.artifacts[name].mtimeMs, `${name} was rewritten on an unchanged reopen.`);
      }
      assert.equal(sourceEvents.length, 0);
    }
  }
  sourceEventSubscription.dispose();
  await fs.writeFile(path.join(smokeRoot, `state-${phase}.json`), `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(`[NavBrain installed smoke] ${phase} passed: ${storageDir}`);
}

async function waitForStorage(smokeRoot) {
  const root = path.join(smokeRoot, "user-data", "User", "globalStorage", "nav.nav", "navbrain", "workspaces");
  return waitFor(async () => {
    const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    const directory = entries.find((entry) => entry.isDirectory());
    return directory ? path.join(root, directory.name) : undefined;
  }, "NavBrain workspace storage");
}

async function waitForSettledArtifacts(storageDir, phase, smokeRoot, expectedVersion) {
  return waitFor(async () => {
    try {
      const [index, sources, vectorManifest] = await Promise.all([
        readJson(path.join(storageDir, "navbrain-index.json")),
        readJson(path.join(storageDir, "navbrain-sources.json")),
        readJson(path.join(storageDir, "navbrain-vectors.json")),
      ]);
      await fs.stat(path.join(storageDir, "navbrain-vectors.bin"));
      const currentSource = sources.sources.find((source) => source.relativePath === "src/a.ts");
      if (!currentSource || vectorManifest.sourceIndexIndexedAt !== index.indexedAt) return undefined;
      if (phase === "phase2") {
        const previous = JSON.parse(await fs.readFile(path.join(smokeRoot, "state-phase1.json"), "utf8"));
        const oldSource = previous.sources.sources.find((source) => source.relativePath === "src/a.ts");
        if (currentSource.sourceVersion === oldSource.sourceVersion) return undefined;
      }
      await delay(1_500);
      return { phase, extensionVersion: expectedVersion, recordedAt: new Date().toISOString(), index, sources, vectorManifest, artifacts: await describeArtifacts(storageDir) };
    } catch { return undefined; }
  }, `settled NavBrain artifacts for ${phase}`, 90_000);
}

async function describeArtifacts(storageDir) {
  return Object.fromEntries(await Promise.all(ARTIFACT_NAMES.map(async (name) => {
    const filePath = path.join(storageDir, name);
    const [bytes, stat] = await Promise.all([fs.readFile(filePath), fs.stat(filePath)]);
    return [name, { sha256: crypto.createHash("sha256").update(bytes).digest("hex"), size: bytes.length, mtimeMs: stat.mtimeMs }];
  })));
}
async function readJson(filePath) { return JSON.parse(await fs.readFile(filePath, "utf8")); }
async function waitFor(operation, label, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try { const value = await operation(); if (value !== undefined) return value; } catch (error) { lastError = error; }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}.${lastError ? ` Last error: ${lastError}` : ""}`);
}
function isInside(candidate, parent) {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}
function requiredEnv(name) { const value = process.env[name]; assert.ok(value, `${name} is required.`); return value; }
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
module.exports = { run };
