import * as vscode from "vscode";
import {
  NavBrainIndex,
  NavBrainVectorIndex,
  NavBrainVectorManifest,
} from "./navBrainTypes";
import { isNavBrainVectorIndexCurrent } from "./navBrainVectorState";

const INDEX_FILE_NAME = "navbrain-index.json";
const VECTOR_MANIFEST_FILE_NAME = "navbrain-vectors.json";
const VECTOR_FILE_NAME = "navbrain-vectors.bin";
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
  private static readonly memoryCache = new Map<
    string,
    NavBrainMemoryCacheEntry
  >();

  constructor(
    private readonly storageUri: vscode.Uri,
    private readonly cacheTtlMs = getNavBrainCacheTtlMs(),
  ) {}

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
    await vscode.workspace.fs.createDirectory(this.storageUri);
    const cache = this.getCacheEntry();
    cache.indexRevision += 1;
    cache.index = index;
    cache.indexLoaded = true;
    this.touchCache(cache);

    try {
      await vscode.workspace.fs.writeFile(
        this.getIndexUri(),
        Buffer.from(JSON.stringify(index, null, 2), "utf8"),
      );
    } catch (error) {
      cache.indexRevision += 1;
      cache.index = undefined;
      cache.indexLoaded = false;
      throw error;
    }

    await this.invalidateVectors();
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
    NavBrainStore.clearMemoryCache(this.storageUri);

    try {
      await vscode.workspace.fs.delete(this.storageUri, {
        recursive: true,
        useTrash: false,
      });
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") {
        return;
      }

      throw error;
    }
  }

  async getVectorState(
    index?: NavBrainIndex,
  ): Promise<"missing" | "readable" | "stale" | "unreadable"> {
    const hasFiles = await this.hasVectorFiles();

    if (!hasFiles) {
      return "missing";
    }

    const vectorIndex = await this.loadVectors();

    if (!vectorIndex) {
      return "unreadable";
    }

    return index && !isNavBrainVectorIndexCurrent(index, vectorIndex)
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

function getNavBrainCacheTtlMs(): number {
  return Math.max(
    1_000,
    vscode.workspace
      .getConfiguration("nav.navBrain")
      .get("cacheTtlMs", NAV_BRAIN_CACHE_TTL_MS),
  );
}
