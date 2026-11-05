import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerBenchmarkStorageCleanup } from "./clean-benchmark-storage.mjs";

registerBenchmarkStorageCleanup();

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(scriptDirectory, "..", "..");
const REQUEST_OPTION_ARM_PRESETS = {
  "glm-reasoning-effort": [
    { id: "arm-a-default-reasoning" },
    {
      id: "arm-b-reasoning-low",
      requestOptions: { reasoning_effort: "low" },
    },
  ],
  "action-discipline": [
    { id: "arm-a-no-discipline", enableActionDiscipline: false },
    { id: "arm-b-action-discipline", enableActionDiscipline: true },
  ],
  "network-retry": [
    { id: "arm-a-single-retry", providerNetworkRetry: "single" },
    { id: "arm-b-backoff-retry", providerNetworkRetry: "backoff" },
  ],
  "text-patch-guidance": [
    { id: "arm-a-no-text-patch-guidance", enableTextPatchGuidance: false },
    { id: "arm-b-text-patch-guidance", enableTextPatchGuidance: true },
  ],
  "verification-budget": [
    { id: "arm-a-strict-verification", verificationBudgetPolicy: "strict" },
    { id: "arm-b-post-edit-verification", verificationBudgetPolicy: "post_edit" },
  ],
  "agent-streaming": [
    { id: "arm-a-plain-request", contextPolicy: "passthrough" },
    {
      id: "arm-b-model-progress",
      contextPolicy: "passthrough",
      enableModelProgress: true,
    },
  ],
  "scope-review": [
    {
      id: "arm-a-no-scope-review",
      contextPolicy: "passthrough",
      enableScopeReview: false,
    },
    {
      id: "arm-b-scope-review",
      contextPolicy: "passthrough",
      enableScopeReview: true,
    },
  ],
  "prompt-cache": [
    { id: "arm-a-current-prefix", contextPolicy: "passthrough" },
    {
      id: "arm-b-stable-prefix",
      contextPolicy: "passthrough",
      stablePromptPrefix: true,
    },
  ],
  "condenser-context": [
    { id: "arm-a-condensed-repomap", contextPolicy: "condense" },
    { id: "arm-b-raw-repomap", contextPolicy: "passthrough" },
  ],
  "context-window": [
    { id: "arm-a-context-8k", contextWindow: 8_192 },
    { id: "arm-b-context-resolved" },
  ],
  "stalled-change-set": [
    { id: "arm-a-no-stall-guidance", enableStalledChangeSetGuidance: false },
    { id: "arm-b-stall-guidance", enableStalledChangeSetGuidance: true },
  ],
  "premature-stop-trigger": [
    {
      id: "arm-a-permission-request",
      enableActionDiscipline: true,
      prematureStopTrigger: "permission_request",
    },
    {
      id: "arm-b-before-mutation",
      enableActionDiscipline: true,
      prematureStopTrigger: "before_mutation",
    },
  ],
};

const configFileName = ".nav-projection-smoke.json";
const ACTIVE_RUN_STALE_MS = 60_000;
const smokeEvent = "agent-c1-full-task-pilot";
const artifactRoot = path.join(
  repository,
  "artifacts",
  "agent-c1-full-task-pilot",
);
const targets = stringOption(
  "--targets",
  "deepseek:deepseek-v4-flash,zai:glm-5.3-flash",
);
const tasks = stringOption(
  "--tasks",
  "local-edit-cart-count,contract-consumer-mfa,test-fail-correction-price",
);
const taskCount = tasks.split(",").filter((task) => task.trim()).length;
const targetCount = targets.split(",").filter((target) => target.trim()).length;
const requestOptionArms = parseRequestOptionArms();
const networkOutage = parseNetworkOutage(optionalStringOption("--network-outage"));
const armCount = requestOptionArms?.length ?? 1;
const repetitions = integerOption("--repetitions", 1);
const cellTimeoutMs = integerOption("--cell-timeout-ms", 600_000);
const maxProviderCalls = integerOption(
  "--max-provider-calls",
  taskCount * targetCount * armCount * repetitions * 20,
);
const timeoutMs = integerOption(
  "--timeout-ms",
  taskCount * targetCount * armCount * repetitions * cellTimeoutMs,
);
const maxOutputTokensOption = optionalStringOption("--max-output-tokens");
const maxOutputTokens = maxOutputTokensOption === undefined
  ? undefined
  : integerOption("--max-output-tokens", 1);
const printCells = booleanOption("--print-cells", repetitions === 1);
const allowUnavailableProfile = booleanOption(
  "--allow-unavailable-profile",
  true,
);
const requestOptionsOverride = buildRequestOptionsOverride();
const runId = `c1-full-task-pilot-${timestamp()}`;
const workspace = path.join(artifactRoot, runId, "workspace");
const configPath = path.join(workspace, configFileName);
const reportPath = path.join(artifactRoot, `${runId}.json`);
const partialReportPath = path.join(artifactRoot, `${runId}.partial.json`);
const lockPath = path.join(artifactRoot, ".active-run.json");
assertNoActiveRun(lockPath);
const resumeFromReportPath = resolveResumeReport(
  optionalStringOption("--resume"),
);

