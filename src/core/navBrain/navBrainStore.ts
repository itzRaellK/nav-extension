import * as vscode from "vscode";
import { randomUUID } from 'crypto';
import {
  NavBrainIndex,
  NavBrainVectorIndex,
  NavBrainVectorManifest,
  NavBrainSourceManifest,
} from "./navBrainTypes";
import {
  isNavBrainVectorIndexCurrent,
  NavBrainVectorIdentity,
} from "./navBrainVectorState";
import { getNavBrainReconciliationTracker } from './navBrainReconciliationState';

const INDEX_FILE_NAME = "navbrain-index.json";
const VECTOR_MANIFEST_FILE_NAME = "navbrain-vectors.json";
const VECTOR_FILE_NAME = "navbrain-vectors.bin";
const SOURCE_MANIFEST_FILE_NAME = 'navbrain-sources.json';
export const NAV_BRAIN_CACHE_TTL_MS = 10 * 60 * 1_000;

interface NavBrainMemoryCacheEntry {
  indexRevision: number;
  indexLoaded: boolean;
  index?: NavBrainIndex;
  vectorRevision: number;
  vectorsLoaded: boolean;
  vectors?: NavBrainVectorIndex;
  expirationTimer?: NodeJS.Timeout;
}

export class NavBrainStore {
  private static readonly mutationQueues = new Map<string, Promise<void>>();
  private static readonly memoryCache = new Map<
    string,
    NavBrainMemoryCacheEntry
  >();

  constructor(
    private readonly storageUri: vscode.Uri,
    private readonly cacheTtlMs = getNavBrainCacheTtlMs(),
  ) {}

  get reconciliation() {
    return getNavBrainReconciliationTracker(this.storageUri.toString());
  }

  // Unlike retrieval's best-effort load, verification must not hide read/parse errors.
  async loadForReconciliation(): Promise<NavBrainIndex | undefined> {
    const index = await this.readJson<NavBrainIndex>(this.getIndexUri());
    if (index !== undefined && (!index || index.schemaVersion !== 1 || !Array.isArray(index.chunks) ||
      typeof index.workspaceName !== 'string' || typeof index.indexedAt !== 'string')) {
      throw new Error('Invalid NavBrain index; reconciliation was not completed.');
    }
    return index;
  }

  async loadSourceManifest(): Promise<NavBrainSourceManifest | undefined> {
    const manifest = await this.readJson<NavBrainSourceManifest>(
      vscode.Uri.joinPath(this.storageUri, SOURCE_MANIFEST_FILE_NAME),
    );
    if (manifest !== undefined && (!manifest || manifest.schemaVersion !== 1 ||
      typeof manifest.scopeVersion !== 'string' ||
      typeof manifest.sourceSetFingerprint !== 'string' ||
      typeof manifest.indexFingerprint !== 'string' || !Array.isArray(manifest.sources) ||
      !manifest.sources.every((source) => typeof source.uri === 'string' &&
        typeof source.relativePath === 'string' && typeof source.sourceVersion === 'string'))) {
      throw new Error('Invalid NavBrain source manifest; reconciliation was not completed.');
    }
    return manifest;
  }

  async commitReconciliation(
    generation: number,
    index: NavBrainIndex | undefined,
    manifest: NavBrainSourceManifest,
  ): Promise<boolean> {
    return this.withMutation(async () => {
      if (this.reconciliation.generation !== generation) {
        return false;
      }
      if (index) {
        await this.writeIndex(index);
      }
      if (this.reconciliation.generation !== generation) {
        return false;
      }
      const previous = await this.loadSourceManifest();
      if (JSON.stringify(previous) !== JSON.stringify(manifest)) {
        await this.writeJsonAtomically(
          vscode.Uri.joinPath(this.storageUri, SOURCE_MANIFEST_FILE_NAME), manifest,
        );
      }
      return this.reconciliation.generation === generation;
    });
  }

  async load(): Promise<NavBrainIndex | undefined> {
    const cache = this.getCacheEntry();

    if (cache.indexLoaded) {
      this.touchCache(cache);
      return cache.index;
    }

    const indexUri = this.getIndexUri();
    const revision = cache.indexRevision;
    let loadedIndex: NavBrainIndex | undefined;

    try {
      const content = await vscode.workspace.fs.readFile(indexUri);
      loadedIndex = JSON.parse(
        Buffer.from(content).toString("utf8"),
      ) as NavBrainIndex;
    } catch {
      loadedIndex = undefined;
    }

    if (cache.indexRevision === revision) {
      cache.index = loadedIndex;
      cache.indexLoaded = true;
    }

    this.touchCache(cache);
    return cache.index;
  }

