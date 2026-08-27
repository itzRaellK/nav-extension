import * as net from "net";
import type { AgentTool, AgentToolContext } from "../agentTypes";

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RESPONSE_BYTES = 1_000_000;
const DEFAULT_MAX_OBSERVATION_CHARS = 12_000;
const DEFAULT_MAX_SEARCH_RESULTS = 5;
const USER_AGENT = "NavAgent/0.1";

export interface WebAccessPolicy {
  enabled: boolean;
  allowedHosts: string[];
  blockedHosts: string[];
  timeoutMs: number;
  maxResponseBytes: number;
  maxObservationChars: number;
  maxSearchResults: number;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet?: string;
}

export interface WebFetchResult {
  url: string;
  finalUrl?: string;
  title?: string;
  contentType?: string;
  text: string;
}

export interface WebToolsHost {
  search(query: string, options: {
    site?: string;
    maxResults: number;
    signal?: AbortSignal;
  }): Promise<WebSearchResult[]>;
  fetchText(url: string, options: {
    maxBytes: number;
    signal?: AbortSignal;
  }): Promise<WebFetchResult>;
}

export function createWebTools(
  policy: Partial<WebAccessPolicy> = {},
  host?: WebToolsHost,
): AgentTool[] {
  const normalizedPolicy = normalizeWebAccessPolicy(policy);
  const webHost = host ?? createDefaultWebToolsHost(normalizedPolicy);

  return [
    createWebSearchTool(normalizedPolicy, webHost),
    createWebFetchTool(normalizedPolicy, webHost),
  ];
}

export function normalizeWebAccessPolicy(
  policy: Partial<WebAccessPolicy> = {},
): WebAccessPolicy {
  return {
    enabled: policy.enabled ?? false,
    allowedHosts: normalizeHostList(policy.allowedHosts),
    blockedHosts: normalizeHostList(policy.blockedHosts),
    timeoutMs: normalizePositiveInteger(policy.timeoutMs, DEFAULT_TIMEOUT_MS),
    maxResponseBytes: normalizePositiveInteger(
      policy.maxResponseBytes,
      DEFAULT_MAX_RESPONSE_BYTES,
    ),
    maxObservationChars: normalizePositiveInteger(
      policy.maxObservationChars,
      DEFAULT_MAX_OBSERVATION_CHARS,
    ),
    maxSearchResults: Math.min(
      normalizePositiveInteger(policy.maxSearchResults, DEFAULT_MAX_SEARCH_RESULTS),
      10,
    ),
  };
}

function createWebSearchTool(
  policy: WebAccessPolicy,
  host: WebToolsHost,
): AgentTool {
  return {
    name: "web.search",
    description:
      "Search the public web for current documentation, API references, release notes, or primary sources. Use web.fetch on result URLs before relying on details.",
    risk: "execute",
    effects: {
      files: "none",
      network: true,
    },
    approvalPolicy: "ask",
    idempotent: true,
    concurrency: "parallel",
    timeoutMs: policy.timeoutMs,
    observationKind: "web",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          minLength: 1,
          description:
            "Search query. Include product or library names and version when known.",
        },
        site: {
          type: "string",
          description:
            "Optional hostname to restrict results, for example react.dev or nextjs.org.",
        },
        maxResults: {
          type: "number",
          minimum: 1,
          maximum: 10,
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const query = getOptionalString(getObjectInput(input), "query");

      return {
        kind: "retrieval",
        label: query ? "Buscando na web: " + query : "Buscando na web...",
      };
    },
    execute: async (input, context) => {
      ensureWebEnabled(policy);
      const parsed = getObjectInput(input);
      const query = getRequiredString(parsed, "query");
      const site = normalizeOptionalHost(getOptionalString(parsed, "site"));
      const maxResults = Math.min(
        getOptionalNumber(parsed, "maxResults", policy.maxSearchResults),
        policy.maxSearchResults,
      );

      if (site) {
        validateHostAgainstPolicy(site, policy);
      }

      await requestNetworkApproval(context, {
        title: "Allow web search",
        description: "Nav wants to search the public web for: " + query,
        details: site ? "Restricted to host: " + site : undefined,
      });

      const results = await host.search(query, {
        site,
        maxResults,
        signal: withTimeoutSignal(context.signal, policy.timeoutMs),
      });

      return {
        content: formatSearchResults(query, site, results, policy),
        metadata: {
          query,
          site,
          resultCount: results.length,
        },
      };
    },
  };
}

