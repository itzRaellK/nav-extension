import * as vscode from "vscode";
import {
  NavBrainIndexer,
  isNavBrainIndexablePath,
} from "./navBrainIndexer";
import {
  applyNavBrainFileUpdates,
  areNavBrainIndexesEquivalent,
  NavBrainFileUpdate,
} from "./navBrainIndexUpdates";
import { NavBrainStore } from "./navBrainStore";
import { getNavBrainWorkspaceStorage } from "./navBrainWorkspaceStorage";
import { getNavBrainEmbeddingProfile } from "./navBrainEmbeddingProfiles";

type PendingChangeKind = "upsert" | "delete";

interface PendingChange {
  kind: PendingChangeKind;
  uri: vscode.Uri;
}

const DEFAULT_DEBOUNCE_MS = 750;
const DEFAULT_AUTO_EMBEDDINGS_DEBOUNCE_MS = 30_000;
const AUTO_BOOTSTRAP_DELAY_MS = 1_500;

export function registerNavBrainLifecycle(
  context: vscode.ExtensionContext,
): void {
  const lifecycle = new NavBrainLifecycle(context.globalStorageUri);
  context.subscriptions.push(lifecycle);
}

export class NavBrainLifecycle implements vscode.Disposable {
  private readonly indexer = new NavBrainIndexer();
  private readonly watcher = vscode.workspace.createFileSystemWatcher("**/*");
  private readonly pendingChanges = new Map<string, PendingChange>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private debounceTimer?: NodeJS.Timeout;
  private bootstrapTimer?: NodeJS.Timeout;
  private embeddingTimer?: NodeJS.Timeout;
  private embeddingBuildRunning = false;
  private embeddingBuildRequested = false;
  private isFlushing = false;
  private disposed = false;

  constructor(private readonly globalStorageUri: vscode.Uri) {
    this.subscriptions.push(
      this.watcher.onDidCreate((uri) => this.queueChange("upsert", uri)),
      this.watcher.onDidChange((uri) => this.queueChange("upsert", uri)),
      this.watcher.onDidDelete((uri) => this.queueChange("delete", uri)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.pendingChanges.clear();
        clearTimeout(this.debounceTimer);
        clearTimeout(this.embeddingTimer);
        this.scheduleBootstrap();
      }),
    );

