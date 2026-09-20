import * as assert from 'assert';
import { mkdtemp } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { createNavBrainIndex, indexNavBrainContent } from '../core/navBrain/navBrainIndexer';
import {
  NavBrainReconciler, reconcileNavBrainWorkspace, fingerprintNavBrainIndex,
} from '../core/navBrain/navBrainReconciler';
import { NavBrainStore } from '../core/navBrain/navBrainStore';
import { NavBrainIndex, NavBrainSourceManifest } from '../core/navBrain/navBrainTypes';
import { NavBrainVectorIdentity } from '../core/navBrain/navBrainVectorState';
import { NavBrainSourceChangeEvent } from '../core/navBrain/navBrainSourceEvents';
import {
  navBrainFingerprint, NavBrainSourceReader, NavBrainWorkspaceSnapshot,
  NavBrainWorkspaceSources, selectNavBrainSources,
} from '../core/navBrain/navBrainWorkspaceSources';

suite('NavBrain bootstrap reconciliation', () => {
  let storage: vscode.Uri;
  let store: RecordingStore;
  let reader: FixtureSources;
  let sourceEvents: NavBrainSourceChangeEvent[];

  setup(async () => {
    storage = vscode.Uri.file(await mkdtemp(path.join(os.tmpdir(), 'nav-reconciliation-')));
    store = new RecordingStore(storage);
    reader = new FixtureSources({ 'src/a.ts': 'export const a = 1;', 'src/b.ts': 'export const b = 2;' });
    sourceEvents = [];
  });

  teardown(async () => {
    NavBrainStore.clearMemoryCache(storage);
    await vscode.workspace.fs.delete(storage, { recursive: true, useTrash: false });
  });

  async function reconcile() {
    return new NavBrainReconciler(
      store,
      reader,
      indexNavBrainContent,
      (event) => { sourceEvents.push(event); },
    ).reconcile();
  }

  async function seedVectors(): Promise<void> {
    const index = (await store.load())!;
    await store.saveVectors({
      manifest: {
        schemaVersion: 1, indexedAt: 'test-vectors', sourceIndexIndexedAt: index.indexedAt,
        embeddingProvider: 'ollama', embeddingModel: 'test-only', dimension: 2,
        chunkIds: index.chunks.map((chunk) => chunk.id),
      },
      vectors: new Float32Array(index.chunks.length * 2).fill(0.5),
    });
  }

  async function readArtifact(name: string): Promise<Uint8Array> {
    return vscode.workspace.fs.readFile(vscode.Uri.joinPath(storage, name));
  }

  test('starts unknown, verifies sources and publishes a revision only on success', async () => {
    assert.strictEqual(store.reconciliation.state.status, 'unknown');
    reader.onScan = () => assert.strictEqual(store.reconciliation.state.status, 'reconciling');
    const result = await reconcile();
    assert.strictEqual(result.state.status, 'reconciled');
    assert.strictEqual(result.indexedFiles, 2);
    assert.strictEqual(reader.scans, 2);
    assert.ok(result.state.revision?.observedAt);
    assert.strictEqual((await store.loadSourceManifest())?.sources.length, 2);
    assert.deepStrictEqual(store.writes, ['navbrain-index.json', 'navbrain-sources.json']);
    assert.strictEqual(sourceEvents.length, 1);
    assert.strictEqual(sourceEvents[0].baseline, true);
    assert.deepStrictEqual(sourceEvents[0].changes.map((change) => change.kind), ['added', 'added']);
    assert.deepStrictEqual(result.sourceChangeEvent, sourceEvents[0]);
  });

  test('an unchanged reconciliation emits no source event', async () => {
    await reconcile();
    sourceEvents = [];
    const result = await reconcile();
    assert.strictEqual(result.state.status, 'reconciled');
    assert.strictEqual(result.sourceChangeEvent, undefined);
    assert.deepStrictEqual(sourceEvents, []);
  });

  test('reopening unchanged performs zero rechunking, artifact writes, invalidations or embedding requests', async () => {
    const first = await reconcile();
    await seedVectors();
    const originals = await Promise.all(['navbrain-index.json', 'navbrain-sources.json',
      'navbrain-vectors.json', 'navbrain-vectors.bin'].map(readArtifact));
    const revision = first.state.revision!;
    store.reconciliation.reset();
    NavBrainStore.clearMemoryCache(storage);
    store = new RecordingStore(storage);
    let embeddingRequests = 0;
    const second = await reconcileNavBrainWorkspace(store, reader, () => { embeddingRequests++; });
    assert.strictEqual(second.state.status, 'reconciled');
    assert.strictEqual(second.state.revision?.sourceSetFingerprint, revision.sourceSetFingerprint);
    assert.strictEqual(second.state.revision?.scopeVersion, revision.scopeVersion);
    assert.strictEqual(second.indexedFiles, 0);
    assert.strictEqual(second.reusedFiles, 2);
    assert.strictEqual(second.indexChanged, false);
    assert.deepStrictEqual(store.writes, []);
    assert.strictEqual(store.invalidations, 0);
    assert.strictEqual(embeddingRequests, 0);
    assert.deepStrictEqual(await Promise.all(['navbrain-index.json', 'navbrain-sources.json',
      'navbrain-vectors.json', 'navbrain-vectors.bin'].map(readArtifact)), originals);
  });

  test('applies offline edits, additions, deletions and renames while retaining unchanged chunks', async () => {
    reader.files['src/delete.ts'] = 'delete me';
    reader.files['src/rename.ts'] = 'same content';
    await reconcile();
    await seedVectors();
    const retained = (await store.load())!.chunks.filter((chunk) => chunk.relativePath === 'src/b.ts');
    reader.files['src/a.ts'] = 'export const a = 99;';
    delete reader.files['src/delete.ts'];
    reader.files['src/renamed.ts'] = reader.files['src/rename.ts'];
    delete reader.files['src/rename.ts'];
    reader.files['src/new-untracked.ts'] = 'new source';
    store.clearCounters();
    sourceEvents = [];
    const result = await reconcile();
    assert.strictEqual(result.state.status, 'reconciled');
    assert.strictEqual(result.indexedFiles, 3);
    assert.strictEqual(result.reusedFiles, 1);
    assert.deepStrictEqual(result.index!.chunks.map((chunk) => chunk.relativePath).sort(),
      ['src/a.ts', 'src/b.ts', 'src/new-untracked.ts', 'src/renamed.ts']);
    assert.deepStrictEqual(result.index!.chunks.filter((chunk) => chunk.relativePath === 'src/b.ts'), retained);
    assert.strictEqual(store.invalidations, 0);
    assert.strictEqual(await store.getVectorState(result.index), 'stale');
    assert.ok(await store.loadVectors(), 'stale vectors remain available as an incremental cache');
    assert.deepStrictEqual(sourceEvents[0].changes.map((change) => [
      change.kind,
      change.kind === 'added' ? change.current.relativePath : change.previous.relativePath,
    ]), [
      ['updated', 'src/a.ts'],
      ['removed', 'src/delete.ts'],
      ['added', 'src/new-untracked.ts'],
      ['removed', 'src/rename.ts'],
      ['added', 'src/renamed.ts'],
    ]);
    assert.strictEqual(sourceEvents[0].indexChanged, true);
  });

  test('migrates a legacy index once without rewriting an equivalent index or its vectors', async () => {
    const snapshot = await reader.scan();
    await store.save(createNavBrainIndex(snapshot.workspaceName, snapshot.sources.flatMap((source) =>
      indexNavBrainContent(source.uri, source.relativePath, source.content))));
    await seedVectors();
    const originalIndex = await readArtifact('navbrain-index.json');
    store.clearCounters();
    const migrated = await reconcile();
    assert.strictEqual(migrated.state.status, 'reconciled');
    assert.strictEqual(migrated.indexChanged, false);
    assert.deepStrictEqual(store.writes, ['navbrain-sources.json']);
    assert.strictEqual(store.invalidations, 0);
    assert.deepStrictEqual(await readArtifact('navbrain-index.json'), originalIndex);
    store.clearCounters();
    const next = await reconcile();
    assert.strictEqual(next.indexedFiles, 0);
    assert.deepStrictEqual(store.writes, []);
  });

  test('source revision can change without changing the logical index or invalidating vectors', async () => {
    const first = await reconcile();
    await seedVectors();
    reader.files['src/a.ts'] = '  export const a = 1;  ';
    store.clearCounters();
    const second = await reconcile();
    assert.notStrictEqual(first.state.revision?.sourceSetFingerprint, second.state.revision?.sourceSetFingerprint);
    assert.strictEqual(second.indexChanged, false);
    assert.strictEqual(second.indexedFiles, 1);
    assert.deepStrictEqual(store.writes, ['navbrain-sources.json']);
    assert.strictEqual(store.invalidations, 0);
  });

  test('source enumeration order does not change revision, index order or persisted metadata', async () => {
    const first = await reconcile();
    store.clearCounters();
    reader.reverse = true;
    const second = await reconcile();
    assert.strictEqual(first.state.revision?.sourceSetFingerprint, second.state.revision?.sourceSetFingerprint);
    assert.strictEqual(second.indexChanged, false);
    assert.strictEqual(second.indexedFiles, 0);
    assert.deepStrictEqual(store.writes, []);
  });

  test('observed changes revoke a successful guarantee without erasing the last successful revision', async () => {
    const first = await reconcile();
    store.reconciliation.markDirty();
    assert.strictEqual(store.reconciliation.state.status, 'dirty');
    assert.strictEqual(store.reconciliation.state.revision, undefined);
    assert.deepStrictEqual(store.reconciliation.state.lastSuccessfulRevision, first.state.revision);
    assert.strictEqual((await reconcile()).state.status, 'reconciled');
  });

  test('a source mutation during scanning is detected even without a watcher event', async () => {
    await reconcile();
    const before = await readArtifact('navbrain-index.json');
    store.clearCounters();
    reader.onScan = () => { reader.files['src/a.ts'] += ' changed'; };
    const result = await reconcile();
    assert.strictEqual(result.state.status, 'dirty');
    assert.deepStrictEqual(store.writes, []);
    assert.deepStrictEqual(await readArtifact('navbrain-index.json'), before);
  });

  test('a watcher event during enumeration cannot publish reconciled', async () => {
    reader.onScan = () => store.reconciliation.markDirty();
    assert.strictEqual((await reconcile()).state.status, 'dirty');
    assert.deepStrictEqual(store.writes, []);
    assert.deepStrictEqual(sourceEvents, []);
  });

  test('a source event just before commit prevents writes and success publication', async () => {
    store.beforeCommit = () => store.reconciliation.markDirty();
    assert.strictEqual((await reconcile()).state.status, 'dirty');
    assert.deepStrictEqual(store.writes, []);
  });

  test('a source event during index persistence leaves the result dirty and permits a correct retry', async () => {
    store.afterWrite = (name) => {
      if (name === 'navbrain-index.json') {
        reader.files['src/a.ts'] = 'newer content';
        store.reconciliation.markDirty();
      }
    };
    assert.strictEqual((await reconcile()).state.status, 'dirty');
    assert.strictEqual(store.reconciliation.state.revision, undefined);
    store.afterWrite = undefined;
    const retry = await reconcile();
    assert.strictEqual(retry.state.status, 'reconciled');
    assert.ok(retry.index!.chunks.some((chunk) => chunk.text === 'newer content'));
  });

  test('a change between persistence and state publication cannot publish a stale revision', async () => {
    store.afterCommit = () => store.reconciliation.markDirty();
    assert.strictEqual((await reconcile()).state.status, 'dirty');
    assert.strictEqual(store.reconciliation.state.revision, undefined);
    assert.deepStrictEqual(sourceEvents, []);
  });

  test('source read/enumeration failure preserves the last index and vectors and reports failed', async () => {
    await reconcile();
    await seedVectors();
    const before = await readArtifact('navbrain-index.json');
    store.clearCounters();
    reader.onScan = () => { throw new Error('source read failed'); };
    const result = await reconcile();
    assert.strictEqual(result.state.status, 'failed');
    assert.match(result.state.error!, /source read failed/);
    assert.strictEqual(result.state.revision, undefined);
    assert.ok(result.state.lastSuccessfulRevision);
    assert.deepStrictEqual(await readArtifact('navbrain-index.json'), before);
    assert.strictEqual(await store.getVectorState(await store.load()), 'readable');
    assert.deepStrictEqual(store.writes, []);
  });

  test('application failure cannot confirm a partial index or invalidate the previous vectors', async () => {
    await reconcile();
    await seedVectors();
    const before = await readArtifact('navbrain-index.json');
    reader.files['src/a.ts'] = 'changed';
    store.failWrite = true;
    const result = await reconcile();
    assert.strictEqual(result.state.status, 'failed');
    assert.deepStrictEqual(await readArtifact('navbrain-index.json'), before);
    assert.strictEqual(await store.getVectorState(await store.load()), 'readable');
  });

  test('corrupt persisted index is a failure, not an empty workspace to overwrite', async () => {
    await reconcile();
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(storage, 'navbrain-index.json'), Buffer.from('null'));
    store.clearCounters();
    assert.strictEqual((await reconcile()).state.status, 'failed');
    assert.deepStrictEqual(store.writes, []);
    assert.strictEqual(Buffer.from(await readArtifact('navbrain-index.json')).toString(), 'null');
  });

  test('corrupt source metadata is not silently treated as a legacy snapshot', async () => {
    await reconcile();
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(storage, 'navbrain-sources.json'), Buffer.from('{broken'));
    store.clearCounters();
    assert.strictEqual((await reconcile()).state.status, 'failed');
    assert.deepStrictEqual(store.writes, []);
  });

  test('manual index mutation racing reconciliation wins without a false success', async () => {
    await reconcile();
    const manual = createNavBrainIndex('workspace', indexNavBrainContent('file:///manual.ts', 'manual.ts', 'manual'));
    let saved = false;
    reader.onScan = async () => {
      if (!saved) {
        saved = true;
        await store.save(manual);
      }
    };
    assert.strictEqual((await reconcile()).state.status, 'dirty');
    assert.strictEqual(fingerprintNavBrainIndex((await store.load())!), fingerprintNavBrainIndex(manual));
    reader.onScan = undefined;
    assert.strictEqual((await reconcile()).state.status, 'reconciled');
  });

  test('changed scope gets a new guarantee without destroying vectors for an equivalent index', async () => {
    const first = await reconcile();
    await seedVectors();
    store.clearCounters();
    sourceEvents = [];
    reader.scope = 'different-scope';
    const second = await reconcile();
    assert.notStrictEqual(first.state.revision?.scopeVersion, second.state.revision?.scopeVersion);
    assert.strictEqual(second.indexChanged, false);
    assert.strictEqual(store.invalidations, 0);
    assert.strictEqual(sourceEvents.length, 1);
    assert.strictEqual(sourceEvents[0].scopeChanged, true);
    assert.deepStrictEqual(sourceEvents[0].changes, []);
  });

  test('a failing event publisher cannot roll back a committed reconciliation', async () => {
    const result = await new NavBrainReconciler(
      store,
      reader,
      indexNavBrainContent,
      () => { throw new Error('consumer failed'); },
    ).reconcile();
    assert.strictEqual(result.state.status, 'reconciled');
    assert.ok(result.sourceChangeEvent);
  });

  test('empty text sources retain versions despite producing no chunks', async () => {
    reader.files['src/empty.ts'] = '';
    await reconcile();
    assert.strictEqual((await store.loadSourceManifest())!.sources.length, 3);
    const result = await reconcile();
    assert.strictEqual(result.reusedFiles, 3);
    assert.strictEqual(result.indexedFiles, 0);
  });

  test('missing vectors retain the existing embedding scheduling policy after reconciliation', async () => {
    let requests = 0;
    const result = await reconcileNavBrainWorkspace(store, reader, () => { requests++; });
    assert.strictEqual(result.state.status, 'reconciled');
    assert.strictEqual(requests, 1);
  });

  test('a different active embedding identity schedules a rebuild for otherwise current vectors', async () => {
    await reconcile();
    await seedVectors();
    store.reconciliation.reset();
    let requests = 0;
    const result = await reconcileNavBrainWorkspace(store, reader, () => { requests++; }, {
      embeddingProvider: 'ollama',
      embeddingModel: 'new-model',
    });
    assert.strictEqual(result.state.status, 'reconciled');
    assert.strictEqual(result.indexChanged, false);
    assert.strictEqual(requests, 1);
  });

  test('failed reconciliation never schedules embeddings', async () => {
    reader.onScan = () => { throw new Error('enumeration failed'); };
    let requests = 0;
    const result = await reconcileNavBrainWorkspace(store, reader, () => { requests++; });
    assert.strictEqual(result.state.status, 'failed');
    assert.strictEqual(requests, 0);
  });

  test('canonical bounded selection is independent of discovery order', () => {
    const uris = Array.from({ length: 1205 }, (_, i) => vscode.Uri.file(`/workspace/src/${String(i).padStart(4, '0')}.ts`));
    const selected = selectNavBrainSources(uris);
    assert.strictEqual(selected.length, 1200);
    assert.deepStrictEqual(selectNavBrainSources([...uris].reverse()).map(String), selected.map(String));
    assert.strictEqual(selectNavBrainSources([vscode.Uri.file('/workspace/node_modules/pkg/a.ts')]).length, 0);
  });

  test('overlapping reconciliation requests for one store share a single attempt', async () => {
    const publish = (event: NavBrainSourceChangeEvent) => { sourceEvents.push(event); };
    const first = new NavBrainReconciler(store, reader, indexNavBrainContent, publish).reconcile();
    const second = new NavBrainReconciler(
      new NavBrainStore(storage), reader, indexNavBrainContent, publish,
    ).reconcile();
    assert.strictEqual(first, second);
    assert.strictEqual((await first).state.status, 'reconciled');
    assert.strictEqual(reader.scans, 2);
    assert.strictEqual(sourceEvents.length, 1);
  });

  test('a stale attempt cannot overwrite state after session reset and read failure', async () => {
    reader.onScan = () => {
      store.reconciliation.reset();
      throw new Error('old session failed');
    };
    assert.strictEqual((await reconcile()).state.status, 'unknown');
    assert.deepStrictEqual(store.writes, []);
  });

  test('a source change during the vector availability check prevents automatic embedding work', async () => {
    store.onVectorCheck = () => store.reconciliation.markDirty();
    let requests = 0;
    const result = await reconcileNavBrainWorkspace(store, reader, () => { requests++; });
    assert.strictEqual(result.state.status, 'dirty');
    assert.strictEqual(requests, 0);
  });

  test('real source inspection hashes bytes, detects same-length edits and distinguishes unreadable from absent', async () => {
    const file = vscode.Uri.joinPath(storage, 'a.ts');
    const blank = vscode.Uri.joinPath(storage, 'empty.ts');
    await vscode.workspace.fs.writeFile(file, Buffer.from('AAA'));
    await vscode.workspace.fs.writeFile(blank, Buffer.from(''));
    const sources = new NavBrainWorkspaceSources({
      workspaceFolders: [{ uri: storage, name: 'fixture', index: 0 }],
      findFiles: async () => [file, blank],
      fs: vscode.workspace.fs,
      asRelativePath: (value) => path.basename(typeof value === 'string' ? value : value.fsPath),
    });
    const first = await sources.scan();
    assert.strictEqual(first.sources.length, 2);
    await vscode.workspace.fs.writeFile(file, Buffer.from('BBB'));
    const second = await sources.scan();
    assert.notStrictEqual(first.sources[0].sourceVersion, second.sources[0].sourceVersion);
    await vscode.workspace.fs.delete(file);
    await assert.rejects(() => sources.scan());
  });
});

