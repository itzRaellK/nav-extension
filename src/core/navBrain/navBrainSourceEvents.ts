import type * as vscode from "vscode";
import {
  NavBrainSourceManifest,
  NavBrainSourceVersion,
  NavBrainWorkspaceRevision,
} from "./navBrainTypes";

export type NavBrainSourceChange =
  | { kind: "added"; current: NavBrainSourceVersion }
  | { kind: "updated"; previous: NavBrainSourceVersion; current: NavBrainSourceVersion }
  | { kind: "removed"; previous: NavBrainSourceVersion };

export interface NavBrainSourceSetIdentity {
  scopeVersion: string;
  sourceSetFingerprint: string;
}

export interface NavBrainSourceChangeEvent {
  schemaVersion: 1;
  workspaceName: string;
  baseline: boolean;
  scopeChanged: boolean;
  indexChanged: boolean;
  previousSourceSet?: NavBrainSourceSetIdentity;
  revision: NavBrainWorkspaceRevision;
  changes: NavBrainSourceChange[];
}

export interface NavBrainSourceChangeEventInput {
  workspaceName: string;
  previous?: NavBrainSourceManifest;
  current: NavBrainSourceManifest;
  revision: NavBrainWorkspaceRevision;
  indexChanged: boolean;
}

type NavBrainSourceChangeListener = (event: NavBrainSourceChangeEvent) => unknown;

export function buildNavBrainSourceChangeEvent(
  input: NavBrainSourceChangeEventInput,
): NavBrainSourceChangeEvent | undefined {
  const changes = diffNavBrainSources(
    input.previous?.sources ?? [],
    input.current.sources,
  );
  const baseline = input.previous === undefined;
  const scopeChanged = input.previous !== undefined &&
    input.previous.scopeVersion !== input.current.scopeVersion;

  if (!baseline && !scopeChanged && !changes.length) {
    return undefined;
  }

  return {
    schemaVersion: 1,
    workspaceName: input.workspaceName,
    baseline,
    scopeChanged,
    indexChanged: input.indexChanged,
    previousSourceSet: input.previous ? {
      scopeVersion: input.previous.scopeVersion,
      sourceSetFingerprint: input.previous.sourceSetFingerprint,
    } : undefined,
    revision: structuredClone(input.revision),
    changes,
  };
}

export function diffNavBrainSources(
  previousSources: NavBrainSourceVersion[],
  currentSources: NavBrainSourceVersion[],
): NavBrainSourceChange[] {
  const previous = new Map(previousSources.map((source) => [source.uri, source]));
  const current = new Map(currentSources.map((source) => [source.uri, source]));
  const changes: NavBrainSourceChange[] = [];

  for (const source of current.values()) {
    const prior = previous.get(source.uri);
    if (!prior) {
      changes.push({ kind: "added", current: cloneSource(source) });
    } else if (
      prior.relativePath !== source.relativePath ||
      prior.sourceVersion !== source.sourceVersion
    ) {
      changes.push({
        kind: "updated",
        previous: cloneSource(prior),
        current: cloneSource(source),
      });
    }
  }

  for (const source of previous.values()) {
    if (!current.has(source.uri)) {
      changes.push({ kind: "removed", previous: cloneSource(source) });
    }
  }

  return changes.sort((left, right) => compareSourceKeys(
    getChangeSource(left).uri,
    getChangeSource(right).uri,
  ));
}

export class NavBrainSourceChangeEventBus implements vscode.Disposable {
  private readonly listeners = new Set<NavBrainSourceChangeListener>();

  constructor(
    private readonly reportError: (error: unknown) => void = reportListenerError,
  ) {}

  readonly event: vscode.Event<NavBrainSourceChangeEvent> = (
    listener,
    thisArgs,
    disposables,
  ) => {
    const bound = thisArgs
      ? (event: NavBrainSourceChangeEvent) => listener.call(thisArgs, event)
      : listener;
    this.listeners.add(bound);
    let disposed = false;
    const disposable: vscode.Disposable = {
      dispose: () => {
        if (!disposed) {
          disposed = true;
          this.listeners.delete(bound);
        }
      },
    };
    disposables?.push(disposable);
    return disposable;
  };

  publish(event: NavBrainSourceChangeEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        const result = listener(structuredClone(event));
        if (result && typeof (result as PromiseLike<unknown>).then === "function") {
          void Promise.resolve(result).catch((error) => { this.reportError(error); });
        }
      } catch (error) {
        this.reportError(error);
      }
    }
  }

  dispose(): void {
    this.listeners.clear();
  }
}

const sourceChangeEvents = new NavBrainSourceChangeEventBus();

export const onDidReconcileNavBrainSources = sourceChangeEvents.event;

export function publishNavBrainSourceChanges(event: NavBrainSourceChangeEvent): void {
  sourceChangeEvents.publish(event);
}

export function disposeNavBrainSourceChangeEvents(): void {
  sourceChangeEvents.dispose();
}

function cloneSource(source: NavBrainSourceVersion): NavBrainSourceVersion {
  return { ...source };
}

function getChangeSource(change: NavBrainSourceChange): NavBrainSourceVersion {
  return change.kind === "added" ? change.current : change.previous;
}

function compareSourceKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function reportListenerError(error: unknown): void {
  console.warn(`NavBrain source-change listener failed: ${String(error)}`);
}
