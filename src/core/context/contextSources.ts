import { ContextPreparationResult } from "./contextTypes";

export type ContextReferenceSourceId =
  | "attachments"
  | "navBrain"
  | "projectMemory";

export interface ContextReferenceSource {
  id: ContextReferenceSourceId;
  label: string;
  content?: string;
}

export interface ContextSourceDiagnostic {
  id: ContextReferenceSourceId;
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
        `[Context Source: ${source.label}]`,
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
    `repositoryChars=${diagnostic.repositoryReferenceChars}`,
    `modelContextChars=${diagnostic.modelContextChars}`,
    `recentMessages=${diagnostic.recentMessageCount}`,
    `cacheHit=${diagnostic.cacheHit}`,
    `condensed=${diagnostic.condensed}`,
    diagnostic.condenser ? `condenser=${diagnostic.condenser}` : undefined,
    `sources=${sources}`,
  ].filter(Boolean).join(" ");
}
