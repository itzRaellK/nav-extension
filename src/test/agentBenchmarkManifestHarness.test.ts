import * as assert from "assert";

import {
  AGENT_FIXED_TASK_BENCHMARK_PROTOCOL,
  AgentBenchmarkManifest,
  projectAgentBenchmarkPublicManifest,
  validateAgentBenchmarkManifest,
} from "./agentBenchmarkManifestHarness";

suite("Agent fixed-task benchmark manifest", () => {
  test("validates and normalizes a versioned C1 manifest", () => {
    const manifest = validateAgentBenchmarkManifest(createManifest());

    assert.strictEqual(manifest.schemaVersion, 1);
    assert.strictEqual(
      manifest.protocolVersion,
      AGENT_FIXED_TASK_BENCHMARK_PROTOCOL,
    );
    assert.strictEqual(manifest.tasks.length, 2);
    assert.strictEqual(
      manifest.tasks[0].workspace.fixturePath,
      "scripts/test/fixtures/c1/read-only-continuation",
    );
    assert.deepStrictEqual(manifest.tasks[1].allowedMutations.paths, [
      "src/auth/authService.ts",
      "src/ui/LoginForm.tsx",
    ]);
  });

  test("keeps private evaluator fields out of the public projection", () => {
    const manifest = validateAgentBenchmarkManifest(createManifest());
    const projected = projectAgentBenchmarkPublicManifest(manifest);

    assert.ok(manifest.tasks[0].privateEvaluator);
    assert.ok(!("privateEvaluator" in projected.tasks[0]));
    assert.deepStrictEqual(projected.tasks[0].requiredProvenance.paths, [
      {
        path: "src/auth/authService.ts",
        reason: "The decision names the auth service implementation.",
        sourceVersion: "current",
      },
    ]);
  });

  test("rejects prompt, raw provider response or secret-bearing fields", () => {
    const unsafe = {
      ...createManifest(),
      tasks: [{
        ...createManifest().tasks[0],
        rawProviderResponse: "{}",
      }],
    };

    assert.throws(
      () => validateAgentBenchmarkManifest(unsafe),
      /rawProviderResponse is not allowed/,
    );

    const unsafeProvider = {
      ...createManifest(),
      providerProfiles: [{
        ...createManifest().providerProfiles[0],
        apiKey: "never",
      }],
    };

    assert.throws(
      () => validateAgentBenchmarkManifest(unsafeProvider),
      /apiKey is not allowed/,
    );
  });

  test("rejects unsafe relative paths and unknown profile references", () => {
    const unsafePath = createManifest();
    unsafePath.tasks[0].workspace.fixturePath = "../outside";

    assert.throws(
      () => validateAgentBenchmarkManifest(unsafePath),
      /must not traverse parent directories/,
    );

    const unknownProvider = createManifest();
    unknownProvider.tasks[0].providerProfileIds = ["missing-profile"];

    assert.throws(
      () => validateAgentBenchmarkManifest(unknownProvider),
      /references unknown profile missing-profile/,
    );
  });

  test("rejects mutation allowance on read-only task class", () => {
    const manifest = createManifest();
    manifest.tasks[0].allowedMutations.paths = ["src/index.ts"];
    manifest.tasks[0].allowedMutations.maxFilesChanged = 1;

    assert.throws(
      () => validateAgentBenchmarkManifest(manifest),
      /must be empty for local_read_only_continuation/,
    );
  });
});

