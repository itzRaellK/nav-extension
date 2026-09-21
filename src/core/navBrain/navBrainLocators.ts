import { tokenizeForNavBrain } from "./navBrainText";
import {
  NavBrainSearchResult,
  NavBrainSourceManifest,
  NavBrainSourceVersion,
} from "./navBrainTypes";

const DEFAULT_LOCATOR_LIMIT = 5;
const MAX_LOCATOR_LIMIT = 20;
const MAX_MATCHED_TERMS = 6;

export type NavBrainLocatorRetrievalMode = "lexical" | "semantic";

export interface NavBrainLocator {
  rank: number;
  relativePath: string;
  startLine: number;
  endLine: number;
  sourceVersion: string;
  matchedTerms: string[];
}

export interface NavBrainLocatorPacket {
  schemaVersion: 1;
  query: string;
  retrievalMode: NavBrainLocatorRetrievalMode;
  sourceSet: {
    scopeVersion: string;
    sourceSetFingerprint: string;
  };
  locators: NavBrainLocator[];
}

export interface BuildNavBrainLocatorPacketInput {
  query: string;
  retrievalMode: NavBrainLocatorRetrievalMode;
  results: NavBrainSearchResult[];
  sourceManifest: NavBrainSourceManifest;
  limit?: number;
}

export function buildNavBrainLocatorPacket(
  input: BuildNavBrainLocatorPacketInput,
): NavBrainLocatorPacket {
  const sources = new Map(
    input.sourceManifest.sources.map((source) => [source.uri, source]),
  );
  const queryTerms = [...new Set(tokenizeForNavBrain(input.query))];
  const seen = new Set<string>();
  const locators: NavBrainLocator[] = [];
  const limit = normalizeLimit(input.limit);

  for (const result of input.results) {
    const source = sources.get(result.chunk.uri);
    const identity = getLocatorIdentity(result);

    if (!source || seen.has(identity)) {
      continue;
    }

    seen.add(identity);
    locators.push(toLocator(result, source, queryTerms, locators.length + 1));

    if (locators.length >= limit) {
      break;
    }
  }

  return {
    schemaVersion: 1,
    query: input.query.trim(),
    retrievalMode: input.retrievalMode,
    sourceSet: {
      scopeVersion: input.sourceManifest.scopeVersion,
      sourceSetFingerprint: input.sourceManifest.sourceSetFingerprint,
    },
    locators,
  };
}

export function formatNavBrainLocatorPacket(
  packet: NavBrainLocatorPacket,
): string {
  const lines = [
    `NavBrain locator packet v${packet.schemaVersion} (${packet.retrievalMode}):`,
    `Source set: ${packet.sourceSet.sourceSetFingerprint}`,
  ];

  for (const locator of packet.locators) {
    lines.push(
      `${locator.rank}. ${locator.relativePath}:${locator.startLine}-${locator.endLine}`,
      `   sourceVersion: ${locator.sourceVersion}`,
      locator.matchedTerms.length
        ? `   query signals: ${locator.matchedTerms.join(", ")}`
        : "   query signals: semantic similarity only",
    );
  }

  if (!packet.locators.length) {
    lines.push("No current versioned locator was found.");
  }

  lines.push(
    "Locators are candidates, not confirmed evidence. Read the current source before relying on its contents.",
  );

  return lines.join("\n");
}

function toLocator(
  result: NavBrainSearchResult,
  source: NavBrainSourceVersion,
  queryTerms: string[],
  rank: number,
): NavBrainLocator {
  return {
    rank,
    relativePath: source.relativePath,
    startLine: result.chunk.startLine,
    endLine: result.chunk.endLine,
    sourceVersion: source.sourceVersion,
    matchedTerms: queryTerms
      .filter((term) => Boolean(result.chunk.terms[term]))
      .slice(0, MAX_MATCHED_TERMS),
  };
}

function getLocatorIdentity(result: NavBrainSearchResult): string {
  return [
    result.chunk.uri,
    result.chunk.startLine,
    result.chunk.endLine,
  ].join(":");
}

function normalizeLimit(value = DEFAULT_LOCATOR_LIMIT): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_LOCATOR_LIMIT;
  }

  return Math.min(MAX_LOCATOR_LIMIT, Math.max(1, Math.floor(value)));
}
