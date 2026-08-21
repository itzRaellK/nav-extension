import { ModelIntent } from "../modelRouter";

const EXPLICIT_REPOSITORY_PATTERNS = [
  /\brepo(sitory)?\b/i,
  /\breposit[oó]rio\b/i,
  /\bworkspace\b/i,
  /\bcodebase\b/i,
  /\bprojeto\s+(atual|aberto|deste|nesse|neste)\b/i,
  /\b(neste|nesse|deste)\s+projeto\b/i,
  /\barquivo(s)?\b/i,
  /\bfile(s)?\b/i,
  /\bpasta(s)?\b/i,
  /\bfolder(s)?\b/i,
  /\bdiret[oó]rio(s)?\b/i,
  /\bpath(s)?\b/i,
];

const FILE_REFERENCE_PATTERNS = [
  /(?:^|[\s`"'])(?:\.\.?[\\/])?(?:[\w@.-]+[\\/])+[\w@.-]+/i,
  /\b[\w@-]+\.(?:c|cpp|cs|css|go|h|html|java|js|jsx|json|kt|md|mjs|py|rs|scss|sql|svelte|ts|tsx|txt|vue|xml|ya?ml)\b/i,
  /\b(?:src|lib|app|packages|docs|test|tests)\//i,
];

const REPOSITORY_ACTION_PATTERNS = [
  /\bimplement(ar|e|ação|ado|ada)?\b/i,
  /\balter(ar|e|ação|ado|ada)?\b/i,
  /\bmodific(ar|e|ação|ado|ada)?\b/i,
  /\bcorrig(ir|e|ido|ida)?\b/i,
  /\brefator(ar|e|ado|ada)?\b/i,
  /\bcri(ar|e|ação|ado|ada)?\b/i,
  /\bremov(er|a|ido|ida)?\b/i,
  /\bdelet(ar|e|ado|ada)?\b/i,
  /\binvestig(ar|ue|ação)?\b/i,
  /\bdebug(ar|ue|ging)?\b/i,
  /\bonde\s+(est[aá]|fica|foi|tem)\b/i,
  /\bcomo\s+(est[aá]|ficou|funciona|foi)\b/i,
  /\bfluxo\b/i,
  /\barquitetura\b/i,
  /\barchitecture\b/i,
];

export function shouldRetrieveNavBrainContext(
  prompt: string,
  intent: ModelIntent,
): boolean {
  const content = prompt.trim();

  if (!content) {
    return false;
  }

  if (
    EXPLICIT_REPOSITORY_PATTERNS.some((pattern) => pattern.test(content)) ||
    FILE_REFERENCE_PATTERNS.some((pattern) => pattern.test(content))
  ) {
    return true;
  }

  if (intent === "chat") {
    return false;
  }

  return REPOSITORY_ACTION_PATTERNS.some((pattern) => pattern.test(content));
}