function createManifest(): AgentBenchmarkManifest {
  return {
    schemaVersion: 1,
    protocolVersion: AGENT_FIXED_TASK_BENCHMARK_PROTOCOL,
    benchmarkId: "c1-fixed-task-baseline",
    revision: 1,
    description:
      "C1 fixed task ladder baseline for cost per verified correct task.",
    createdAt: "2026-09-24T00:00:00.000Z",
    providerProfiles: [{
      id: "deepseek-default",
      providerId: "deepseek",
      modelId: "deepseek-v4-flash",
      reasoningProfile: "default",
    }, {
      id: "glm-low",
      providerId: "zai",
      modelId: "glm-5.3-flash",
      reasoningProfile: "low",
      requestOptionsProfileId: "glm-5-3-low",
    }],
    hypotheses: [{
      id: "h-lifecycle-context-area",
      statement:
        "Lifecycle projection should reduce context area without changing verified task outcome.",
      expectedSignals: [
        "lower_request_chars",
        "same_required_provenance",
        "same_verifier_result",
      ],
    }],
    tasks: [{
      id: "read-only-continuation-auth",
      class: "local_read_only_continuation",
      objective:
        "Continue from observed auth evidence and answer with existing provenance only.",
      workspace: {
        kind: "fixture",
        fixturePath:
          "scripts\\test\\fixtures\\c1\\read-only-continuation",
        baselineRef: "fixture-v1",
        setupCommands: [],
        cleanupPolicy: "throwaway_workspace",
      },
      providerProfileIds: ["deepseek-default", "glm-low"],
      autonomy: "planOnly",
      permissions: {
        terminal: "blocked",
        web: "disabled",
        workspaceWrites: "blocked",
        allowedTools: ["workspace.readFile"],
        allowedCommands: [],
      },
      verifier: {
        required: true,
        commands: [],
        diagnostics: "capture_only",
        reviewRequired: false,
      },
      successAssertions: [{
        id: "final-status-correct",
        kind: "final_status",
        pattern: "passed",
        required: true,
      }],
      requiredProvenance: {
        paths: [{
          path: "src/auth/authService.ts",
          reason: "The decision names the auth service implementation.",
          sourceVersion: "current",
        }],
        minimumCitationCount: 1,
      },
      allowedMutations: {
        paths: [],
        maxFilesChanged: 0,
        allowFormattingOnlyOutsidePaths: false,
      },
      privateEvaluator: {
        visibility: "private",
        evaluatorId: "read-only-auth-v1",
        requiredAssertions: [{
          id: "mentions-requires-mfa",
          kind: "provenance_contains",
          target: "src/auth/authService.ts",
          pattern: "requiresMfa",
          required: true,
        }],
        requiredProvenancePaths: ["src/auth/authService.ts"],
      },
      hypothesisIds: ["h-lifecycle-context-area"],
    }, {
      id: "contract-consumer-mfa",
      class: "contract_consumer",
      objective:
        "Update MFA contract handling while preserving implementation and consumer provenance.",
      workspace: {
        kind: "fixture",
        fixturePath: "scripts/test/fixtures/c1/contract-consumer",
        baselineRef: "fixture-v1",
        setupCommands: [{
          id: "install-none",
          command: "npm test -- --runInBand",
        }],
        cleanupPolicy: "throwaway_workspace",
      },
      providerProfileIds: ["deepseek-default"],
      autonomy: "ask",
      permissions: {
        terminal: "listed_commands",
        web: "disabled",
        workspaceWrites: "allowed_paths",
        allowedTools: [
          "workspace.readFile",
          "workspace.writeFile",
          "tests.run",
        ],
        allowedCommands: [{
          id: "npm-test",
          command: "npm test",
        }],
      },
      verifier: {
        required: true,
        commands: [{
          id: "npm-test",
          command: "npm test",
        }],
        diagnostics: "no_errors",
        reviewRequired: true,
      },
      successAssertions: [{
        id: "service-contains-contract",
        kind: "file_contains",
        target: "src/auth/authService.ts",
        pattern: "requiresMfa",
        required: true,
      }],
      requiredProvenance: {
        paths: [{
          path: "src/auth/authService.ts",
          reason: "Implementation evidence is required.",
          sourceVersion: "current",
        }, {
          path: "src/ui/LoginForm.tsx",
          reason: "Consumer evidence is required.",
          sourceVersion: "current",
        }],
        minimumCitationCount: 2,
      },
      allowedMutations: {
        paths: [
          "src/auth/authService.ts",
          "src/ui/LoginForm.tsx",
        ],
        maxFilesChanged: 2,
        allowFormattingOnlyOutsidePaths: false,
      },
      hypothesisIds: ["h-lifecycle-context-area"],
    }],
  };
}
