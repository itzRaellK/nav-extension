import { ContextPreparationResult } from "./contextTypes";
import { TranslatedContextReference } from "./contextTypes";

export type ContextReferenceSourceId =
  | "repoMap"
  | "attachments"
  | "navBrain"
  | "projectMemory";

export interface ContextReferenceSource {
  id: ContextReferenceSourceId;
  provenanceId?: string;
  label: string;
  content?: string;
}

export interface ContextSourceDiagnostic {
  id: ContextReferenceSourceId;
  provenanceId?: string;
  label: string;
  included: boolean;
  chars: number;
}

export interface ContextCompositionDiagnostic {
  sources: ContextSourceDiagnostic[];
  repositoryReferenceChars: number;
  modelContextChars: number;
  recentMessageCount: number;
  strategy: ContextPreparationResult["strategy"];
  reason?: ContextPreparationResult["reason"];
  failure?: ContextPreparationResult["failure"];
  cacheHit: boolean;
  condensed: boolean;
  condenser?: string;
}

export function buildRepositoryReferenceBlock(
  sources: ContextReferenceSource[],
): string | undefined {
  const blocks = sources.flatMap((source) => {
    const content = source.content?.trim();

    if (!content) {
      return [];
    }

    return [
      [
        source.provenanceId
          ? `[Context Source: ${source.label}; id=${source.provenanceId}]`
          : `[Context Source: ${source.label}]`,
        content,
      ].join("\n"),
    ];
  });

  return blocks.length ? blocks.join("\n\n") : undefined;
}

export function getContextSourceDiagnostics(
  sources: ContextReferenceSource[],
): ContextSourceDiagnostic[] {
  return sources.map((source) => {
    const content = source.content?.trim();

    return {
      id: source.id,
      provenanceId: source.provenanceId,
      label: source.label,
      included: Boolean(content),
      chars: content?.length ?? 0,
    };
  });
}

export function buildContextCompositionDiagnostic(input: {
  sources: ContextReferenceSource[];
  repositoryReferences?: string;
  modelContext?: string;
  preparation: ContextPreparationResult;
}): ContextCompositionDiagnostic {
  return {
    sources: getContextSourceDiagnostics(input.sources),
    repositoryReferenceChars: input.repositoryReferences?.length ?? 0,
    modelContextChars: input.modelContext?.length ?? 0,
    recentMessageCount: input.preparation.recentMessages.length,
    strategy: input.preparation.strategy,
    reason: input.preparation.reason,
    ...(input.preparation.failure ? { failure: input.preparation.failure } : {}),
    cacheHit: Boolean(input.preparation.cacheHit),
    condensed: Boolean(input.preparation.preparedContext),
    condenser: input.preparation.preparedContext?.condenserProfile.id,
  };
}

export function formatContextCompositionDiagnostic(
  diagnostic: ContextCompositionDiagnostic,
): string {
  const sources = diagnostic.sources
    .map((source) =>
      `${source.id}:${source.included ? source.chars : "skipped"}`,
    )
    .join(",");

  return [
    `strategy=${diagnostic.strategy}`,
    diagnostic.reason ? `reason=${diagnostic.reason}` : undefined,
    diagnostic.failure ? `failure=${diagnostic.failure}` : undefined,
    `repositoryChars=${diagnostic.repositoryReferenceChars}`,
    `modelContextChars=${diagnostic.modelContextChars}`,
    `recentMessages=${diagnostic.recentMessageCount}`,
    `cacheHit=${diagnostic.cacheHit}`,
    `condensed=${diagnostic.condensed}`,
    diagnostic.condenser ? `condenser=${diagnostic.condenser}` : undefined,
    `sources=${sources}`,
  ].filter(Boolean).join(" ");
}

export function getContextSourceProvenanceIds(
  sources: ContextReferenceSource[],
): string[] {
  return sources
    .map((source) => source.provenanceId)
    .filter((value): value is string => Boolean(value));
}

export function getRepositoryReferenceProvenanceIds(
  repositoryReferences: string | undefined,
): string[] {
  if (!repositoryReferences?.trim()) {
    return [];
  }

  return [
    ...repositoryReferences.matchAll(
      /\[Context Source:[^\]]*\bid=([a-zA-Z0-9_.:-]+)[^\]]*\]/g,
    ),
  ].map((match) => match[1]);
}

export function validateTranslatedContextReferences(
  references: TranslatedContextReference[],
  knownProvenanceIds: string[],
): {
  valid: boolean;
  unknownIds: string[];
} {
  if (!knownProvenanceIds.length) {
    return {
      valid: true,
      unknownIds: [],
    };
  }

  const known = new Set(knownProvenanceIds);
  const unknownIds = [
    ...new Set(
      references
        .map((reference) => reference.sourceId)
        .filter((sourceId) => sourceId && !known.has(sourceId)),
    ),
  ];

  return {
    valid: unknownIds.length === 0,
    unknownIds,
  };
}

export function validateContextSourceReferences(
  text: string,
  knownProvenanceIds: string[],
): {
  valid: boolean;
  unknownIds: string[];
} {
  const known = new Set(knownProvenanceIds);
  const referenced = [...text.matchAll(/\b(?:id|sourceId|provenanceId)=([a-zA-Z0-9_.:-]+)/g)]
    .map((match) => match[1]);
  const unknownIds = [...new Set(referenced.filter((id) => !known.has(id)))];

  return {
    valid: unknownIds.length === 0,
    unknownIds,
  };
}
