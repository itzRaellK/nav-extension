import * as assert from "assert";

import {
  composeConversationModelContext,
  getCondenserRepositoryReferences,
  getRepositoryContextPolicy,
} from "../core/context/conversationModelContext";
import { TranslatedContext } from "../core/context/contextTypes";

const references = "[ctx.repoMap.v1] RepoMap\n- src/cart/total.mjs";
const translated: TranslatedContext = {
  schemaVersion: 1,
  currentGoal: "Fix the cart total",
  userInstructions: [],
  assistantCommitments: [],
  constraints: [],
  confirmedFacts: [],
  decisions: [],
  references: [{
    sourceId: "ctx.repoMap.v1",
    summary: "Provides information about the repository structure.",
  }],
  recentChanges: [],
  openQuestions: [],
  suggestedNextStep: "",
};

suite("Conversation model context", () => {
  test("passes repository references through on agent turns only", () => {
    assert.strictEqual(getRepositoryContextPolicy("agent"), "passthrough");
    assert.strictEqual(getRepositoryContextPolicy("chat"), "condense");
    assert.strictEqual(getRepositoryContextPolicy("shadow"), "condense");
  });

  test("keeps repository references away from the condenser under passthrough", () => {
    assert.strictEqual(
      getCondenserRepositoryReferences("passthrough", references),
      undefined,
    );
    assert.strictEqual(
      getCondenserRepositoryReferences("condense", references),
      references,
    );
    assert.strictEqual(getCondenserRepositoryReferences("condense", ""), undefined);
  });

  test("keeps the literal RepoMap next to condensed history for the agent", () => {
    const context = composeConversationModelContext({
      policy: "passthrough",
      translatedContext: translated,
      repositoryReferences: references,
      condensed: true,
    });

    assert.ok(context?.includes("Nav translated context"));
    assert.ok(context?.includes("src/cart/total.mjs"));
  });

  test("lets a condensed context replace the references in chat", () => {
    const context = composeConversationModelContext({
      policy: "condense",
      translatedContext: translated,
      repositoryReferences: references,
      condensed: true,
    });

    assert.ok(context?.includes("Nav translated context"));
    assert.ok(!context?.includes("src/cart/total.mjs"));
  });

  test("falls back to the literal references when nothing was condensed", () => {
    assert.strictEqual(
      composeConversationModelContext({
        policy: "condense",
        repositoryReferences: references,
        condensed: false,
      }),
      references,
    );
    assert.strictEqual(
      composeConversationModelContext({ policy: "passthrough", condensed: false }),
      undefined,
    );
  });

  test("Chat and Shadow condense only references too large for the window", () => {
    const fits = { referenceChars: 4_000, contextWindow: 8_192 };
    const tooLarge = { referenceChars: 60_000, contextWindow: 8_192 };

    assert.strictEqual(getRepositoryContextPolicy("chat", fits), "passthrough");
    assert.strictEqual(getRepositoryContextPolicy("shadow", fits), "passthrough");
    assert.strictEqual(getRepositoryContextPolicy("chat", tooLarge), "condense");
    assert.strictEqual(getRepositoryContextPolicy("agent", tooLarge), "passthrough");
  });
});
