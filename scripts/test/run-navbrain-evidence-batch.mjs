import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerBenchmarkStorageCleanup } from "./clean-benchmark-storage.mjs";

registerBenchmarkStorageCleanup();

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(scriptDirectory, "..", "..");
const batchId = normalizeBatchId(
  process.argv.slice(2).find((argument) => !argument.startsWith("--")),
);
const listOnly = process.argv.includes("--list");
const startPort = integerOption("--start-port", 9_340);
const explicitCallCap = integerOption("--max-provider-calls", undefined);
const maxNewCells = integerOption("--max-cells", undefined);
const calibration = process.argv.includes("--calibration");
const continueOnCellFailure = process.argv.includes(
  "--continue-on-cell-failure",
);
const protocol = stringOption("--protocol", "evidence-v1");
const protocolConfig = resolveProtocolConfig(protocol);
const artifactRoot = path.join(
  repository,
  "artifacts",
  "navbrain-discovery",
  protocolConfig.artifactDirectory,
);
const preparer = path.join(
  repository,
  "scripts",
  "test",
  protocolConfig.preparer,
);
const extensionTestsPath = path.join(
  repository,
  "out",
  "test",
  protocolConfig.extensionTest,
);

if (!batchId) {
  throw new Error(
    "Usage: run-navbrain-evidence-batch <batch-id> [--list] " +
      "[--protocol=evidence-v1|evidence-lifetime-v2|dense-sparse-matrix-v1|adaptive-evidence-v1|decision-state-forced-gap-v1] " +
      "[--start-port=9340] [--max-provider-calls=72] [--max-cells=1] " +
      "[--calibration] [--continue-on-cell-failure]",
  );
}

const attempts = await discoverAttempts(batchId);
const expectedCells = calibration ? 1 : protocolConfig.expectedCells;
if (calibration && !batchId.startsWith("calibration-")) {
  throw new Error("--calibration requires a batch ID beginning with calibration-.");
}
if (attempts.length !== expectedCells) {
  throw new Error(
    `Batch ${batchId} has ${attempts.length} prepared cells; ` +
      `expected ${expectedCells}.`,
  );
}
const targets = [...new Set(attempts.map(({ manifest }) => manifest.targetId))];
if (targets.length !== 1) {
  throw new Error("A live batch must contain exactly one target.");
}
const frozenCallCap = attempts.reduce(
  (total, { manifest }) => total + providerCallCeiling(manifest),
  0,
);
const callCap = explicitCallCap ?? frozenCallCap;
if (callCap > frozenCallCap) {
  throw new Error(
    `Call cap ${callCap} exceeds the frozen batch maximum ${frozenCallCap}.`,
  );
}
if (maxNewCells !== undefined && maxNewCells > attempts.length) {
  throw new Error(
    `--max-cells cannot exceed the prepared cell count ${attempts.length}.`,
  );
}

console.log(JSON.stringify({
  event: "batch.ready",
  protocol,
  batchId,
  targetId: targets[0],
  cells: attempts.length,
  callCap,
  maxNewCells: maxNewCells ?? "all",
  continueOnCellFailure,
  calibration,
  isolatedUserData: hasAgentE2EEnvProfile(),
}, null, 2));

await access(extensionTestsPath);
const codeLauncher = await resolveCodeLauncher();
verifyCodeLauncher(codeLauncher);
if (listOnly) {
  for (const { manifest } of attempts) {
    const ordinal = manifest.order?.ordinalWithinRepetition ?? manifest.repetition;
    const variant = manifest.variant ??
      manifest.order?.branchOrder?.join("->") ??
      manifest.protocolVersion;
    console.log(
      `${manifest.repetition}.${ordinal} ${caseIdOf(manifest)} ${variant}`,
    );
  }
  process.exit(0);
}
let observedProviderCalls = 0;
let completedCells = 0;
let launchedCells = 0;

