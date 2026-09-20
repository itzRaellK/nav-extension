import * as assert from "assert";
import {
  buildNavBrainSourceChangeEvent,
  diffNavBrainSources,
  NavBrainSourceChangeEvent,
  NavBrainSourceChangeEventBus,
} from "../core/navBrain/navBrainSourceEvents";
import { NavBrainSourceManifest, NavBrainSourceVersion } from "../core/navBrain/navBrainTypes";

suite("NavBrain versioned source events", () => {
  test("builds deterministic added, updated and removed deltas without source contents", () => {
    const previous = [source("src/b.ts", "b1"), source("src/a.ts", "a1")];
    const current = [source("src/c.ts", "c1"), source("src/a.ts", "a2")];
    const changes = diffNavBrainSources(previous, current);

    assert.deepStrictEqual(changes.map((change) => change.kind), [
      "updated", "removed", "added",
    ]);
    assert.deepStrictEqual(changes.map((change) => (
      change.kind === "added" ? change.current.relativePath : change.previous.relativePath
    )), ["src/a.ts", "src/b.ts", "src/c.ts"]);
    assert.strictEqual(JSON.stringify(changes).includes("content"), false);
  });

  test("represents a same-identity path or version change as an update", () => {
    const previous = source("src/old.ts", "same", "file:///workspace/logical-source");
    const current = source("src/new.ts", "same", "file:///workspace/logical-source");
    assert.deepStrictEqual(diffNavBrainSources([previous], [current]), [{
      kind: "updated", previous, current,
    }]);
  });

  test("emits a baseline and emits a scope change even without file deltas", () => {
    const current = manifest("scope-1", [source("src/a.ts", "a1")]);
    const baseline = buildNavBrainSourceChangeEvent({
      workspaceName: "workspace",
      current,
      revision: revision(current),
      indexChanged: true,
    });
    assert.strictEqual(baseline?.baseline, true);
    assert.deepStrictEqual(baseline?.changes.map((change) => change.kind), ["added"]);

    const next = manifest("scope-2", current.sources);
    const scopeChange = buildNavBrainSourceChangeEvent({
      workspaceName: "workspace",
      previous: current,
      current: next,
      revision: revision(next),
      indexChanged: false,
    });
    assert.strictEqual(scopeChange?.baseline, false);
    assert.strictEqual(scopeChange?.scopeChanged, true);
    assert.deepStrictEqual(scopeChange?.changes, []);
  });

  test("does not create an event for an unchanged source set and scope", () => {
    const current = manifest("scope-1", [source("src/a.ts", "a1")]);
    assert.strictEqual(buildNavBrainSourceChangeEvent({
      workspaceName: "workspace",
      previous: current,
      current,
      revision: revision(current),
      indexChanged: false,
    }), undefined);
  });

  test("isolates listener exceptions and listener-side mutation", () => {
    const event = sampleEvent();
    const received: NavBrainSourceChangeEvent[] = [];
    const errors: unknown[] = [];
    const events = new NavBrainSourceChangeEventBus((error) => { errors.push(error); });
    const first = events.event((value) => {
      value.changes.length = 0;
      throw new Error("listener failed");
    });
    const second = events.event((value) => { received.push(value); });
    try {
      events.publish(event);
    } finally {
      first.dispose();
      second.dispose();
      events.dispose();
    }
    assert.strictEqual(errors.length, 1);
    assert.strictEqual(received.length, 1);
    assert.strictEqual(received[0].changes.length, 1);
    assert.strictEqual(event.changes.length, 1);
  });
});

function source(
  relativePath: string,
  sourceVersion: string,
  uri = `file:///workspace/${relativePath}`,
): NavBrainSourceVersion {
  return { uri, relativePath, sourceVersion };
}

function manifest(scopeVersion: string, sources: NavBrainSourceVersion[]): NavBrainSourceManifest {
  return {
    schemaVersion: 1,
    scopeVersion,
    sourceSetFingerprint: `fingerprint-${scopeVersion}`,
    indexFingerprint: "index",
    sources,
  };
}

function revision(value: NavBrainSourceManifest) {
  return {
    scopeVersion: value.scopeVersion,
    sourceSetFingerprint: value.sourceSetFingerprint,
    observedAt: "2026-09-20T00:00:00.000Z",
  };
}

function sampleEvent(): NavBrainSourceChangeEvent {
  const current = source("src/a.ts", "a1");
  return {
    schemaVersion: 1,
    workspaceName: "workspace",
    baseline: true,
    scopeChanged: false,
    indexChanged: true,
    revision: {
      scopeVersion: "scope-1",
      sourceSetFingerprint: "fingerprint",
      observedAt: "2026-09-20T00:00:00.000Z",
    },
    changes: [{ kind: "added", current }],
  };
}
