import * as assert from "assert";
import {
  buildNavBrainLocatorPacket,
  formatNavBrainLocatorPacket,
} from "../core/navBrain/navBrainLocators";
import {
  NavBrainChunk,
  NavBrainSearchResult,
  NavBrainSourceManifest,
} from "../core/navBrain/navBrainTypes";

suite("NavBrain locator packets", () => {
  test("projects ranked results into versioned locators without source content", () => {
    const results = [
      result(chunk("src/auth.ts", 40, 62, "authenticate requiresMfa")),
      result(chunk("src/login.ts", 10, 24, "LoginForm authenticate")),
    ];
    const packet = buildNavBrainLocatorPacket({
      query: "where authenticate requiresMfa",
      retrievalMode: "lexical",
      results,
      sourceManifest: manifest(results),
    });

    assert.deepStrictEqual(packet.locators.map((locator) => ({
      rank: locator.rank,
      path: locator.relativePath,
      range: [locator.startLine, locator.endLine],
      version: locator.sourceVersion,
      terms: locator.matchedTerms,
    })), [
      {
        rank: 1,
        path: "src/auth.ts",
        range: [40, 62],
        version: "sha-src/auth.ts",
        terms: ["authenticate", "requiresmfa"],
      },
      {
        rank: 2,
        path: "src/login.ts",
        range: [10, 24],
        version: "sha-src/login.ts",
        terms: ["authenticate"],
      },
    ]);
    assert.strictEqual(JSON.stringify(packet).includes("LoginForm"), false);
    assert.strictEqual(JSON.stringify(packet).includes("chunk text"), false);
  });

  test("omits results that are not backed by the reconciled source manifest", () => {
    const current = result(chunk("src/current.ts", 1, 20, "current"));
    const stale = result(chunk("src/stale.ts", 1, 20, "stale"));
    const packet = buildNavBrainLocatorPacket({
      query: "current stale",
      retrievalMode: "lexical",
      results: [stale, current],
      sourceManifest: manifest([current]),
    });

    assert.deepStrictEqual(
      packet.locators.map((locator) => locator.relativePath),
      ["src/current.ts"],
    );
    assert.strictEqual(packet.locators[0].rank, 1);
  });

  test("deduplicates identical ranges and enforces a bounded limit", () => {
    const first = result(chunk("src/a.ts", 1, 10, "alpha"));
    const duplicate = result({ ...first.chunk }, 0.5);
    const second = result(chunk("src/b.ts", 1, 10, "beta"));
    const packet = buildNavBrainLocatorPacket({
      query: "alpha beta",
      retrievalMode: "lexical",
      results: [first, duplicate, second],
      sourceManifest: manifest([first, second]),
      limit: 1,
    });

    assert.strictEqual(packet.locators.length, 1);
    assert.strictEqual(packet.locators[0].relativePath, "src/a.ts");
  });

  test("keeps semantic-only locators explicit instead of inventing an explanation", () => {
    const semantic = result(chunk("src/auth.ts", 1, 20, "unrelated terms"));
    const packet = buildNavBrainLocatorPacket({
      query: "multi factor login",
      retrievalMode: "semantic",
      results: [semantic],
      sourceManifest: manifest([semantic]),
    });
    const formatted = formatNavBrainLocatorPacket(packet);

    assert.deepStrictEqual(packet.locators[0].matchedTerms, []);
    assert.ok(formatted.includes("semantic similarity only"));
    assert.ok(formatted.includes("candidates, not confirmed evidence"));
  });

  test("is materially smaller than replaying the same full snippets", () => {
    const results = Array.from({ length: 5 }, (_, index) =>
      result(chunk(
        `src/feature-${index}.ts`,
        index * 20 + 1,
        index * 20 + 20,
        `feature marker ${"implementation detail ".repeat(80)}`,
      ))
    );
    const packet = buildNavBrainLocatorPacket({
      query: "feature marker",
      retrievalMode: "lexical",
      results,
      sourceManifest: manifest(results),
    });
    const locatorText = formatNavBrainLocatorPacket(packet);
    const fullSnippetText = results
      .map((entry) =>
        `${entry.chunk.relativePath}:${entry.chunk.startLine}-${entry.chunk.endLine}\n${entry.chunk.text}`
      )
      .join("\n");

    assert.ok(locatorText.length < fullSnippetText.length * 0.25);
  });
});

function chunk(
  relativePath: string,
  startLine: number,
  endLine: number,
  text: string,
): NavBrainChunk {
  const terms = Object.fromEntries(
    text.toLowerCase().match(/[a-z0-9]+/g)?.map((term) => [term, 1]) ?? [],
  );
  return {
    id: `${relativePath}:${startLine}-${endLine}`,
    uri: `file:///workspace/${relativePath}`,
    relativePath,
    startLine,
    endLine,
    text,
    terms,
  };
}

function result(value: NavBrainChunk, score = 1): NavBrainSearchResult {
  return { chunk: value, score };
}

function manifest(results: NavBrainSearchResult[]): NavBrainSourceManifest {
  const sources = [...new Map(results.map(({ chunk: value }) => [
    value.uri,
    {
      uri: value.uri,
      relativePath: value.relativePath,
      sourceVersion: `sha-${value.relativePath}`,
    },
  ])).values()];

  return {
    schemaVersion: 1,
    scopeVersion: "scope-v1",
    sourceSetFingerprint: "source-set-v1",
    indexFingerprint: "index-v1",
    sources,
  };
}
