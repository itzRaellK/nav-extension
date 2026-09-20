import * as assert from "assert";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import {
  createNavBrainIndex,
  isNavBrainIndexablePath,
} from "../core/navBrain/navBrainIndexer";
import {
  applyNavBrainFileUpdates,
  areNavBrainIndexesEquivalent,
} from "../core/navBrain/navBrainIndexUpdates";
import { shouldRetrieveNavBrainContext } from "../core/navBrain/navBrainIntent";
import { NavBrainStore } from "../core/navBrain/navBrainStore";
import { NavBrainChunk, NavBrainVectorIndex } from "../core/navBrain/navBrainTypes";

suite("NavBrain live lifecycle", () => {
  test("retrieves repository context only for repository-related prompts", () => {
    assert.strictEqual(
      shouldRetrieveNavBrainContext("Olá, tudo bem?", "chat"),
      false,
    );
    assert.strictEqual(
      shouldRetrieveNavBrainContext("Explique generics do TypeScript", "coder"),
      false,
    );
    assert.strictEqual(
      shouldRetrieveNavBrainContext("Corrija src/ui/chatViewProvider.ts", "coder"),
      true,
    );
    assert.strictEqual(
      shouldRetrieveNavBrainContext("Como está nosso repositório?", "chat"),
      true,
    );
    assert.strictEqual(
      shouldRetrieveNavBrainContext("Implemente isso", "agent"),
      true,
    );
  });

  test("filters unsupported and excluded workspace paths", () => {
    assert.strictEqual(isNavBrainIndexablePath("src/core/router.ts"), true);
    assert.strictEqual(isNavBrainIndexablePath("docs/context.md"), true);
    assert.strictEqual(
      isNavBrainIndexablePath("node_modules/package/index.ts"),
      false,
    );
    assert.strictEqual(
      isNavBrainIndexablePath(".tmp/User/globalStorage/navbrain-index.json"),
      false,
    );
    assert.strictEqual(
      isNavBrainIndexablePath(".nav-agent-e2e/run/file.ts"),
      false,
    );
    assert.strictEqual(
      isNavBrainIndexablePath(".vscode/settings.json"),
      false,
    );
    assert.strictEqual(isNavBrainIndexablePath("assets/logo.png"), false);
  });

  test("replaces and deletes only chunks from changed files", () => {
    const first = chunk("file:///workspace/src/first.ts", "src/first.ts", "old");
    const second = chunk(
      "file:///workspace/src/second.ts",
      "src/second.ts",
      "keep",
    );
    const index = createNavBrainIndex("workspace", [first, second]);
    const replacement = chunk(
      "file:///workspace/src/first.ts",
      "src/first.ts",
      "new",
    );
    const updated = applyNavBrainFileUpdates(index, [
      {
        uri: first.uri,
        relativePath: first.relativePath,
        chunks: [replacement],
      },
    ]);

    assert.deepStrictEqual(
      updated.chunks.map((candidate) => candidate.text).sort(),
      ["keep", "new"],
    );
    assert.strictEqual(areNavBrainIndexesEquivalent(index, updated), false);

    const deleted = applyNavBrainFileUpdates(updated, [
      {
        uri: second.uri,
        relativePath: second.relativePath,
      },
    ]);

    assert.deepStrictEqual(deleted.chunks.map((candidate) => candidate.text), [
      "new",
    ]);
    assert.strictEqual(deleted.fileCount, 1);
  });

  test("treats reordered but unchanged chunks as equivalent", () => {
    const first = chunk("file:///workspace/src/first.ts", "src/first.ts", "one");
    const second = chunk(
      "file:///workspace/src/second.ts",
      "src/second.ts",
      "two",
    );
    const left = createNavBrainIndex("workspace", [first, second]);
    const right = createNavBrainIndex("workspace", [second, first]);

    assert.strictEqual(areNavBrainIndexesEquivalent(left, right), true);
  });

  test("caches snapshots with TTL and retains stale vectors for incremental reuse", async () => {
    const storageUri = vscode.Uri.file(
      path.join(
        os.tmpdir(),
        `nav-navbrain-test-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      ),
    );
    const cacheTtlMs = 250;
    const store = new NavBrainStore(storageUri, cacheTtlMs);
    const index = createNavBrainIndex("workspace", [
      chunk("file:///workspace/src/file.ts", "src/file.ts", "content"),
    ]);
    const vectorIndex: NavBrainVectorIndex = {
      manifest: {
        schemaVersion: 1,
        indexedAt: new Date().toISOString(),
        sourceIndexIndexedAt: index.indexedAt,
        embeddingProvider: "ollama",
        embeddingModel: "test-embedding",
        endpoint: "http://localhost:11434",
        dimension: 2,
        chunkIds: [index.chunks[0].id],
      },
      vectors: new Float32Array([0.5, 0.5]),
    };

    try {
      await store.save(index);
      await store.saveVectors(vectorIndex);
      assert.strictEqual(await store.getVectorState(), "readable");

      const changedIndex = { ...index, indexedAt: index.indexedAt + "-changed" };
      await store.save(changedIndex);
      assert.strictEqual(await store.getVectorState(changedIndex), "stale");
      assert.strictEqual(await store.hasVectorFiles(), true);
      assert.ok(await store.loadVectors());

      await store.saveVectors({
        ...vectorIndex,
        manifest: {
          ...vectorIndex.manifest,
          sourceIndexIndexedAt: "stale-index-version",
        },
      });
      assert.strictEqual(await store.getVectorState(index), "stale");
      await store.invalidateVectors();
      assert.strictEqual(await store.getVectorState(changedIndex), "missing");

      await vscode.workspace.fs.delete(
        vscode.Uri.joinPath(storageUri, "navbrain-index.json"),
      );
      assert.strictEqual((await store.load())?.workspaceName, "workspace");

      await wait(cacheTtlMs + 150);
      assert.strictEqual(
        await new NavBrainStore(storageUri, cacheTtlMs).load(),
        undefined,
      );
    } finally {
      NavBrainStore.clearMemoryCache(storageUri);
      await vscode.workspace.fs.delete(storageUri, {
        recursive: true,
        useTrash: false,
      });
    }
  });

  test("clears persisted NavBrain index and vector files", async () => {
    const storageUri = vscode.Uri.file(
      path.join(
        os.tmpdir(),
        `nav-navbrain-clear-test-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      ),
    );
    const store = new NavBrainStore(storageUri);
    const index = createNavBrainIndex("workspace", [
      chunk("file:///workspace/src/file.ts", "src/file.ts", "content"),
    ]);
    const vectorIndex: NavBrainVectorIndex = {
      manifest: {
        schemaVersion: 1,
        indexedAt: new Date().toISOString(),
        sourceIndexIndexedAt: index.indexedAt,
        embeddingProvider: "ollama",
        embeddingModel: "test-embedding",
        endpoint: "http://localhost:11434",
        dimension: 2,
        chunkIds: [index.chunks[0].id],
      },
      vectors: new Float32Array([0.5, 0.5]),
    };

    await store.save(index);
    await store.saveVectors(vectorIndex);
    assert.ok(await store.load());
    assert.strictEqual(await store.getVectorState(index), "readable");

    await store.clear();

    assert.strictEqual(await store.load(), undefined);
    assert.strictEqual(await store.hasVectorFiles(), false);

    await store.clear();
  });
});

function chunk(
  uri: string,
  relativePath: string,
  text: string,
): NavBrainChunk {
  return {
    id: `${relativePath}:1-1`,
    uri,
    relativePath,
    startLine: 1,
    endLine: 1,
    text,
    terms: {
      [text]: 1,
    },
  };
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