mkdirSync(workspace, { recursive: true });
await writeFile(
  configPath,
  `${JSON.stringify({
    schemaVersion: 1,
    mode: "c1-full-task-pilot",
    runId,
    targets,
    tasks,
    maxProviderCalls,
    timeoutMs,
    cellTimeoutMs,
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
    repetitions,
    allowUnavailableProfile,
    ...(requestOptionsOverride ? { requestOptionsOverride } : {}),
    ...(requestOptionArms ? { requestOptionArms } : {}),
    ...(networkOutage ? { networkOutage } : {}),
    reportPath,
    partialReportPath,
    launcherPid: process.pid,
    lockPath,
    ...(resumeFromReportPath ? { resumeFromReportPath } : {}),
    autoClose: true,
  }, null, 2)}\n`,
);

console.log(JSON.stringify({
  event: `${smokeEvent}.ready`,
  runId,
  targets,
  tasks,
  repetitions,
  maxProviderCalls,
  timeoutMs,
  cellTimeoutMs,
  maxOutputTokens: maxOutputTokens ?? "profile",
  printCells,
  allowUnavailableProfile,
  requestOptionArmIds: requestOptionArms?.map((arm) => arm.id) ?? [],
  requestOptionsOverrideKeys: requestOptionsOverride
    ? Object.keys(requestOptionsOverride).sort()
    : [],
  configPath,
  reportPath,
  partialReportPath,
  resumeFromReportPath: resumeFromReportPath ?? "none",
  isolatedUserData: hasAgentE2EEnvProfile(),
}, null, 2));

const codeLauncher = await resolveCodeLauncher();
verifyCodeLauncher(codeLauncher);
launchCode(codeLauncher);
const report = await waitForReport(reportPath, timeoutMs + 90_000);
console.log(JSON.stringify({
  event: `${smokeEvent}.finished`,
  runId,
  status: report.status,
  providerCalls: report.providerCalls ?? "unavailable",
  repetitions: report.repetitions ?? "unavailable",
  cellCount: report.cellCount ?? "unavailable",
  resumedCellCount: report.resumedCellCount ?? 0,
  plannedCellCount: report.plannedCellCount ?? "unavailable",
  verifiedCorrectCount: report.verifiedCorrectCount ?? "unavailable",
  infrastructureFailures: report.infrastructureFailures ?? "unavailable",
  callCapExceeded: report.callCapExceeded ?? "unavailable",
  error: report.error,
  totals: report.totals,
  groups: Array.isArray(report.groups)
    ? report.groups.map((group) => ({
      taskId: group.taskId,
      providerProfileId: group.providerProfileId,
      armId: group.armId,
      runs: group.runs,
      verifiedCorrect: group.verifiedCorrect,
      correctionTriggered: group.correctionTriggered,
      blockerReasons: group.blockerReasons,
      costPerVerifiedCorrect: group.costPerVerifiedCorrect,
      phaseShareOfProviderDuration: Array.isArray(group.phaseAttribution)
        ? Object.fromEntries(group.phaseAttribution.map((phase) => [
          phase.phase,
          phase.shareOfProviderDuration,
        ]))
        : undefined,
    }))
    : [],
  reportPath,
  cells: printCells && Array.isArray(report.cells)
    ? report.cells.map((cell) => ({
      repetition: cell.repetition,
      taskId: cell.taskId,
      providerProfileId: cell.providerProfileId,
      armId: cell.armId,
      runStatus: cell.runStatus,
      verificationStatus: cell.verificationStatus,
      correctionTriggered: cell.correctionTriggered,
      verifiedCorrect: cell.score?.verifiedCorrect,
      blockers: cell.score?.blockerReasons,
      providerCalls: Array.isArray(cell.calls) ? cell.calls.length : 0,
      elapsedMs: cell.elapsedMs,
    }))
    : [],
}, null, 2));
if (report.status !== "passed") {
  process.exitCode = 1;
}

function stringOption(name, fallback) {
  const prefix = `${name}=`;
  const value = process.argv.slice(2).find((argument) =>
    argument.startsWith(prefix)
  );
  return value ? value.slice(prefix.length) : fallback;
}

function optionalStringOption(name) {
  const prefix = `${name}=`;
  const value = process.argv.slice(2).find((argument) =>
    argument.startsWith(prefix)
  );
  return value ? value.slice(prefix.length) : undefined;
}

