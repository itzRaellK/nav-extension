import * as vscode from "vscode";
import { NavBrainIndexer } from "../core/navBrain/navBrainIndexer";
import { NavBrainSearch } from "../core/navBrain/navBrainSearch";
import { NavBrainSemanticSearch } from "../core/navBrain/navBrainSemanticSearch";
import { NavBrainStore } from "../core/navBrain/navBrainStore";
import {
  expandNavBrainQueryForCodeSearch,
  getSnippet,
} from "../core/navBrain/navBrainText";
import { getNavBrainWorkspaceStorage } from "../core/navBrain/navBrainWorkspaceStorage";
import {
  NavBrainIndex,
  NavBrainSearchResult,
} from "../core/navBrain/navBrainTypes";
import { areNavBrainIndexesEquivalent } from "../core/navBrain/navBrainIndexUpdates";
import {
  buildIncrementalNavBrainVectorIndex,
  getNavBrainVectorIdentity,
} from "../core/navBrain/navBrainVectorBuilder";
import {
  createNavBrainEmbeddingProvider,
  formatNavBrainEmbeddingProfile,
  getMissingEmbeddingProfileMessage,
  getNavBrainEmbeddingProfile,
} from "../core/navBrain/navBrainEmbeddingProfiles";

const EMBEDDING_BATCH_SIZE = 8;

