import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import {
  evaluateNavBrainDiscoveryFixture,
  NavBrainDiscoveryFixtureDefinition,
} from "./navBrainDiscoveryEvaluation";

suite("NavBrain discovery evaluation fixtures", () => {
  test("pass the offline locator representation gate", () => {
    const fixtureRoot = path.resolve(
      __dirname,
      "../../scripts/test/fixtures/navbrain-discovery",
    );
    const definition = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, "cases.json"), "utf8"),
    ) as NavBrainDiscoveryFixtureDefinition;
    const files = readFixtureFiles(path.join(fixtureRoot, "workspace"));
    const evaluation = evaluateNavBrainDiscoveryFixture(definition, files);

    assert.strictEqual(
      evaluation.aggregate.completeRecallCases,
      evaluation.aggregate.caseCount,
    );
    assert.strictEqual(
      evaluation.aggregate.parityCases,
      evaluation.aggregate.caseCount,
    );
    assert.ok(evaluation.aggregate.medianCharacterReduction >= 0.6);
    assert.ok(evaluation.cases.every((item) => item.locatorChars > 0));
  });
});

function readFixtureFiles(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  visit(root, root, files);
  return files;
}

function visit(
  root: string,
  current: string,
  files: Record<string, string>,
): void {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const absolutePath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      visit(root, absolutePath, files);
    } else {
      files[path.relative(root, absolutePath).replace(/\\/g, "/")] =
        fs.readFileSync(absolutePath, "utf8");
    }
  }
}
