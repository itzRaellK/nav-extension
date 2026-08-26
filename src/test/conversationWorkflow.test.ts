import * as assert from "assert";
import {
  resolveConversationWorkflow,
  resolveRoutedIntent,
} from "../core/conversationWorkflow";
import { parseConversationModeHint } from "../core/conversationModeHints";

suite("Conversation workflow", () => {
  test("routes repository tool requests to Agent in Auto mode", () => {
    const intent = "agent";

    assert.strictEqual(intent, "agent");
    assert.strictEqual(resolveRoutedIntent("auto", intent), "agent");
    assert.strictEqual(resolveConversationWorkflow("auto", intent), "agent");
  });

  test("keeps conversational intents in Chat when mode is Auto", () => {
    assert.strictEqual(resolveConversationWorkflow("auto", "chat"), "chat");
    assert.strictEqual(resolveConversationWorkflow("auto", "coder"), "chat");
    assert.strictEqual(resolveConversationWorkflow("auto", "review"), "chat");
  });

  test("manual modes override automatic workflow selection", () => {
    assert.strictEqual(resolveRoutedIntent("chat", "agent"), "chat");
    assert.strictEqual(resolveConversationWorkflow("chat", "agent"), "chat");
    assert.strictEqual(resolveRoutedIntent("agent", "chat"), "agent");
    assert.strictEqual(resolveConversationWorkflow("agent", "chat"), "agent");
  });

  test("shadow mode uses a read-only shadow workflow", () => {
    assert.strictEqual(resolveRoutedIntent("shadow", "agent"), "shadow");
    assert.strictEqual(resolveRoutedIntent("shadow", "review"), "shadow");
    assert.strictEqual(resolveConversationWorkflow("shadow", "shadow"), "shadow");
  });

  test("extracts shadow delivery hints before intent routing", () => {
    const hint = parseConversationModeHint(
      "Crie um botao reutilizavel. Modo shadwo",
    );

    assert.strictEqual(hint.mode, "shadow");
    assert.strictEqual(hint.content, "Crie um botao reutilizavel.");
  });
});
