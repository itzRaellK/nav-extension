import { createTwoFilesPatch } from "diff";
import {
  AgentApprovalDecision,
  AgentApprovalPrompt,
  AgentUndoAction,
} from "./agentTypes";
import { hashText } from "./tools/workspaceReadTools";
import { WorkspacePatchHost } from "./tools/workspaceWriteTools";

const MAX_UNDO_ACTIONS = 50;
const MAX_UNDO_FILE_CHARS = 1_000_000;
const MAX_UNDO_DETAILS_CHARS = 30_000;

type PreparedUndoAction =
  | {
      kind: "writeExisting";
      resource: string;
      displayPath: string;
      expectedSha256: string;
      text: string;
      summary: string;
      details: string;
    }
  | {
      kind: "createMissing";
      displayPath: string;
      text: string;
      summary: string;
      details: string;
    }
  | {
      kind: "deleteFile";
      displayPath: string;
      summary: string;
    }
  | {
      kind: "renameFile";
      from: string;
      to: string;
      summary: string;
    };

export interface AgentUndoRequest {
  actions: AgentUndoAction[];
  host: WorkspacePatchHost;
  signal?: AbortSignal;
  requestApproval?(
    request: AgentApprovalPrompt,
  ): Promise<AgentApprovalDecision>;
}

export interface AgentUndoResult {
  applied: number;
  content: string;
}

export async function executeAgentUndo(
  request: AgentUndoRequest,
): Promise<AgentUndoResult> {
  if (!request.actions.length) {
    return {
      applied: 0,
      content: "No agent undo actions are available.",
    };
  }

  if (request.actions.length > MAX_UNDO_ACTIONS) {
    throw new Error(
      `Agent undo can apply at most ${MAX_UNDO_ACTIONS} actions at once.`,
    );
  }

  const prepared: PreparedUndoAction[] = [];

  for (const action of request.actions) {
    throwIfCanceled(request.signal);
    prepared.push(await prepareUndoAction(action, request.host));
  }

  const approval = await request.requestApproval?.({
    title: `Desfazer ${prepared.length} ação(ões) do agente?`,
    description: "Reverter alterações da última rodada do agente",
    risk: prepared.some((action) => action.kind === "deleteFile")
      ? "destructive"
      : "write",
    details: formatUndoDetails(prepared),
  });

  if (approval !== "approved") {
    return {
      applied: 0,
      content: "User denied the agent undo plan. No files were changed.",
    };
  }

  for (const action of prepared) {
    throwIfCanceled(request.signal);
    await applyUndoAction(action, request.host, request.signal);
  }

  return {
    applied: prepared.length,
    content: `Applied ${prepared.length} agent undo action(s).`,
  };
}

async function prepareUndoAction(
  action: AgentUndoAction,
  host: WorkspacePatchHost,
): Promise<PreparedUndoAction> {
  switch (action.type) {
    case "writeFile":
      return prepareWriteFileUndo(action, host);
    case "deleteFile":
      if (!host.deleteFiles) {
        throw new Error("Agent undo cannot delete files in this host.");
      }
      return {
        kind: "deleteFile",
        displayPath: action.path,
        summary: `delete ${action.path}`,
      };
    case "renameFile":
      if (!host.renameFiles) {
        throw new Error("Agent undo cannot rename files in this host.");
      }
      return {
        kind: "renameFile",
        from: action.from,
        to: action.to,
        summary: `rename ${action.from} -> ${action.to}`,
      };
  }
}

async function prepareWriteFileUndo(
  action: Extract<AgentUndoAction, { type: "writeFile" }>,
  host: WorkspacePatchHost,
): Promise<PreparedUndoAction> {
  if (action.content.includes("\u0000")) {
    throw new Error(`Cannot restore binary file as text: ${action.path}.`);
  }

  if (action.content.length > MAX_UNDO_FILE_CHARS) {
    throw new Error(
      `Undo content exceeds the ${MAX_UNDO_FILE_CHARS}-character safety limit: ${action.path}.`,
    );
  }

  try {
    const snapshot = await host.readFile(action.path);
    const actualSha256 = hashText(snapshot.text);

    if (action.expectedSha256 && actualSha256 !== action.expectedSha256) {
      throw new Error(
        `${action.path} changed since the undo plan was created. Expected ${action.expectedSha256}, received ${actualSha256}.`,
      );
    }

    return {
      kind: "writeExisting",
      resource: snapshot.resource,
      displayPath: snapshot.displayPath,
      expectedSha256: actualSha256,
      text: action.content,
      summary: `restore ${snapshot.displayPath}`,
      details: createTwoFilesPatch(
        `a/${snapshot.displayPath}`,
        `b/${snapshot.displayPath}`,
        snapshot.text,
        action.content,
        "current",
        "undo",
        { context: 3 },
      ),
    };
  } catch (error) {
    if (action.expectedSha256) {
      throw error;
    }

    if (!host.createFiles) {
      throw new Error("Agent undo cannot restore missing files in this host.");
    }

    return {
      kind: "createMissing",
      displayPath: action.path,
      text: action.content,
      summary: `restore missing ${action.path}`,
      details: createTwoFilesPatch(
        "/dev/null",
        `b/${action.path}`,
        "",
        action.content,
        "missing",
        "undo",
        { context: 3 },
      ),
    };
  }
}

async function applyUndoAction(
  action: PreparedUndoAction,
  host: WorkspacePatchHost,
  signal: AbortSignal | undefined,
): Promise<void> {
  switch (action.kind) {
    case "writeExisting":
      await host.applyFiles(
        [
          {
            resource: action.resource,
            displayPath: action.displayPath,
            expectedSha256: action.expectedSha256,
            text: action.text,
          },
        ],
        signal,
      );
      return;
    case "createMissing":
      await host.createFiles?.(
        [
          {
            displayPath: action.displayPath,
            text: action.text,
            overwrite: false,
          },
        ],
        signal,
      );
      return;
    case "deleteFile":
      await host.deleteFiles?.(
        [
          {
            displayPath: action.displayPath,
          },
        ],
        signal,
      );
      return;
    case "renameFile":
      await host.renameFiles?.(
        [
          {
            from: action.from,
            to: action.to,
          },
        ],
        signal,
      );
      return;
  }
}

function formatUndoDetails(actions: PreparedUndoAction[]): string {
  const summary = actions.map((action) => action.summary).join("\n");
  const details = actions
    .map((action) =>
      "details" in action && action.details ? action.details : undefined,
    )
    .filter((value): value is string => Boolean(value))
    .join("\n");
  const content = details ? `${summary}\n\n${details}` : summary;

  return content.length > MAX_UNDO_DETAILS_CHARS
    ? `${content.slice(0, MAX_UNDO_DETAILS_CHARS)}\n[Undo details truncated.]`
    : content;
}

function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new Error("Agent undo canceled.");
  }
}
