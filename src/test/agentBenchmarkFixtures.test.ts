import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";

import {
  AgentBenchmarkManifest,
  AgentBenchmarkTaskManifest,
  projectAgentBenchmarkPublicManifest,
  validateAgentBenchmarkManifest,
} from "./agentBenchmarkManifestHarness";

interface C1PrivateEvaluatorManifest {
  schemaVersion: 1;
  benchmarkId: string;
  revision: number;
  evaluators: C1PrivateEvaluator[];
}

interface C1PrivateEvaluator {
  taskId: string;
  evaluatorId: string;
  requiredOutcomePatterns: string[];
  requiredProvenancePaths: string[];
  changedSourceFixturePath?: string;
  hiddenTests?: string[];
  materialEvidence: Array<{
    path: string;
    reason: string;
  }>;
}

const manifestPath =
  "scripts/test/fixtures/c1-fixed-task-benchmark/manifest.public.json";
const evaluatorPath =
  "scripts/test/fixtures/c1-fixed-task-benchmark/evaluator.private.json";
const repositoryRoot = path.resolve(__dirname, "..", "..");

suite("Agent fixed-task benchmark fixtures", () => {
  test("loads and validates the public C1 fixture manifest", () => {
    const manifest = loadPublicManifest();

    assert.strictEqual(manifest.benchmarkId, "c1-fixed-task-baseline");
    assert.strictEqual(manifest.revision, 4);
    assert.strictEqual(manifest.tasks.length, 8);
    assert.deepStrictEqual(
      manifest.tasks.map((task) => task.id),
      [
        "read-only-continuation-auth",
        "local-edit-cart-count",
        "contract-consumer-mfa",
        "distractor-user-service-active",
        "stale-feature-flag-invalidation",
        "test-fail-correction-price",
        "distant-bug-invoice-tax",
        "multi-file-currency",
      ],
    );
  });

  test("covers eight C1 task classes, including the harder full-task ladder", () => {
    const manifest = loadPublicManifest();

    assert.deepStrictEqual(
      new Set(manifest.tasks.map((task) => task.class)),
      new Set([
        "local_read_only_continuation",
        "local_edit",
        "contract_consumer",
        "distractor_near_duplicate",
        "stale_invalidation",
        "test_fail_correction",
        "distant_bug",
        "multi_file_change",
      ]),
    );
    assert.ok(!manifest.tasks.some((task) => task.class === "subtask_handoff"));
  });

  test("keeps evaluator-only requirements outside the public projection", () => {
    const manifest = loadPublicManifest();
    const privateEvaluator = readJson<C1PrivateEvaluatorManifest>(evaluatorPath);
    const publicProjection = projectAgentBenchmarkPublicManifest(manifest);
    const publicText = JSON.stringify(publicProjection);

    assert.ok(!publicText.includes("requiredOutcomePatterns"));
    assert.ok(!publicText.includes("materialEvidence"));
    for (const evaluator of privateEvaluator.evaluators) {
      assert.ok(!publicText.includes(evaluator.evaluatorId));
      for (const pattern of evaluator.requiredOutcomePatterns) {
        assert.ok(
          !publicText.includes(pattern),
          `Public manifest leaked evaluator pattern: ${pattern}`,
        );
      }
    }
  });

  test("aligns private evaluators with public tasks and declared provenance", () => {
    const manifest = loadPublicManifest();
    const privateEvaluator = readJson<C1PrivateEvaluatorManifest>(evaluatorPath);
    const tasksById = new Map(manifest.tasks.map((task) => [task.id, task]));

    assert.strictEqual(privateEvaluator.benchmarkId, manifest.benchmarkId);
    assert.strictEqual(privateEvaluator.revision, manifest.revision);
    assert.deepStrictEqual(
      privateEvaluator.evaluators.map((evaluator) => evaluator.taskId),
      manifest.tasks.map((task) => task.id),
    );

    for (const evaluator of privateEvaluator.evaluators) {
      const task = tasksById.get(evaluator.taskId);
      assert.ok(task, `Missing public task for evaluator ${evaluator.taskId}`);
      const publicProvenance = new Set(
        task.requiredProvenance.paths.map((entry) => entry.path),
      );
      for (const evidence of evaluator.materialEvidence) {
        assert.ok(
          evaluator.requiredProvenancePaths.includes(evidence.path),
          `${evaluator.taskId} material evidence must be required provenance`,
        );
      }
      for (const requiredPath of evaluator.requiredProvenancePaths) {
        assert.ok(
          publicProvenance.has(requiredPath),
          `${evaluator.taskId} evaluator requires undeclared public provenance ${requiredPath}`,
        );
      }
    }
  });

  test("resolves every fixture workspace, provenance path and allowed mutation path", () => {
    const manifest = loadPublicManifest();

    for (const task of manifest.tasks) {
      const fixtureRoot = resolveFixtureRoot(task);
      assert.ok(fs.existsSync(fixtureRoot), `Missing fixture root ${fixtureRoot}`);

      for (const provenance of task.requiredProvenance.paths) {
        assertPathExists(
          fixtureRoot,
          provenance.path,
          `${task.id} required provenance`,
        );
      }
      for (const mutationPath of task.allowedMutations.paths) {
        assertPathExists(
          fixtureRoot,
          mutationPath,
          `${task.id} allowed mutation`,
        );
      }
      for (const assertion of task.successAssertions) {
        if (
          assertion.kind === "file_contains" ||
          assertion.kind === "file_not_contains" ||
          assertion.kind === "provenance_contains"
        ) {
          assert.ok(assertion.target, `${assertion.id} must declare a target`);
          assertPathExists(fixtureRoot, assertion.target, assertion.id);
        }
      }
    }
  });

  test("keeps hidden evaluator tests outside every task workspace", () => {
    const manifest = loadPublicManifest();
    const privateEvaluator = readJson<C1PrivateEvaluatorManifest>(evaluatorPath);
    const fixtureRoots = manifest.tasks.map(resolveFixtureRoot);
    const withHiddenTests = privateEvaluator.evaluators.filter((evaluator) =>
      evaluator.hiddenTests?.length
    );

    assert.deepStrictEqual(
      withHiddenTests.map((evaluator) => evaluator.taskId),
      ["distant-bug-invoice-tax", "multi-file-currency"],
    );
    for (const evaluator of withHiddenTests) {
      for (const hiddenTest of evaluator.hiddenTests!) {
        const resolved = path.resolve(
          repositoryRoot,
          path.dirname(evaluatorPath),
          hiddenTest,
        );
        assert.ok(fs.existsSync(resolved), `Missing hidden test ${resolved}`);
        assert.ok(
          !fixtureRoots.some((root) => resolved.startsWith(root + path.sep)),
          `${hiddenTest} must not be copied into a task workspace`,
        );
      }
    }
  });

  test("records a stale-invalidation source pair whose contents differ", () => {
    const manifest = loadPublicManifest();
    const privateEvaluator = readJson<C1PrivateEvaluatorManifest>(evaluatorPath);
    const staleTask = manifest.tasks.find((task) =>
      task.id === "stale-feature-flag-invalidation"
    );
    const staleEvaluator = privateEvaluator.evaluators.find((evaluator) =>
      evaluator.taskId === "stale-feature-flag-invalidation"
    );

    assert.ok(staleTask);
    assert.ok(staleEvaluator?.changedSourceFixturePath);

    const baselinePath = path.resolve(
      repositoryRoot,
      staleTask.workspace.fixturePath!,
      "src/config/featureFlags.mjs",
    );
    const changedPath = path.resolve(
      repositoryRoot,
      staleEvaluator.changedSourceFixturePath,
    );
    const baseline = fs.readFileSync(baselinePath, "utf8");
    const changed = fs.readFileSync(changedPath, "utf8");

    assert.notStrictEqual(baseline, changed);
    assert.ok(baseline.includes("betaCheckout: false"));
    assert.ok(changed.includes("betaCheckout: true"));
  });
});

function loadPublicManifest(): AgentBenchmarkManifest {
  return validateAgentBenchmarkManifest(readJson<unknown>(manifestPath));
}

function readJson<T>(relativePath: string): T {
  return JSON.parse(
    fs.readFileSync(path.resolve(repositoryRoot, relativePath), "utf8"),
  ) as T;
}

function resolveFixtureRoot(task: AgentBenchmarkTaskManifest): string {
  assert.strictEqual(task.workspace.kind, "fixture");
  assert.ok(task.workspace.fixturePath);
  return path.resolve(repositoryRoot, task.workspace.fixturePath);
}

function assertPathExists(
  fixtureRoot: string,
  relativePath: string,
  label: string,
): void {
  const resolved = path.resolve(fixtureRoot, relativePath);
  assert.ok(
    resolved.startsWith(fixtureRoot + path.sep),
    `${label} must stay inside fixture root`,
  );
  assert.ok(fs.existsSync(resolved), `${label} path does not exist: ${resolved}`);
}
