import { createNavBrainIndex } from "./navBrainIndexer";
import { NavBrainChunk, NavBrainIndex } from "./navBrainTypes";

export interface NavBrainFileUpdate {
  uri: string;
  relativePath: string;
  chunks?: NavBrainChunk[];
}

export function applyNavBrainFileUpdates(
  index: NavBrainIndex,
  updates: NavBrainFileUpdate[],
): NavBrainIndex {
  if (!updates.length) {
    return index;
  }

  const replacedUris = new Set(updates.map((update) => update.uri));
  const replacedPaths = new Set(
    updates.map((update) => normalizePath(update.relativePath)),
  );
  const retainedChunks = index.chunks.filter(
    (chunk) =>
      !replacedUris.has(chunk.uri) &&
      !replacedPaths.has(normalizePath(chunk.relativePath)),
  );
  const replacementChunks = updates.flatMap((update) => update.chunks ?? []);

  return createNavBrainIndex(index.workspaceName, [
    ...retainedChunks,
    ...replacementChunks,
  ]);
}

export function areNavBrainIndexesEquivalent(
  left: NavBrainIndex,
  right: NavBrainIndex,
): boolean {
  if (left.chunks.length !== right.chunks.length) {
    return false;
  }

  const rightChunks = new Map(
    right.chunks.map((chunk) => [chunk.id, chunk] as const),
  );

  return left.chunks.every((chunk) => {
    const candidate = rightChunks.get(chunk.id);

    return (
      candidate?.uri === chunk.uri &&
      candidate.relativePath === chunk.relativePath &&
      candidate.text === chunk.text
    );
  });
}

function normalizePath(candidatePath: string): string {
  return candidatePath.replace(/\\/g, "/").toLowerCase();
}
