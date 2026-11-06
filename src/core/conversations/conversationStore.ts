import { randomBytes } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";
import { AIMessage } from "../../providers/aiProvider";
import { WorkspaceAttachment } from "../workspaceAttachments";

/** The folder a workspace keeps its conversations in. */
export const CONVERSATIONS_DIRECTORY = "nav.tmp";

const INDEX_FILE = "index.json";
const INDEX_SCHEMA_VERSION = 1;
const MAX_TITLE_CHARS = 60;
const ID_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[+-]\d{4}_[0-9a-f]{8}$/;
/** Keeps the folder out of Git without touching the project's own ignore file. */
const IGNORE_EVERYTHING = "# Nav conversations: local and private.\n*\n";

export interface ConversationInfo {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface StoredConversationMessage {
  role: AIMessage["role"];
  content: string;
  attachments?: WorkspaceAttachment[];
  model?: string;
}

export interface StoredConversation {
  info: ConversationInfo;
  messages: StoredConversationMessage[];
}

type ConversationRecord =
  | { type: "conversation"; id: string; title: string; at: string }
  | { type: "title"; title: string; at: string }
  | ({ type: "message"; seq: number; at: string } & StoredConversationMessage);

/**
 * Each conversation is an append-only JSONL file, so a crash costs at most the
 * line being written and later record types (a summary, for instance) never
 * rewrite the original text. `index.json` is only a cache of those files.
 */
export class ConversationStore {
  private queue: Promise<unknown> = Promise.resolve();
  private index?: Map<string, ConversationInfo>;

  constructor(private readonly rootDir: string) {}

  create(firstMessage: string): Promise<ConversationInfo> {
    return this.enqueue(async () => {
      const at = new Date().toISOString();
      const info: ConversationInfo = {
        id: createConversationId(new Date()),
        title: toConversationTitle(firstMessage),
        createdAt: at,
        updatedAt: at,
        messageCount: 0,
      };
      const index = await this.loadIndex();
      await this.appendRecord(info.id, {
        type: "conversation",
        id: info.id,
        title: info.title,
        at,
      });
      index.set(info.id, info);
      await this.saveIndex();

      return { ...info };
    });
  }

  append(id: string, message: StoredConversationMessage): Promise<void> {
    return this.enqueue(async () => {
      const info = await this.requireInfo(id);
      const at = new Date().toISOString();
      const seq = info.messageCount + 1;
      await this.appendRecord(id, { type: "message", seq, at, ...message });
      info.messageCount = seq;
      info.updatedAt = at;
      await this.saveIndex();
    });
  }

  /** Most recently updated first. */
  list(): Promise<ConversationInfo[]> {
    return this.enqueue(async () => {
      const index = await this.loadIndex();

      return [...index.values()]
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .map((info) => ({ ...info }));
    });
  }

  read(id: string): Promise<StoredConversation> {
    return this.enqueue(async () => {
      const info = await this.requireInfo(id);
      const messages = parseMessages(await this.readRecords(id));
      if (info.messageCount !== messages.length) {
        // A crash between the append and the index write.
        info.messageCount = messages.length;
        await this.saveIndex();
      }

      return { info: { ...info }, messages };
    });
  }

  rename(id: string, title: string): Promise<void> {
    return this.enqueue(async () => {
      const info = await this.requireInfo(id);
      const at = new Date().toISOString();
      info.title = toConversationTitle(title);
      info.updatedAt = at;
      await this.appendRecord(id, { type: "title", title: info.title, at });
      await this.saveIndex();
    });
  }

  delete(id: string): Promise<void> {
    return this.enqueue(async () => {
      const index = await this.loadIndex();
      await fs.rm(this.filePath(id), { force: true });
      index.delete(id);
      await this.saveIndex();
    });
  }

  /** Waits for every write requested so far. */
  async flush(): Promise<void> {
    await this.queue.catch(() => undefined);
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.catch(() => undefined).then(task);
    this.queue = result.catch(() => undefined);

    return result;
  }

  private async requireInfo(id: string): Promise<ConversationInfo> {
    const info = (await this.loadIndex()).get(id);
    if (!info) {
      throw new Error("Conversation not found.");
    }

    return info;
  }

  private async loadIndex(): Promise<Map<string, ConversationInfo>> {
    if (this.index) {
      return this.index;
    }
    this.index = await this.readIndex() ?? await this.rebuildIndex();

    return this.index;
  }

