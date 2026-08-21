import * as assert from "assert";
import { ConversationPerformanceTrace } from "../core/performance/conversationPerformance";

suite("Conversation performance trace", () => {
  test("records cumulative provider-agnostic stage timings", () => {
    let now = 100;
    const trace = new ConversationPerformanceTrace("run-1", () => now);

    trace.start("routing");
    now = 112.34;
    assert.strictEqual(trace.finishStage("routing"), 12.3);

    trace.start("context");
    now = 120;
    trace.finishStage("context");
    trace.start("context");
    now = 127.89;
    trace.finishStage("context");

    now = 150;
    const snapshot = trace.finish("completed", {
      provider: "ollama",
      contextStrategy: "literal",
    });

    assert.deepStrictEqual(snapshot, {
      runId: "run-1",
      status: "completed",
      totalMs: 50,
      stages: {
        routing: 12.3,
        context: 15.5,
      },
      metadata: {
        provider: "ollama",
        contextStrategy: "literal",
      },
    });
  });

  test("closes an active stage when the run fails", () => {
    let now = 0;
    const trace = new ConversationPerformanceTrace("run-2", () => now);

    trace.start("inference");
    now = 25;
    const snapshot = trace.finish("failed");

    assert.strictEqual(snapshot.totalMs, 25);
    assert.strictEqual(snapshot.stages.inference, 25);
  });
});
