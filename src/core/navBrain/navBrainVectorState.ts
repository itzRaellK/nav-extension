import { NavBrainIndex, NavBrainVectorIndex } from "./navBrainTypes";

export interface NavBrainVectorIdentity {
  embeddingProvider: string;
  embeddingModel: string;
  endpoint?: string;
  embeddingTemplateVersion?: string;
}

export function isNavBrainVectorIndexCurrent(
  index: NavBrainIndex,
  vectorIndex: NavBrainVectorIndex,
  identity?: NavBrainVectorIdentity,
): boolean {
  const manifest = vectorIndex.manifest;

  if (identity && (
    manifest.embeddingProvider !== identity.embeddingProvider ||
    manifest.embeddingModel !== identity.embeddingModel ||
    manifest.endpoint !== identity.endpoint ||
    (manifest.schemaVersion === 2 &&
      identity.embeddingTemplateVersion !== undefined &&
      manifest.embeddingTemplateVersion !== identity.embeddingTemplateVersion)
  )) {
    return false;
  }

  if (manifest.sourceIndexIndexedAt) {
    return manifest.sourceIndexIndexedAt === index.indexedAt;
  }

  // A legacy manifest without a source revision cannot prove that rows still
  // represent the current chunk contents. Matching chunk ids is insufficient
  // because an in-place edit can keep every id unchanged.
  return false;
}
