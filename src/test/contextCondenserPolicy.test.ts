import * as assert from "assert";
import { decideContextCondensation } from "../core/context/contextCondenserPolicy";
import { TranslatedContext } from "../core/context/contextTypes";

suite("Context condenser policy", () => {
  test("keeps short conversation history literal", () => {
    const decision = decideContextCondensation(
      {
        messages: [{ role: "user", content: "Eae" }],
      },
      6,
    );

    assert.deepStrictEqual(decision, {
      shouldCondense: false,
      reason: "literal-history-sufficient",
    });
  });

  test("condenses when literal history exceeds its configured window", () => {
    const decision = decideContextCondensation(
      {
        messages: Array.from({ length: 7 }, (_, index) => ({
          role: index % 2 ? "assistant" as const : "user" as const,
          content: `Message ${index + 1}`,
        })),
      },
      6,
    );

    assert.strictEqual(decision.shouldCondense, true);
    assert.strictEqual(decision.reason, "history-overflow");
  });

  test("condenses repository evidence even in the first turn", () => {
    const decision = decideContextCondensation(
      {
        messages: [{ role: "user", content: "Explique este arquivo" }],
        repositoryReferences: "Context 1: src/extension.ts",
      },
      6,
    );

    assert.strictEqual(decision.shouldCondense, true);
    assert.strictEqual(decision.reason, "repository-evidence");
  });

  test("updates an existing translated context", () => {
    const previousContext: TranslatedContext = {
      schemaVersion: 1,
      currentGoal: "Improve performance",
      userInstructions: [],
      assistantCommitments: [],
      constraints: [],
      confirmedFacts: [],
      decisions: [],
      references: [],
      recentChanges: [],
      openQuestions: [],
    };
    const decision = decideContextCondensation(
      {
        messages: [{ role: "user", content: "Continue" }],
        previousContext,
      },
      6,
    );

    assert.strictEqual(decision.shouldCondense, true);
    assert.strictEqual(decision.reason, "previous-context");
  });

  test("reuses translated context while uncovered messages stay literal", () => {
    const previousContext: TranslatedContext = {
      schemaVersion: 1,
      currentGoal: "Improve performance",
      userInstructions: [],
      assistantCommitments: [],
      constraints: [],
      confirmedFacts: [],
      decisions: [],
      references: [],
      recentChanges: [],
      openQuestions: [],
    };
    const decision = decideContextCondensation(
      {
        messages: Array.from({ length: 8 }, (_, index) => ({
          role: index % 2 ? "assistant" as const : "user" as const,
          content: `Message ${index + 1}`,
        })),
        previousContext,
        previousContextMessageCount: 4,
      },
      6,
    );

    assert.deepStrictEqual(decision, {
      shouldCondense: false,
      reason: "literal-history-sufficient",
    });
  });
});
