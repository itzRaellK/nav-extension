import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { evaluateNavBrainDiscoveryFixture } = require(
  "../../out/test/navBrainDiscoveryEvaluation.js",
);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fixtureRoot = path.join(
  root,
  "scripts",
  "test",
  "fixtures",
  "navbrain-discovery",
);
const definition = JSON.parse(
  fs.readFileSync(path.join(fixtureRoot, "cases.json"), "utf8"),
);
const files = readFiles(path.join(fixtureRoot, "workspace"));
const evaluation = evaluateNavBrainDiscoveryFixture(definition, files);
const failures = [];

if (
  evaluation.aggregate.completeRecallCases !== evaluation.aggregate.caseCount
) {
  failures.push("At least one task lost a required source.");
}
if (evaluation.aggregate.parityCases !== evaluation.aggregate.caseCount) {
  failures.push("Locator ordering diverged from the control ranking.");
}
if (evaluation.aggregate.medianCharacterReduction < 0.6) {
  failures.push(
    "Median locator character reduction is below the frozen 60% gate.",
  );
}

console.log(JSON.stringify({
  status: failures.length === 0 ? "passed" : "failed",
  failures,
  ...evaluation,
}, null, 2));

if (failures.length > 0) {
  process.exitCode = 1;
}

function readFiles(workspaceRoot) {
  const files = {};
  visit(workspaceRoot, workspaceRoot, files);
  return files;
}

function visit(workspaceRoot, current, files) {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const absolutePath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      visit(workspaceRoot, absolutePath, files);
    } else {
      files[path.relative(workspaceRoot, absolutePath).replace(/\\/g, "/")] =
        fs.readFileSync(absolutePath, "utf8");
    }
  }
}
