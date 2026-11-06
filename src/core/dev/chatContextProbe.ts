import * as path from "path";
import * as vscode from "vscode";
import { AIProvider } from "../../providers/aiProvider";
import { chatWithStream } from "../../providers/chatWithStream";
import { ContextCondenser } from "../context/contextCondenser";
import { ContextCondenserAttemptRecord } from "../context/contextCondenserLog";
import { buildRepositoryReferenceBlock } from "../context/contextSources";
import {
  clipRepositoryReferences,
  composeConversationModelContext,
  getCondenserRepositoryReferences,
  getRepositoryContextPolicy,
  RepositoryContextPolicy,
} from "../context/conversationModelContext";
import { buildRepoMapContext } from "../context/repoMap";
import { resolveModelContextWindow } from "../modelContextWindow";
import { ModelProfile } from "../modelRegistry";
import { SecretStorage } from "../secretStorage";
import {
  buildWorkspaceAttachmentContext,
  WorkspaceAttachment,
} from "../workspaceAttachments";

export interface ChatContextProbeTarget {
  provider: string;
  model: string;
  profile: ModelProfile;
  createProvider(profile?: ModelProfile): Promise<AIProvider>;
}

interface ProbeCase {
  id: string;
  question: string;
  expected: RegExp;
  attachment?: string;
}

/** Questions whose answer is a literal only the repository context holds. */
const CASES: ProbeCase[] = [
  {
    id: "repo-map-path",
    question:
      "Using only the repository context, give the exact path of the file that implements the agent's working memory. Reply with the path only.",
    expected: /src\/core\/agent\/agentWorkingMemory\.ts/,
  },
  {
    id: "small-attachment",
    attachment: "src/providers/chatWithStream.ts",
    question:
      "In the attached file, which error categories must not fall back to a plain request? List them exactly.",
    expected: /rate_limit[\s\S]*timeout|timeout[\s\S]*rate_limit/,
  },
  {
    id: "medium-attachment",
    attachment: "src/core/agent/navRunLog.ts",
    question:
      "In the attached file, what is the numeric value of MAX_GOAL_CHARS? Reply with the number only.",
    expected: /\b120\b/,
  },
  {
    id: "large-attachment",
    attachment: "src/core/agent/agentRuntime.ts",
    question:
      "In the attached file, what is the exact name of the exported function that picks the tools for one turn? Reply with the name only.",
    expected: /selectAgentTurnTools/,
  },
];

const BASE_PROMPT =
  "You are Nav, an AI programming assistant inside VS Code. Answer from the supplied context; if the answer is not there, say so.";

export async function runChatContextProbe(
  secretStorage: SecretStorage,
  targets: ChatContextProbeTarget[],
  repetitions: number,
  checkedAt: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const repoMap = await buildRepoMapContext();
  const cells: Array<Record<string, unknown>> = [];

  for (const target of targets) {
    for (let repetition = 1; repetition <= repetitions; repetition += 1) {
      for (const probeCase of CASES) {
        for (const arm of ["old-always-condense", "new-literal"] as const) {
          cells.push(await runCell(
            secretStorage,
            target,
            probeCase,
            arm,
            repetition,
            repoMap,
            signal,
          ));
        }
      }
      cells.push(await runToolStreamCell(target, repetition, signal));
    }
  }

  return {
    event: "chat-context-probe",
    status: "passed",
    checkedAt,
    repoMapChars: repoMap?.length ?? 0,
    repetitions,
    cells,
  };
}