function integerOption(name, fallback) {
  const value = Number(stringOption(name, String(fallback)));
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function booleanOption(name, fallback) {
  const raw = stringOption(name, String(fallback));
  if (/^(1|true|yes)$/i.test(raw)) {
    return true;
  }
  if (/^(0|false|no)$/i.test(raw)) {
    return false;
  }
  throw new Error(`${name} must be true or false.`);
}

function jsonObjectOption(name) {
  const raw = optionalStringOption(name);
  if (!raw) {
    return undefined;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${name} must be valid JSON: ${error.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${name} must be a JSON object.`);
  }
  return parsed;
}

function buildRequestOptionsOverride() {
  const fromJson = jsonObjectOption("--request-options-json") ?? {};
  const reasoningEffort = optionalStringOption("--reasoning-effort");
  const thinkingType = optionalStringOption("--thinking-type");
  if (
    thinkingType !== undefined &&
    !["disabled", "enabled"].includes(thinkingType)
  ) {
    throw new Error("--thinking-type must be disabled or enabled.");
  }
  const merged = {
    ...fromJson,
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    ...(thinkingType ? { thinking: { type: thinkingType } } : {}),
  };
  return Object.keys(merged).length ? merged : undefined;
}

// A development window keeps a heartbeat in this lock while it runs cells.
// Launching again would reuse that window instead of opening a new one, so
// refuse while the heartbeat is fresh; the window stops by itself when the
// launcher that started it exits.
function assertNoActiveRun(file) {
  if (!existsSync(file)) {
    return;
  }
  let lock;
  try {
    lock = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return;
  }
  const ageMs = Date.now() - Date.parse(lock.heartbeatAt ?? "");
  if (Number.isFinite(ageMs) && ageMs < ACTIVE_RUN_STALE_MS) {
    throw new Error(
      `Another C1 run is active (${lock.runId}, ${lock.completedCells}/${lock.plannedCells} cells, heartbeat ${Math.round(ageMs / 1000)}s ago). ` +
        "Wait for it to finish or close its VS Code development window.",
    );
  }
  console.log(JSON.stringify({
    event: `${smokeEvent}.stale-lock`,
    runId: lock.runId,
    heartbeatAgeMs: Number.isFinite(ageMs) ? ageMs : "unknown",
  }));
}

function resolveResumeReport(resumeRunId) {
  if (!resumeRunId) {
    return undefined;
  }
  const candidates = [
    path.join(artifactRoot, `${resumeRunId}.partial.json`),
    path.join(artifactRoot, `${resumeRunId}.json`),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      `No partial or final report found for --resume=${resumeRunId}.`,
    );
  }
  return found;
}

function parseNetworkOutage(raw) {
  if (!raw) {
    return undefined;
  }
  const match = /^every:(\d+),ms:(\d+)$/.exec(raw);
  if (!match || Number(match[1]) < 1 || Number(match[2]) < 1) {
    throw new Error("--network-outage must look like every:6,ms:3000.");
  }
  return {
    everyDecisionCalls: Number(match[1]),
    outageMs: Number(match[2]),
  };
}

function parseRequestOptionArms() {
  const preset = optionalStringOption("--request-option-arms");
  if (preset) {
    const arms = REQUEST_OPTION_ARM_PRESETS[preset];
    if (!arms) {
      throw new Error(`Unknown --request-option-arms preset ${preset}.`);
    }
    return arms;
  }
  const raw = optionalStringOption("--request-option-arms-json");
  if (!raw) {
    return undefined;
  }
  const parsed = JSON.parse(raw);
  if (
    !Array.isArray(parsed) || !parsed.length ||
    parsed.some((arm) => !arm || typeof arm.id !== "string" || !arm.id)
  ) {
    throw new Error(
      "--request-option-arms-json must be a non-empty array of { id, requestOptions }.",
    );
  }
  return parsed;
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

function launchCode(launcher) {
  const isolatedUserData = hasAgentE2EEnvProfile();
  const userDataDir = path.join(artifactRoot, runId, ".vscode-user-data");
  const extensionsDir = path.join(artifactRoot, runId, ".vscode-extensions");
  if (isolatedUserData) {
    mkdirSync(userDataDir, { recursive: true });
    mkdirSync(extensionsDir, { recursive: true });
  }
  const args = [
    `--debugId=nav-c1-full-task-pilot-${runId}`,
    "--new-window",
    ...(isolatedUserData
      ? [`--user-data-dir=${userDataDir}`, `--extensions-dir=${extensionsDir}`]
      : []),
    "--disable-updates",
    "--skip-welcome",
    "--skip-release-notes",
    `--extensionDevelopmentPath=${repository}`,
    workspace,
  ];
  const launch = spawn(
    launcher.executable,
    [...launcher.prefixArguments, ...args],
    {
      cwd: launcher.workingDirectory,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: sanitizeVSCodeEnvironment(process.env),
    },
  );
  launch.unref();
}

function hasAgentE2EEnvProfile() {
  return Boolean(
    process.env.NAV_AGENT_E2E_PROVIDER &&
      process.env.NAV_AGENT_E2E_MODEL &&
      process.env.NAV_AGENT_E2E_API_KEY &&
      process.env.NAV_AGENT_E2E_ENDPOINT
  );
}

function sanitizeVSCodeEnvironment(environment) {
  const result = { ...environment };
  delete result.ELECTRON_RUN_AS_NODE;
  return result;
}

async function waitForReport(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let nextHeartbeat = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      return JSON.parse(await readFile(file, "utf8"));
    } catch {
      // The test has not written the report yet.
    }
    if (Date.now() >= nextHeartbeat) {
      console.log(JSON.stringify({
        event: `${smokeEvent}.waiting`,
        runId,
      }));
      nextHeartbeat = Date.now() + 15_000;
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${file}.`);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
