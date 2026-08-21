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

export interface NavBrainVectorManifest {
  schemaVersion: 1;
  indexedAt: string;
  sourceIndexIndexedAt?: string;
  embeddingProvider: "ollama";
  embeddingModel: string;
  endpoint: string;
  dimension: number;
  chunkIds: string[];
}

export interface NavBrainVectorIndex {
  manifest: NavBrainVectorManifest;
  vectors: Float32Array;
}
