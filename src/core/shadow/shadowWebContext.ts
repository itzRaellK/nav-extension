import type {
  AgentApprovalDecision,
  AgentApprovalPrompt,
  AgentToolContext,
} from "../agent/agentTypes";
import {
  createWebTools,
  type WebAccessPolicy,
  type WebToolsHost,
} from "../agent/tools/webTools";

const MAX_SHADOW_WEB_CONTEXT_CHARS = 18_000;
const DEFAULT_SOURCE_CHARS = 6_000;

interface DocumentationTarget {
  title: string;
  url: string;
}

export interface ShadowWebContextOptions {
  goal: string;
  policy: Partial<WebAccessPolicy>;
  runId: string;
  signal?: AbortSignal;
  requestApproval?(prompt: AgentApprovalPrompt): Promise<AgentApprovalDecision>;
  host?: WebToolsHost;
  maxCharsPerSource?: number;
}

export async function createShadowWebContext(
  options: ShadowWebContextOptions,
): Promise<string | undefined> {
  if (!shouldRequestExternalDocumentation(options.goal)) {
    return undefined;
  }

  if (!options.policy.enabled) {
    return [
      "External documentation request detected, but Nav web tools are disabled.",
      "Enable nav.agent.web.enabled to let Shadow fetch current documentation.",
    ].join("\n");
  }

  const tools = new Map(
    createWebTools(options.policy, options.host).map((tool) => [tool.name, tool]),
  );
  const fetchTool = tools.get("web.fetch");
  const searchTool = tools.get("web.search");

  if (!fetchTool || !searchTool) {
    return undefined;
  }

  const context: AgentToolContext = {
    runId: options.runId,
    signal: options.signal,
    requestApproval: options.requestApproval,
  };
  const targets = getKnownDocumentationTargets(options.goal);
  const observations: string[] = [];

  for (const target of targets) {
    try {
      const result = await fetchTool.execute({
        url: target.url,
        maxChars: options.maxCharsPerSource ?? DEFAULT_SOURCE_CHARS,
      }, context);
      observations.push(formatSourceObservation(target.title, result.content));
    } catch (error) {
      observations.push(formatSourceFailure(target.title, target.url, error));
    }
  }

  if (!observations.length) {
    try {
      const result = await searchTool.execute({
        query: buildDocumentationSearchQuery(options.goal),
        maxResults: 3,
      }, context);
      observations.push(formatSourceObservation("Web search", result.content));
    } catch (error) {
      observations.push(formatSourceFailure(
        "Web search",
        buildDocumentationSearchQuery(options.goal),
        error,
      ));
    }
  }

  return limitText([
    "External documentation context fetched by Nav before Shadow generation.",
    "Use these observations as evidence. Cite source URLs in Guidance when they affect the code.",
    ...observations,
  ].join("\n\n"), MAX_SHADOW_WEB_CONTEXT_CHARS);
}

export function shouldRequestExternalDocumentation(goal: string): boolean {
  return /\b(?:busque|buscar|pesquise|pesquisar|consulte|consultar|documenta(?:c|\u00e7)[a\u00e3]o|docs?|atual|current|web|internet|url|urls?)\b/i
    .test(goal);
}

export function getKnownDocumentationTargets(goal: string): DocumentationTarget[] {
  const targets: DocumentationTarget[] = [];

  if (/\buseId\b/i.test(goal) || /\breact\b/i.test(goal)) {
    targets.push({
      title: "React useId",
      url: "https://react.dev/reference/react/useId",
    });
  }

  if (/\buse\s+client\b/i.test(goal) || /\bnext(?:\.js|js)?\b/i.test(goal)) {
    targets.push({
      title: "Next.js use client",
      url: "https://nextjs.org/docs/app/api-reference/directives/use-client",
    });
  }

  return dedupeTargets(targets);
}

function buildDocumentationSearchQuery(goal: string): string {
  return [goal.replace(/\s+/g, " ").trim(), "official documentation"]
    .filter(Boolean)
    .join(" ")
    .slice(0, 300);
}

function formatSourceObservation(title: string, content: string): string {
  return ["### " + title, content].join("\n");
}

function formatSourceFailure(
  title: string,
  reference: string,
  error: unknown,
): string {
  const message = error instanceof Error ? error.message : String(error);

  return [
    "### " + title,
    "Source unavailable: " + reference,
    "Reason: " + message,
  ].join("\n");
}

function dedupeTargets(targets: DocumentationTarget[]): DocumentationTarget[] {
  const seen = new Set<string>();

  return targets.filter((target) => {
    if (seen.has(target.url)) {
      return false;
    }

    seen.add(target.url);
    return true;
  });
}

function limitText(value: string, maxChars: number): string {
  return value.length <= maxChars
    ? value
    : value.slice(0, maxChars) + "\n[Shadow web context truncated.]";
}
