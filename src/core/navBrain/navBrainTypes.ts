export interface NavBrainChunk {
  id: string;
  uri: string;
  relativePath: string;
  startLine: number;
  endLine: number;
  text: string;
  terms: Record<string, number>;
}

export interface NavBrainIndex {
  schemaVersion: 1;
  workspaceName: string;
  indexedAt: string;
  chunkCount: number;
  fileCount?: number;
  sourceChunkCount?: number;
  docsChunkCount?: number;
  otherChunkCount?: number;
  chunks: NavBrainChunk[];
}

export interface NavBrainSearchResult {
  chunk: NavBrainChunk;
  score: number;
}

interface NavBrainVectorManifestBase {
  indexedAt: string;
  sourceIndexIndexedAt?: string;
  embeddingProvider: string;
  embeddingModel: string;
  endpoint?: string;
  dimension: number;
  chunkIds: string[];
}

export interface NavBrainLegacyVectorManifest extends NavBrainVectorManifestBase {
  schemaVersion: 1;
}

export interface NavBrainIncrementalVectorManifest extends NavBrainVectorManifestBase {
  schemaVersion: 2;
  embeddingTemplateVersion: string;
  embeddingInputHashes: string[];
}

export type NavBrainVectorManifest =
  | NavBrainLegacyVectorManifest
  | NavBrainIncrementalVectorManifest;

export interface NavBrainVectorIndex {
  manifest: NavBrainVectorManifest;
  vectors: Float32Array;
}

export interface NavBrainSourceVersion {
  uri: string;
  relativePath: string;
  sourceVersion: string;
}

export interface NavBrainWorkspaceRevision {
  scopeVersion: string;
  sourceSetFingerprint: string;
  observedAt: string;
}

export interface NavBrainSourceManifest {
  schemaVersion: 1;
  scopeVersion: string;
  sourceSetFingerprint: string;
  indexFingerprint: string;
  sources: NavBrainSourceVersion[];
}
