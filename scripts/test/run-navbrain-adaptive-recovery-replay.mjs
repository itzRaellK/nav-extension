import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptDir, "../..");
const fixtureDir = path.join(
  workspaceRoot,
  "scripts/test/fixtures/navbrain-discovery",
);
const require = createRequire(import.meta.url);
const {
  runNavBrainAdaptiveRecoveryReplay,
} = require(path.join(
  workspaceRoot,
  "out/test/navBrainAdaptiveRecoveryReplayHarness.js",
));

const [publicFixture, evaluatorFixture] = await Promise.all([
  readJson(path.join(fixtureDir, "adaptive-recovery-replay.public.json")),
  readJson(path.join(fixtureDir, "adaptive-recovery-replay.evaluator.json")),
]);
const result = runNavBrainAdaptiveRecoveryReplay({
  publicFixture,
  evaluatorFixture,
});

console.log(JSON.stringify(result, null, 2));
if (!result.passed) {
  process.exitCode = 1;
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}
