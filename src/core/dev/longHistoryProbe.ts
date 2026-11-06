import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { AIMessage } from "../../providers/aiProvider";
import {
  buildContextCondenserProfile,
  ContextCondenser,
  formatTranslatedContext,
} from "../context/contextCondenser";
import { ContextCondenserAttemptRecord } from "../context/contextCondenserLog";
import { TranslatedContext } from "../context/contextTypes";
import {
  buildContextCondenserMessages,
  parseTranslatedContext,
  selectRecentMessages,
} from "../context/contextCondenserText";
import { resolveModelContextWindow } from "../modelContextWindow";
import { SecretStorage } from "../secretStorage";
import { ChatContextProbeTarget } from "./chatContextProbe";

type LongHistoryArm = "literal" | "gemma-summary" | "clip-replies";

const ARMS: LongHistoryArm[] = ["literal", "gemma-summary", "clip-replies"];
const HISTORY_CHARS = [8_000, 25_000, 100_000, 190_000];
const CLIPPED_REPLY_CHARS = 500;
const MAX_INPUT_CHARS = 200_000;
const ROLLING_HISTORY_CHARS = 700_000;
const ROLLING_TURNS = 12;
// Reasoning models spend this budget before any visible output.
const SUMMARY_OUTPUT_TOKENS = 16_384;

/** Each fact is stated once, by the user, in the old part of the conversation. */
const FACTS: Array<{ question: string; value: string; statement: string }> = [
  { question: "staging server port", value: "48213", statement: "Decisão: o servidor de homologação usa a porta 48213." },
  { question: "reconciliation entry file", value: "src/billing/ledgerSync.ts", statement: "O ponto de entrada da conciliação é src/billing/ledgerSync.ts." },
  { question: "table that must never change", value: "invoices_legacy", statement: "Regra: nunca altere a tabela invoices_legacy." },
  { question: "webhook timeout in ms", value: "7350", statement: "Combinamos timeout de 7350 ms no webhook." },
  { question: "delivery branch", value: "release/orion-14", statement: "Toda entrega desta fase vai para a branch release/orion-14." },
  { question: "function to rewrite", value: "reconcileInvoiceBatch", statement: "A função que deve ser reescrita é reconcileInvoiceBatch." },
  { question: "rollout flag", value: "ENABLE_SHADOW_LEDGER", statement: "O rollout fica atrás da flag ENABLE_SHADOW_LEDGER." },
  { question: "pilot customer", value: "Polaris Freight", statement: "O piloto é com o cliente Polaris Freight." },
  { question: "Node version pinned in CI", value: "22.14.1", statement: "Fixe o Node em 22.14.1 no CI." },
  { question: "maximum batch size", value: "1875", statement: "O lote máximo é de 1875 faturas." },
  { question: "dependency to remove", value: "fast-xml-parser", statement: "Não adicione fast-xml-parser; decidimos remover essa dependência." },
  { question: "cutover date", value: "2027-03-19", statement: "A data de corte combinada é 2027-03-19." },
];

/** Said by the assistant at the end of a long reply, where clipping cuts. */
const REPLY_FACTS: typeof FACTS = [
  { question: "root cause of the duplicate invoices", value: "idempotency_key", statement: "Achado: a causa das faturas duplicadas é a coluna idempotency_key sem índice único." },
  { question: "command that reproduces the failure", value: "npm run replay:ledger", statement: "Achado: a falha se reproduz com npm run replay:ledger." },
  { question: "file where the retry bug lives", value: "src/billing/retryQueue.ts", statement: "Achado: o erro de retentativa está em src/billing/retryQueue.ts." },
  { question: "measured p95 latency in ms", value: "1284", statement: "Achado: medi p95 de 1284 ms no ambiente de homologação." },
];

const BASE_PROMPT =
  "You are Nav, an AI programming assistant inside VS Code. Answer from the conversation; if a value is not there, reply unknown for it.";

export const LONG_HISTORY_QUESTION = [
  "Give the exact value of each item, one per line. Reply unknown when the conversation does not state it.",
  ...[...FACTS, ...REPLY_FACTS].map((fact, index) => `${index + 1}. ${fact.question}`),
].join("\n");