async function runCell(
  secretStorage: SecretStorage,
  target: ChatContextProbeTarget,
  probeCase: ProbeCase,
  arm: "old-always-condense" | "new-literal",
  repetition: number,
  repoMap: string | undefined,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const startedAt = Date.now();
  const attachmentContext = probeCase.attachment
    ? await buildWorkspaceAttachmentContext([
      toAttachment(probeCase.attachment),
    ])
    : undefined;
  const contextWindow = resolveModelContextWindow(target.profile).contextWindow;
  const allReferences = buildRepositoryReferenceBlock([
    {
      id: "attachments",
      provenanceId: "ctx.attachments.v1",
      label: "Workspace Attachments",
      content: attachmentContext,
    },
    {
      id: "repoMap",
      provenanceId: "ctx.repoMap.v1",
      label: "RepoMap",
      content: repoMap,
    },
  ]);
  const policy: RepositoryContextPolicy = arm === "old-always-condense"
    ? "condense"
    : getRepositoryContextPolicy("chat");
  const repositoryReferences = arm === "old-always-condense"
    ? allReferences
    : clipRepositoryReferences(allReferences, contextWindow);
  const records: ContextCondenserAttemptRecord[] = [];
  const condenser = new ContextCondenser(
    secretStorage,
    (record) => records.push(record),
  );
  const contextStartedAt = Date.now();
  const preparation = await condenser.prepare({
    messages: [{ role: "user", content: probeCase.question }],
    repositoryReferences: getCondenserRepositoryReferences(
      policy,
      repositoryReferences,
    ),
    signal,
  }).catch(() => undefined);
  const modelContext = composeConversationModelContext({
    policy,
    translatedContext: preparation?.preparedContext?.translatedContext,
    repositoryReferences,
    condensed: Boolean(preparation?.preparedContext),
  });
  const contextMs = Date.now() - contextStartedAt;

  const report: Record<string, unknown> = {
    target: `${target.provider}:${target.model}`,
    contextWindow,
    caseId: probeCase.id,
    arm,
    repetition,
    policy,
    referenceChars: repositoryReferences?.length ?? 0,
    modelContextChars: modelContext?.length ?? 0,
    strategy: preparation?.strategy ?? "literal",
    condenserOutcomes: records.map((record) => record.outcome),
    contextMs,
  };

  try {
    const provider = await target.createProvider();
    const inferenceStartedAt = Date.now();
    let firstTextMs: number | undefined;
    let updates = 0;
    const response = await chatWithStream(provider, {
      messages: [
        {
          role: "system",
          content: modelContext ? `${BASE_PROMPT}\n\n${modelContext}` : BASE_PROMPT,
        },
        { role: "user", content: probeCase.question },
      ],
      signal,
    }, () => {
      firstTextMs ??= Date.now() - inferenceStartedAt;
      updates += 1;
    });

    return {
      ...report,
      correct: probeCase.expected.test(response.content),
      answer: response.content.slice(0, 200),
      firstTextMs,
      inferenceMs: Date.now() - inferenceStartedAt,
      updates,
      inputTokens: response.usage?.inputTokens,
      outputTokens: response.usage?.outputTokens,
      totalMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      ...report,
      correct: false,
      error: error instanceof Error ? error.message.slice(0, 300) : "unknown",
      totalMs: Date.now() - startedAt,
    };
  }
}

async function runToolStreamCell(
  target: ChatContextProbeTarget,
  repetition: number,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const report = {
    target: `${target.provider}:${target.model}`,
    caseId: "tool-call-stream",
    repetition,
  };
  try {
    const provider = await target.createProvider();
    let progressChars = 0;
    const response = await chatWithStream(provider, {
      messages: [{
        role: "user",
        content: "Read package.json with the tool. Do not answer in text.",
      }],
      tools: [{
        name: "workspace.readFile",
        description: "Read a workspace file.",
        inputSchema: {
          type: "object",
          required: ["path"],
          properties: { path: { type: "string" } },
          additionalProperties: false,
        },
      }],
      toolChoice: "auto",
      signal,
    }, () => undefined, (chars) => {
      progressChars = chars;
    });
    const call = response.toolCalls?.[0];

    return {
      ...report,
      correct: call?.name === "workspace.readFile" &&
        JSON.stringify(call.input).includes("package.json"),
      toolName: call?.name,
      toolInput: call?.input,
      progressChars,
    };
  } catch (error) {
    return {
      ...report,
      correct: false,
      error: error instanceof Error ? error.message.slice(0, 300) : "unknown",
    };
  }
}

function toAttachment(relativePath: string): WorkspaceAttachment {
  const root = vscode.workspace.workspaceFolders![0].uri;
  return {
    uri: vscode.Uri.joinPath(root, relativePath).toString(),
    relativePath,
    name: path.posix.basename(relativePath),
    kind: "source",
  };
}
