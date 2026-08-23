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
  NavBrainVectorIndex,
} from "../core/navBrain/navBrainTypes";
import { areNavBrainIndexesEquivalent } from "../core/navBrain/navBrainIndexUpdates";
import {
  createNavBrainEmbeddingProvider,
  formatNavBrainEmbeddingProfile,
  getMissingEmbeddingProfileMessage,
  getNavBrainEmbeddingProfile,
  getNavBrainEmbeddingProfileForManifest,
} from "../core/navBrain/navBrainEmbeddingProfiles";
import { getConfiguredModelProfiles } from "../core/userModelSettings";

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

        const query = await vscode.window.showInputBox({
          prompt: "Semantic Search NavBrain",
          placeHolder: "Where is provider selection handled?",
          ignoreFocusOut: true,
        });

        if (!query?.trim()) {
          return;
        }

        const embeddingProfile = getNavBrainEmbeddingProfileForManifest(
          getConfiguredModelProfiles(),
          vectorIndex.manifest,
        );

        if (!embeddingProfile) {
          vscode.window.showWarningMessage(
            "NavBrain embeddings were built with a model that is no longer configured. Add that embedding model again or rebuild embeddings with the current embedding profile.",
          );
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
      const vectorState = await store.getVectorState(index);
      const embeddingProfile = getNavBrainEmbeddingProfile();

      if (!index) {
        vscode.window.showInformationMessage("NavBrain has no index yet.");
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
        }. Embedding profile: ${formatNavBrainEmbeddingProfile(embeddingProfile)}.`,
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
  const vectors: number[][] = [];

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "NavBrain: building embeddings...",
      cancellable: false,
    },
    async (progress) => {
      for (
        let start = 0;
        start < index.chunks.length;
        start += EMBEDDING_BATCH_SIZE
      ) {
        const batch = index.chunks.slice(start, start + EMBEDDING_BATCH_SIZE);
        const embeddings = await provider.embed(
          batch.map(
            (chunk) => `${chunk.relativePath}\n${getSnippet(chunk.text, 1800)}`,
          ),
        );

        vectors.push(...embeddings);
        progress.report({
          message: `${Math.min(start + batch.length, index.chunkCount)}/${index.chunkCount}`,
          increment: (batch.length / Math.max(index.chunkCount, 1)) * 100,
        });
      }
    },
  );

  if (!vectors.length) {
    vscode.window.showWarningMessage("NavBrain produced no embeddings.");
    return;
  }

  const dimension = vectors[0].length;

  if (vectors.some((vector) => vector.length !== dimension)) {
    throw new Error(
      "NavBrain received inconsistent embedding dimensions from the embedding provider.",
    );
  }

  const flatVectors = new Float32Array(vectors.length * dimension);

  vectors.forEach((vector, row) => {
    flatVectors.set(vector, row * dimension);
  });

  const vectorIndex: NavBrainVectorIndex = {
    manifest: {
      schemaVersion: 1,
      indexedAt: new Date().toISOString(),
      sourceIndexIndexedAt: index.indexedAt,
      embeddingProvider: embeddingProfile.provider,
      embeddingModel: embeddingProfile.id,
      endpoint: embeddingProfile.endpoint,
      dimension,
      chunkIds: index.chunks.map((chunk) => chunk.id),
    },
    vectors: flatVectors,
  };

  const currentIndex = await store.load();

  if (!currentIndex || !areNavBrainIndexesEquivalent(index, currentIndex)) {
    throw new Error(
      "NavBrain index changed while embeddings were being built. Generated vectors were discarded; run Build Embeddings again.",
    );
  }

  vectorIndex.manifest.sourceIndexIndexedAt = currentIndex.indexedAt;

  await store.saveVectors(vectorIndex);
  const savedVectorIndex = await store.loadVectors();

  if (!savedVectorIndex) {
    throw new Error(
      "NavBrain saved embeddings, but could not read them back from storage.",
    );
  }

  vscode.window.showInformationMessage(
    `NavBrain embedded ${vectors.length} chunk(s) with ${formatNavBrainEmbeddingProfile(embeddingProfile)}.`,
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
