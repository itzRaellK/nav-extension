import { NavBrainWorkspaceRevision } from './navBrainTypes';

export type NavBrainReconciliationStatus =
  | 'unknown' | 'reconciling' | 'reconciled' | 'dirty' | 'failed';

export interface NavBrainReconciliationState {
  status: NavBrainReconciliationStatus;
  revision?: NavBrainWorkspaceRevision;
  lastSuccessfulRevision?: NavBrainWorkspaceRevision;
  error?: string;
}

// Session state, deliberately not restored from the persisted source manifest.
export class NavBrainReconciliationTracker {
  generation = 0;
  private value: NavBrainReconciliationState = { status: 'unknown' };

  get state(): NavBrainReconciliationState {
    return structuredClone(this.value);
  }

  reset(): void {
    this.generation += 1;
    this.value = { status: 'unknown' };
  }

  markDirty(): void {
    this.generation += 1;
    this.transition('dirty');
  }

  begin(): number {
    this.generation += 1;
    this.transition('reconciling');
    return this.generation;
  }

  fail(error: unknown, generation = this.generation): void {
    if (generation !== this.generation) {
      return;
    }
    this.transition('failed');
    this.value.error = error instanceof Error ? error.message : String(error);
  }

  complete(generation: number, revision: NavBrainWorkspaceRevision): boolean {
    if (this.generation !== generation) {
      return false;
    }
    this.value = {
      status: 'reconciled', revision, lastSuccessfulRevision: revision,
    };
    return true;
  }

  private transition(status: NavBrainReconciliationStatus): void {
    this.value = {
      status,
      lastSuccessfulRevision: this.value.lastSuccessfulRevision,
    };
  }
}

const trackers = new Map<string, NavBrainReconciliationTracker>();

export function getNavBrainReconciliationTracker(storageKey: string): NavBrainReconciliationTracker {
  let tracker = trackers.get(storageKey);
  if (!tracker) {
    tracker = new NavBrainReconciliationTracker();
    trackers.set(storageKey, tracker);
  }
  return tracker;
}
