import * as vscode from "vscode";
import { isNavBrainIndexablePath } from './navBrainIndexer';
import { NavBrainStore } from "./navBrainStore";
import { getNavBrainWorkspaceStorage } from "./navBrainWorkspaceStorage";
import { getNavBrainEmbeddingProfile } from "./navBrainEmbeddingProfiles";
import { getNavBrainVectorIdentity } from "./navBrainVectorBuilder";
import { reconcileNavBrainWorkspace } from './navBrainReconciler';
import { NavBrainWorkspaceSources } from './navBrainWorkspaceSources';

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
  private readonly watcher = vscode.workspace.createFileSystemWatcher("**/*");
  private pendingChanges = false;
  private activeStore?: NavBrainStore;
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
      this.watcher.onDidCreate((uri) => this.queueChange(uri)),
      this.watcher.onDidChange((uri) => this.queueChange(uri)),
      this.watcher.onDidDelete((uri) => this.queueChange(uri)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.activeStore?.reconciliation.reset();
        this.activeStore = undefined;
        this.pendingChanges = true;
        clearTimeout(this.debounceTimer);
        clearTimeout(this.embeddingTimer);
        this.scheduleBootstrap();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('nav.navBrain')) {
          this.scheduleBootstrap();
        }
      }),
    );

    this.scheduleBootstrap();
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.debounceTimer);
    clearTimeout(this.bootstrapTimer);
    clearTimeout(this.embeddingTimer);
    this.pendingChanges = false;
    this.activeStore?.reconciliation.reset();
    this.subscriptions.forEach((subscription) => subscription.dispose());
    this.watcher.dispose();
  }

  private queueChange(uri: vscode.Uri): void {
    if (
      this.disposed ||
      isUriInside(uri, this.globalStorageUri) ||
      !isNavBrainIndexablePath(uri.fsPath)
    ) {
      return;
    }

    this.getStore().reconciliation.markDirty();
    this.pendingChanges = true;
    if (getLifecycleOptions().enabled) {
      this.scheduleFlush();
    }
  }

  private scheduleFlush(): void {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.flushPendingChanges();
    }, getLifecycleOptions().debounceMs);
    this.debounceTimer.unref?.();
  }

  private async flushPendingChanges(): Promise<void> {
    if (this.pendingChanges && getLifecycleOptions().enabled) {
      await this.reconcileWorkspace(false);
    }
  }

  private async bootstrapWorkspace(): Promise<void> {
    if (getLifecycleOptions().autoBootstrapEnabled) {
      await this.reconcileWorkspace(true);
    }
  }

  private getStore(): NavBrainStore {
    if (!this.activeStore) {
      this.activeStore = new NavBrainStore(
        getNavBrainWorkspaceStorage(this.globalStorageUri).storageUri,
      );
      this.activeStore.reconciliation.reset();
    }
    return this.activeStore;
  }

  private async reconcileWorkspace(bootstrap: boolean): Promise<void> {
    if (this.disposed || !vscode.workspace.workspaceFolders?.length) {
      return;
    }
    if (this.isFlushing) {
      this.pendingChanges = true;
      return;
    }
    this.isFlushing = true;
    this.pendingChanges = false;
    const store = this.getStore();
    try {
      const embeddingProfile = getNavBrainEmbeddingProfile();
      const result = await reconcileNavBrainWorkspace(
        store, new NavBrainWorkspaceSources(),
        () => {
          if (!this.disposed && getLifecycleOptions().autoEmbeddingsEnabled) {
            if (bootstrap) {
              this.requestEmbeddingBuild(0);
            } else {
              this.scheduleEmbeddingBuild();
            }
          }
        },
        embeddingProfile ? getNavBrainVectorIdentity(embeddingProfile) : undefined,
      );
      if (result.state.status === 'failed') {
        console.warn(`NavBrain reconciliation failed: ${result.state.error}`);
      } else if (result.state.status === 'dirty') {
        this.pendingChanges = true;
      }
    } catch (error) {
      // Includes an unexpected storage error while checking vector availability.
      store.reconciliation.fail(error);
      console.warn(`NavBrain reconciliation failed: ${String(error)}`);
    } finally {
      this.isFlushing = false;
      if (this.pendingChanges && !this.disposed) {
        if (bootstrap && getLifecycleOptions().autoBootstrapEnabled) {
          this.scheduleBootstrap();
        } else if (getLifecycleOptions().enabled) {
          this.scheduleFlush();
        } else if (getLifecycleOptions().autoBootstrapEnabled) {
          this.scheduleBootstrap();
        }
      }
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
      this.getStore().reconciliation.state.status !== 'reconciled' ||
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