class FixtureSources implements NavBrainSourceReader {
  scope = 'fixture-policy-v1';
  scans = 0;
  reverse = false;
  onScan?: () => void | Promise<void>;

  constructor(public files: Record<string, string>) {}

  async scan(): Promise<NavBrainWorkspaceSnapshot> {
    this.scans++;
    const sources = Object.entries(this.files).map(([relativePath, content]) => ({
      uri: `file:///workspace/${relativePath}`, relativePath, content,
      sourceVersion: navBrainFingerprint(content),
    }));
    if (this.reverse) {
      sources.reverse();
    }
    const snapshot = { workspaceName: 'workspace', scopeVersion: this.scope, sources };
    await this.onScan?.();
    return snapshot;
  }
}

class RecordingStore extends NavBrainStore {
  writes: string[] = [];
  invalidations = 0;
  failWrite = false;
  beforeCommit?: () => void;
  afterCommit?: () => void;
  afterWrite?: (name: string) => void;
  onVectorCheck?: () => void;

  clearCounters(): void {
    this.writes = [];
    this.invalidations = 0;
  }

  override async invalidateVectors(): Promise<void> {
    this.invalidations++;
    await super.invalidateVectors();
  }

  override async getVectorState(index?: NavBrainIndex, identity?: NavBrainVectorIdentity) {
    const state = await super.getVectorState(index, identity);
    this.onVectorCheck?.();
    return state;
  }

  protected override async writeJsonAtomically(uri: vscode.Uri, value: unknown): Promise<void> {
    if (this.failWrite) {
      throw new Error('injected storage failure');
    }
    await super.writeJsonAtomically(uri, value);
    const name = path.basename(uri.fsPath);
    this.writes.push(name);
    this.afterWrite?.(name);
  }

  override async commitReconciliation(generation: number, index: NavBrainIndex | undefined,
    manifest: NavBrainSourceManifest): Promise<boolean> {
    this.beforeCommit?.();
    const result = await super.commitReconciliation(generation, index, manifest);
    this.afterCommit?.();
    return result;
  }
}
