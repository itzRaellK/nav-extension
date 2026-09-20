import * as assert from "assert";
import {
  CONTEXT_GAP_POLICY_INSTRUCTION,
  createContextGapController,
  createExperimentalPolicyProvider,
  selectExperimentalContext,
  summarizeContextEvidenceTrace,
} from "./selectiveContextExperimentHarness";
import { AgentStep, AgentToolContext } from "../core/agent/agentTypes";
import { AIChatRequest, AIProvider } from "../providers/aiProvider";

suite("Selective-context experiment harness", () => {
  test("keeps B and C initial packages identical and separates the C policy", () => {
    const wideContext = "wide corpus";
    const focusedContext = "focused packet";
    const a = selectExperimentalContext({ variant: "A", wideContext, focusedContext });
    const b = selectExperimentalContext({ variant: "B", wideContext, focusedContext });
    const c = selectExperimentalContext({ variant: "C", wideContext, focusedContext });

    assert.strictEqual(a.initialContext, wideContext);
    assert.strictEqual(b.initialContext, focusedContext);
    assert.strictEqual(c.initialContext, focusedContext);
    assert.strictEqual(b.policyInstruction, undefined);
    assert.strictEqual(c.policyInstruction, CONTEXT_GAP_POLICY_INSTRUCTION);
  });

  test("injects the C instruction before telemetry-visible provider calls", async () => {
    let captured: AIChatRequest | undefined;
    const provider: AIProvider = {
      chat: async (request) => {
        captured = request;
        return { content: "ok" };
      },
    };
    await createExperimentalPolicyProvider(provider, "C").chat({
      messages: [{ role: "user", content: "work" }],
    });
    assert.ok(captured);
    assert.strictEqual(captured.messages[0]?.role, "system");
    assert.match(captured.messages[0]?.content ?? "", /context\.requestExpansion/);
  });

  test("accepts a specific gap, injects bounded evidence and resolves after mutation", async () => {
    const controller = createController();
    const result = await controller.tool.execute(validDeclaration(), toolContext);
    assert.strictEqual(result.isError, undefined);
    assert.match(result.content, /ContextExpansion/);
    assert.strictEqual(result.metadata?.accepted, true);

    const gapId = String(result.metadata?.contextGapId);
    controller.finalize([
      step(0, "context.requestExpansion", result),
      step(1, "workspace.applyPatch", { content: "patched" }),
    ]);
    const snapshot = controller.snapshot();
    assert.strictEqual(snapshot.accepted, 1);
    assert.strictEqual(snapshot.expandedChars, "regional contract".length);
    assert.strictEqual(snapshot.managedRetrievalCalls, 3);
    assert.strictEqual(snapshot.records[0]?.id, gapId);
    assert.strictEqual(snapshot.records[0]?.outcome, "resolved");
    assert.deepStrictEqual(snapshot.records[0]?.sources.map((source) => source.path), ["src/regionPolicy.js"]);
  });

  test("rejects a gap when the hinted file was already observed", async () => {
    const controller = createController();
    controller.observeToolResult(
      "workspace.readFile",
      { path: "src/regionPolicy.js" },
      { content: "contract", metadata: { path: "src/regionPolicy.js", sha256: "abc" } },
    );
    const result = await controller.tool.execute(validDeclaration(), toolContext);
    assert.strictEqual(result.metadata?.rejectionCategory, "evidence_present");
  });

  test("uses stable rejection categories for vague, unrelated, unsafe and repeated gaps", async () => {
    const vague = createController();
    const vagueResult = await vague.tool.execute({
      type: "context_gap",
      question: "Contrato?",
      neededFor: "editar",
      hints: ["policy"],
    }, toolContext);
    assert.strictEqual(vagueResult.metadata?.rejectionCategory, "vague_request");

    const unrelated = createController();
    const unrelatedResult = await unrelated.tool.execute({
      type: "context_gap",
      question: "Qual e a previsao meteorologica de amanha?",
      neededFor: "Escolher roupas para uma viagem",
      hints: ["weatherForecast"],
    }, toolContext);
    assert.strictEqual(unrelatedResult.metadata?.rejectionCategory, "unrelated_to_task");

    const unsafe = createController();
    const unsafeResult = await unsafe.tool.execute({
      ...validDeclaration(),
      hints: ["../secret.txt"],
    }, toolContext);
    assert.strictEqual(unsafeResult.metadata?.rejectionCategory, "outside_read_scope");

    const repeated = createController();
    await repeated.tool.execute(validDeclaration(), toolContext);
    const repeatedResult = await repeated.tool.execute(validDeclaration(), toolContext);
    assert.strictEqual(repeatedResult.metadata?.rejectionCategory, "duplicate_without_new_evidence");
    assert.strictEqual(repeated.snapshot().records[1]?.outcome, "repeated");
  });

  test("enforces declaration and expansion budgets", async () => {
    const controller = createContextGapController({
      goal: "Use getRegionalRule while editing src/checkout.js.",
      initialContext: "REFERENCE src/regionPolicy.js#getRegionalRule",
      maxDeclarations: 1,
      host: {
        retrieve: async () => ({ query: "getRegionalRule", candidates: [] }),
      },
    });
    await controller.tool.execute(validDeclaration(), toolContext);
    const result = await controller.tool.execute({
      ...validDeclaration(),
      question: "Quais sao os campos exatos da regra regional?",
    }, toolContext);
    assert.strictEqual(result.metadata?.rejectionCategory, "budget_exhausted");
  });

  test("summarizes evidence timing without retaining observations", () => {
    const trace = summarizeContextEvidenceTrace([
      {
        ...step(0, "workspace.readFile", {
          content: "secret file contents",
          metadata: { path: "src/regionPolicy.js", sha256: "abc" },
        }),
        decision: {
          type: "tool",
          name: "workspace.readFile",
          input: { path: "src/regionPolicy.js" },
        },
      },
      {
        ...step(1, "workspace.applyPatch", { content: "patched" }),
        decision: {
          type: "tool",
          name: "workspace.applyPatch",
          input: { changes: [{ path: "src/checkout.js" }] },
        },
      },
    ]);
    assert.deepStrictEqual(trace[0], {
      index: 0,
      tool: "workspace.readFile",
      query: undefined,
      path: "src/regionPolicy.js",
      paths: undefined,
      sha256: "abc",
      contextGapId: undefined,
      contextGapAccepted: undefined,
      question: undefined,
      neededFor: undefined,
      hints: [],
      isError: false,
    });
    assert.deepStrictEqual(trace[1]?.paths, ["src/checkout.js"]);
    assert.ok(!JSON.stringify(trace).includes("secret file contents"));
  });
});

