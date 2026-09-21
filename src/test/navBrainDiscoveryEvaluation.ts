import { createHash } from "crypto";
import {
  buildNavBrainLocatorPacket,
  formatNavBrainLocatorPacket,
} from "../core/navBrain/navBrainLocators";
import { NavBrainSearch } from "../core/navBrain/navBrainSearch";
import {
  buildTermFrequency,
  expandNavBrainQueryForCodeSearch,
  getSnippet,
} from "../core/navBrain/navBrainText";
import {
  NavBrainChunk,
  NavBrainIndex,
  NavBrainSourceManifest,
} from "../core/navBrain/navBrainTypes";

export interface NavBrainDiscoveryFixtureCase {
  id: string;
  query: string;
  requiredPaths: string[];
}

export interface NavBrainDiscoveryFixtureDefinition {
  schemaVersion: 1;
  maxResults: number;
  maxCharsPerSnippet: number;
  cases: NavBrainDiscoveryFixtureCase[];
}

export interface NavBrainDiscoveryCaseResult {
  id: string;
  query: string;
  rankedPaths: string[];
  requiredPaths: string[];
  requiredSourceRecall: number;
  rankedSourceParity: boolean;
  fullSnippetChars: number;
  locatorChars: number;
  characterReduction: number;
}

export interface NavBrainDiscoveryEvaluation {
  schemaVersion: 1;
  cases: NavBrainDiscoveryCaseResult[];
  aggregate: {
    caseCount: number;
    completeRecallCases: number;
    parityCases: number;
    medianCharacterReduction: number;
  };
}

export function evaluateNavBrainDiscoveryFixture(
  definition: NavBrainDiscoveryFixtureDefinition,
  files: Record<string, string>,
): NavBrainDiscoveryEvaluation {
  validateDefinition(definition);
  const { index, manifest } = buildFixtureIndex(files);
  const search = new NavBrainSearch();
  const cases = definition.cases.map((testCase) => {
    const expandedQuery = expandNavBrainQueryForCodeSearch(testCase.query);
    const results = search.search(index, expandedQuery, definition.maxResults);
    const packet = buildNavBrainLocatorPacket({
      query: testCase.query,
      retrievalMode: "lexical",
      results,
      sourceManifest: manifest,
      limit: definition.maxResults,
    });
    const rankedPaths = results.map((result) => result.chunk.relativePath);
    const locatorPaths = packet.locators.map((locator) => locator.relativePath);
    const foundRequired = testCase.requiredPaths.filter((requiredPath) =>
      new Set(locatorPaths).has(requiredPath)
    ).length;
    const fullSnippetText = formatFullSnippetControl(
      results.map((result) => result.chunk),
      definition.maxCharsPerSnippet,
    );
    const locatorText = formatNavBrainLocatorPacket(packet);

    return {
      id: testCase.id,
      query: testCase.query,
      rankedPaths,
      requiredPaths: [...testCase.requiredPaths],
      requiredSourceRecall: foundRequired / testCase.requiredPaths.length,
      rankedSourceParity: JSON.stringify(locatorPaths) ===
        JSON.stringify(rankedPaths),
      fullSnippetChars: fullSnippetText.length,
      locatorChars: locatorText.length,
      characterReduction: fullSnippetText.length
        ? 1 - locatorText.length / fullSnippetText.length
        : 0,
    };
  });

  return {
    schemaVersion: 1,
    cases,
    aggregate: {
      caseCount: cases.length,
      completeRecallCases: cases.filter((item) =>
        item.requiredSourceRecall === 1
      ).length,
      parityCases: cases.filter((item) => item.rankedSourceParity).length,
      medianCharacterReduction: median(
        cases.map((item) => item.characterReduction),
      ),
    },
  };
}

function buildFixtureIndex(files: Record<string, string>): {
  index: NavBrainIndex;
  manifest: NavBrainSourceManifest;
} {
  const chunks = Object.entries(files)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([relativePath, content]) => toChunk(relativePath, content));
  const sources = chunks.map((chunk) => ({
    uri: chunk.uri,
    relativePath: chunk.relativePath,
    sourceVersion: sha256(files[chunk.relativePath]),
  }));

  return {
    index: {
      schemaVersion: 1,
      workspaceName: "navbrain-discovery-fixture",
      indexedAt: "fixture",
      chunkCount: chunks.length,
      fileCount: chunks.length,
      chunks,
    },
    manifest: {
      schemaVersion: 1,
      scopeVersion: "navbrain-discovery-fixture-v1",
      sourceSetFingerprint: sha256(JSON.stringify(sources)),
      indexFingerprint: sha256(JSON.stringify(chunks.map((chunk) => chunk.id))),
      sources,
    },
  };
}

function toChunk(relativePath: string, content: string): NavBrainChunk {
  const lines = content.split(/\r?\n/);
  const uri = `fixture:///workspace/${relativePath}`;

  return {
    id: `${relativePath}:1-${lines.length}`,
    uri,
    relativePath,
    startLine: 1,
    endLine: lines.length,
    text: content.trim(),
    terms: buildTermFrequency(`${relativePath}\n${content}`),
  };
}

function formatFullSnippetControl(
  chunks: NavBrainChunk[],
  maxCharsPerSnippet: number,
): string {
  return [
    "NavBrain lexical references from the current workspace:",
    "",
    ...chunks.map((chunk, index) =>
      `Context ${index + 1}: ${chunk.relativePath}:${chunk.startLine}-${chunk.endLine}\n${getSnippet(
        chunk.text,
        maxCharsPerSnippet,
      )}`
    ),
    "",
    "Use this context only when it is relevant. Do not claim it contains files or facts not shown here.",
  ].join("\n");
}

function validateDefinition(
  definition: NavBrainDiscoveryFixtureDefinition,
): void {
  if (
    definition.schemaVersion !== 1 ||
    !Number.isInteger(definition.maxResults) ||
    definition.maxResults < 1 ||
    !Number.isInteger(definition.maxCharsPerSnippet) ||
    definition.maxCharsPerSnippet < 1 ||
    !Array.isArray(definition.cases) ||
    !definition.cases.length
  ) {
    throw new Error("Invalid NavBrain discovery fixture definition.");
  }

  const ids = new Set<string>();
  for (const testCase of definition.cases) {
    if (
      !testCase.id?.trim() ||
      ids.has(testCase.id) ||
      !testCase.query?.trim() ||
      !Array.isArray(testCase.requiredPaths) ||
      !testCase.requiredPaths.length
    ) {
      throw new Error("Invalid NavBrain discovery fixture case.");
    }
    ids.add(testCase.id);
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
