import { createHash } from "crypto";
import { ModelProfile } from "../modelRegistry";
import { getSnippet } from "./navBrainText";
import {
  NavBrainChunk,
  NavBrainIncrementalVectorManifest,
  NavBrainIndex,
  NavBrainVectorIndex,
} from "./navBrainTypes";
import { NavBrainVectorIdentity } from "./navBrainVectorState";

export const NAV_BRAIN_EMBEDDING_TEMPLATE_VERSION = "path-snippet-v1";
export const NAV_BRAIN_EMBEDDING_SNIPPET_CHARS = 1_800;

export interface NavBrainVectorBuildProgress {
  completed: number;
  total: number;
  generated: number;
  reused: number;
}

export interface NavBrainVectorBuildResult {
  vectorIndex?: NavBrainVectorIndex;
  generatedCount: number;
  reusedCount: number;
}

export interface NavBrainVectorBuildRequest {
  index: NavBrainIndex;
  profile: Pick<ModelProfile, "provider" | "id" | "endpoint">;
  existing?: NavBrainVectorIndex;
  batchSize?: number;
  embed(inputs: string[]): Promise<number[][]>;
  onProgress?(progress: NavBrainVectorBuildProgress): void;
}

interface EmbeddingEntry {
  chunk: NavBrainChunk;
  input: string;
  inputHash: string;
  row: number;
}

export async function buildIncrementalNavBrainVectorIndex(
  request: NavBrainVectorBuildRequest,
): Promise<NavBrainVectorBuildResult> {
  const entries = request.index.chunks.map((chunk, row) => {
    const input = buildNavBrainEmbeddingInput(chunk);
    return {
      chunk,
      input,
      inputHash: getNavBrainEmbeddingInputHash(input),
      row,
    };
  });
  if (!entries.length) {
    return { generatedCount: 0, reusedCount: 0 };
  }

  const reusable = getReusableVectors(request.existing, request.profile);
  const rows: Array<Float32Array | number[] | undefined> = new Array(entries.length);
  const reusedEntries: EmbeddingEntry[] = [];
  const pendingEntries: EmbeddingEntry[] = [];
  for (const entry of entries) {
    const vector = reusable?.vectorsByInputHash.get(entry.inputHash);
    if (vector) {
      rows[entry.row] = vector;
      reusedEntries.push(entry);
    } else {
      pendingEntries.push(entry);
    }
  }

  let dimension = reusedEntries.length ? reusable?.dimension : undefined;
  let generatedCount = 0;
  let reusedCount = reusedEntries.length;
  const batchSize = Math.max(1, request.batchSize ?? 8);
  request.onProgress?.({ completed: reusedCount, total: entries.length, generated: 0, reused: reusedCount });

  const generatedDimension = await embedEntries(
    pendingEntries,
    rows,
    request,
    batchSize,
    () => ({ generated: generatedCount, reused: reusedCount }),
    (count) => { generatedCount += count; },
  );

  if (generatedDimension !== undefined && dimension !== undefined && generatedDimension !== dimension) {
    // The provider changed dimensions under the same configured identity. The
    // newly generated rows are still valid; rebuild only the rows provisionally
    // taken from the old cache, then publish one dimension-consistent index.
    reusedCount = 0;
    const replacementDimension = await embedEntries(
      reusedEntries,
      rows,
      request,
      batchSize,
      () => ({ generated: generatedCount, reused: 0 }),
      (count) => { generatedCount += count; },
      generatedDimension,
    );
    dimension = replacementDimension ?? generatedDimension;
  } else {
    dimension = generatedDimension ?? dimension;
  }

  if (!dimension || rows.some((row) => !row)) {
    throw new Error("NavBrain could not produce a complete vector set.");
  }
  if (rows.some((row) => row?.length !== dimension)) {
    throw new Error("NavBrain received inconsistent embedding dimensions from the embedding provider.");
  }

  const flatVectors = new Float32Array(entries.length * dimension);
  rows.forEach((vector, row) => flatVectors.set(vector!, row * dimension));
  const manifest: NavBrainIncrementalVectorManifest = {
    schemaVersion: 2,
    indexedAt: new Date().toISOString(),
    sourceIndexIndexedAt: request.index.indexedAt,
    embeddingProvider: request.profile.provider,
    embeddingModel: request.profile.id,
    endpoint: request.profile.endpoint,
    dimension,
    chunkIds: entries.map((entry) => entry.chunk.id),
    embeddingTemplateVersion: NAV_BRAIN_EMBEDDING_TEMPLATE_VERSION,
    embeddingInputHashes: entries.map((entry) => entry.inputHash),
  };

  return {
    vectorIndex: { manifest, vectors: flatVectors },
    generatedCount,
    reusedCount,
  };
}

