import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerBenchmarkStorageCleanup } from "./clean-benchmark-storage.mjs";

registerBenchmarkStorageCleanup();

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(scriptDirectory, "..", "..");
const continuationRunner = path.join(
  scriptDirectory,
  "run-agent-continuation-projection-smoke.mjs",
);

const matrix = stringOption("--matrix", "deepseek-thinking");
const repetitions = integerOption("--repetitions", 10);
const timeoutMs = integerOption("--timeout-ms", 180_000);
const maxOutputTokens = integerOption("--max-output-tokens", 1_024);
const continueOnFailure = booleanOption("--continue-on-failure", true);
const interRunDelayMs = nonNegativeIntegerOption("--inter-run-delay-ms", 3_000);
const profileFilter = optionalStringOption("--profiles")
  ?.split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);
const target = stringOption("--target", defaultTargetForMatrix(matrix));
const runId = `continuation-profile-matrix-${matrix}-${timestamp()}`;
const artifactRoot = path.join(
  repository,
  "artifacts",
  "agent-continuation-profile-matrix",
);
const reportPath = path.join(artifactRoot, `${runId}.json`);

const profiles = filterProfiles(profilesForMatrix(matrix), profileFilter);
const startedAt = new Date().toISOString();
const results = [];

await mkdir(artifactRoot, { recursive: true });

console.log(JSON.stringify({
  event: "agent-continuation-profile-matrix.ready",
  runId,
  matrix,
  target,
  repetitions,
  profiles: profiles.map((profile) => profile.name),
  timeoutMs,
  maxOutputTokens,
  interRunDelayMs,
  reportPath,
}, null, 2));

for (const profile of profiles) {
  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    console.log(JSON.stringify({
      event: "agent-continuation-profile-matrix.run.start",
      runId,
      matrix,
      target,
      profile: profile.name,
      repetition,
      repetitions,
    }));

    const run = await runContinuationSmoke(profile);
    results.push({
      profile: profile.name,
      repetition,
      ...run,
    });

    console.log(JSON.stringify({
      event: "agent-continuation-profile-matrix.run.finished",
      runId,
      profile: profile.name,
      repetition,
      status: run.status,
      childRunId: run.childRunId,
      inputDelta: run.metrics?.deltas?.inputTokens,
      outputDelta: run.metrics?.deltas?.outputTokens,
      reasoningDelta: run.metrics?.deltas?.reasoningTokens,
      elapsedDelta: run.metrics?.deltas?.elapsedMs,
      childReportPath: run.childReportPath,
    }));

    if (run.status !== "passed" && !continueOnFailure) {
      throw new Error(
        `Profile ${profile.name} repetition ${repetition} failed.`,
      );
    }

    if (interRunDelayMs > 0) {
      await delay(interRunDelayMs);
    }
  }
}

const finishedAt = new Date().toISOString();
const report = {
  event: "agent-continuation-profile-matrix",
  status: results.every((result) => result.status === "passed")
    ? "passed"
    : "failed",
  runId,
  matrix,
  target,
  repetitions,
  startedAt,
  finishedAt,
  reportPath,
  summaries: summarizeProfiles(results),
  runs: results,
};

await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);

console.log(JSON.stringify({
  event: "agent-continuation-profile-matrix.finished",
  runId,
  status: report.status,
  reportPath,
  summaries: report.summaries,
}, null, 2));

if (report.status !== "passed") {
  process.exitCode = 1;
}

function profilesForMatrix(value) {
  if (value === "deepseek-thinking") {
    return [
      { name: "default", args: [] },
      { name: "thinking-disabled", args: ["--thinking-type=disabled"] },
      { name: "thinking-enabled", args: ["--thinking-type=enabled"] },
    ];
  }
  if (value === "glm-reasoning") {
    return [
      { name: "reasoning-low", args: ["--reasoning-effort=low"] },
      { name: "reasoning-high", args: ["--reasoning-effort=high"] },
      { name: "reasoning-max", args: ["--reasoning-effort=max"] },
    ];
  }
  throw new Error(
    "--matrix must be deepseek-thinking or glm-reasoning.",
  );
}

