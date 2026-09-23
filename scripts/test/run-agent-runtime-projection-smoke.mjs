import { spawnSync } from "node:child_process";
import { accessSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(scriptDirectory, "..", "..");
const extensionTestsPath = path.join(
  repository,
  "out",
  "test",
  "agentRuntimeProjection.live.js",
);

const targets = stringOption(
  "--targets",
  "deepseek:deepseek-v4-flash",
);
const maxProviderCalls = integerOption(
  "--max-provider-calls",
  targets.split(",").filter(Boolean).length * 2,
);
const timeoutMs = integerOption("--timeout-ms", 120_000);
const maxOutputTokens = integerOption("--max-output-tokens", 1_024);

accessSync(extensionTestsPath);

const executable = process.platform === "win32"
  ? path.join(repository, "node_modules", ".bin", "vscode-test.cmd")
  : path.join(repository, "node_modules", ".bin", "vscode-test");
accessSync(executable);

console.log(JSON.stringify({
  event: "agent-runtime-projection-smoke.ready",
  targets,
  maxProviderCalls,
  timeoutMs,
  maxOutputTokens,
  extensionTestsPath,
}, null, 2));

const result = spawnSync(
  executable,
  [
    `--extensionDevelopmentPath=${repository}`,
    `--extensionTestsPath=${extensionTestsPath}`,
    repository,
  ],
  {
    cwd: repository,
    encoding: "utf8",
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      NAV_RUNTIME_PROJECTION_SMOKE_TARGETS: targets,
      NAV_RUNTIME_PROJECTION_SMOKE_MAX_PROVIDER_CALLS: String(maxProviderCalls),
      NAV_RUNTIME_PROJECTION_SMOKE_TIMEOUT_MS: String(timeoutMs),
      NAV_RUNTIME_PROJECTION_SMOKE_MAX_OUTPUT_TOKENS: String(maxOutputTokens),
    },
  },
);

if (result.status !== 0) {
  process.exitCode = result.status ?? 1;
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