export function buildNavBrainEmbeddingInput(chunk: NavBrainChunk): string {
  return `${chunk.relativePath}\n${getSnippet(chunk.text, NAV_BRAIN_EMBEDDING_SNIPPET_CHARS)}`;
}

export function getNavBrainEmbeddingInputHash(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function getNavBrainVectorIdentity(
  profile: Pick<ModelProfile, "provider" | "id" | "endpoint">,
): NavBrainVectorIdentity {
  return {
    embeddingProvider: profile.provider,
    embeddingModel: profile.id,
    endpoint: profile.endpoint,
    embeddingTemplateVersion: NAV_BRAIN_EMBEDDING_TEMPLATE_VERSION,
  };
}

async function embedEntries(
  entries: EmbeddingEntry[],
  rows: Array<Float32Array | number[] | undefined>,
  request: NavBrainVectorBuildRequest,
  batchSize: number,
  getCounts: () => { generated: number; reused: number },
  addGenerated: (count: number) => void,
  expectedDimension?: number,
): Promise<number | undefined> {
  let dimension = expectedDimension;
  for (let start = 0; start < entries.length; start += batchSize) {
    const batch = entries.slice(start, start + batchSize);
    const vectors = await request.embed(batch.map((entry) => entry.input));
    if (vectors.length !== batch.length) {
      throw new Error(`NavBrain expected ${batch.length} embedding vector(s), but received ${vectors.length}.`);
    }
    const batchDimension = vectors[0]?.length;
    if (!batchDimension || vectors.some((vector) => vector.length !== batchDimension)) {
      throw new Error("NavBrain received inconsistent embedding dimensions from the embedding provider.");
    }
    if (dimension !== undefined && dimension !== batchDimension) {
      throw new Error("NavBrain received inconsistent embedding dimensions from the embedding provider.");
    }
    dimension = batchDimension;
    batch.forEach((entry, index) => { rows[entry.row] = vectors[index]; });
    addGenerated(batch.length);
    const counts = getCounts();
    request.onProgress?.({
      completed: counts.generated + counts.reused,
      total: request.index.chunks.length,
      generated: counts.generated,
      reused: counts.reused,
    });
  }
  return dimension;
}

function getReusableVectors(
  existing: NavBrainVectorIndex | undefined,
  profile: Pick<ModelProfile, "provider" | "id" | "endpoint">,
): { dimension: number; vectorsByInputHash: Map<string, Float32Array> } | undefined {
  const manifest = existing?.manifest;
  if (!existing || !manifest || manifest.schemaVersion !== 2 ||
      manifest.embeddingTemplateVersion !== NAV_BRAIN_EMBEDDING_TEMPLATE_VERSION ||
      manifest.embeddingProvider !== profile.provider ||
      manifest.embeddingModel !== profile.id ||
      manifest.endpoint !== profile.endpoint ||
      manifest.embeddingInputHashes.length !== manifest.chunkIds.length ||
      existing.vectors.length !== manifest.chunkIds.length * manifest.dimension) {
    return undefined;
  }
  const vectorsByInputHash = new Map<string, Float32Array>();
  manifest.embeddingInputHashes.forEach((hash, row) => {
    const offset = row * manifest.dimension;
    vectorsByInputHash.set(hash, existing.vectors.slice(offset, offset + manifest.dimension));
  });
  return { dimension: manifest.dimension, vectorsByInputHash };
}
