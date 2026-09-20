import { createNavBrainIndex, indexNavBrainContent } from './navBrainIndexer';
import { NavBrainStore } from './navBrainStore';
import { NavBrainIndex, NavBrainSourceManifest, NavBrainSourceVersion } from './navBrainTypes';
import {
  compareNavBrainKeys, navBrainFingerprint, NavBrainSourceReader,
} from './navBrainWorkspaceSources';
import {
  NavBrainReconciliationState, NavBrainReconciliationTracker,
} from './navBrainReconciliationState';
import { NavBrainVectorIdentity } from './navBrainVectorState';
import {
  buildNavBrainSourceChangeEvent,
  NavBrainSourceChangeEvent,
  publishNavBrainSourceChanges,
} from './navBrainSourceEvents';

export interface NavBrainReconciliationResult {
  state: NavBrainReconciliationState;
  index?: NavBrainIndex;
  indexChanged: boolean;
  indexedFiles: number;
  reusedFiles: number;
  sourceChangeEvent?: NavBrainSourceChangeEvent;
}

// Shared by bootstrap and debounced live updates; embedding generation stays outside.
export async function reconcileNavBrainWorkspace(
  store: NavBrainStore,
  sources: NavBrainSourceReader,
  requestEmbeddings: () => void,
  vectorIdentity?: NavBrainVectorIdentity,
): Promise<NavBrainReconciliationResult> {
  const result = await new NavBrainReconciler(store, sources).reconcile();
  const generation = store.reconciliation.generation;
  if (result.state.status === 'reconciled' && result.index &&
    await store.getVectorState(result.index, vectorIdentity) !== 'readable' &&
    store.reconciliation.generation === generation &&
    store.reconciliation.state.status === 'reconciled') {
    requestEmbeddings();
  }
  return { ...result, state: store.reconciliation.state };
}

export function fingerprintNavBrainSources(sources: NavBrainSourceVersion[]): string {
  return navBrainFingerprint(JSON.stringify(canonicalSources(sources)));
}

export function fingerprintNavBrainIndex(index: NavBrainIndex): string {
  return navBrainFingerprint(JSON.stringify({
    workspaceName: index.workspaceName,
    chunks: index.chunks.map((chunk) => ({
      id: chunk.id, uri: chunk.uri, relativePath: chunk.relativePath,
      startLine: chunk.startLine, endLine: chunk.endLine, text: chunk.text,
      terms: Object.fromEntries(Object.entries(chunk.terms).sort(([a], [b]) => compareNavBrainKeys(a, b))),
    })).sort((a, b) => compareNavBrainKeys(`${a.uri}:${a.id}`, `${b.uri}:${b.id}`)),
  }));
}

function canonicalSources(sources: NavBrainSourceVersion[]): NavBrainSourceVersion[] {
  return sources.map(({ uri, relativePath, sourceVersion }) => ({ uri, relativePath, sourceVersion }))
    .sort((a, b) => compareNavBrainKeys(a.uri, b.uri));
}

export class NavBrainReconciler {
  private static readonly running = new WeakMap<
    NavBrainReconciliationTracker, Promise<NavBrainReconciliationResult>
  >();

  constructor(
    private readonly store: NavBrainStore,
    private readonly sources: NavBrainSourceReader,
    private readonly indexContent = indexNavBrainContent,
    private readonly publishSourceChanges = publishNavBrainSourceChanges,
  ) {}

  reconcile(): Promise<NavBrainReconciliationResult> {
    const key = this.store.reconciliation;
    let running = NavBrainReconciler.running.get(key);
    if (!running) {
      running = this.run().finally(() => { NavBrainReconciler.running.delete(key); });
      NavBrainReconciler.running.set(key, running);
    }
    return running;
  }

  private async run(): Promise<NavBrainReconciliationResult> {
    const tracker = this.store.reconciliation;
    const generation = tracker.begin();
    let index: NavBrainIndex | undefined;
    let indexedFiles = 0;
    let reusedFiles = 0;
    let sourceChangeEvent: NavBrainSourceChangeEvent | undefined;
    const result = (indexChanged = false): NavBrainReconciliationResult => ({
      state: tracker.state, index, indexChanged, indexedFiles, reusedFiles,
      sourceChangeEvent,
    });
    try {
      index = await this.store.loadForReconciliation();
      const previous = await this.store.loadSourceManifest();
      const snapshot = await this.sources.scan();
      if (tracker.generation !== generation) {
        return result();
      }
      // Never reuse versions detached from the exact persisted logical index.
      const reusable = index && previous && previous.scopeVersion === snapshot.scopeVersion &&
        previous.indexFingerprint === fingerprintNavBrainIndex(index) &&
        previous.sourceSetFingerprint === fingerprintNavBrainSources(previous.sources);
      const previousSources = new Map((reusable ? previous.sources : []).map((source) => [source.uri, source]));
      const previousChunks = new Map<string, NavBrainIndex['chunks']>();
      for (const chunk of index?.chunks ?? []) {
        const chunks = previousChunks.get(chunk.uri) ?? [];
        chunks.push(chunk);
        previousChunks.set(chunk.uri, chunks);
      }
      const chunks = snapshot.sources.flatMap((source) => {
        const prior = previousSources.get(source.uri);
        if (prior?.sourceVersion === source.sourceVersion && prior.relativePath === source.relativePath) {
          reusedFiles += 1;
          return previousChunks.get(source.uri) ?? [];
        }
        indexedFiles += 1;
        return this.indexContent(source.uri, source.relativePath, source.content);
      });
      const candidate = createNavBrainIndex(snapshot.workspaceName, chunks);
      const indexFingerprint = fingerprintNavBrainIndex(candidate);
      const changed = !index || fingerprintNavBrainIndex(index) !== indexFingerprint;
      const sourceSetFingerprint = fingerprintNavBrainSources(snapshot.sources);

      // A second source pass catches edits/deletes missed during the first pass,
      // even before watcher delivery. It verifies; it never rechunks files.
      const verified = await this.sources.scan();
      if (tracker.generation !== generation) {
        return result();
      }
      if (verified.scopeVersion !== snapshot.scopeVersion ||
        fingerprintNavBrainSources(verified.sources) !== sourceSetFingerprint) {
        tracker.markDirty();
        return result();
      }
      const manifest: NavBrainSourceManifest = {
        schemaVersion: 1, scopeVersion: snapshot.scopeVersion,
        sourceSetFingerprint, indexFingerprint,
        sources: canonicalSources(snapshot.sources),
      };
      const committed = await this.store.commitReconciliation(
        generation, changed ? candidate : undefined, manifest,
      );
      if (!committed) {
        return result();
      }
      if (changed) {
        index = candidate;
      }
      const revision = {
        scopeVersion: snapshot.scopeVersion,
        sourceSetFingerprint,
        observedAt: new Date().toISOString(),
      };
      if (!tracker.complete(generation, revision)) {
        return result(changed);
      }
      sourceChangeEvent = buildNavBrainSourceChangeEvent({
        workspaceName: snapshot.workspaceName,
        previous,
        current: manifest,
        revision,
        indexChanged: changed,
      });
      if (sourceChangeEvent) {
        try {
          this.publishSourceChanges(sourceChangeEvent);
        } catch (error) {
          // Consumers observe a committed revision; they cannot roll it back.
          console.warn(`NavBrain source-change publisher failed: ${String(error)}`);
        }
      }
      return result(changed);
    } catch (error) {
      tracker.fail(error, generation);
      return result();
    }
  }
}