    this.scheduleBootstrap();
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.debounceTimer);
    clearTimeout(this.bootstrapTimer);
    clearTimeout(this.embeddingTimer);
    this.pendingChanges.clear();
    this.subscriptions.forEach((subscription) => subscription.dispose());
    this.watcher.dispose();
  }

  private queueChange(kind: PendingChangeKind, uri: vscode.Uri): void {
    if (
      this.disposed ||
      isUriInside(uri, this.globalStorageUri) ||
      !isNavBrainIndexablePath(uri.fsPath) ||
      !getLifecycleOptions().enabled
    ) {
      return;
    }

    this.pendingChanges.set(uri.toString(), { kind, uri });
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.flushPendingChanges();
    }, getLifecycleOptions().debounceMs);
    this.debounceTimer.unref?.();
  }

  private async flushPendingChanges(): Promise<void> {
    if (this.isFlushing || this.disposed) {
      if (this.pendingChanges.size) {
        this.scheduleFlush();
      }
      return;
    }

    const changes = [...this.pendingChanges.values()];
    this.pendingChanges.clear();

    if (!changes.length) {
      return;
    }

    this.isFlushing = true;

    try {
      const workspaceStorage = getNavBrainWorkspaceStorage(
        this.globalStorageUri,
      );
      const store = new NavBrainStore(workspaceStorage.storageUri);
      const index = await store.load();

      if (!index) {
        return;
      }

      const updates = await this.buildUpdates(changes);
      const nextIndex = applyNavBrainFileUpdates(index, updates);

      if (areNavBrainIndexesEquivalent(index, nextIndex)) {
        return;
      }

      await store.save(nextIndex);
      this.scheduleEmbeddingBuild();
      console.log(
        `NavBrain live index updated ${updates.length} file(s); semantic vectors invalidated.`,
      );
    } catch (error) {
      console.warn(
        `NavBrain live index update failed: ${
          error instanceof Error ? error.message : "Unknown error."
        }`,
      );
    } finally {
      this.isFlushing = false;

      if (this.pendingChanges.size && !this.disposed) {
        this.scheduleFlush();
      }
    }
  }

  private async bootstrapWorkspace(): Promise<void> {
    const options = getLifecycleOptions();

    if (
      this.disposed ||
      !options.autoBootstrapEnabled ||
      !vscode.workspace.workspaceFolders?.length
    ) {
      return;
    }

    try {
      const workspaceStorage = getNavBrainWorkspaceStorage(
        this.globalStorageUri,
      );
      const store = new NavBrainStore(workspaceStorage.storageUri);
      let index = await store.load();

      if (!index) {
        await vscode.commands.executeCommand("nav.navBrainIndex");
        index = await store.load();
      }

      if (
        index &&
        options.autoEmbeddingsEnabled &&
        (await store.getVectorState(index)) !== "readable"
      ) {
        this.requestEmbeddingBuild(0);
      }
    } catch (error) {
      console.warn(
        `NavBrain automatic bootstrap failed: ${
          error instanceof Error ? error.message : "Unknown error."
        }`,
      );
    }
  }

  private scheduleBootstrap(): void {
    clearTimeout(this.bootstrapTimer);
    this.bootstrapTimer = setTimeout(() => {
      void this.bootstrapWorkspace();
    }, AUTO_BOOTSTRAP_DELAY_MS);
    this.bootstrapTimer.unref?.();
  }

  private scheduleEmbeddingBuild(): void {
    const options = getLifecycleOptions();

    if (!options.autoEmbeddingsEnabled || !getNavBrainEmbeddingProfile()) {
      return;
    }

    this.requestEmbeddingBuild(options.autoEmbeddingsDebounceMs);
  }

  private requestEmbeddingBuild(delayMs: number): void {
    this.embeddingBuildRequested = true;
    clearTimeout(this.embeddingTimer);
    this.embeddingTimer = setTimeout(() => {
      void this.runEmbeddingBuild();
    }, Math.max(0, delayMs));
    this.embeddingTimer.unref?.();
  }

  private async runEmbeddingBuild(): Promise<void> {
    if (
      this.disposed ||
      this.embeddingBuildRunning ||
      !getNavBrainEmbeddingProfile()
    ) {
      return;
    }

    this.embeddingBuildRequested = false;
    this.embeddingBuildRunning = true;

    try {
      await vscode.commands.executeCommand("nav.navBrainBuildEmbeddings");
    } catch (error) {
      console.warn(
        `NavBrain automatic embedding build failed: ${
          error instanceof Error ? error.message : "Unknown error."
        }`,
      );
    } finally {
      this.embeddingBuildRunning = false;

      if (this.embeddingBuildRequested && !this.disposed) {
        this.scheduleEmbeddingBuild();
      }
    }
  }

  private async buildUpdates(
    changes: PendingChange[],
  ): Promise<NavBrainFileUpdate[]> {
    return Promise.all(
      changes.map(async (change) => {
        const relativePath = vscode.workspace.asRelativePath(change.uri, false);

        if (change.kind === "delete") {
          return {
            uri: change.uri.toString(),
            relativePath,
          };
        }

        try {
          return {
            uri: change.uri.toString(),
            relativePath,
            chunks: await this.indexer.indexFile(change.uri),
          };
        } catch {
          return {
            uri: change.uri.toString(),
            relativePath,
          };
        }
      }),
    );
  }
}

function isUriInside(uri: vscode.Uri, parent: vscode.Uri): boolean {
  if (uri.scheme !== parent.scheme) {
    return false;
  }

  const candidatePath = normalizeFsPath(uri.fsPath);
  const parentPath = normalizeFsPath(parent.fsPath);

  return candidatePath === parentPath ||
    candidatePath.startsWith(`${parentPath}/`);
}

function normalizeFsPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/+$/g, "").toLowerCase();
}

function getLifecycleOptions(): {
  enabled: boolean;
  debounceMs: number;
  autoBootstrapEnabled: boolean;
  autoEmbeddingsEnabled: boolean;
  autoEmbeddingsDebounceMs: number;
} {
  const config = vscode.workspace.getConfiguration("nav.navBrain");

  return {
    enabled: config.get("liveIndexing.enabled", true),
    debounceMs: Math.max(
      100,
      config.get("liveIndexing.debounceMs", DEFAULT_DEBOUNCE_MS),
    ),
    autoBootstrapEnabled: config.get("autoBootstrap.enabled", true),
    autoEmbeddingsEnabled: config.get("autoEmbeddings.enabled", true),
    autoEmbeddingsDebounceMs: Math.max(
      1_000,
      config.get(
        "autoEmbeddings.debounceMs",
        DEFAULT_AUTO_EMBEDDINGS_DEBOUNCE_MS,
      ),
    ),
  };
}
