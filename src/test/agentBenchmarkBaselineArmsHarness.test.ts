import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";

import {
  validateAgentBenchmarkManifest,
} from "./agentBenchmarkManifestHarness";
import {
  AGENT_BENCHMARK_ARM_A_RAW_REPLAY,
  AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION,
  AGENT_FIXED_TASK_BASELINE_ARMS_PROTOCOL,
  AgentBenchmarkBaselineArmsManifest,
  expandAgentBenchmarkBaselineRunCells,
  validateAgentBenchmarkBaselineArms,
} from "./agentBenchmarkBaselineArmsHarness";

const repositoryRoot = path.resolve(__dirname, "..", "..");
const manifestPath =
  "scripts/test/fixtures/c1-fixed-task-benchmark/manifest.public.json";
const baselineArmsPath =
  "scripts/test/fixtures/c1-fixed-task-benchmark/baseline-arms.public.json";

suite("Agent fixed-task benchmark baseline arms", () => {
  test("validates the C1 baseline arms fixture", () => {
    const { baselineArms } = loadBaselineArmsFixture();

    assert.strictEqual(
      baselineArms.protocolVersion,
      AGENT_FIXED_TASK_BASELINE_ARMS_PROTOCOL,
    );
    assert.deepStrictEqual(
      baselineArms.arms.map((arm) => arm.id),
      [
        AGENT_BENCHMARK_ARM_A_RAW_REPLAY,
        AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION,
      ],
    );
    assert.strictEqual(baselineArms.constraints.noPaidCalls, true);
  });

  test("requires Arm A raw replay on every task and Arm B only where continuation is eligible", () => {
    const { baselineArms, manifest } = loadBaselineArmsFixture();
    const planByTask = new Map(
      baselineArms.taskPlans.map((plan) => [plan.taskId, plan]),
    );

    assert.strictEqual(planByTask.size, manifest.tasks.length);
    for (const task of manifest.tasks) {
      const plan = planByTask.get(task.id);
      assert.ok(plan, `${task.id} must have a task plan`);
      assert.ok(plan.armIds.includes(AGENT_BENCHMARK_ARM_A_RAW_REPLAY));
    }

    const b1Plans = baselineArms.taskPlans.filter((plan) =>
      plan.armIds.includes(AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION)
    );
    assert.deepStrictEqual(
      b1Plans.map((plan) => plan.taskId),
      ["read-only-continuation-auth"],
    );
    assert.strictEqual(
      b1Plans[0].projectionEligibility.b1LifecycleProjection,
      "eligible",
    );
    assert.strictEqual(
      b1Plans[0].projectionEligibility.requiresContinuation,
      true,
    );
  });

  test("expands deterministic task-provider-arm cells for the diagnostic pilot", () => {
    const { baselineArms, manifest } = loadBaselineArmsFixture();
    const cells = expandAgentBenchmarkBaselineRunCells(baselineArms, manifest);

    assert.strictEqual(cells.length, 12);
    assert.strictEqual(
      cells.filter((cell) => cell.armId === AGENT_BENCHMARK_ARM_A_RAW_REPLAY)
        .length,
      10,
    );
    assert.deepStrictEqual(
      cells
        .filter((cell) =>
          cell.armId === AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION
        )
        .map((cell) => `${cell.taskId}:${cell.providerProfileId}`),
      [
        "read-only-continuation-auth:deepseek-default",
        "read-only-continuation-auth:glm-low",
      ],
    );
    assert.ok(cells.every((cell) => cell.comparisonGroupId.includes(":")));
  });

  test("rejects a task plan without the raw replay baseline", () => {
    const { manifest, rawBaselineArms } = loadRawFixture();
    const unsafe = clone(rawBaselineArms);
    unsafe.taskPlans[0].armIds = [AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION];

    assert.throws(
      () => validateAgentBenchmarkBaselineArms(unsafe, manifest),
      /must include Arm A raw replay/,
    );
  });

  test("rejects B1 projection on a task that is not continuation-eligible", () => {
    const { manifest, rawBaselineArms } = loadRawFixture();
    const unsafe = clone(rawBaselineArms);
    unsafe.taskPlans[1].armIds = [
      AGENT_BENCHMARK_ARM_A_RAW_REPLAY,
      AGENT_BENCHMARK_ARM_B_B1_LIFECYCLE_PROJECTION,
    ];

    assert.throws(
      () => validateAgentBenchmarkBaselineArms(unsafe, manifest),
      /must not include Arm B when B1 is not applicable/,
    );
  });

  test("requires additional arms to carry a written hypothesis", () => {
    const { manifest, rawBaselineArms } = loadRawFixture();
    const unsafe = clone(rawBaselineArms);
    unsafe.arms.push({
      id: "arm-c-experimental",
      role: "candidate",
      branch: {
        id: "experimental-arm",
        kind: "custom",
        variableUnderTest: "experimental arm without hypothesis",
      },
      runtimeFlags: [],
      requiresContinuation: false,
      requiresB1LifecycleProjection: false,
      taskIds: ["local-edit-cart-count"],
      hypothesisIds: ["h-mutation-equivalence"],
    });

    assert.throws(
      () => validateAgentBenchmarkBaselineArms(unsafe, manifest),
      /writtenHypothesisId is required for additional arms/,
    );
  });

  test("rejects unknown task, provider and hypothesis references", () => {
    const { manifest, rawBaselineArms } = loadRawFixture();

    const unknownTask = clone(rawBaselineArms);
    unknownTask.taskPlans[0].taskId = "missing-task";
    assert.throws(
      () => validateAgentBenchmarkBaselineArms(unknownTask, manifest),
      /references unknown task missing-task/,
    );

    const unknownProvider = clone(rawBaselineArms);
    unknownProvider.taskPlans[0].providerProfileIds = ["missing-provider"];
    assert.throws(
      () => validateAgentBenchmarkBaselineArms(unknownProvider, manifest),
      /provider missing-provider not allowed/,
    );

    const unknownHypothesis = clone(rawBaselineArms);
    unknownHypothesis.arms[0].hypothesisIds = ["missing-hypothesis"];
    assert.throws(
      () => validateAgentBenchmarkBaselineArms(unknownHypothesis, manifest),
      /references unknown hypothesis missing-hypothesis/,
    );
  });
});

function loadBaselineArmsFixture(): {
  manifest: ReturnType<typeof validateAgentBenchmarkManifest>;
  baselineArms: AgentBenchmarkBaselineArmsManifest;
} {
  const { manifest, rawBaselineArms } = loadRawFixture();
  return {
    manifest,
    baselineArms: validateAgentBenchmarkBaselineArms(
      rawBaselineArms,
      manifest,
    ),
  };
}

function loadRawFixture(): {
  manifest: ReturnType<typeof validateAgentBenchmarkManifest>;
  rawBaselineArms: AgentBenchmarkBaselineArmsManifest;
} {
  const manifest = validateAgentBenchmarkManifest(readJson<unknown>(manifestPath));
  return {
    manifest,
    rawBaselineArms: readJson<AgentBenchmarkBaselineArmsManifest>(
      baselineArmsPath,
    ),
  };
}

function readJson<T>(relativePath: string): T {
  return JSON.parse(
    fs.readFileSync(path.resolve(repositoryRoot, relativePath), "utf8"),
  ) as T;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