  async save(index: NavBrainIndex): Promise<void> {
    this.reconciliation.markDirty();
    await this.withMutation(() => this.writeIndex(index));
  }

  async loadVectors(): Promise<NavBrainVectorIndex | undefined> {
    const cache = this.getCacheEntry();

    if (cache.vectorsLoaded) {
      this.touchCache(cache);
      return cache.vectors;
    }

    const revision = cache.vectorRevision;
    let loadedVectors: NavBrainVectorIndex | undefined;

    try {
      const manifestContent = await vscode.workspace.fs.readFile(
        this.getVectorManifestUri(),
      );
      const vectorContent = await vscode.workspace.fs.readFile(
        this.getVectorUri(),
      );
      const manifest = JSON.parse(
        Buffer.from(manifestContent).toString("utf8"),
      ) as NavBrainVectorManifest;
      if (!isValidVectorManifest(manifest)) {
        throw new Error("Invalid NavBrain vector manifest.");
      }
      const expectedLength = manifest.chunkIds.length * manifest.dimension;

      if (vectorContent.byteLength % Float32Array.BYTES_PER_ELEMENT !== 0) {
        throw new Error("NavBrain vector file is not Float32-aligned.");
      }

      const alignedVectorBytes = new Uint8Array(vectorContent.byteLength);
      alignedVectorBytes.set(vectorContent);
      const vectorView = new Float32Array(alignedVectorBytes.buffer);

      if (vectorView.length !== expectedLength) {
        throw new Error("NavBrain vector file length does not match its manifest.");
      }

      loadedVectors = {
        manifest,
        vectors: new Float32Array(vectorView),
      };
    } catch {
      loadedVectors = undefined;
    }

    if (cache.vectorRevision === revision) {
      cache.vectors = loadedVectors;
      cache.vectorsLoaded = true;
    }

    this.touchCache(cache);
    return cache.vectors;
  }

  async saveVectors(vectorIndex: NavBrainVectorIndex): Promise<void> {
    await vscode.workspace.fs.createDirectory(this.storageUri);
    const cache = this.getCacheEntry();
    cache.vectorRevision += 1;
    cache.vectors = vectorIndex;
    cache.vectorsLoaded = true;
    this.touchCache(cache);

    try {
      await vscode.workspace.fs.writeFile(
        this.getVectorManifestUri(),
        Buffer.from(JSON.stringify(vectorIndex.manifest, null, 2), "utf8"),
      );

      await vscode.workspace.fs.writeFile(
        this.getVectorUri(),
        Uint8Array.from(
          new Uint8Array(
            vectorIndex.vectors.buffer,
            vectorIndex.vectors.byteOffset,
            vectorIndex.vectors.byteLength,
          ),
        ),
      );
    } catch (error) {
      cache.vectorRevision += 1;
      cache.vectors = undefined;
      cache.vectorsLoaded = false;
      throw error;
    }
  }

  async invalidateVectors(): Promise<void> {
    const cache = this.getCacheEntry();
    cache.vectorRevision += 1;
    cache.vectors = undefined;
    cache.vectorsLoaded = true;
    this.touchCache(cache);

    await Promise.all([
      this.deleteIfExists(this.getVectorManifestUri()),
      this.deleteIfExists(this.getVectorUri()),
    ]);
  }

