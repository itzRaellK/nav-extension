import * as assert from "assert";
import {
  buildIncrementalNavBrainVectorIndex,
  buildNavBrainEmbeddingInput,
  getNavBrainEmbeddingInputHash,
  getNavBrainVectorIdentity,
  NAV_BRAIN_EMBEDDING_TEMPLATE_VERSION,
} from "../core/navBrain/navBrainVectorBuilder";
import { NavBrainSemanticSearch } from "../core/navBrain/navBrainSemanticSearch";
import {
  NavBrainChunk,
  NavBrainIndex,
  NavBrainVectorIndex,
} from "../core/navBrain/navBrainTypes";
import { isNavBrainVectorIndexCurrent } from "../core/navBrain/navBrainVectorState";

suite("NavBrain incremental vector builder", () => {
  const profile = {
    provider: "ollama",
    id: "nomic-embed-text:latest",
    endpoint: "http://localhost:11434",
  };

  test("creates a v2 manifest bound to exact embedding inputs", async () => {
    const index = makeIndex([chunk("src/a.ts", "alpha"), chunk("src/b.ts", "beta")]);
    const calls: string[][] = [];
    const result = await buildIncrementalNavBrainVectorIndex({
      index, profile, batchSize: 1,
      embed: async (inputs) => { calls.push(inputs); return inputs.map(vectorFor); },
    });
    assert.ok(result.vectorIndex);
    assert.strictEqual(result.generatedCount, 2);
    assert.strictEqual(result.reusedCount, 0);
    assert.deepStrictEqual(calls.map((batch) => batch.length), [1, 1]);
    assert.strictEqual(result.vectorIndex.manifest.schemaVersion, 2);
    if (result.vectorIndex.manifest.schemaVersion === 2) {
      assert.strictEqual(result.vectorIndex.manifest.embeddingTemplateVersion, NAV_BRAIN_EMBEDDING_TEMPLATE_VERSION);
      assert.deepStrictEqual(result.vectorIndex.manifest.embeddingInputHashes,
        index.chunks.map((candidate) => getNavBrainEmbeddingInputHash(buildNavBrainEmbeddingInput(candidate))));
    }
  });

  test("generates only a changed entry and preserves unchanged vector rows", async () => {
    const first = await initialVectors([
      chunk("src/a.ts", "alpha"), chunk("src/b.ts", "beta"), chunk("src/c.ts", "gamma"),
    ]);
    const nextIndex = makeIndex([
      chunk("src/a.ts", "alpha changed"), chunk("src/b.ts", "beta"), chunk("src/c.ts", "gamma"),
    ]);
    const calls: string[][] = [];
    const result = await buildIncrementalNavBrainVectorIndex({
      index: nextIndex, profile, existing: first,
      embed: async (inputs) => { calls.push(inputs); return inputs.map(vectorFor); },
    });
    assert.ok(result.vectorIndex);
    assert.strictEqual(result.generatedCount, 1);
    assert.strictEqual(result.reusedCount, 2);
    assert.deepStrictEqual(calls.flat(), [buildNavBrainEmbeddingInput(nextIndex.chunks[0])]);
    assert.deepStrictEqual(rowFor(result.vectorIndex, nextIndex.chunks[1].id), rowFor(first, "src/b.ts:1-1"));
    assert.deepStrictEqual(rowFor(result.vectorIndex, nextIndex.chunks[2].id), rowFor(first, "src/c.ts:1-1"));
  });

  test("treats rename as a new embedding input even when content is identical", async () => {
    const first = await initialVectors([chunk("src/old.ts", "same"), chunk("src/stable.ts", "stable")]);
    const nextIndex = makeIndex([chunk("src/new.ts", "same"), chunk("src/stable.ts", "stable")]);
    const calls: string[][] = [];
    const result = await buildIncrementalNavBrainVectorIndex({
      index: nextIndex, profile, existing: first,
      embed: async (inputs) => { calls.push(inputs); return inputs.map(vectorFor); },
    });
    assert.strictEqual(result.generatedCount, 1);
    assert.strictEqual(result.reusedCount, 1);
    assert.match(calls.flat()[0], /^src\/new\.ts\n/);
  });

  test("reuses a vector when source content changes but the exact normalized input does not", async () => {
    const first = await initialVectors([chunk("src/a.ts", "export   const a = 1;")]);
    const nextIndex = makeIndex([chunk("src/a.ts", "  export const a = 1;  ")]);
    let calls = 0;
    const result = await buildIncrementalNavBrainVectorIndex({
      index: nextIndex, profile, existing: first,
      embed: async () => { calls++; return []; },
    });
    assert.strictEqual(calls, 0);
    assert.strictEqual(result.generatedCount, 0);
    assert.strictEqual(result.reusedCount, 1);
  });

  for (const [label, changedProfile] of [
    ["provider", { ...profile, provider: "other" }],
    ["model", { ...profile, id: "nomic-embed-text:v2" }],
    ["endpoint", { ...profile, endpoint: "http://localhost:22434" }],
  ] as const) {
    test(`does not reuse vectors after ${label} identity changes`, async () => {
      const first = await initialVectors([chunk("src/a.ts", "alpha"), chunk("src/b.ts", "beta")]);
      let generated = 0;
      const result = await buildIncrementalNavBrainVectorIndex({
        index: makeIndex([chunk("src/a.ts", "alpha"), chunk("src/b.ts", "beta")]),
        profile: changedProfile, existing: first,
        embed: async (inputs) => { generated += inputs.length; return inputs.map(vectorFor); },
      });
      assert.strictEqual(generated, 2);
      assert.strictEqual(result.reusedCount, 0);
    });
  }

  test("migrates a legacy v1 vector set by generating current inputs once", async () => {
    const index = makeIndex([chunk("src/a.ts", "alpha"), chunk("src/b.ts", "beta")]);
    const legacy: NavBrainVectorIndex = {
      manifest: {
        schemaVersion: 1, indexedAt: "legacy", sourceIndexIndexedAt: index.indexedAt,
        embeddingProvider: profile.provider, embeddingModel: profile.id,
        endpoint: profile.endpoint, dimension: 2, chunkIds: index.chunks.map((item) => item.id),
      },
      vectors: new Float32Array([1, 2, 3, 4]),
    };
    let generated = 0;
    const result = await buildIncrementalNavBrainVectorIndex({
      index, profile, existing: legacy,
      embed: async (inputs) => { generated += inputs.length; return inputs.map(vectorFor); },
    });
    assert.strictEqual(generated, 2);
    assert.strictEqual(result.reusedCount, 0);
    assert.strictEqual(result.vectorIndex?.manifest.schemaVersion, 2);
  });

  test("rebuilds provisional cache hits when the provider dimension changes", async () => {
    const first = await initialVectors([chunk("src/a.ts", "alpha")]);
    const nextIndex = makeIndex([chunk("src/a.ts", "alpha"), chunk("src/b.ts", "beta")]);
    const calls: string[][] = [];
    const result = await buildIncrementalNavBrainVectorIndex({
      index: nextIndex, profile, existing: first,
      embed: async (inputs) => { calls.push(inputs); return inputs.map(vectorFor3); },
    });
    assert.ok(result.vectorIndex);
    assert.deepStrictEqual(calls.map((batch) => batch.length), [1, 1]);
    assert.strictEqual(result.generatedCount, 2);
    assert.strictEqual(result.reusedCount, 0);
    assert.strictEqual(result.vectorIndex.manifest.dimension, 3);
  });

  test("rejects missing vectors instead of publishing a misaligned manifest", async () => {
    const index = makeIndex([chunk("src/a.ts", "alpha"), chunk("src/b.ts", "beta")]);
    await assert.rejects(
      buildIncrementalNavBrainVectorIndex({ index, profile, embed: async () => [[1, 2]] }),
      /expected 2 embedding vector/,
    );
  });

  test("does not call the provider for an empty index", async () => {
    let calls = 0;
    const result = await buildIncrementalNavBrainVectorIndex({
      index: makeIndex([]), profile, embed: async () => { calls++; return []; },
    });
    assert.strictEqual(calls, 0);
    assert.strictEqual(result.vectorIndex, undefined);
  });

  test("requires the current embedding profile and template identity", async () => {
    const index = makeIndex([chunk("src/a.ts", "alpha")]);
    const result = await buildIncrementalNavBrainVectorIndex({
      index, profile, embed: async (inputs) => inputs.map(vectorFor),
    });
    const vectors = result.vectorIndex!;
    const identity = getNavBrainVectorIdentity(profile);
    assert.strictEqual(isNavBrainVectorIndexCurrent(index, vectors, identity), true);
    assert.strictEqual(isNavBrainVectorIndexCurrent(index, vectors, {
      ...identity, embeddingModel: "different-model",
    }), false);
    assert.strictEqual(isNavBrainVectorIndexCurrent(index, vectors, {
      ...identity, endpoint: "http://localhost:22434",
    }), false);
    assert.strictEqual(isNavBrainVectorIndexCurrent(index, vectors, {
      ...identity, embeddingTemplateVersion: "path-snippet-v2",
    }), false);
  });

  test("does not trust a legacy manifest that has no source revision", () => {
    const index = makeIndex([chunk("src/a.ts", "alpha")]);
    const vectors: NavBrainVectorIndex = {
      manifest: {
        schemaVersion: 1,
        indexedAt: "legacy",
        embeddingProvider: profile.provider,
        embeddingModel: profile.id,
        endpoint: profile.endpoint,
        dimension: 2,
        chunkIds: [index.chunks[0].id],
      },
      vectors: new Float32Array([1, 2]),
    };
    assert.strictEqual(isNavBrainVectorIndexCurrent(
      index,
      vectors,
      getNavBrainVectorIdentity(profile),
    ), false);
  });

  test("semantic search refuses vectors from an older source index", async () => {
    const original = makeIndex([chunk("src/a.ts", "alpha")]);
    const result = await buildIncrementalNavBrainVectorIndex({
      index: original, profile, embed: async (inputs) => inputs.map(vectorFor),
    });
    const changed = makeIndex([chunk("src/a.ts", "changed but same chunk id")]);
    const matches = new NavBrainSemanticSearch().search(
      changed,
      result.vectorIndex!,
      vectorFor(buildNavBrainEmbeddingInput(changed.chunks[0])),
    );
    assert.deepStrictEqual(matches, []);
  });

  async function initialVectors(chunks: NavBrainChunk[]): Promise<NavBrainVectorIndex> {
    const result = await buildIncrementalNavBrainVectorIndex({
      index: makeIndex(chunks), profile, embed: async (inputs) => inputs.map(vectorFor),
    });
    return result.vectorIndex!;
  }
});

function makeIndex(chunks: NavBrainChunk[]): NavBrainIndex {
  return {
    schemaVersion: 1,
    workspaceName: "workspace",
    indexedAt: `test-${++indexSequence}`,
    chunkCount: chunks.length,
    fileCount: new Set(chunks.map((candidate) => candidate.uri)).size,
    chunks,
  };
}

let indexSequence = 0;

function chunk(relativePath: string, text: string): NavBrainChunk {
  return {
    id: `${relativePath}:1-1`, uri: `file:///workspace/${relativePath}`, relativePath,
    startLine: 1, endLine: 1, text, terms: {},
  };
}

function vectorFor(input: string): number[] {
  return [input.length, input.charCodeAt(0)];
}

function vectorFor3(input: string): number[] {
  return [input.length, input.charCodeAt(0), input.charCodeAt(input.length - 1)];
}

function rowFor(vectorIndex: NavBrainVectorIndex, chunkId: string): number[] {
  const row = vectorIndex.manifest.chunkIds.indexOf(chunkId);
  assert.ok(row >= 0, `Missing vector row for ${chunkId}`);
  const start = row * vectorIndex.manifest.dimension;
  return Array.from(vectorIndex.vectors.slice(start, start + vectorIndex.manifest.dimension));
}
