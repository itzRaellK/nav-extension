import type { ShadowCodeDraft } from "./shadowRunner";
import { formatDurationMs } from "../../ui/scripts/activityTiming";

export type ShadowTeachingDepth = "essential" | "guided" | "deep";

export interface ShadowDraftAssessment {
  status: "study_draft" | "partial";
  issues: Array<{ code: string; message: string }>;
}

export function resolveShadowTeachingDepth(goal: string): ShadowTeachingDepth {
  const normalized = goal.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (/\b(?:aprofundad[oa]|a fundo|em profundidade|deep|in depth|detalhad[oa])\b/.test(normalized)) {
    return "deep";
  }
  if (/\b(?:essencial|essential|resumid[oa]|conciso|concise|sem explicacoes|so o codigo|apenas o codigo|code only)\b/.test(normalized)) {
    return "essential";
  }
  return "guided";
}

/** Structural checks are deliberately not a compiler or a semantic evaluator. */
export function assessShadowCodeDraft(
  draft: ShadowCodeDraft,
  goal: string,
): ShadowDraftAssessment {
  const issues: ShadowDraftAssessment["issues"] = [];
  // Absence of tutorial prose is intentional. Only explicit missing code is assessed here;
  // comment depth and semantic completeness require human review of the actual artifacts.
  for (const pending of draft.pending ?? []) {
    if (pending.trim()) {
      issues.push({ code: "pending_code", message: pending });
    }
  }
  // A header-only library/interface is legitimate when that is the requested scope.
  const onlyHeader = /(?:only|apenas|somente|só|so)\s+(?:(?:o|the)\s+)?(?:header|cabecalho|cabeçalho|interface)|header.only/i.test(goal);
  if (!onlyHeader && !draft.files.some((file) => /\.(?:cpp|cc|cxx|mm)$/i.test(file.path)) &&
    draft.files.some((file) => /\.(?:h|hpp|hxx)$/i.test(file.path) && /\b\w+\([^;{}]*\)\s*(?:(?:const|override|noexcept|final)\s*)*;/m.test(file.content))) {
    issues.push({ code: "declarations_only", message: "Há declarações C++ sem implementação correspondente; revise se o escopo solicitado foi atendido." });
  }
  return { status: issues.length ? "partial" : "study_draft", issues };
}

export function formatShadowResponse(draft: ShadowCodeDraft, durationMs: number): string {
  return [
    `Shadow ${draft.assessment?.status === "partial" ? "parcial" : "gerado"} em ${formatDurationMs(durationMs)}.`,
    draft.summary,
    draft.assessment?.issues.length
      ? `Pendências do rascunho:\n${draft.assessment.issues.map((issue) => `- ${issue.message}`).join("\n")}`
      : undefined,
    draft.guidance.length ? `Notas de integração:\n${draft.guidance.join("\n\n")}` : undefined,
    "Abri o código comentado em abas Shadow read-only. Nada foi aplicado no workspace.",
    "Código gerado para estudo, sem compilação ou execução pela Nav.",
    `Arquivos shadow:\n${draft.files.map((file) => `- ${file.path}`).join("\n")}`,
  ].filter(Boolean).join("\n\n");
}
