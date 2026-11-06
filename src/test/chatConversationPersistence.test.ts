import * as assert from "assert";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { NavRunLog } from "../core/agent/navRunLog";
import { ConversationStore } from "../core/conversations/conversationStore";
import { SecretStorage } from "../core/secretStorage";
import { ChatViewProvider } from "../ui/chatViewProvider";
import { ShadowDocumentProvider } from "../core/shadow/shadowDocumentProvider";

interface PostedMessage {
  type: string;
  messages?: Array<{ role: string; content: string }>;
}

function openChat(rootDir: string) {
  const conversations = new ConversationStore(rootDir);
  const posted: PostedMessage[] = [];
  let receive: (message: unknown) => void = () => undefined;
  const provider = new ChatViewProvider(
    vscode.Uri.file(rootDir),
    {} as SecretStorage,
    vscode.Uri.file(rootDir),
    new ShadowDocumentProvider(),
    new NavRunLog(path.join(rootDir, "runs.jsonl")),
    conversations,
  );
  provider.resolveWebviewView({
    webview: {
      options: {},
      html: "",
      cspSource: "",
      asWebviewUri: (uri: vscode.Uri) => uri,
      onDidReceiveMessage: (listener: (message: unknown) => void) => {
        receive = listener;
      },
      postMessage: async (message: PostedMessage) => {
        posted.push(message);
        return true;
      },
    },
  } as unknown as vscode.WebviewView);

  const lastShown = () =>
    posted
      .filter((message) => message.type === "replaceMessages")
      .at(-1)?.messages?.map((message) => message.content);
  const waitForShown = async (expected: string[]) => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (JSON.stringify(lastShown()) === JSON.stringify(expected)) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepStrictEqual(lastShown(), expected);
  };

  return {
    provider,
    conversations,
    send: (message: unknown) => receive(message),
    waitForShown,
  };
}

async function seed(
  store: ConversationStore,
  content: string,
): Promise<string> {
  const { id } = await store.create(content);
  await store.append(id, { role: "user", content });

  return id;
}

suite("Chat conversation persistence", () => {
  let rootDir: string;

  setup(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "nav-chat-history-"));
  });

  teardown(async () => {
    await fs.rm(rootDir, { recursive: true, force: true });
  });

  test("reopens the latest conversation when the chat starts", async () => {
    const store = new ConversationStore(rootDir);
    await seed(store, "Antiga");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await seed(store, "Recente");

    const chat = openChat(rootDir);
    chat.send({ type: "ready" });

    await chat.waitForShown(["Recente"]);
  });

  test("a new chat stays empty after the view reloads", async () => {
    await seed(new ConversationStore(rootDir), "Antiga");

    const chat = openChat(rootDir);
    chat.provider.startNewChat();
    chat.send({ type: "ready" });

    await chat.waitForShown([]);
  });

  test("opens a chosen conversation and continues in it", async () => {
    const store = new ConversationStore(rootDir);
    const first = await seed(store, "Primeira");
    await seed(store, "Segunda");

    const chat = openChat(rootDir);
    await chat.provider.openConversation(first);
    await chat.waitForShown(["Primeira"]);

    chat.send({ type: "sendMessage", text: "Continuação" });
    for (let attempt = 0; attempt < 200; attempt += 1) {
      await chat.conversations.flush();
      const { messages } = await chat.conversations.read(first);
      if (messages.length > 1) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const { messages } = await chat.conversations.read(first);
    assert.strictEqual(messages[1].content, "Continuação");
  });

  test("deleting the open conversation leaves an empty chat", async () => {
    const id = await seed(new ConversationStore(rootDir), "Apagar");

    const chat = openChat(rootDir);
    await chat.provider.openConversation(id);
    await chat.waitForShown(["Apagar"]);
    await chat.provider.deleteConversation(id);

    await chat.waitForShown([]);
    assert.deepStrictEqual(await chat.provider.listConversations(), []);
  });
});