export function registerNavBrainCommands(context: vscode.ExtensionContext) {
  const getStore = () =>
    new NavBrainStore(
      getNavBrainWorkspaceStorage(context.globalStorageUri).storageUri,
    );
  const indexer = new NavBrainIndexer();
  const lexicalSearch = new NavBrainSearch();
  const semanticSearch = new NavBrainSemanticSearch();

  context.subscriptions.push(
    vscode.commands.registerCommand("nav.navBrainIndex", async () => {
      const store = getStore();

      await indexWorkspace(store, indexer);
    }),
    vscode.commands.registerCommand("nav.navBrainSearch", async () => {
      const store = getStore();
      const index = await ensureIndex(store);

      if (!index) {
        return;
      }

      const query = await vscode.window.showInputBox({
        prompt: "Search NavBrain",
        placeHolder: "provider factory ollama timeout",
        ignoreFocusOut: true,
      });

      if (!query?.trim()) {
        return;
      }

      const results = lexicalSearch.search(
        index,
        expandNavBrainQueryForCodeSearch(query),
      );

      if (!results.length) {
        vscode.window.showInformationMessage("NavBrain found no matches.");
        return;
      }

      await showSearchResults(results, "Choose a NavBrain result");
    }),
    vscode.commands.registerCommand(
      "nav.navBrainBuildEmbeddings",
      async () => {
        try {
          const store = getStore();
          let index = await store.load();

          if (!index) {
            const action = await vscode.window.showWarningMessage(
              "NavBrain needs a lexical index before embeddings.",
              "Index Workspace",
            );

            if (action !== "Index Workspace") {
              return;
            }

            index = await indexer.indexWorkspace();
            await store.save(index);
          }

          await buildEmbeddings(store, index);
        } catch (error) {
          vscode.window.showErrorMessage(
            `NavBrain embeddings failed: ${
              error instanceof Error ? error.message : "Unknown error."
            }`,
          );
        }
      },
    ),
    vscode.commands.registerCommand(
      "nav.navBrainSemanticSearch",
      async () => {
        const store = getStore();
        const index = await ensureIndex(store);

        if (!index) {
          return;
        }

        const vectorIndex = await store.loadVectors();

        if (!vectorIndex) {
          const action = await vscode.window.showWarningMessage(
            "NavBrain has no embeddings yet.",
            "Build Embeddings",
          );

          if (action === "Build Embeddings") {
            await vscode.commands.executeCommand(
              "nav.navBrainBuildEmbeddings",
            );
          }

          return;
        }

        const embeddingProfile = getNavBrainEmbeddingProfile();

        if (!embeddingProfile) {
          vscode.window.showWarningMessage(getMissingEmbeddingProfileMessage());
          return;
        }

        if (await store.getVectorState(
          index,
          getNavBrainVectorIdentity(embeddingProfile),
        ) !== "readable") {
          const action = await vscode.window.showWarningMessage(
            "NavBrain embeddings are stale or were built with a different embedding profile.",
            "Build Embeddings",
          );

          if (action === "Build Embeddings") {
            await vscode.commands.executeCommand("nav.navBrainBuildEmbeddings");
          }
          return;
        }

        const query = await vscode.window.showInputBox({
          prompt: "Semantic Search NavBrain",
          placeHolder: "Where is provider selection handled?",
          ignoreFocusOut: true,
        });

        if (!query?.trim()) {
          return;
        }

        const provider = createNavBrainEmbeddingProvider(embeddingProfile);
        const expandedQuery = expandNavBrainQueryForCodeSearch(query);
        const [queryVector] = await provider.embed([expandedQuery]);
        const results = semanticSearch.search(
          index,
          vectorIndex,
          queryVector,
          8,
          expandedQuery,
        );

        if (!results.length) {
          vscode.window.showInformationMessage(
            "NavBrain semantic search found no matches.",
          );
          return;
        }

        await showSearchResults(results, "Choose a semantic NavBrain result");
      },
    ),
    vscode.commands.registerCommand("nav.navBrainStatus", async () => {
      const workspaceStorage = getNavBrainWorkspaceStorage(
        context.globalStorageUri,
      );
      const store = new NavBrainStore(workspaceStorage.storageUri);
      const index = await store.load();
      const vectorIndex = await store.loadVectors();
      const embeddingProfile = getNavBrainEmbeddingProfile();
      const vectorState = await store.getVectorState(
        index,
        embeddingProfile ? getNavBrainVectorIdentity(embeddingProfile) : undefined,
      );
      const reconciliation = store.reconciliation.state;
      const reconciliationLabel = reconciliation.status === 'reconciled' && reconciliation.revision
        ? `reconciled @ ${reconciliation.revision.sourceSetFingerprint.slice(0, 12)} (scope ${reconciliation.revision.scopeVersion.slice(0, 8)}), observed ${reconciliation.revision.observedAt}`
        : `${reconciliation.status}${reconciliation.error ? `: ${reconciliation.error}` : ''}`;

      if (!index) {
        vscode.window.showInformationMessage(`NavBrain has no index yet. Reconciliation: ${reconciliationLabel}.`);
        return;
      }

      vscode.window.showInformationMessage(
        `NavBrain (${workspaceStorage.label}): ${index.chunkCount} chunk(s), ${index.fileCount ?? "unknown"} file(s), indexed ${new Date(
          index.indexedAt,
        ).toLocaleString()}. Source: ${getChunkCount(index, "source")}, docs: ${getChunkCount(
          index,
          "docs",
        )}, other: ${getChunkCount(index, "other")}. Embeddings: ${
          vectorIndex && vectorState === "readable"
            ? `${vectorIndex.manifest.chunkIds.length} chunk(s), ${vectorIndex.manifest.embeddingModel}`
            : vectorState === "stale"
              ? "stale; rebuild required"
            : vectorState === "unreadable"
              ? "files found but unreadable"
              : "not built"
        }. Reconciliation: ${reconciliationLabel}. Embedding profile: ${formatNavBrainEmbeddingProfile(embeddingProfile)}.`,
      );
    }),
    vscode.commands.registerCommand("nav.navBrainClearStorage", async () => {
      const workspaceStorage = getNavBrainWorkspaceStorage(
        context.globalStorageUri,
      );
      const confirmed = await vscode.window.showWarningMessage(
        `Clear NavBrain index and embeddings for ${workspaceStorage.label}? This does not delete repository files.`,
        {
          modal: true,
        },
        "Clear NavBrain Storage",
      );

      if (confirmed !== "Clear NavBrain Storage") {
        return;
      }

      await new NavBrainStore(workspaceStorage.storageUri).clear();
      vscode.window.showInformationMessage(
        `NavBrain storage cleared for ${workspaceStorage.label}.`,
      );
    }),
  );
}

async function indexWorkspace(
  store: NavBrainStore,
  indexer: NavBrainIndexer,
): Promise<void> {
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "NavBrain: indexing workspace...",
      cancellable: false,
    },
    async (progress) => {
      const index = await indexer.indexWorkspace(progress);
      await store.save(index);

      vscode.window.showInformationMessage(
        `NavBrain indexed ${index.chunkCount} chunk(s) from ${index.fileCount ?? "unknown"} file(s). Source: ${getChunkCount(
          index,
          "source",
        )}, docs: ${getChunkCount(index, "docs")}, other: ${getChunkCount(
          index,
          "other",
        )}.`,
      );
    },
  );
}

