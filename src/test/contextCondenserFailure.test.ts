import * as assert from "assert";
import { createAIProviderError } from "../providers/aiProvider";
import { classifyContextCondenserFailure, formatContextCondenserFailure } from "../core/context/contextCondenserFailure";
import { buildContextCompositionDiagnostic, formatContextCompositionDiagnostic } from "../core/context/contextSources";

suite("Context condenser failure evidence", () => {
  test("distinguishes invalid responses from provider failures without exposing response content", () => {
    assert.strictEqual(classifyContextCondenserFailure(new SyntaxError("private response text")), "invalid_output");
    assert.strictEqual(classifyContextCondenserFailure(new Error("Context condenser omitted currentGoal.")), "invalid_output");
    for (const category of ["timeout", "network", "auth", "rate_limit", "empty_response"] as const) {
      assert.strictEqual(classifyContextCondenserFailure(createAIProviderError({ category, message: "private response text" })), category);
    }
    assert.strictEqual(classifyContextCondenserFailure(new Error("private response text")), "unknown");
    assert.doesNotMatch(formatContextCondenserFailure("invalid_output"), /private/);
    assert.match(formatContextCondenserFailure("network"), /conexão/);
    assert.match(formatContextCondenserFailure(), /não classificada/);
  });

  test("carries fallback category into structural context diagnostics", () => {
    const diagnostic = buildContextCompositionDiagnostic({ sources: [], preparation: {
      recentMessages: [], strategy: "literal", reason: "fallback-error", failure: "invalid_output",
    } });
    assert.strictEqual(diagnostic.failure, "invalid_output");
    assert.match(formatContextCompositionDiagnostic(diagnostic), /failure=invalid_output/);
  });
});