for (const [index, attempt] of attempts.entries()) {
  validatePrepared(attempt.parent);
  const existing = await readSummary(attempt.parent);
  if (existing) {
    observedProviderCalls += providerCalls(existing);
    completedCells += 1;
    if (existing.status !== "passed") {
      reportCell(
        "cell.skipped-failed",
        attempt.manifest,
        existing,
        observedProviderCalls,
      );
      if (!continueOnCellFailure) {
        throw new Error(
          `Refusing to continue past failed existing cell ${attempt.manifest.attemptId}; ` +
            "pass --continue-on-cell-failure only after reviewing it.",
        );
      }
      continue;
    }
    reportCell("cell.skipped", attempt.manifest, existing, observedProviderCalls);
    continue;
  }
  if (maxNewCells !== undefined && launchedCells >= maxNewCells) {
    break;
  }

  if (
    observedProviderCalls + providerCallCeiling(attempt.manifest) > callCap
  ) {
    throw new Error(
      `Starting ${attempt.manifest.attemptId} could exceed the provider-call cap ` +
        `${observedProviderCalls}/${callCap}.`,
    );
  }

  const port = startPort + index;
  await assertInspectorUnused(port);
  console.log(JSON.stringify({
    event: "cell.starting",
    ordinal: index + 1,
    total: attempts.length,
    attemptId: attempt.manifest.attemptId,
    port,
  }));
  launchCode(codeLauncher, attempt, port);
  launchedCells += 1;
  const inspector = await waitForInspector(port, 45_000);
  await resumeInspector(inspector.webSocketDebuggerUrl);
  const summary = await waitForSummary(
    attempt.parent,
    attempt.manifest.runtime.attemptDeadlineMs + 60_000,
    attempt.manifest.attemptId,
  );
  observedProviderCalls += providerCalls(summary);
  if (observedProviderCalls > callCap) {
    throw new Error(
      `Provider-call cap exceeded: ${observedProviderCalls}/${callCap}.`,
    );
  }
  if (summary.status !== "passed") {
    completedCells += 1;
    reportCell("cell.failed", attempt.manifest, summary, observedProviderCalls);
    if (!continueOnCellFailure) {
      throw new Error(`Cell failed: ${attempt.manifest.attemptId}.`);
    }
    continue;
  }
  completedCells += 1;
  reportCell("cell.passed", attempt.manifest, summary, observedProviderCalls);
}

if (completedCells < attempts.length) {
  console.log(JSON.stringify({
    event: "batch.paused",
    protocol,
    batchId,
    completedCells,
    launchedCells,
    remainingCells: attempts.length - completedCells,
    observedProviderCalls,
    callCap,
  }));
  process.exit(0);
}

if (calibration) {
  console.log(JSON.stringify({
    event: "calibration.finished",
    protocol,
    batchId,
    targetId: targets[0],
    completedCells,
    observedProviderCalls,
    callCap,
  }));
  process.exit(0);
}

const aggregation = spawnSync(
  process.execPath,
  [preparer, "summarize", batchId, ...(protocolConfig.preparerArgs ?? [])],
  { cwd: repository, encoding: "utf8", windowsHide: true },
);
if (aggregation.stdout) {
  process.stdout.write(aggregation.stdout);
}
if (aggregation.stderr) {
  process.stderr.write(aggregation.stderr);
}
const batchSummary = JSON.parse(
  await readFile(
    path.join(artifactRoot, `batch-${batchId}-summary.json`),
    "utf8",
  ),
);
if (aggregation.status !== 0 && batchSummary.status !== "failed") {
  throw new Error(`Batch summary failed with exit ${aggregation.status}.`);
}
console.log(JSON.stringify({
  event: "batch.finished",
  protocol,
  batchId,
  targetId: targets[0],
  completedCells,
  observedProviderCalls,
  callCap,
  decisionStatus: batchSummary.status,
}));
if (batchSummary.status !== "passed") {
  process.exitCode = 1;
}

async function discoverAttempts(expectedBatchId) {
  const entries = await readdir(artifactRoot, { withFileTypes: true });
  const result = [];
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
    if (manifest.batchId === expectedBatchId) {
      result.push({ parent, manifest });
    }
  }
  return result.sort((left, right) =>
    left.manifest.repetition - right.manifest.repetition ||
    (left.manifest.order?.ordinalWithinRepetition ?? 0) -
      (right.manifest.order?.ordinalWithinRepetition ?? 0)
  );
}

function validatePrepared(parent) {
  const manifest = JSON.parse(
    readFileSync(path.join(parent, "experiment-manifest.json"), "utf8"),
  );
  const recoveryToolModeArgs = protocol === "adaptive-evidence-v1" &&
      manifest.runtime?.checkpointRecoveryToolMode ===
        "disabled-when-sufficient"
    ? ["--checkpoint-recovery-tool-mode=disabled-when-sufficient"]
    : [];
  const validation = spawnSync(
    process.execPath,
    [
      preparer,
      "validate-prepared",
      parent,
      ...(protocolConfig.preparerArgs ?? []),
      ...recoveryToolModeArgs,
    ],
    { cwd: repository, encoding: "utf8", windowsHide: true },
  );
  if (validation.status !== 0) {
    throw new Error(
      `Prepared-attempt validation failed for ${parent}.\n` +
        `${validation.stdout ?? ""}${validation.stderr ?? ""}`,
    );
  }
}

