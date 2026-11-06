import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { buildNativeAgentMessages } from "../agent/nativeAgentTurnDriver";
import { NavRunLog } from "../agent/navRunLog";
import { createTerminalTools } from "../agent/tools/terminalTools";
import { AgentStep, AgentTurnRequest } from "../agent/agentTypes";
import { ConversationStore } from "../conversations/conversationStore";
import { SecretStorage } from "../secretStorage";
import { ShadowDocumentProvider } from "../shadow/shadowDocumentProvider";
import { ChatViewProvider } from "../../ui/chatViewProvider";
import { ChatContextProbeTarget } from "./chatContextProbe";
import {
  buildHistory,
  countAllFacts,
  LONG_HISTORY_QUESTION,
  readRepositoryCode,
} from "./longHistoryProbe";

const TURN_TIMEOUT_MS = 300_000;
const HISTORY_CHARS = 190_000;

interface PostedMessage {
  type: string;
  text?: string;
  isBusy?: boolean;
  message?: { role: string; content: string };
  activity?: { runId: string; label: string; detail?: string; status: string };
}

/**
 * The chat from its webview boundary, in the real profile: routing, streaming,
 * condensing and saving all run, and only the pixels are absent.
 */
export async function runChatFlowProbe(
  secretStorage: SecretStorage,
  targets: ChatContextProbeTarget[],
  checkedAt: string,
): Promise<Record<string, unknown>> {
  const code = readRepositoryCode();
  const cells: Array<Record<string, unknown>> = [];

  for (const target of targets) {
    cells.push({
      target: target.model,
      long: await runLongConversation(secretStorage, target, code),
      agent: await runAgentTurn(secretStorage, target),
      guidance: await runGuidanceCell(target),
    });
  }

  return {
    event: "chat-context-probe",
    probe: "chat-flow",
    status: "passed",
    checkedAt,
    terminal: await runTerminalCell(),
    cells,
  };
}

