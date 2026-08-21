import { NavBrainIndex, NavBrainVectorIndex } from "./navBrainTypes";

export function isNavBrainVectorIndexCurrent(
  index: NavBrainIndex,
  vectorIndex: NavBrainVectorIndex,
): boolean {
  if (vectorIndex.manifest.sourceIndexIndexedAt) {
    return vectorIndex.manifest.sourceIndexIndexedAt === index.indexedAt;
  }

  if (vectorIndex.manifest.chunkIds.length !== index.chunks.length) {
    return false;
  }

  const indexedChunkIds = new Set(index.chunks.map((chunk) => chunk.id));
  return vectorIndex.manifest.chunkIds.every((id) => indexedChunkIds.has(id));
}
