import * as assert from "assert";
import {
  resolveConversationWorkflow,
  resolveRoutedIntent,
} from "../core/conversationWorkflow";
import { ModelRouter } from "../core/modelRouter";

suite("Conversation workflow", () => {
  test("routes repository tool requests to Agent in Auto mode", () => {
    const intent = new ModelRouter().detectIntent(
      "Use as ferramentas do workspace. Leia o package.json.",
    );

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
});
