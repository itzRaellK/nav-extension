const WORD_PATTERN = /[\p{L}\p{N}_-]{2,}/gu;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "com",
  "uma",
  "uns",
  "das",
  "dos",
  "que",
  "para",
  "por",
  "from",
  "this",
  "that",
  "with",
  "const",
  "let",
  "var",
]);

export function tokenizeForNavBrain(value: string): string[] {
  return Array.from(value.toLowerCase().matchAll(WORD_PATTERN))
    .map((match) => match[0])
    .filter((term) => !STOP_WORDS.has(term));
}

export function buildTermFrequency(value: string): Record<string, number> {
  const terms: Record<string, number> = {};

  for (const term of tokenizeForNavBrain(value)) {
    terms[term] = (terms[term] ?? 0) + 1;
  }

  return terms;
}

export function getSnippet(value: string, maxLength = 700): string {
  const normalized = value.replace(/\s+/g, " ").trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trim()}...`;
}

const CODE_QUERY_EXPANSIONS = [
  {
    patterns: ["onde", "local", "lugar"],
    terms: ["where", "location", "place"],
  },
  {
    patterns: ["injeta", "injetar", "injetado", "adiciona", "inclui", "manda", "envia"],
    terms: [
      "inject",
      "injected",
      "append",
      "include",
      "send",
      "pass",
      "getNavBrainContext",
      "navBrainContext",
    ],
  },
  {
    patterns: ["contexto", "context"],
    terms: [
      "context",
      "NavBrain context",
      "system prompt",
      "prompt",
      "buildSystemPrompt",
      "getContext",
      "NavBrainContextProvider",
    ],
  },
  {
    patterns: ["chat", "conversa", "mensagem", "mensagens"],
    terms: ["chat", "conversation", "message", "messages", "ChatViewProvider"],
  },
  {
    patterns: ["modelo", "modelos"],
    terms: ["model", "models", "ModelProfile", "ModelRouter"],
  },
  {
    patterns: ["provedor", "provider", "providers"],
    terms: ["provider", "providers", "AIProvider", "providerFactory"],
  },
  {
    patterns: ["roteia", "roteamento", "seleciona", "escolhe"],
    terms: ["route", "routing", "select", "selection", "ModelRouter"],
  },
  {
    patterns: ["arquivo", "arquivos"],
    terms: ["file", "files", "workspace"],
  },
  {
    patterns: ["busca", "procurar", "pesquisa", "semantica", "semântica"],
    terms: ["search", "semantic search", "retrieval", "NavBrainSearch"],
  },
  {
    patterns: ["embedding", "embeddings", "vetor", "vetores"],
    terms: ["embedding", "embeddings", "vector", "vectors", "Float32Array"],
  },
];

export function expandNavBrainQueryForCodeSearch(query: string): string {
  const normalizedQuery = query.toLowerCase();
  const expansions = new Set<string>();

  for (const expansion of CODE_QUERY_EXPANSIONS) {
    if (
      expansion.patterns.some((pattern) => normalizedQuery.includes(pattern))
    ) {
      expansion.terms.forEach((term) => expansions.add(term));
    }
  }

  if (!expansions.size) {
    return query;
  }

  return [
    query,
    "",
    "Code search hints:",
    Array.from(expansions).join(" "),
  ].join("\n");
}