function filterProfiles(profiles, filter) {
  if (!filter?.length) {
    return profiles;
  }
  const allowed = new Set(filter);
  const selected = profiles.filter((profile) => allowed.has(profile.name));
  if (!selected.length) {
    throw new Error(
      `--profiles did not match any available profile. Available: ${
        profiles.map((profile) => profile.name).join(", ")
      }`,
    );
  }
  return selected;
}

function defaultTargetForMatrix(value) {
  if (value === "deepseek-thinking") {
    return "deepseek:deepseek-v4-flash";
  }
  if (value === "glm-reasoning") {
    return "zai:glm-5.3-flash";
  }
  return "deepseek:deepseek-v4-flash";
}

async function runContinuationSmoke(profile) {
  const args = [
    continuationRunner,
    `--targets=${target}`,
    "--max-provider-calls=2",
    `--max-output-tokens=${maxOutputTokens}`,
    `--timeout-ms=${timeoutMs}`,
    ...profile.args,
  ];
  const startedAtMs = Date.now();
  const child = await runNode(args);
  const elapsedMs = Date.now() - startedAtMs;
  const childReportPath = extractLastJsonStringField(child.stdout, "reportPath");
  const childRunId = extractLastJsonStringField(child.stdout, "runId");
  const base = {
    status: child.exitCode === 0 ? "passed" : "failed",
    exitCode: child.exitCode,
    elapsedMs,
    childRunId,
    childReportPath,
    metrics: undefined,
    error: undefined,
  };

  if (!childReportPath) {
    return {
      ...base,
      error: "Child runner did not print a reportPath.",
      stderrTail: tail(child.stderr),
      stdoutTail: tail(child.stdout),
    };
  }

  try {
    const childReport = JSON.parse(await readFile(childReportPath, "utf8"));
    return {
      ...base,
      status: childReport.status === "passed" && child.exitCode === 0
        ? "passed"
        : "failed",
      metrics: extractContinuationMetrics(childReport),
      childStatus: childReport.status,
      childError: childReport.error,
    };
  } catch (error) {
    return {
      ...base,
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      stderrTail: tail(child.stderr),
      stdoutTail: tail(child.stdout),
    };
  }
}

function runNode(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: repository,
      env: process.env,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      stdout += text;
      process.stdout.write(text);
    });
    child.stderr.on("data", (chunk) => {
      const text = String(chunk);
      stderr += text;
      process.stderr.write(text);
    });
    child.on("close", (exitCode) => {
      resolve({ exitCode, stdout, stderr });
    });
  });
}

function extractContinuationMetrics(report) {
  const targetReport = report.targets?.[0];
  const raw = targetReport?.rawContinuation;
  const projected = targetReport?.projectedContinuation;
  const deltas = targetReport?.deltas?.projectedVsRaw;
  if (!targetReport || !raw || !projected || !deltas) {
    return undefined;
  }

  return {
    provider: targetReport.provider,
    requestedProvider: targetReport.requestedProvider,
    model: targetReport.model,
    raw: pickBranchMetrics(raw),
    projected: pickBranchMetrics(projected),
    deltas: {
      requestChars: deltas.requestChars,
      inputTokens: deltas.inputTokens,
      outputTokens: deltas.outputTokens,
      reasoningTokens: deltas.reasoningTokens,
      elapsedMs: deltas.elapsedMs,
      responseChars: deltas.responseChars,
      providerCalls: deltas.providerCalls,
    },
  };
}

function pickBranchMetrics(branch) {
  return {
    requestChars: branch.requestChars,
    responseChars: branch.responseChars,
    elapsedMs: branch.elapsedMs,
    providerCalls: branch.providerCalls,
    inputTokens: branch.usage?.inputTokens,
    outputTokens: branch.usage?.outputTokens,
    totalTokens: branch.usage?.totalTokens,
    cachedInputTokens: branch.usage?.cachedInputTokens,
    cacheMissInputTokens: branch.usage?.cacheMissInputTokens,
    reasoningTokens: branch.usage?.reasoningTokens,
  };
}

