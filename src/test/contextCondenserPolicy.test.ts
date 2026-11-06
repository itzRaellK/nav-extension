import * as assert from "assert";
import {
  decideContextCondensation,
  getHistoryCondensationThreshold,
} from "../core/context/contextCondenserPolicy";
import { selectUncoveredMessages } from "../core/context/contextCondenserText";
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

  test("can defer repository-only condensation for a bounded agent prompt", () => {
    const decision = decideContextCondensation(
      {
        messages: [{ role: "user", content: "Inspect the current project" }],
        repositoryReferences: "Repository map: src/extension.ts",
      },
      6,
      { ignoreRepositoryEvidence: true },
    );

    assert.strictEqual(decision.shouldCondense, false);
    assert.strictEqual(decision.reason, "literal-history-sufficient");
  });

  test("still condenses overflowing history when repository evidence is deferred", () => {
    const decision = decideContextCondensation(
      {
        messages: Array.from({ length: 8 }, (_, index) => ({
          role: index % 2 ? "assistant" as const : "user" as const,
          content: `Message ${index}`,
        })),
        repositoryReferences: "Repository map: src/extension.ts",
      },
      6,
      { ignoreRepositoryEvidence: true },
    );

    assert.strictEqual(decision.shouldCondense, true);
    assert.strictEqual(decision.reason, "history-overflow");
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

  test("condenses by size when the answering model's window is known", () => {
    const history = (chars: number) => Array.from({ length: 10 }, (_, index) => ({
      role: index % 2 ? "assistant" as const : "user" as const,
      content: "x".repeat(chars / 10),
    }));

    assert.strictEqual(getHistoryCondensationThreshold(64_000), 51_200);
    assert.strictEqual(getHistoryCondensationThreshold(1_048_576), 60_000);
    assert.strictEqual(
      decideContextCondensation(
        { messages: history(150_000), contextWindow: 64_000 },
        6,
      ).shouldCondense,
      false,
    );
    assert.strictEqual(
      decideContextCondensation(
        { messages: history(160_000), contextWindow: 64_000 },
        6,
      ).reason,
      "history-overflow",
    );
  });

  test("counts only what the last summary does not cover", () => {
    const messages = Array.from({ length: 10 }, () => ({
      role: "user" as const,
      content: "x".repeat(20_000),
    }));

    const decision = decideContextCondensation({
      messages,
      previousContext: {} as never,
      previousContextMessageCount: 9,
      contextWindow: 64_000,
    }, 6);

    assert.strictEqual(decision.shouldCondense, false);
  });

  test("keeps every message a summary does not cover", () => {
    const messages = Array.from({ length: 20 }, (_, index) => ({
      role: "user" as const,
      content: String(index),
    }));
    const start = (covered: number) =>
      selectUncoveredMessages(messages, covered, 6)[0].content;

    assert.strictEqual(start(0), "0");
    assert.strictEqual(start(8), "8");
    assert.strictEqual(start(19), "14");
  });
});
