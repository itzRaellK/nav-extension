import * as assert from "assert";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import {
  ConversationStore,
  createConversationId,
  toConversationTitle,
} from "../core/conversations/conversationStore";

suite("Conversation store", () => {
  let rootDir: string;

  setup(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "nav-conversations-"));
  });

  teardown(async () => {
    await fs.rm(rootDir, { recursive: true, force: true });
  });

  test("keeps messages in order across store instances", async () => {
    const store = new ConversationStore(rootDir);
    const { id } = await store.create("Use a porta 48213");

    await Promise.all([
      store.append(id, { role: "user", content: "Use a porta 48213" }),
      store.append(id, { role: "assistant", content: "Certo.", model: "m" }),
    ]);

    const reopened = await new ConversationStore(rootDir).read(id);

    assert.strictEqual(reopened.info.title, "Use a porta 48213");
    assert.strictEqual(reopened.info.messageCount, 2);
    assert.deepStrictEqual(
      reopened.messages.map(({ role, content, model }) => [role, content, model]),
      [
        ["user", "Use a porta 48213", undefined],
        ["assistant", "Certo.", "m"],
      ],
    );
  });

  test("survives a line left unfinished by a crash", async () => {
    const store = new ConversationStore(rootDir);
    const { id } = await store.create("Oi");
    await store.append(id, { role: "user", content: "Oi" });
    await fs.appendFile(
      path.join(rootDir, `${id}.jsonl`),
      '{"type":"message","seq":2,"role":"assist',
    );

    const { messages, info } = await new ConversationStore(rootDir).read(id);

    assert.deepStrictEqual(messages.map((message) => message.content), ["Oi"]);
    assert.strictEqual(info.messageCount, 1);
  });

  test("rebuilds a lost index from the conversation files", async () => {
    const store = new ConversationStore(rootDir);
    const { id } = await store.create("Original");
    await store.append(id, { role: "user", content: "Original" });
    await store.rename(id, "Renomeada");
    await fs.rm(path.join(rootDir, "index.json"));

    const [info] = await new ConversationStore(rootDir).list();

    assert.strictEqual(info.id, id);
    assert.strictEqual(info.title, "Renomeada");
    assert.strictEqual(info.messageCount, 1);
  });

  test("lists the most recently updated conversation first", async () => {
    const store = new ConversationStore(rootDir);
    const first = await store.create("Primeira");
    const second = await store.create("Segunda");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await store.append(first.id, { role: "user", content: "Mais uma" });

    const listed = await store.list();

    assert.deepStrictEqual(listed.map((info) => info.id), [first.id, second.id]);
  });

  test("deleting removes the file and the entry", async () => {
    const store = new ConversationStore(rootDir);
    const { id } = await store.create("Apagar");

    await store.delete(id);

    assert.deepStrictEqual(await store.list(), []);
    assert.deepStrictEqual(
      (await fs.readdir(rootDir)).sort(),
      [".gitignore", "index.json"],
    );
    await assert.rejects(store.read(id), /not found/);
  });

  test("refuses an id that is not a conversation id", async () => {
    const store = new ConversationStore(rootDir);

    await assert.rejects(store.delete("../index"), /Invalid conversation id/);
  });

  test("names each file after a timestamptz and an id", async () => {
    const store = new ConversationStore(rootDir);
    const { id } = await store.create("Oi");

    assert.match(id, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[+-]\d{4}_[0-9a-f]{8}$/);
    assert.ok((await fs.readdir(rootDir)).includes(`${id}.jsonl`));
  });

  test("writes the local offset into the id", () => {
    const date = new Date(2026, 10, 6, 15, 4, 5);
    const offset = -date.getTimezoneOffset();
    const sign = offset < 0 ? "-" : "+";
    const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
    const minutes = String(Math.abs(offset) % 60).padStart(2, "0");

    assert.ok(
      createConversationId(date).startsWith(
        `2026-11-06T15-04-05${sign}${hours}${minutes}_`,
      ),
    );
  });

  test("keeps the folder out of Git and leaves its ignore file alone", async () => {
    const ignorePath = path.join(rootDir, ".gitignore");
    await new ConversationStore(rootDir).create("Oi");

    assert.match(await fs.readFile(ignorePath, "utf8"), /^\*$/m);

    await fs.writeFile(ignorePath, "custom\n");
    await new ConversationStore(rootDir).create("Outra");

    assert.strictEqual(await fs.readFile(ignorePath, "utf8"), "custom\n");
  });

  test("makes short single-line titles", () => {
    assert.strictEqual(toConversationTitle("  a\n  b "), "a b");
    assert.strictEqual(toConversationTitle("   "), "Nova conversa");
    assert.strictEqual(toConversationTitle("x".repeat(80)), `${"x".repeat(59)}…`);
  });
});
