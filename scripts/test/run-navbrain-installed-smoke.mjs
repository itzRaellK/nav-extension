import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import testElectron from "@vscode/test-electron";

const { runTests } = testElectron;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const extensionVersion = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const vscodeExecutablePath = resolveVscodeExecutablePath();
const vsixPath = path.join(root, "artifacts", "vsix", `nav-${extensionVersion}.vsix`);
const driverDir = path.join(root, "scripts", "test", "fixtures", "navbrain-installed-smoke-driver");
const smokeRoot = path.join(root, "artifacts", "navbrain-reopen-smoke", timestamp());
const extensionsDir = path.join(smokeRoot, "extensions");
const userDataDir = path.join(smokeRoot, "user-data");
const workspaceDir = path.join(smokeRoot, "workspace");
const calls = [];
let currentPhase = "setup";

assert.ok(fs.existsSync(vscodeExecutablePath), `VS Code test host not found: ${vscodeExecutablePath}`);
assert.ok(fs.existsSync(vsixPath), `VSIX not found: ${vsixPath}`);
await mkdir(path.join(userDataDir, "User"), { recursive: true });
await mkdir(extensionsDir, { recursive: true });
await mkdir(path.join(workspaceDir, "src"), { recursive: true });
await writeFile(path.join(workspaceDir, "src", "a.ts"), "export const offlineRevision = 1;\n", "utf8");
await writeFile(path.join(workspaceDir, "src", "b.ts"), "export const stableSource = true;\n", "utf8");
await writeFile(path.join(workspaceDir, "README.md"), "# NavBrain installed smoke\n", "utf8");

const proxy = http.createServer(async (request, response) => {
  try {
    const body = await collect(request);
    const payload = parseJson(body);
    const inputCount = Array.isArray(payload?.input) ? payload.input.length : payload?.input === undefined ? 0 : 1;
    calls.push({
      phase: currentPhase,
      method: request.method,
      url: request.url,
      bytes: body.length,
      inputCount,
      model: payload?.model,
      at: new Date().toISOString(),
    });
    const upstream = await fetch(`http://127.0.0.1:11434${request.url}`, {
      method: request.method,
      headers: { "content-type": request.headers["content-type"] ?? "application/json" },
      body: body.length ? body : undefined,
    });
    response.writeHead(upstream.status, Object.fromEntries(upstream.headers.entries()));
    response.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    response.writeHead(502, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: String(error) }));
  }
});
await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const proxyAddress = proxy.address();
assert.ok(proxyAddress && typeof proxyAddress === "object");
const endpoint = `http://127.0.0.1:${proxyAddress.port}`;