function createWebFetchTool(
  policy: WebAccessPolicy,
  host: WebToolsHost,
): AgentTool {
  return {
    name: "web.fetch",
    description:
      "Fetch a public HTTP(S) URL and return cleaned text for current documentation or source material. Private, localhost, and blocked hosts are rejected.",
    risk: "execute",
    effects: {
      files: "none",
      network: true,
    },
    approvalPolicy: "ask",
    idempotent: true,
    concurrency: "parallel",
    timeoutMs: policy.timeoutMs,
    observationKind: "web",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string", description: "Public HTTP(S) URL to fetch." },
        maxChars: { type: "number", minimum: 500, maximum: 20000 },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const url = getOptionalString(getObjectInput(input), "url");

      return {
        kind: "retrieval",
        label: url ? "Lendo documentacao: " + url : "Lendo documentacao...",
      };
    },
    execute: async (input, context) => {
      ensureWebEnabled(policy);
      const parsed = getObjectInput(input);
      const url = validatePublicUrl(getRequiredString(parsed, "url"), policy);
      const maxChars = Math.min(
        getOptionalNumber(parsed, "maxChars", policy.maxObservationChars),
        policy.maxObservationChars,
      );

      await requestNetworkApproval(context, {
        title: "Allow web fetch",
        description: "Nav wants to fetch documentation from " + url.hostname,
        details: url.toString(),
      });

      const fetched = await host.fetchText(url.toString(), {
        maxBytes: policy.maxResponseBytes,
        signal: withTimeoutSignal(context.signal, policy.timeoutMs),
      });
      const cleaned = cleanFetchedText(fetched);
      const limited = limitText(cleaned, maxChars);

      return {
        content: formatFetchResult(fetched, limited, cleaned.length > limited.length),
        metadata: {
          url: fetched.url,
          finalUrl: fetched.finalUrl,
          contentType: fetched.contentType,
          title: fetched.title,
          chars: limited.length,
          truncated: cleaned.length > limited.length,
        },
      };
    },
  };
}

function createDefaultWebToolsHost(policy: WebAccessPolicy): WebToolsHost {
  return {
    search: async (query, options) => {
      const searchQuery = [query, options.site ? "site:" + options.site : undefined]
        .filter(Boolean)
        .join(" ");
      const searchUrl = new URL("https://duckduckgo.com/html/");

      searchUrl.searchParams.set("q", searchQuery);

      const fetched = await fetchUrl(searchUrl.toString(), policy, {
        maxBytes: policy.maxResponseBytes,
        signal: options.signal,
      });

      return parseDuckDuckGoResults(fetched.text).slice(0, options.maxResults);
    },
    fetchText: async (url, options) => fetchUrl(url, policy, options),
  };
}

async function fetchUrl(
  url: string,
  policy: WebAccessPolicy,
  options: { maxBytes: number; signal?: AbortSignal },
): Promise<WebFetchResult> {
  const parsed = validatePublicUrl(url, policy);
  const response = await fetch(parsed, {
    headers: {
      "user-agent": USER_AGENT,
      accept:
        "text/html,application/xhtml+xml,application/xml,text/plain,application/json;q=0.9,*/*;q=0.4",
    },
    redirect: "follow",
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error("web.fetch failed with HTTP " + response.status + " for " + url + ".");
  }

  const contentType = response.headers.get("content-type") ?? undefined;
  const contentLength = Number(response.headers.get("content-length") ?? "0");

  if (contentLength > options.maxBytes) {
    throw new Error("web.fetch response exceeds " + options.maxBytes + " bytes for " + url + ".");
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  if (buffer.byteLength > options.maxBytes) {
    throw new Error("web.fetch response exceeds " + options.maxBytes + " bytes for " + url + ".");
  }

  const text = buffer.toString("utf8");

  return {
    url,
    finalUrl: response.url,
    title: extractTitle(text),
    contentType,
    text,
  };
}

function validatePublicUrl(value: string, policy: WebAccessPolicy): URL {
  let url: URL;

  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("web.fetch requires a valid absolute URL.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("web.fetch only supports http and https URLs.");
  }

  if (url.protocol === "http:") {
    throw new Error("web.fetch requires https URLs.");
  }

  validateHostAgainstPolicy(url.hostname, policy);

  return url;
}

function validateHostAgainstPolicy(hostname: string, policy: WebAccessPolicy): void {
  const host = normalizeHost(hostname);

  if (!host) {
    throw new Error("Web access requires a valid host.");
  }

  if (isBlockedHost(host) || isHostMatched(host, policy.blockedHosts)) {
    throw new Error("Web access to " + host + " is blocked by policy.");
  }

  if (policy.allowedHosts.length && !isHostMatched(host, policy.allowedHosts)) {
    throw new Error("Web access to " + host + " is not in nav.agent.web.allowedHosts.");
  }
}

function parseDuckDuckGoResults(html: string): WebSearchResult[] {
  const results: WebSearchResult[] = [];
  const resultPattern = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = resultPattern.exec(html)) && results.length < 10) {
    const url = decodeDuckDuckGoUrl(decodeHtml(match[1] ?? ""));
    const title = normalizeWhitespace(stripHtml(match[2] ?? ""));

    if (url && title) {
      results.push({ title, url });
    }
  }

  return results;
}

function decodeDuckDuckGoUrl(value: string): string | undefined {
  if (!value) {
    return undefined;
  }

  const absolute = value.startsWith("//") ? "https:" + value : value;

  try {
    const url = new URL(absolute);
    const redirected = url.searchParams.get("uddg");

    return redirected ? decodeURIComponent(redirected) : url.toString();
  } catch {
    return undefined;
  }
}

