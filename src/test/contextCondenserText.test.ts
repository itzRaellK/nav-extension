import * as assert from "assert";
import { AIMessage } from "../providers/aiProvider";
import {
  buildContextCondenserMessages,
  parseTranslatedContext,
  selectRecentMessages,
} from "../core/context/contextCondenserText";

suite("Context condenser text", () => {
  test("preserves the configured number of recent messages", () => {
    const messages: AIMessage[] = [
      { role: "user", content: "first" },
      { role: "assistant", content: "second" },
      { role: "user", content: "third" },
    ];

    assert.deepStrictEqual(selectRecentMessages(messages, 2), [
      { role: "assistant", content: "second" },
      { role: "user", content: "third" },
    ]);
  });

  test("builds a condenser request with conversation and repository evidence", () => {
    const request = buildContextCondenserMessages(
      [
        { role: "user", content: "Update the router" },
        { role: "assistant", content: "I will inspect it first" },
      ],
      "Context 1: src/core/modelRouter.ts:1-20",
      undefined,
      8_000,
    );

    assert.strictEqual(request.length, 2);
    assert.strictEqual(request[0].role, "system");
    assert.match(request[0].content, /do not answer the user/i);
    assert.match(request[1].content, /Update the router/);
    assert.match(request[1].content, /modelRouter\.ts/);
  });

  test("parses structured JSON even when the model wraps it in a fence", () => {
    const translated = parseTranslatedContext(`\n\`\`\`json\n{
      "schemaVersion": 1,
      "currentGoal": "Implement context condensation",
      "userInstructions": ["Keep recent messages literal"],
      "assistantCommitments": [],
      "constraints": [],
      "confirmedFacts": [],
      "decisions": [],
      "references": [
        { "sourceId": "Context 1", "summary": "Router implementation" }
      ],
      "recentChanges": [],
      "openQuestions": [],
      "suggestedNextStep": "Add tests"
    }\n\`\`\`\n`);

    assert.strictEqual(translated.schemaVersion, 1);
    assert.strictEqual(translated.currentGoal, "Implement context condensation");
    assert.deepStrictEqual(translated.references, [
      { sourceId: "Context 1", summary: "Router implementation" },
    ]);
  });

  test("rejects condenser output without a current goal", () => {
    assert.throws(
      () => parseTranslatedContext('{"schemaVersion":1}'),
      /omitted currentGoal/,
    );
  });
});