/**
 * Whether an old user decision survives until a strong model needs it. Only a
 * model answering from the prepared context can show that: a summary can pass
 * its own validation and still replace the turn that held the fact.
 */
export async function runLongHistoryProbe(
  secretStorage: SecretStorage,
  targets: ChatContextProbeTarget[],
  repetitions: number,
  checkedAt: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const code = readRepositoryCode();
  const cells: Array<Record<string, unknown>> = [];

  for (const target of targets) {
    for (const historyChars of HISTORY_CHARS) {
      for (let repetition = 1; repetition <= repetitions; repetition += 1) {
        const history = buildHistory(historyChars, code, repetition);
        for (const arm of ARMS) {
          cells.push(await runCell(
            secretStorage,
            target,
            arm,
            history,
            historyChars,
            repetition,
            signal,
          ));
        }
      }
    }
  }

  return {
    event: "chat-context-probe",
    probe: "long-history",
    status: "passed",
    checkedAt,
    repetitions,
    facts: FACTS.length,
    cells,
  };
}

async function runCell(
  secretStorage: SecretStorage,
  target: ChatContextProbeTarget,
  arm: LongHistoryArm,
  history: AIMessage[],
  historyChars: number,
  repetition: number,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const startedAt = Date.now();
  const report: Record<string, unknown> = {
    target: `${target.provider}:${target.model}`,
    arm,
    historyChars,
    repetition,
  };
  let system = BASE_PROMPT;
  let conversation = history;

  if (arm === "clip-replies") {
    conversation = clipReplies(history);
  }
  if (arm === "gemma-summary") {
    const records: ContextCondenserAttemptRecord[] = [];
    const condenser = new ContextCondenser(
      secretStorage,
      (record) => records.push(record),
    );
    const preparation = await condenser
      .prepare({ messages: history, signal })
      .catch(() => undefined);
    const record = records[records.length - 1];
    report.summaryOutcome = record?.outcome;
    report.summaryReason = record?.reason;
    report.summaryContextWindow = record?.contextWindow;
    report.summaryMaxOutputTokens = record?.maxOutputTokens;
    report.summaryInputTokens = record?.inputTokens;
    report.summaryMs = Date.now() - startedAt;
    report.summaryError = record?.failureMessage?.slice(0, 200);
    if (preparation?.preparedContext) {
      const context = preparation.preparedContext;
      system = `${BASE_PROMPT}\n\n${formatTranslatedContext(context.translatedContext)}`;
      conversation = context.recentMessages;
      report.summaryChars = system.length - BASE_PROMPT.length;
    }
    // A failed summary sends the whole history, as the chat does.
  }

  try {
    const provider = await target.createProvider();
    const inferenceStartedAt = Date.now();
    const response = await provider.chat({
      messages: [
        { role: "system", content: system },
        ...conversation,
        { role: "user", content: LONG_HISTORY_QUESTION },
      ],
      signal,
    });
    const answer = response.content.toLowerCase();

    return {
      ...report,
      factsCorrect: countFacts(FACTS, answer),
      replyFactsCorrect: countFacts(REPLY_FACTS, answer),
      answerChars: response.content.length,
      inputTokens: response.usage?.inputTokens,
      inferenceMs: Date.now() - inferenceStartedAt,
      totalMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      ...report,
      factsCorrect: 0,
      error: error instanceof Error ? error.message.slice(0, 300) : "unknown",
      totalMs: Date.now() - startedAt,
    };
  }
}

/**
 * Each listed model condenses with the production prompt and validator, and
 * the first model answers every arm, so a difference comes from the summary.
 */
