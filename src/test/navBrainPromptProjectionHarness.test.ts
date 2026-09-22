import * as assert from "assert";
import {
  NavBrainRetentionLease,
  NavBrainRetentionState,
  createNavBrainRetentionState,
  reduceNavBrainRetention,
} from "./navBrainRetentionLeaseHarness";
import {
  buildNavBrainWorkingSet,
} from "./navBrainWorkingSetHarness";
import {
  NavBrainPromptProjectionNode,
  measureNavBrainPromptProjectionReplay,
  projectNavBrainPrompt,
} from "./navBrainPromptProjectionHarness";

suite("NavBrain measured PromptProjection", () => {
  test("projects only the current consumer and closes claim provenance", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("C1", "decision", "D1"));
    retention = acquire(retention, lease("O1", "decision", "D1"));
    retention = acquire(retention, lease("O2", "decision", "D2"));

    const projection = projectNavBrainPrompt({
      workingSet: buildNavBrainWorkingSet(retention),
      nodes: projectionNodes().map((node) =>
        node.id === "O2" ? { ...node, validity: "stale" as const } : node
      ),
      request: {
        consumer: { type: "decision", id: "D1" },
        purpose: "assess",
        objective: "Decide the current AuthResult contract.",
      },
    });

    assert.deepStrictEqual(projection.projectedNodeIds, ["O1", "C1"]);
    assert.deepStrictEqual(projection.attention.counts, {
      stored: 3,
      working: 3,
      projected: 2,
    });
    assert.strictEqual(projection.representations.O1, "support-summary");
    assert.strictEqual(projection.representations.C1, "supported-claim");
    assert.ok(projection.prompt.includes("src/auth/authTypes.ts:1-32"));
    assert.ok(!projection.prompt.includes("src/auth/authService.ts:1-40"));
    assert.strictEqual(projection.chars.serialized, projection.prompt.length);
  });

  test("omits transient replay and unneeded literal evidence", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("O1", "decision", "D1"));
    const nodes = projectionNodes();
    const projection = projectNavBrainPrompt({
      workingSet: buildNavBrainWorkingSet(retention),
      nodes,
      request: {
        consumer: { type: "decision", id: "D1" },
        purpose: "assess",
        objective: "Assess the type contract.",
      },
    });

    assert.ok(!projection.prompt.includes("private chain of thought"));
    assert.ok(!projection.prompt.includes("LOCATOR-CONTENT"));
    assert.ok(!projection.prompt.includes("TOOL-RESPONSE-CONTENT"));
    assert.ok(!projection.prompt.includes("LITERAL-AUTH-TYPES"));
    assert.deepStrictEqual(projection.exclusions, {
      rawReasoningChars: "private chain of thought".length,
      consumedLocatorChars: "LOCATOR-CONTENT".length,
      obsoleteToolTurnChars: "TOOL-RESPONSE-CONTENT".length,
      unneededLiteralEvidenceChars: "LITERAL-AUTH-TYPES".length,
    });
  });

  test("admits bounded literal evidence only for an explicit current need", () => {
    let crossConsumerRetention = baseRetention();
    crossConsumerRetention = acquire(
      crossConsumerRetention,
      lease("O1", "decision", "D1"),
    );
    crossConsumerRetention = acquire(crossConsumerRetention, {
      ...lease("O1", "decision", "D2"),
      reason: "exact_edit",
    });
    assert.throws(
      () => projectNavBrainPrompt({
        workingSet: buildNavBrainWorkingSet(crossConsumerRetention),
        nodes: projectionNodes(),
        request: {
          consumer: { type: "decision", id: "D1" },
          purpose: "act",
          objective: "Do not borrow another decision's exact-edit lease.",
          literalEvidenceNodeIds: ["O1"],
        },
      }),
      /lacks a current need/,
    );

    let retention = baseRetention();
    retention = acquire(retention, {
      ...lease("O1", "decision", "D1"),
      reason: "exact_edit",
    });
    const workingSet = buildNavBrainWorkingSet(retention);
    const nodes = projectionNodes();

    assert.throws(
      () => projectNavBrainPrompt({
        workingSet,
        nodes,
        request: {
          consumer: { type: "decision", id: "D1" },
          purpose: "assess",
          objective: "Assess before editing.",
          literalEvidenceNodeIds: ["O1"],
        },
      }),
      /requires an act or verify projection/,
    );
    assert.throws(
      () => projectNavBrainPrompt({
        workingSet,
        nodes: nodes.map((node) =>
          node.id === "O1" && node.kind === "observation"
            ? { ...node, literalEvidence: "x".repeat(2_001) }
            : node
        ),
        request: {
          consumer: { type: "decision", id: "D1" },
          purpose: "act",
          objective: "Require a smaller exact recovery.",
          literalEvidenceNodeIds: ["O1"],
        },
      }),
      /exceeds its character bound/,
    );

    const projection = projectNavBrainPrompt({
      workingSet,
      nodes,
      request: {
        consumer: { type: "decision", id: "D1" },
        purpose: "act",
        objective: "Edit the exact current contract.",
        literalEvidenceNodeIds: ["O1"],
      },
    });

    assert.strictEqual(projection.representations.O1, "literal-evidence");
    assert.ok(projection.prompt.includes("LITERAL-AUTH-TYPES"));
    assert.strictEqual(
      projection.chars.literalEvidence,
      "LITERAL-AUTH-TYPES".length,
    );
    assert.strictEqual(projection.exclusions.unneededLiteralEvidenceChars, 0);
  });

  test("renders open gaps and recovery references without source contents", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("O1", "decision", "D1"));
    const projection = projectNavBrainPrompt({
      workingSet: buildNavBrainWorkingSet(retention),
      nodes: projectionNodes(),
      request: {
        consumer: { type: "decision", id: "D1" },
        purpose: "acquire",
        objective: "Acquire the missing behavior.",
        gaps: [{
          id: "G1",
          description: "requiresSecondFactor behavior is unknown",
          evidenceNeeded: "Current implementation behavior",
          materiality: "mandatory",
          status: "open",
        }, {
          id: "G2",
          description: "Already resolved",
          evidenceNeeded: "none",
          materiality: "optional",
          status: "satisfied",
        }],
      },
    });

    assert.strictEqual(
      projection.representations.O1,
      "recovery-reference",
    );
    assert.ok(projection.prompt.includes("Open mandatory gap [G1]"));
    assert.ok(projection.prompt.includes("recover-auth-types"));
    assert.ok(!projection.prompt.includes("Already resolved"));
    assert.ok(!projection.prompt.includes("LITERAL-AUTH-TYPES"));
  });

  test("rejects stale state, unsupported claims and budget overflow", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("C1", "decision", "D1"));
    retention = acquire(retention, lease("O1", "decision", "D1"));
    const workingSet = buildNavBrainWorkingSet(retention);
    const nodes = projectionNodes();

    assert.throws(
      () => projectNavBrainPrompt({
        workingSet,
        nodes: nodes.map((node) =>
          node.id === "O1" ? { ...node, validity: "stale" as const } : node
        ),
        request: baseRequest(),
      }),
      /cannot render non-current node O1/,
    );
    assert.throws(
      () => projectNavBrainPrompt({
        workingSet,
        nodes: nodes.map((node) =>
          node.id === "C1" && node.kind === "claim"
            ? { ...node, supportIds: ["missing"] }
            : node
        ),
        request: baseRequest(),
      }),
      /names invalid support missing/,
    );
    assert.throws(
      () => projectNavBrainPrompt({
        workingSet,
        nodes,
        request: { ...baseRequest(), maxPromptChars: 20 },
      }),
      /exceeds its character budget/,
    );
  });

  test("measures exact unique and replayed characters across calls", () => {
    let retention = baseRetention();
    retention = acquire(retention, lease("O1", "decision", "D1"));
    const options = {
      workingSet: buildNavBrainWorkingSet(retention),
      nodes: projectionNodes(),
      request: baseRequest(),
    };
    const first = projectNavBrainPrompt(options);
    const second = projectNavBrainPrompt(options);
    const replay = measureNavBrainPromptProjectionReplay([first, second]);

    assert.strictEqual(replay.projectionCount, 2);
    assert.strictEqual(
      replay.totalSerializedChars,
      first.chars.serialized + second.chars.serialized,
    );
    assert.strictEqual(replay.uniqueChars, first.chars.serialized);
    assert.strictEqual(replay.replayedChars, second.chars.serialized);
    assert.strictEqual(
      replay.uniqueChars + replay.replayedChars,
      replay.totalSerializedChars,
    );
    assert.strictEqual(replay.uniqueFragmentCount, first.fragments.length);
    assert.strictEqual(replay.replayedFragmentCount, second.fragments.length);
  });
});