async function resolveCodeLauncher() {
  const configuredCli = process.env.NAV_VSCODE_CLI;
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) {
    if (!configuredCli) {
      throw new Error("Set NAV_VSCODE_CLI to the VS Code CLI for this profile.");
    }
    return {
      executable: configuredCli,
      prefixArguments: [],
      environment: sanitizeVSCodeEnvironment(process.env),
      workingDirectory: process.env.TMPDIR ?? repository,
    };
  }
  const codeCli = configuredCli ?? path.join(
    process.env.LOCALAPPDATA,
    "Programs",
    "Microsoft VS Code",
    "bin",
    "code.cmd",
  );
  await access(codeCli);
  const commandFile = await readFile(codeCli, "utf8");
  const versionDirectory = commandFile.match(
    /%~dp0\.\.\\([^\\"]+)\\resources\\app\\out\\cli\.js/i,
  )?.[1];
  if (!versionDirectory) {
    throw new Error(`Cannot resolve the VS Code CLI module from ${codeCli}.`);
  }
  const installRoot = path.resolve(path.dirname(codeCli), "..");
  const executable = path.join(installRoot, "Code.exe");
  const cliModule = path.join(
    installRoot,
    versionDirectory,
    "resources",
    "app",
    "out",
    "cli.js",
  );
  await access(cliModule);
  await access(executable);
  return {
    executable,
    prefixArguments: [],
    environment: sanitizeVSCodeEnvironment(process.env),
    versionExecutable: executable,
    versionPrefixArguments: [cliModule],
    versionEnvironment: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      VSCODE_DEV: "",
    },
    workingDirectory: process.env.TEMP ?? installRoot,
  };
}

function sanitizeVSCodeEnvironment(environment) {
  const result = { ...environment };
  delete result.ELECTRON_RUN_AS_NODE;
  return result;
}

function verifyCodeLauncher(launcher) {
  const check = spawnSync(
    launcher.versionExecutable ?? launcher.executable,
    [
      ...(launcher.versionPrefixArguments ?? launcher.prefixArguments),
      "--version",
    ],
    {
      cwd: launcher.workingDirectory,
      encoding: "utf8",
      windowsHide: true,
      env: launcher.versionEnvironment ?? launcher.environment,
    },
  );
  if (check.status !== 0) {
    throw new Error(
      `VS Code CLI validation failed with exit ${check.status}.\n` +
        `${check.stdout ?? ""}${check.stderr ?? ""}`,
    );
  }
  console.log(JSON.stringify({
    event: "vscode.cli-ready",
    version: check.stdout.trim().split(/\r?\n/, 1)[0] ?? "unknown",
  }));
}

function launchCode(launcher, attempt, port) {
  const isolatedUserData = hasAgentE2EEnvProfile();
  const userDataDir = path.join(attempt.parent, ".vscode-user-data");
  const extensionsDir = path.join(attempt.parent, ".vscode-extensions");
  if (isolatedUserData) {
    mkdirSync(userDataDir, { recursive: true });
    mkdirSync(extensionsDir, { recursive: true });
  }
  const args = [
    `--debugId=nav-${protocol}-${attempt.manifest.attemptId}`,
    `--inspect-brk-extensions=${port}`,
    "--new-window",
    ...(isolatedUserData
      ? [`--user-data-dir=${userDataDir}`, `--extensions-dir=${extensionsDir}`]
      : []),
    "--disable-updates",
    "--skip-welcome",
    "--skip-release-notes",
    `--extensionDevelopmentPath=${repository}`,
    `--extensionTestsPath=${extensionTestsPath}`,
    path.join(attempt.parent, "workspace"),
  ];
  const launch = spawn(
    launcher.executable,
    [...launcher.prefixArguments, ...args],
    {
      cwd: launcher.workingDirectory,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: launcher.environment,
    },
  );
  launch.unref();
}

function hasAgentE2EEnvProfile() {
  return Boolean(
    process.env.NAV_AGENT_E2E_PROVIDER &&
      process.env.NAV_AGENT_E2E_MODEL &&
      process.env.NAV_AGENT_E2E_API_KEY &&
      process.env.NAV_AGENT_E2E_ENDPOINT,
  );
}

async function assertInspectorUnused(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (response.ok) {
      throw new Error(`Inspector port ${port} is already in use.`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("already in use")) {
      throw error;
    }
  }
}

async function waitForInspector(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        const target = targets.find((candidate) =>
          candidate.type === "node" && candidate.webSocketDebuggerUrl
        );
        if (target) {
          return target;
        }
      }
    } catch {
      // The Extension Host has not opened its local inspector yet.
    }
    await delay(500);
  }
  throw new Error(`Extension Host inspector did not open on port ${port}.`);
}

async function resumeInspector(webSocketDebuggerUrl) {
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(webSocketDebuggerUrl);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("Timed out while resuming the Extension Host inspector."));
    }, 5_000);
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Failed to connect to the Extension Host inspector."));
    }, { once: true });
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({
        id: 1,
        method: "Runtime.runIfWaitingForDebugger",
      }));
    }, { once: true });
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id === 1) {
        clearTimeout(timer);
        socket.close();
        resolve();
      }
    });
  });
}

