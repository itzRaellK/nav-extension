import * as vscode from "vscode";
import { AgentTaskGraphState } from "./agentSubtasks";

const SUBTASK_STATE_SCHEMA_VERSION = 1;
const LATEST_STATE_FILE_NAME = "latest-agent-subtasks.json";

export interface AgentSubtaskStateSnapshot {
  schemaVersion: number;
  latestRunId?: string;
  states: AgentTaskGraphState[];
}

export interface AgentSubtaskStateHost {
  readFile(uri: vscode.Uri): Promise<Uint8Array>;
  writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void>;
  createDirectory(uri: vscode.Uri): Promise<void>;
}

export interface AgentSubtaskStateRepository {
  loadLatest(): Promise<AgentTaskGraphState | undefined>;
  loadRun(runId: string): Promise<AgentTaskGraphState | undefined>;
  loadResumableStates(): Promise<AgentTaskGraphState[]>;
  saveState(state: AgentTaskGraphState): Promise<void>;
}

export class AgentSubtaskStateStore {
  constructor(
    private readonly storageUri: vscode.Uri,
    private readonly host: AgentSubtaskStateHost = createVsCodeSubtaskStateHost(),
  ) {}

  async loadLatest(): Promise<AgentTaskGraphState | undefined> {
    const snapshot = await this.load();

    return snapshot.latestRunId
      ? snapshot.states.find((state) => state.graph.rootRunId === snapshot.latestRunId)
      : snapshot.states[0];
  }

  async loadRun(runId: string): Promise<AgentTaskGraphState | undefined> {
    const snapshot = await this.load();

    return snapshot.states.find((state) => state.graph.rootRunId === runId);
  }

  async loadResumableStates(): Promise<AgentTaskGraphState[]> {
    const snapshot = await this.load();

    return snapshot.states
      .filter((state) => state.status !== "completed")
      .sort((left, right) =>
        toTimestamp(right.updatedAt) - toTimestamp(left.updatedAt)
      );
  }

  async saveState(state: AgentTaskGraphState): Promise<void> {
    const snapshot = await this.load();
    const states = [
      state,
      ...snapshot.states.filter((item) =>
        item.graph.rootRunId !== state.graph.rootRunId
      ),
    ].slice(0, 20);

    await this.save({
      schemaVersion: SUBTASK_STATE_SCHEMA_VERSION,
      latestRunId: state.graph.rootRunId,
      states,
    });
  }

  private async load(): Promise<AgentSubtaskStateSnapshot> {
    try {
      const content = await this.host.readFile(this.getStateUri());
      const parsed = JSON.parse(Buffer.from(content).toString("utf8"));

      return normalizeSnapshot(parsed);
    } catch {
      return {
        schemaVersion: SUBTASK_STATE_SCHEMA_VERSION,
        states: [],
      };
    }
  }

  private async save(snapshot: AgentSubtaskStateSnapshot): Promise<void> {
    await this.host.createDirectory(this.storageUri);
    await this.host.writeFile(
      this.getStateUri(),
      Buffer.from(JSON.stringify(normalizeSnapshot(snapshot), null, 2), "utf8"),
    );
  }

  private getStateUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, LATEST_STATE_FILE_NAME);
  }
}

function createVsCodeSubtaskStateHost(): AgentSubtaskStateHost {
  return {
    readFile: async (uri) => vscode.workspace.fs.readFile(uri),
    writeFile: async (uri, content) =>
      vscode.workspace.fs.writeFile(uri, content),
    createDirectory: async (uri) => vscode.workspace.fs.createDirectory(uri),
  };
}

function normalizeSnapshot(value: unknown): AgentSubtaskStateSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      schemaVersion: SUBTASK_STATE_SCHEMA_VERSION,
      states: [],
    };
  }

  const record = value as Record<string, unknown>;

  return {
    schemaVersion: SUBTASK_STATE_SCHEMA_VERSION,
    latestRunId: typeof record.latestRunId === "string"
      ? record.latestRunId
      : undefined,
    states: Array.isArray(record.states)
      ? record.states.filter(isAgentTaskGraphState).slice(0, 20)
      : [],
  };
}

function isAgentTaskGraphState(value: unknown): value is AgentTaskGraphState {
  return Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Boolean((value as AgentTaskGraphState).graph) &&
    Array.isArray((value as AgentTaskGraphState).receipts) &&
    typeof (value as AgentTaskGraphState).updatedAt === "string";
}

function toTimestamp(value: string): number {
  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp) ? timestamp : 0;
}