export async function runCloudCondenserProbe(
  targets: ChatContextProbeTarget[],
  repetitions: number,
  checkedAt: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const code = readRepositoryCode();
  const answerer = targets[0];
  const cells: Array<Record<string, unknown>> = [];

  for (const historyChars of HISTORY_CHARS) {
    for (let repetition = 1; repetition <= repetitions; repetition += 1) {
      const history = buildHistory(historyChars, code, repetition);
      const shared = { historyChars, repetition };
      cells.push({
        ...shared,
        arm: "literal",
        ...await ask(answerer, BASE_PROMPT, history, signal),
      });
      cells.push({
        ...shared,
        arm: "clip-replies",
        ...await ask(answerer, BASE_PROMPT, clipReplies(history), signal),
      });
      for (const condenser of targets) {
        const summary = await summarize(condenser, history, signal);
        cells.push({
          ...shared,
          arm: `summary:${condenser.model}`,
          ...summary.report,
          ...await ask(
            answerer,
            summary.context
              ? `${BASE_PROMPT}\n\n${summary.context}`
              : BASE_PROMPT,
            summary.context ? selectRecentMessages(history, 6) : history,
            signal,
          ),
        });
      }
    }
  }

  return {
    event: "chat-context-probe",
    probe: "cloud-condenser",
    status: "passed",
    checkedAt,
    repetitions,
    userFacts: FACTS.length,
    replyFacts: REPLY_FACTS.length,
    answerer: answerer.model,
    cells,
  };
}

/**
 * A long conversation condensed several times by the configured condenser:
 * each summary carries the previous one, so a fact has to survive every round.
 */
export async function runRollingCondenserProbe(
  secretStorage: SecretStorage,
  targets: ChatContextProbeTarget[],
  repetitions: number,
  checkedAt: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const code = readRepositoryCode();
  const answerer = targets[0];
  const contextWindow = resolveModelContextWindow(answerer.profile).contextWindow;
  const cells: Array<Record<string, unknown>> = [];

  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    const history = buildHistory(ROLLING_HISTORY_CHARS, code, repetition);
    const records: ContextCondenserAttemptRecord[] = [];
    const condenser = new ContextCondenser(
      secretStorage,
      (record) => records.push(record),
    );
    let previousContext: TranslatedContext | undefined;
    let previousContextMessageCount = 0;
    let recent = history;
    let rounds = 0;
    const batch = Math.ceil(history.length / ROLLING_TURNS);

    for (let end = batch; ; end = Math.min(end + batch, history.length)) {
      const preparation = await condenser.prepare({
        messages: history.slice(0, end),
        previousContext,
        previousContextMessageCount,
        contextWindow,
        signal,
      });
      recent = preparation.recentMessages;
      if (preparation.preparedContext) {
        previousContext = preparation.preparedContext.translatedContext;
        previousContextMessageCount = end;
        rounds += 1;
      }
      if (end === history.length) {
        break;
      }
    }

    cells.push({
      repetition,
      rounds,
      contextWindow,
      attempts: records.map(({ outcome, inputChars, durationMs, reason }) => ({
        outcome,
        inputChars,
        durationMs,
        reason,
      })),
      ...await ask(
        answerer,
        previousContext
          ? `${BASE_PROMPT}\n\n${formatTranslatedContext(previousContext)}`
          : BASE_PROMPT,
        recent,
        signal,
      ),
    });
  }

  return {
    event: "chat-context-probe",
    probe: "rolling-condenser",
    status: "passed",
    checkedAt,
    repetitions,
    answerer: answerer.model,
    userFacts: FACTS.length,
    replyFacts: REPLY_FACTS.length,
    cells,
  };
}

async function summarize(
  target: ChatContextProbeTarget,
  history: AIMessage[],
  signal: AbortSignal,
): Promise<{ context?: string; report: Record<string, unknown> }> {
  const startedAt = Date.now();
  const profile = buildContextCondenserProfile(target.profile, {
    enabled: true,
    recentMessageCount: 6,
    maxInputChars: MAX_INPUT_CHARS,
    maxOutputTokens: SUMMARY_OUTPUT_TOKENS,
    temperature: 0.2,
    keepAlive: "0",
  });
  let raw: string | undefined;
  try {
    const provider = await target.createProvider(profile);
    const response = await provider.chat({
      messages: buildContextCondenserMessages(history, undefined, undefined, MAX_INPUT_CHARS),
      signal,
    });
    raw = response.content;
    const context = formatTranslatedContext(parseTranslatedContext(raw));
    return {
      context,
      report: {
        summaryOutcome: "condensed",
        summaryMs: Date.now() - startedAt,
        summaryChars: context.length,
        summaryInputTokens: response.usage?.inputTokens,
        summaryOutputTokens: response.usage?.outputTokens,
      },
    };
  } catch (error) {
    return {
      report: {
        summaryOutcome: "failed",
        summaryMs: Date.now() - startedAt,
        summaryError: error instanceof Error ? error.message.slice(0, 200) : "unknown",
        summaryStart: raw?.slice(0, 300),
      },
    };
  }
}