async function waitForSummary(parent, timeoutMs, attemptId) {
  const deadline = Date.now() + timeoutMs;
  const summaryPath = path.join(parent, "experiment-summary.json");
  let nextHeartbeat = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const summary = await readSummary(parent);
    if (summary) {
      return summary;
    }
    if (Date.now() >= nextHeartbeat) {
      console.log(JSON.stringify({ event: "cell.waiting", attemptId }));
      nextHeartbeat = Date.now() + 15_000;
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${summaryPath}.`);
}

async function readSummary(parent) {
  try {
    return JSON.parse(
      await readFile(path.join(parent, "experiment-summary.json"), "utf8"),
    );
  } catch {
    return undefined;
  }
}

function reportCell(event, manifest, summary, cumulativeCalls) {
  console.log(JSON.stringify({
    event,
    attemptId: manifest.attemptId,
    caseId: caseIdOf(manifest),
    variant: manifest.variant,
    branchOrder: manifest.order?.branchOrder,
    repetition: manifest.repetition,
    status: summary.status,
    providerCalls: providerCalls(summary),
    cumulativeCalls,
    inputTokens: summary.providerTelemetry?.totals?.usage?.inputTokens ??
      "unavailable",
    elapsedMs: summary.session?.metrics?.elapsedMs ??
      summary.providerTelemetry?.totals?.providerDurationMs ?? "unavailable",
  }));
}

function providerCalls(summary) {
  const value = summary.providerTelemetry?.totals?.calls;
  if (!Number.isInteger(value) || value < 0) {
    throw new Error("Attempt summary has no valid provider-call count.");
  }
  return value;
}

function providerCallCeiling(manifest) {
  const value = manifest.runtime?.maxProviderAttempts ??
    manifest.runtime?.maxProviderCalls;
  if (!Number.isInteger(value) || value < 0) {
    throw new Error("Experiment manifest has no valid provider-call ceiling.");
  }
  return value;
}

function caseIdOf(manifest) {
  const value = manifest.case?.id ?? manifest.case?.caseId;
  if (typeof value !== "string" || !value) {
    throw new Error("Experiment manifest has no case identity.");
  }
  return value;
}

function normalizeBatchId(value) {
  return typeof value === "string" &&
      /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)
    ? value
    : undefined;
}

function integerOption(name, fallback) {
  const prefix = `${name}=`;
  const argument = process.argv.find((value) => value.startsWith(prefix));
  if (!argument) {
    return fallback;
  }
  const value = Number(argument.slice(prefix.length));
  if (!Number.isInteger(value) || value <= 0 || value > 65_535) {
    throw new Error(`${name} must be a positive integer up to 65535.`);
  }
  return value;
}

function stringOption(name, fallback) {
  const prefix = `${name}=`;
  const argument = process.argv.find((value) => value.startsWith(prefix));
  return argument ? argument.slice(prefix.length) : fallback;
}

function resolveProtocolConfig(value) {
  if (value === "evidence-v1") {
    return {
      artifactDirectory: "evidence-v1",
      preparer: "prepare-navbrain-evidence-experiment.mjs",
      extensionTest: "navBrainEvidenceAcquisition.live.js",
      expectedCells: 24,
    };
  }
  if (value === "evidence-lifetime-v2") {
    return {
      artifactDirectory: "evidence-lifetime-v2",
      preparer: "prepare-navbrain-evidence-lifetime-experiment.mjs",
      extensionTest: "navBrainEvidenceLifetime.live.js",
      expectedCells: 12,
    };
  }
  if (value === "dense-sparse-matrix-v1") {
    return {
      artifactDirectory: "dense-sparse-matrix-v1",
      preparer: "prepare-navbrain-evidence-lifetime-experiment.mjs",
      preparerArgs: ["--matrix-sparse"],
      extensionTest: "navBrainEvidenceLifetime.live.js",
      expectedCells: 12,
    };
  }
  if (value === "adaptive-evidence-v1") {
    return {
      artifactDirectory: "adaptive-evidence-v1",
      preparer: "prepare-navbrain-evidence-lifetime-experiment.mjs",
      preparerArgs: ["--adaptive-evidence"],
      extensionTest: "navBrainEvidenceLifetime.live.js",
      expectedCells: 12,
    };
  }
  if (value === "decision-state-forced-gap-v1") {
    return {
      artifactDirectory: "decision-state-forced-gap-v1",
      preparer: "prepare-navbrain-decision-state-experiment.mjs",
      extensionTest: "navBrainDecisionForcedGap.live.js",
      expectedCells: 3,
    };
  }
  throw new Error(
    "--protocol must be evidence-v1, evidence-lifetime-v2, dense-sparse-matrix-v1, adaptive-evidence-v1 or decision-state-forced-gap-v1.",
  );
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