function baseRetention(): NavBrainRetentionState {
  return createNavBrainRetentionState({
    nodes: [
      { id: "O1", kind: "observation", recoverable: true },
      { id: "O2", kind: "observation", recoverable: true },
      { id: "C1", kind: "claim", recoverable: true },
    ],
    consumers: [
      { type: "decision", id: "D1", status: "assessing" },
      { type: "decision", id: "D2", status: "assessing" },
    ],
  });
}

function projectionNodes(): NavBrainPromptProjectionNode[] {
  return [
    {
      id: "O1",
      kind: "observation",
      path: "src/auth/authTypes.ts",
      startLine: 1,
      endLine: 32,
      sourceVersion: "sha-auth-types",
      supportSummary: "AuthResult defines the current authentication contract.",
      validity: "valid",
      recoveryReference: "recover-auth-types",
      literalEvidence: "LITERAL-AUTH-TYPES",
      transient: {
        rawReasoning: "private chain of thought",
        consumedLocator: "LOCATOR-CONTENT",
        obsoleteToolTurns: ["TOOL-RESPONSE-CONTENT"],
      },
    },
    {
      id: "O2",
      kind: "observation",
      path: "src/auth/authService.ts",
      startLine: 1,
      endLine: 40,
      sourceVersion: "sha-auth-service",
      supportSummary: "The service produces AuthResult.",
      validity: "valid",
      recoveryReference: "recover-auth-service",
      literalEvidence: "LITERAL-AUTH-SERVICE",
    },
    {
      id: "C1",
      kind: "claim",
      text: "AuthResult includes the type-level authentication outcome.",
      authority: "derived-from-current-source",
      validity: "valid",
      supportIds: ["O1"],
    },
  ];
}

function baseRequest() {
  return {
    consumer: { type: "decision" as const, id: "D1" },
    purpose: "assess" as const,
    objective: "Assess the current AuthResult contract.",
  };
}

function lease(
  nodeId: string,
  consumerType: NavBrainRetentionLease["consumerType"],
  consumerId: string,
): NavBrainRetentionLease {
  return {
    nodeId,
    consumerType,
    consumerId,
    reason: "material_support",
  };
}

function acquire(
  state: NavBrainRetentionState,
  candidate: NavBrainRetentionLease,
): NavBrainRetentionState {
  return reduceNavBrainRetention(state, {
    type: "lease_acquired",
    lease: candidate,
  });
}