async function ask(
  target: ChatContextProbeTarget,
  system: string,
  conversation: AIMessage[],
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const startedAt = Date.now();
  try {
    const provider = await target.createProvider();
    const response = await provider.chat({
      messages: [
        { role: "system", content: system },
        ...conversation,
        { role: "user", content: LONG_HISTORY_QUESTION },
      ],
      signal,
    });
    const answer = response.content.toLowerCase();
    return {
      factsCorrect: countFacts(FACTS, answer),
      replyFactsCorrect: countFacts(REPLY_FACTS, answer),
      missingFacts: [...FACTS, ...REPLY_FACTS]
        .filter((fact) => !answer.includes(fact.value.toLowerCase()))
        .map((fact) => fact.question),
      inputTokens: response.usage?.inputTokens,
      inferenceMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      factsCorrect: 0,
      replyFactsCorrect: 0,
      error: error instanceof Error ? error.message.slice(0, 300) : "unknown",
    };
  }
}

export function countAllFacts(answer: string): {
  user: number;
  replies: number;
} {
  const lower = answer.toLowerCase();

  return {
    user: countFacts(FACTS, lower),
    replies: countFacts(REPLY_FACTS, lower),
  };
}

function countFacts(facts: typeof FACTS, answer: string): number {
  return facts.filter((fact) => answer.includes(fact.value.toLowerCase())).length;
}

function clipReplies(messages: AIMessage[]): AIMessage[] {
  return messages.map((message) =>
    message.role === "assistant" && message.content.length > CLIPPED_REPLY_CHARS
      ? {
        ...message,
        content: `${message.content.slice(0, CLIPPED_REPLY_CHARS)} ...[omitted]`,
      }
      : message
  );
}

export function buildHistory(
  totalChars: number,
  code: string,
  repetition: number,
): AIMessage[] {
  const pairs = Math.max(14, Math.floor(totalChars / 4_000));
  const replyChars = Math.floor((totalChars - 3_000) / pairs) - 200;
  const step = pairs / FACTS.length;
  const messages: AIMessage[] = [];
  let nextFact = 0;

  for (let pair = 0; pair < pairs; pair += 1) {
    let request = `Pedido ${pair + 1}: revise o trecho a seguir e diga o que muda.`;
    if (Math.floor(pair / step) >= nextFact && nextFact < FACTS.length) {
      request += ` ${FACTS[nextFact].statement}`;
      nextFact += 1;
    }
    const start = (pair * replyChars + repetition * 7_919) % (code.length - replyChars);
    const replyFact = REPLY_FACTS.find((_, index) =>
      Math.floor((pairs * (index + 1)) / (REPLY_FACTS.length + 1)) === pair
    );
    messages.push({ role: "user", content: request });
    messages.push({
      role: "assistant",
      content: `Trecho analisado:\n\`\`\`ts\n${code.slice(start, start + replyChars)}\n\`\`\`\nNenhuma mudança necessária.${replyFact ? ` ${replyFact.statement}` : ""}`,
    });
  }
  for (let turn = 1; turn <= 3; turn += 1) {
    messages.push({ role: "user", content: `Mensagem recente ${turn}, sem decisão nova.` });
    messages.push({ role: "assistant", content: "Certo, sigo aguardando." });
  }

  return messages;
}

export function readRepositoryCode(): string {
  const root = path.join(vscode.workspace.workspaceFolders![0].uri.fsPath, "src");
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(entryPath);
      } else if (entry.name.endsWith(".ts")) {
        files.push(entryPath);
      }
    }
  };
  visit(root);

  return files
    .sort()
    .map((file) => fs.readFileSync(file, "utf8"))
    .join("\n");
}