function summarizeProfiles(runs) {
  return profiles.map((profile) => {
    const profileRuns = runs.filter((run) => run.profile === profile.name);
    const passedRuns = profileRuns.filter((run) => run.status === "passed");
    return {
      profile: profile.name,
      runs: profileRuns.length,
      passed: passedRuns.length,
      failed: profileRuns.length - passedRuns.length,
      raw: summarizeBranch(passedRuns, "raw"),
      projected: summarizeBranch(passedRuns, "projected"),
      deltas: summarizeDeltas(passedRuns),
      reductionPercent: {
        inputTokens: stats(passedRuns.map((run) =>
          percentReduction(
            run.metrics?.raw?.inputTokens,
            run.metrics?.projected?.inputTokens,
          )
        )),
        requestChars: stats(passedRuns.map((run) =>
          percentReduction(
            run.metrics?.raw?.requestChars,
            run.metrics?.projected?.requestChars,
          )
        )),
        elapsedMs: stats(passedRuns.map((run) =>
          percentReduction(
            run.metrics?.raw?.elapsedMs,
            run.metrics?.projected?.elapsedMs,
          )
        )),
      },
    };
  });
}

function summarizeBranch(runs, branch) {
  return {
    requestChars: stats(runs.map((run) => run.metrics?.[branch]?.requestChars)),
    inputTokens: stats(runs.map((run) => run.metrics?.[branch]?.inputTokens)),
    outputTokens: stats(runs.map((run) => run.metrics?.[branch]?.outputTokens)),
    reasoningTokens: stats(
      runs.map((run) => run.metrics?.[branch]?.reasoningTokens),
    ),
    elapsedMs: stats(runs.map((run) => run.metrics?.[branch]?.elapsedMs)),
  };
}

function summarizeDeltas(runs) {
  return {
    requestChars: stats(runs.map((run) => run.metrics?.deltas?.requestChars)),
    inputTokens: stats(runs.map((run) => run.metrics?.deltas?.inputTokens)),
    outputTokens: stats(runs.map((run) => run.metrics?.deltas?.outputTokens)),
    reasoningTokens: stats(
      runs.map((run) => run.metrics?.deltas?.reasoningTokens),
    ),
    elapsedMs: stats(runs.map((run) => run.metrics?.deltas?.elapsedMs)),
  };
}

function stats(values) {
  const numeric = values
    .filter((value) => Number.isFinite(value))
    .sort((left, right) => left - right);
  if (!numeric.length) {
    return { count: 0 };
  }
  const total = numeric.reduce((sum, value) => sum + value, 0);
  return {
    count: numeric.length,
    min: numeric[0],
    median: median(numeric),
    max: numeric[numeric.length - 1],
    mean: Number((total / numeric.length).toFixed(3)),
  };
}

function median(sortedValues) {
  const middle = Math.floor(sortedValues.length / 2);
  return sortedValues.length % 2
    ? sortedValues[middle]
    : Number(((sortedValues[middle - 1] + sortedValues[middle]) / 2).toFixed(3));
}

function percentReduction(raw, projected) {
  if (!Number.isFinite(raw) || !Number.isFinite(projected) || raw === 0) {
    return undefined;
  }
  return Number((((raw - projected) / raw) * 100).toFixed(3));
}

function extractLastJsonStringField(output, fieldName) {
  const pattern = new RegExp(`"${fieldName}"\\s*:\\s*"([^"]+)"`, "g");
  const matches = [...output.matchAll(pattern)];
  const rawValue = matches.at(-1)?.[1];
  return rawValue ? JSON.parse(`"${rawValue}"`) : undefined;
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

function nonNegativeIntegerOption(name, fallback) {
  const value = Number(stringOption(name, String(fallback)));
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer.`);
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

function tail(value) {
  return value.slice(Math.max(0, value.length - 4_000));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