  async clear(): Promise<void> {
    this.reconciliation.markDirty();
    await this.withMutation(async () => {
      NavBrainStore.clearMemoryCache(this.storageUri);
      try {
        await vscode.workspace.fs.delete(this.storageUri, { recursive: true, useTrash: false });
      } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
          throw error;
        }
      }
    });
  }

  async getVectorState(
    index?: NavBrainIndex,
    identity?: NavBrainVectorIdentity,
  ): Promise<"missing" | "readable" | "stale" | "unreadable"> {
    const hasFiles = await this.hasVectorFiles();

    if (!hasFiles) {
      return "missing";
    }

    const vectorIndex = await this.loadVectors();

    if (!vectorIndex) {
      return "unreadable";
    }

    return index && !isNavBrainVectorIndexCurrent(index, vectorIndex, identity)
      ? "stale"
      : "readable";
  }

  async hasVectorFiles(): Promise<boolean> {
    try {
      await vscode.workspace.fs.stat(this.getVectorManifestUri());
      await vscode.workspace.fs.stat(this.getVectorUri());
      return true;
    } catch {
      return false;
    }
  }

  static clearMemoryCache(storageUri?: vscode.Uri): void {
    if (storageUri) {
      const key = storageUri.toString();
      const entry = NavBrainStore.memoryCache.get(key);
      clearTimeout(entry?.expirationTimer);
      NavBrainStore.memoryCache.delete(key);
      return;
    }

    NavBrainStore.memoryCache.forEach((entry) =>
      clearTimeout(entry.expirationTimer),
    );
    NavBrainStore.memoryCache.clear();
  }

  private getCacheEntry(): NavBrainMemoryCacheEntry {
    const key = this.storageUri.toString();
    let entry = NavBrainStore.memoryCache.get(key);

    if (!entry) {
      entry = {
        indexRevision: 0,
        indexLoaded: false,
        vectorRevision: 0,
        vectorsLoaded: false,
      };
      NavBrainStore.memoryCache.set(key, entry);
    }

    return entry;
  }

  private touchCache(entry: NavBrainMemoryCacheEntry): void {
    clearTimeout(entry.expirationTimer);

    const key = this.storageUri.toString();
    entry.expirationTimer = setTimeout(() => {
      NavBrainStore.memoryCache.delete(key);
    }, Math.max(1, this.cacheTtlMs));
    entry.expirationTimer.unref?.();
  }

  private async deleteIfExists(uri: vscode.Uri): Promise<void> {
    try {
      await vscode.workspace.fs.delete(uri, {
        recursive: false,
        useTrash: false,
      });
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") {
        return;
      }

      throw error;
    }
  }

  private async withMutation<T>(operation: () => Promise<T>): Promise<T> {
    const key = this.storageUri.toString();
    const previous = NavBrainStore.mutationQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    NavBrainStore.mutationQueues.set(key, current);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (NavBrainStore.mutationQueues.get(key) === current) {
        NavBrainStore.mutationQueues.delete(key);
      }
    }
  }

  private async writeIndex(index: NavBrainIndex): Promise<void> {
    await this.writeJsonAtomically(this.getIndexUri(), index);
    const cache = this.getCacheEntry();
    cache.indexRevision += 1;
    cache.index = index;
    cache.indexLoaded = true;
    this.touchCache(cache);
  }

  protected async writeJsonAtomically(uri: vscode.Uri, value: unknown): Promise<void> {
    await vscode.workspace.fs.createDirectory(this.storageUri);
    const temporary = uri.with({ path: `${uri.path}.${randomUUID()}.tmp` });
    try {
      await vscode.workspace.fs.writeFile(temporary, Buffer.from(JSON.stringify(value, null, 2), 'utf8'));
      await vscode.workspace.fs.rename(temporary, uri, { overwrite: true });
    } finally {
      await this.deleteIfExists(temporary);
    }
  }

  private async readJson<T>(uri: vscode.Uri): Promise<T | undefined> {
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      return JSON.parse(Buffer.from(bytes).toString('utf8')) as T;
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
        return undefined;
      }
      throw error;
    }
  }

  private getIndexUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, INDEX_FILE_NAME);
  }

  private getVectorManifestUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, VECTOR_MANIFEST_FILE_NAME);
  }

  private getVectorUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, VECTOR_FILE_NAME);
  }
}

function isValidVectorManifest(value: unknown): value is NavBrainVectorManifest {
  if (!value || typeof value !== "object") {
    return false;
  }
  const manifest = value as Record<string, unknown>;
  const chunkIds = manifest.chunkIds;
  const commonValid =
    (manifest.schemaVersion === 1 || manifest.schemaVersion === 2) &&
    typeof manifest.indexedAt === "string" &&
    typeof manifest.embeddingProvider === "string" &&
    typeof manifest.embeddingModel === "string" &&
    typeof manifest.dimension === "number" &&
    Number.isInteger(manifest.dimension) &&
    manifest.dimension > 0 &&
    Array.isArray(chunkIds) &&
    chunkIds.every((id) => typeof id === "string");
  if (!commonValid) {
    return false;
  }
  if (manifest.schemaVersion === 1) {
    return true;
  }
  const inputHashes = manifest.embeddingInputHashes;
  return typeof manifest.embeddingTemplateVersion === "string" &&
    Array.isArray(inputHashes) &&
    inputHashes.length === chunkIds.length &&
    inputHashes.every((hash) => typeof hash === "string");
}

function getNavBrainCacheTtlMs(): number {
  return Math.max(
    1_000,
    vscode.workspace
      .getConfiguration("nav.navBrain")
      .get("cacheTtlMs", NAV_BRAIN_CACHE_TTL_MS),
  );
}