const toolContext: AgentToolContext = { runId: "experiment-test" };

function createController() {
  return createContextGapController({
    goal: "Use getRegionalRule while editing src/checkout.js.",
    initialContext: "REFERENCE src/regionPolicy.js#getRegionalRule (content not included)",
    host: {
      retrieve: async () => ({
        query: "getRegionalRule",
        operations: [
          { tool: "navbrain.search", query: "getRegionalRule", isError: false },
          { tool: "workspace.searchText", query: "getRegionalRule", isError: false },
          { tool: "workspace.readFile", path: "src/regionPolicy.js", isError: false },
        ],
        candidates: [{
          path: "src/regionPolicy.js",
          sha256: "abc123",
          content: "regional contract",
          startLine: 1,
          endLine: 8,
        }],
      }),
    },
  });
}

function validDeclaration() {
  return {
    type: "context_gap" as const,
    question: "Qual e o contrato retornado por getRegionalRule?",
    neededFor: "Calcular frete regional em src/checkout.js",
    hints: ["getRegionalRule", "src/regionPolicy.js"],
  };
}

function step(
  index: number,
  name: string,
  observation: AgentStep["observation"],
): AgentStep {
  return {
    index,
    decision: { type: "tool", name, input: {} },
    observation,
    startedAt: new Date(0).toISOString(),
    completedAt: new Date(0).toISOString(),
  };
}