  private async readIndex(): Promise<Map<string, ConversationInfo> | undefined> {
    try {
      const raw = await fs.readFile(this.indexPath(), "utf8");
      const parsed = JSON.parse(raw) as {
        schemaVersion?: number;
        conversations?: ConversationInfo[];
      };
      if (
        parsed.schemaVersion !== INDEX_SCHEMA_VERSION ||
        !Array.isArray(parsed.conversations)
      ) {
        return undefined;
      }

      return new Map(parsed.conversations.map((info) => [info.id, info]));
    } catch {
      return undefined;
    }
  }

  private async rebuildIndex(): Promise<Map<string, ConversationInfo>> {
    const index = new Map<string, ConversationInfo>();
    const names = await fs.readdir(this.rootDir).catch(() => []);

    for (const name of names) {
      const id = name.replace(/\.jsonl$/, "");
      if (name === id || !ID_PATTERN.test(id)) {
        continue;
      }
      const info = toConversationInfo(id, await this.readRecords(id));
      if (info) {
        index.set(id, info);
      }
    }

    return index;
  }

  private async saveIndex(): Promise<void> {
    const content = JSON.stringify({
      schemaVersion: INDEX_SCHEMA_VERSION,
      conversations: [...(this.index?.values() ?? [])],
    }, null, 2);
    const temporaryPath = `${this.indexPath()}.tmp`;
    await this.ensureRootDir();
    await fs.writeFile(temporaryPath, content, "utf8");
    await fs.rename(temporaryPath, this.indexPath());
  }

  private async appendRecord(
    id: string,
    record: ConversationRecord,
  ): Promise<void> {
    await this.ensureRootDir();
    await fs.appendFile(this.filePath(id), `${JSON.stringify(record)}\n`, "utf8");
  }

  private async ensureRootDir(): Promise<void> {
    await fs.mkdir(this.rootDir, { recursive: true });
    await fs
      .writeFile(path.join(this.rootDir, ".gitignore"), IGNORE_EVERYTHING, {
        encoding: "utf8",
        flag: "wx",
      })
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") {
          throw error;
        }
      });
  }

  private async readRecords(id: string): Promise<ConversationRecord[]> {
    const raw = await fs.readFile(this.filePath(id), "utf8");

    return raw.split("\n").flatMap((line) => {
      if (!line.trim()) {
        return [];
      }
      try {
        return [JSON.parse(line) as ConversationRecord];
      } catch {
        // The line a crash left unfinished.
        return [];
      }
    });
  }

  private filePath(id: string): string {
    if (!ID_PATTERN.test(id)) {
      throw new Error("Invalid conversation id.");
    }

    return path.join(this.rootDir, `${id}.jsonl`);
  }

  private indexPath(): string {
    return path.join(this.rootDir, INDEX_FILE);
  }
}

/**
 * A timestamptz followed by a random suffix. Windows forbids `:` in file
 * names, so time fields use `-`: 2026-11-06T15-04-05-0300_9f2c41ab.
 */
export function createConversationId(date: Date): string {
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  const offsetMinutes = -date.getTimezoneOffset();
  const offset = Math.abs(offsetMinutes);
  const stamp = [
    `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `T${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`,
    offsetMinutes < 0 ? "-" : "+",
    `${pad(Math.floor(offset / 60))}${pad(offset % 60)}`,
  ].join("");

  return `${stamp}_${randomBytes(4).toString("hex")}`;
}

export function toConversationTitle(text: string): string {
  const title = text.replace(/\s+/g, " ").trim();
  if (!title) {
    return "Nova conversa";
  }

  return title.length > MAX_TITLE_CHARS
    ? `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`
    : title;
}

function parseMessages(records: ConversationRecord[]): StoredConversationMessage[] {
  return records.flatMap((record) => {
    if (record.type !== "message") {
      return [];
    }
    const { role, content, attachments, model } = record;

    return [{ role, content, attachments, model }];
  });
}

function toConversationInfo(
  id: string,
  records: ConversationRecord[],
): ConversationInfo | undefined {
  const header = records.find((record) => record.type === "conversation");
  if (!header) {
    return undefined;
  }
  let title = header.title;
  for (const record of records) {
    if (record.type === "title") {
      title = record.title;
    }
  }

  return {
    id,
    title,
    createdAt: header.at,
    updatedAt: records[records.length - 1].at,
    messageCount: parseMessages(records).length,
  };
}
