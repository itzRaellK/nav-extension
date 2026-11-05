import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerBenchmarkStorageCleanup } from "./clean-benchmark-storage.mjs";

registerBenchmarkStorageCleanup();

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(scriptDirectory, "..", "..");
const artifactRoot = path.join(
  repository,
  "artifacts",
  "agent-runtime-projection-smoke",
);
const configFileName = ".nav-projection-smoke.json";

const targets = stringOption(
  "--targets",
  "deepseek:deepseek-v4-flash",
);
const maxProviderCalls = integerOption(
  "--max-provider-calls",
  targets.split(",").filter(Boolean).length * 4,
);
const timeoutMs = integerOption("--timeout-ms", 120_000);
const maxOutputTokens = integerOption("--max-output-tokens", 1_024);
const allowUnavailableProfile = booleanOption(
  "--allow-unavailable-profile",
  true,
);
const requestOptionsOverride = buildRequestOptionsOverride();
const runId = `runtime-projection-${timestamp()}`;
const workspace = path.join(artifactRoot, runId, "workspace");
const configPath = path.join(workspace, configFileName);
const reportPath = path.join(artifactRoot, `${runId}.json`);

mkdirSync(workspace, { recursive: true });
await writeFile(
  configPath,
  `${JSON.stringify({
    schemaVersion: 1,
    runId,
    targets,
    maxProviderCalls,
    timeoutMs,
    maxOutputTokens,
    allowUnavailableProfile,
    ...(requestOptionsOverride
      ? { requestOptionsOverride }
      : {}),
    reportPath,
    autoClose: true,
  }, null, 2)}\n`,
);

console.log(JSON.stringify({
  event: "agent-runtime-projection-smoke.ready",
  runId,
  targets,
  maxProviderCalls,
  timeoutMs,
  maxOutputTokens,
  allowUnavailableProfile,
  requestOptionsOverrideKeys: requestOptionsOverride
    ? Object.keys(requestOptionsOverride).sort()
    : [],
  configPath,
  reportPath,
  isolatedUserData: hasAgentE2EEnvProfile(),
}, null, 2));

const codeLauncher = await resolveCodeLauncher();
verifyCodeLauncher(codeLauncher);
launchCode(codeLauncher);
const report = await waitForReport(reportPath, timeoutMs + 60_000);
console.log(JSON.stringify({
  event: "agent-runtime-projection-smoke.finished",
  runId,
  status: report.status,
  providerCalls: report.providerCalls ?? "unavailable",
  reportPath,
  targets: report.targets?.map((target) => ({
    provider: target.provider,
    model: target.model,
    requestedProvider: target.requestedProvider,
    projectionDelta: target.deltas?.projection,
    boundedProjectionDelta: target.deltas?.boundedProjection,
    boundedVsProjectionDelta: target.deltas?.boundedVsProjection,
    runtimeBoundedProjectionDelta: target.deltas?.runtimeBoundedProjection,
    runtimeBoundedVsProjectionDelta: target.deltas?.runtimeBoundedVsProjection,
  })),
}));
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
  const merged = {
    ...fromJson,
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
  };
  return Object.keys(merged).length ? merged : undefined;
}

function optionalStringOption(name) {
  const prefix = `${name}=`;
  const value = process.argv.slice(2).find((argument) =>
    argument.startsWith(prefix)
  );
  return value ? value.slice(prefix.length) : undefined;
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
    `--debugId=nav-runtime-projection-${runId}`,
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
      env: {
        ...launcher.environment,
        NAV_RUNTIME_PROJECTION_SMOKE_RUN_ID: runId,
        NAV_RUNTIME_PROJECTION_SMOKE_CONFIG_PATH: configPath,
        NAV_RUNTIME_PROJECTION_SMOKE_REPORT_PATH: reportPath,
        NAV_RUNTIME_PROJECTION_SMOKE_TARGETS: targets,
        NAV_RUNTIME_PROJECTION_SMOKE_MAX_PROVIDER_CALLS:
          String(maxProviderCalls),
        NAV_RUNTIME_PROJECTION_SMOKE_TIMEOUT_MS: String(timeoutMs),
        NAV_RUNTIME_PROJECTION_SMOKE_MAX_OUTPUT_TOKENS:
          String(maxOutputTokens),
        NAV_RUNTIME_PROJECTION_SMOKE_ALLOW_UNAVAILABLE_PROFILE:
          allowUnavailableProfile ? "1" : "0",
      },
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
      console.log(JSON.stringify({ event: "agent-runtime-projection-smoke.waiting", runId }));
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