try {
  await writeFile(path.join(userDataDir, "User", "settings.json"), `${JSON.stringify({
    "telemetry.telemetryLevel": "off",
    "workbench.startupEditor": "none",
    "nav.models": [{
      id: "nomic-embed-text:latest",
      label: "Nomic Embed Text (installed smoke)",
      provider: "ollama",
      capabilities: ["embedding"],
      endpoint,
      status: "available",
    }],
    "nav.navBrain.embeddingProfile": { provider: "ollama", id: "nomic-embed-text:latest" },
    "nav.navBrain.enabled": true,
    "nav.navBrain.liveIndexing.enabled": true,
    "nav.navBrain.autoBootstrap.enabled": true,
    "nav.navBrain.autoEmbeddings.enabled": true,
    "nav.navBrain.autoEmbeddings.debounceMs": 1000,
  }, null, 2)}\n`, "utf8");

  installVsix();
  await runPhase("phase1");
  const callsAfterPhase1 = calls.length;
  assert.ok(callsAfterPhase1 > 0, "Initial opening did not request local embeddings.");
  const inputsAfterPhase1 = countInputs(calls, "phase1");
  assert.ok(inputsAfterPhase1 > 1, "Initial opening did not embed the complete multi-file fixture.");

  // This edit deliberately happens after the first Extension Host has exited.
  await writeFile(path.join(workspaceDir, "src", "a.ts"), "export const offlineRevision = 2;\n", "utf8");
  await runPhase("phase2");
  const callsAfterPhase2 = calls.length;
  assert.ok(callsAfterPhase2 > callsAfterPhase1, "Offline edit did not trigger rebuilt local embeddings.");
  assert.equal(countInputs(calls, "phase2"), 1, "Offline edit should embed only its changed input.");

  await runPhase("phase3");
  assert.equal(calls.length, callsAfterPhase2, "Unchanged reopening unexpectedly requested embeddings.");

  const phaseStates = Object.fromEntries(await Promise.all(["phase1", "phase2", "phase3"].map(async (phase) => [
    phase,
    JSON.parse(await readFile(path.join(smokeRoot, `state-${phase}.json`), "utf8")),
  ])));

  const report = {
    status: "passed",
    completedAt: new Date().toISOString(),
    extension: `nav.nav@${extensionVersion}`,
    installedExtensionDir: extensionsDir,
    userDataDir,
    workspaceDir,
    ollamaModel: "nomic-embed-text:latest",
    embeddingCalls: {
      phase1: callsAfterPhase1,
      phase2: callsAfterPhase2 - callsAfterPhase1,
      phase3: calls.length - callsAfterPhase2,
    },
    embeddingInputs: {
      phase1: inputsAfterPhase1,
      phase2: countInputs(calls, "phase2"),
      phase3: countInputs(calls, "phase3"),
    },
    sourceChangeEvents: Object.fromEntries(Object.entries(phaseStates).map(([phase, state]) => [phase, {
      count: state.sourceEvents.length,
      baselines: state.sourceEvents.map((event) => event.baseline),
      changeKinds: state.sourceEvents.flatMap((event) => event.changes.map((change) => change.kind)),
    }])),
    requests: calls,
    vsixSha256: sha256(await readFile(vsixPath)),
  };
  await writeFile(path.join(smokeRoot, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await new Promise((resolve) => proxy.close(resolve));
}

function installVsix() {
  const cli = path.join(path.dirname(vscodeExecutablePath), "bin", "code.cmd");
  const result = spawnSync(`"${cli}"`, [
    `--extensions-dir=${extensionsDir}`,
    `--user-data-dir=${userDataDir}`,
    "--install-extension", vsixPath, "--force",
  ], { encoding: "utf8", shell: true, windowsHide: true });
  if (result.status !== 0) throw new Error(`VSIX installation failed.\n${result.stdout}\n${result.stderr}`);
  console.log(result.stdout.trim());
}

async function runPhase(phase) {
  currentPhase = phase;
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: driverDir,
    extensionTestsPath: path.join(driverDir, "run.js"),
    launchArgs: [workspaceDir, `--extensions-dir=${extensionsDir}`, `--user-data-dir=${userDataDir}`, "--disable-updates", "--skip-welcome", "--skip-release-notes"],
    extensionTestsEnv: {
      ELECTRON_RUN_AS_NODE: undefined,
      NAV_NAVBRAIN_SMOKE_PHASE: phase,
      NAV_NAVBRAIN_SMOKE_ROOT: smokeRoot,
      NAV_NAVBRAIN_SMOKE_EXTENSIONS_DIR: extensionsDir,
      NAV_NAVBRAIN_SMOKE_EXPECTED_VERSION: extensionVersion,
    },
  });
}

function resolveVscodeExecutablePath() {
  const explicit = process.env.NAV_VSCODE_TEST_HOST;
  if (explicit) return path.resolve(explicit);

  const vscodeTestDir = path.join(root, ".vscode-test");
  const prefix = "vscode-win32-x64-archive-";
  const candidates = fs.existsSync(vscodeTestDir)
    ? fs.readdirSync(vscodeTestDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
      .map((entry) => ({
        version: entry.name.slice(prefix.length),
        executable: path.join(vscodeTestDir, entry.name, "Code.exe"),
      }))
      .filter((candidate) => fs.existsSync(candidate.executable))
    : [];
  candidates.sort((left, right) => compareVersion(left.version, right.version));
  if (candidates.length > 0) return candidates[candidates.length - 1].executable;

  return path.join(vscodeTestDir, `${prefix}1.138.0`, "Code.exe");
}

function compareVersion(left, right) {
  const leftParts = left.split(".").map((part) => Number.parseInt(part, 10));
  const rightParts = right.split(".").map((part) => Number.parseInt(part, 10));
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const leftPart = Number.isFinite(leftParts[index]) ? leftParts[index] : 0;
    const rightPart = Number.isFinite(rightParts[index]) ? rightParts[index] : 0;
    if (leftPart !== rightPart) return leftPart - rightPart;
  }
  return 0;
}

async function collect(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
function parseJson(bytes) { try { return JSON.parse(bytes.toString("utf8")); } catch { return undefined; } }
function countInputs(requests, phase) { return requests.filter((request) => request.phase === phase).reduce((total, request) => total + request.inputCount, 0); }
function sha256(bytes) { return crypto.createHash("sha256").update(bytes).digest("hex"); }
function timestamp() { return new Date().toISOString().replace(/[:.]/g, "-"); }