async function ensureIndex(
  store: NavBrainStore,
): Promise<NavBrainIndex | undefined> {
  const index = await store.load();

  if (index) {
    return index;
  }

  const action = await vscode.window.showWarningMessage(
    "NavBrain has no index yet.",
    "Index Workspace",
  );

  if (action === "Index Workspace") {
    await vscode.commands.executeCommand("nav.navBrainIndex");
  }

  return undefined;
}

async function buildEmbeddings(
  store: NavBrainStore,
  index: NavBrainIndex,
): Promise<void> {
  const embeddingProfile = getNavBrainEmbeddingProfile();

  if (!embeddingProfile) {
    throw new Error(getMissingEmbeddingProfileMessage());
  }

  const provider = createNavBrainEmbeddingProvider(embeddingProfile);
  const existingVectorIndex = await store.loadVectors();
  let lastCompleted = 0;

  const build = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "NavBrain: building embeddings...",
      cancellable: false,
    },
    async (progress) => buildIncrementalNavBrainVectorIndex({
      index,
      profile: embeddingProfile,
      existing: existingVectorIndex,
      batchSize: EMBEDDING_BATCH_SIZE,
      embed: (inputs) => provider.embed(inputs),
      onProgress: (state) => {
        const newlyCompleted = Math.max(0, state.completed - lastCompleted);
        lastCompleted = Math.max(lastCompleted, state.completed);
        progress.report({
          message: `${state.completed}/${state.total}; ${state.generated} generated, ${state.reused} reused`,
          increment: (newlyCompleted / Math.max(state.total, 1)) * 100,
        });
      },
    }),
  );

  if (!build.vectorIndex) {
    vscode.window.showWarningMessage("NavBrain produced no embeddings.");
    return;
  }

  const currentIndex = await store.load();

  if (!currentIndex || !areNavBrainIndexesEquivalent(index, currentIndex)) {
    throw new Error(
      "NavBrain index changed while embeddings were being built. Generated vectors were discarded; run Build Embeddings again.",
    );
  }

  build.vectorIndex.manifest.sourceIndexIndexedAt = currentIndex.indexedAt;

  await store.saveVectors(build.vectorIndex);
  const savedVectorIndex = await store.loadVectors();

  if (!savedVectorIndex) {
    throw new Error(
      "NavBrain saved embeddings, but could not read them back from storage.",
    );
  }

  vscode.window.showInformationMessage(
    `NavBrain embeddings ready: ${build.generatedCount} generated, ${build.reusedCount} reused with ${formatNavBrainEmbeddingProfile(embeddingProfile)}.`,
  );
}

function getChunkCount(
  index: NavBrainIndex,
  kind: "source" | "docs" | "other",
): number {
  if (kind === "source" && typeof index.sourceChunkCount === "number") {
    return index.sourceChunkCount;
  }

  if (kind === "docs" && typeof index.docsChunkCount === "number") {
    return index.docsChunkCount;
  }

  if (kind === "other" && typeof index.otherChunkCount === "number") {
    return index.otherChunkCount;
  }

  return index.chunks.filter((chunk) => {
    const normalizedPath = chunk.relativePath.replace(/\\/g, "/").toLowerCase();
    const isSource =
      normalizedPath.startsWith("src/") ||
      normalizedPath.startsWith("lib/") ||
      normalizedPath.startsWith("app/") ||
      normalizedPath.startsWith("packages/");
    const isDocs =
      normalizedPath.startsWith("docs/") || normalizedPath.endsWith(".md");

    if (kind === "source") {
      return isSource;
    }

    if (kind === "docs") {
      return isDocs;
    }

    return !isSource && !isDocs;
  }).length;
}

async function showSearchResults(
  results: NavBrainSearchResult[],
  placeHolder: string,
): Promise<void> {
  const selected = await vscode.window.showQuickPick(
    results.map((result) => ({
      label: result.chunk.relativePath,
      description: `lines ${result.chunk.startLine}-${result.chunk.endLine} - score ${result.score.toFixed(3)}`,
      detail: getSnippet(result.chunk.text, 260),
      result,
    })),
    {
      matchOnDescription: true,
      matchOnDetail: true,
      placeHolder,
    },
  );

  if (!selected) {
    return;
  }

  const uri = vscode.Uri.parse(selected.result.chunk.uri);
  const document = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(document);
  const line = Math.max(selected.result.chunk.startLine - 1, 0);
  const position = new vscode.Position(line, 0);

  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(
    new vscode.Range(position, position),
    vscode.TextEditorRevealType.InCenter,
  );
}