function cleanFetchedText(result: WebFetchResult): string {
  const contentType = result.contentType?.toLowerCase() ?? "";
  const source = /html|xml/.test(contentType) || /<html|<body|<main/i.test(result.text)
    ? htmlToText(result.text)
    : result.text;

  return normalizeWhitespace(source);
}

function htmlToText(html: string): string {
  return decodeHtml(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<\/(p|div|section|article|main|header|footer|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

function stripHtml(value: string): string {
  return decodeHtml(value.replace(/<[^>]+>/g, " "));
}

function extractTitle(text: string): string | undefined {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
  const title = match ? normalizeWhitespace(stripHtml(match[1] ?? "")) : undefined;

  return title || undefined;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "\u0027")
    .replace(/&#x2F;/g, "/")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/g, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 10)),
    );
}

function formatSearchResults(
  query: string,
  site: string | undefined,
  results: WebSearchResult[],
  policy: WebAccessPolicy,
): string {
  if (!results.length) {
    return "No web results found for: " + query + (site ? " site:" + site : "");
  }

  return limitText([
    "Web search results for: " + query + (site ? " site:" + site : ""),
    ...results.map((result, index) => [
      String(index + 1) + ". " + result.title,
      "   URL: " + result.url,
      result.snippet ? "   Snippet: " + result.snippet : undefined,
    ].filter(Boolean).join("\n")),
    "Use web.fetch on a result URL before relying on detailed facts.",
  ].join("\n"), policy.maxObservationChars);
}

function formatFetchResult(
  result: WebFetchResult,
  text: string,
  truncated: boolean,
): string {
  return [
    "Fetched: " + (result.finalUrl ?? result.url),
    result.title ? "Title: " + result.title : undefined,
    result.contentType ? "Content-Type: " + result.contentType : undefined,
    truncated ? "Note: content was truncated by Nav web policy." : undefined,
    "",
    text,
  ].filter((line): line is string => line !== undefined).join("\n");
}

async function requestNetworkApproval(
  context: AgentToolContext,
  prompt: { title: string; description: string; details?: string },
): Promise<void> {
  if (!context.requestApproval) {
    throw new Error("Web access requires approval, but no approval host is available.");
  }

  const decision = await context.requestApproval({
    title: prompt.title,
    description: prompt.description,
    risk: "execute",
    details: prompt.details,
  });

  if (decision !== "approved") {
    throw new Error("Web access was denied.");
  }
}

function withTimeoutSignal(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();

  if (parentSignal?.aborted) {
    controller.abort();
  } else {
    parentSignal?.addEventListener("abort", abort, { once: true });
  }

  controller.signal.addEventListener("abort", () => {
    clearTimeout(timeout);
    parentSignal?.removeEventListener("abort", abort);
  }, { once: true });

  return controller.signal;
}

function isBlockedHost(host: string): boolean {
  return host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "0.0.0.0" ||
    host === "::" ||
    host === "::1" ||
    host.startsWith("127.") ||
    isPrivateIpLiteral(host);
}

function isPrivateIpLiteral(host: string): boolean {
  if (!net.isIPv4(host)) {
    return false;
  }

  const [first, second] = host.split(".").map(Number);

  return first === 10 ||
    first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254) ||
    first === 0;
}

function isHostMatched(host: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    const normalized = normalizeHost(pattern.replace(/^\*\./, ""));

    return host === normalized || host.endsWith("." + normalized);
  });
}

function normalizeHostList(values: unknown): string[] {
  return Array.isArray(values)
    ? [...new Set(
        values
          .filter((value): value is string => typeof value === "string")
          .map(normalizeHost)
          .filter(Boolean),
      )]
    : [];
}

function normalizeOptionalHost(value: string | undefined): string | undefined {
  return value ? normalizeHost(value) || undefined : undefined;
}

function normalizeHost(value: string): string {
  return value.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0] ?? "";
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\r/g, "").replace(/[\t ]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function limitText(value: string, maxChars: number): string {
  return value.length <= maxChars
    ? value
    : value.slice(0, maxChars) + "\n[Web content truncated.]";
}

function ensureWebEnabled(policy: WebAccessPolicy): void {
  if (!policy.enabled) {
    throw new Error("Web tools are disabled. Enable nav.agent.web.enabled first.");
  }
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Web tool input must be an object.");
  }

  return input as Record<string, unknown>;
}

function getRequiredString(
  input: Record<string, unknown>,
  key: string,
): string {
  const value = getOptionalString(input, key);

  if (!value) {
    throw new Error("Web tool input requires a non-empty " + key + ".");
  }

  return value;
}

function getOptionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = input[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error("Web tool input " + key + " must be a string.");
  }

  return value.trim() || undefined;
}

function getOptionalNumber(
  input: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const value = input[key];

  if (value === undefined) {
    return fallback;
  }

  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error("Web tool input " + key + " must be a positive number.");
  }

  return Math.floor(value);
}

function normalizePositiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}