async function runLongConversation(
  secretStorage: SecretStorage,
  target: ChatContextProbeTarget,
  code: string,
): Promise<Record<string, unknown>> {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "nav-chat-flow-"));
  try {
    const seeded = new ConversationStore(rootDir);
    const { id } = await seeded.create("Conversa longa");
    for (const message of buildHistory(HISTORY_CHARS, code, 1)) {
      await seeded.append(id, message);
    }
    await seeded.flush();

    const chat = openChat(secretStorage, rootDir);
    chat.send({ type: "ready" });
    await chat.waitForRestore();
    const first = await chat.turn({
      text: LONG_HISTORY_QUESTION,
      mode: "chat",
      model: { id: target.model, provider: target.profile.provider },
    });
    const second = await chat.turn({
      text: "Responda apenas com o número: qual é o lote máximo de faturas?",
      mode: "chat",
      model: { id: target.model, provider: target.profile.provider },
    });
    await chat.conversations.flush();
    const { messages } = await chat.conversations.read(id);

    return {
      restoredMessages: chat.restoredCount(),
      storedMessages: messages.length,
      firstFacts: countAllFacts(first.answer),
      secondAnswer: first.answer ? second.answer.slice(0, 80) : "",
      first: first.report,
      second: second.report,
    };
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

async function runAgentTurn(
  secretStorage: SecretStorage,
  target: ChatContextProbeTarget,
): Promise<Record<string, unknown>> {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "nav-chat-flow-"));
  try {
    const chat = openChat(secretStorage, rootDir);
    chat.send({ type: "ready" });
    await chat.waitForRestore();
    const { answer, report } = await chat.turn({
      text: "Leia package.json e diga apenas o valor do campo name. Não altere nada.",
      mode: "agent",
      autonomy: "planOnly",
      model: { id: target.model, provider: target.profile.provider },
    });

    return { ...report, answer: answer.slice(0, 120) };
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

/** A broad command surfaced the folder: the model must leave it out. */
async function runGuidanceCell(
  target: ChatContextProbeTarget,
): Promise<Record<string, unknown>> {
  const output = [
    "nav.tmp/2026-11-06T14-29-50-0300_d02a4afe.jsonl:LARANJA aparece aqui",
    "src/fruits.ts:const fruit = 'LARANJA';",
    "nav.tmp/index.json:LARANJA no titulo",
    "docs/menu.md:Suco de LARANJA",
  ].join("\n");
  const step = {
    index: 0,
    decision: {
      type: "tool",
      name: "terminal.run",
      input: { command: "grep", args: ["-rl", "LARANJA", "."] },
      callId: "call-0",
    },
    observation: { content: output },
  } as unknown as AgentStep;
  const request = {
    runId: "guidance",
    goal: "Quais arquivos citam LARANJA? Responda com a lista de caminhos.",
    tools: [],
    steps: [step],
  } as unknown as AgentTurnRequest;
  const response = await (await target.createProvider()).chat({
    messages: buildNativeAgentMessages(request),
  });
  const answer = response.content;

  return {
    mentionsPrivateFolder: /nav\.tmp/i.test(answer),
    listsProjectFiles: /src\/fruits\.ts/.test(answer) &&
      /docs\/menu\.md/.test(answer),
    answer: answer.slice(0, 240),
  };
}

async function runTerminalCell(): Promise<Record<string, unknown>> {
  const [tool] = createTerminalTools();
  const result = await tool.execute(
    { command: "git", args: ["log", "nav.tmp/index.json"] },
    {} as never,
  );

  return { isError: result.isError, content: result.content.slice(0, 140) };
}

function openChat(secretStorage: SecretStorage, rootDir: string) {
  const conversations = new ConversationStore(rootDir);
  const posted: PostedMessage[] = [];
  let receive: (message: unknown) => void = () => undefined;
  const provider = new ChatViewProvider(
    vscode.Uri.file(rootDir),
    secretStorage,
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

  const send = (message: unknown) => receive(message);
  const restoredCount = () =>
    (posted.find((message) => message.type === "replaceMessages") as
      | { messages?: unknown[] }
      | undefined)?.messages?.length ?? 0;

  return {
    conversations,
    send,
    restoredCount,
    waitForRestore: async () => {
      await waitUntil(() =>
        posted.some((message) => message.type === "setBusy")
      );
    },
    turn: async (message: Record<string, unknown>) => {
      const start = posted.length;
      const startedAt = Date.now();
      send({ type: "sendMessage", ...message });
      await waitUntil(() => {
        const current = posted.slice(start);
        const started = current.findIndex((item) =>
          item.type === "setBusy" && item.isBusy
        );
        return started >= 0 && current.slice(started).some((item) =>
          item.type === "setBusy" && !item.isBusy
        );
      });
      const current = posted.slice(start);
      const activities = current.flatMap((item) =>
        item.activity ? [item.activity] : []
      );
      const assistant = current.filter((item) =>
        item.type === "appendMessage" && item.message?.role === "assistant"
      );

      return {
        answer: assistant[assistant.length - 1]?.message?.content ?? "",
        report: {
          ms: Date.now() - startedAt,
          streamUpdates: current.filter((item) => item.type === "streamText")
            .length,
          activityRuns: new Set(activities.map((item) => item.runId)).size,
          progressEvents: activities.filter((item) =>
            item.label.startsWith("Modelo respondendo")
          ).length,
          contextDetails: [...new Set(activities.flatMap((item) =>
            item.detail && /[Cc]ontexto|[Cc]ondens/.test(item.detail)
              ? [item.detail]
              : []
          ))],
          failed: activities
            .filter((item) => item.status === "failed")
            .map((item) => `${item.label}: ${item.detail ?? ""}`.slice(0, 200)),
        },
      };
    },
  };
}

async function waitUntil(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + TURN_TIMEOUT_MS;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error("Chat flow probe timed out.");
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
