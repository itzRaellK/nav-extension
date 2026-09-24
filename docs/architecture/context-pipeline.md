# Context Pipeline

Status: active
Updated: 2026-09-20

## Purpose

Document how Nav prepares continuity for chat and agent runs without turning every message into an expensive context rebuild.

## Scope

This file owns current context sources, condensation rules, NavBrain's role and ProjectMemory continuity. The accepted but unimplemented epistemic-memory contract belongs in [`epistemic-memory.md`](epistemic-memory.md). Raw measurements belong in [`../diagnostics/context-pipeline.md`](../diagnostics/context-pipeline.md).

## Current State

The context pipeline is functional and provider-agnostic. It combines recent messages, optional condensed context, workspace attachments, NavBrain references, RepoMap evidence, agent observations and ProjectMemory.

The system avoids unnecessary work:

- short conversations stay literal;
- chat and shadow query NavBrain only for repo-related intent or explicit attachments;
- agent runs defer NavBrain retrieval to `navbrain.search` inside the tool loop;
- the condenser is skipped when there is no context value to compress;
- 8K agent runs keep small RepoMap/ProjectMemory evidence literal and invoke the condenser only when conversation history needs a rollup;
- background rollup can prepare context while the UI is idle;
- failures fall back to the simpler chat flow.

## Context Sources

```text
recent user/assistant messages
previous TranslatedContext
RepoMap
workspace attachments
NavBrain references
agent tool observations
ProjectMemory
editor/repo signals when available
```

The recent user messages and latest instructions remain literal. Condensed context is derived state, not a source of truth.

## Flow

```text
message
  -> intent and workflow
  -> collect literal recent messages
  -> build cheap RepoMap evidence for agent runs
  -> collect explicit attachments
  -> retrieve NavBrain references eagerly for chat/shadow or on demand for agent
  -> include ProjectMemory facts when useful
  -> skip or run ContextCondenser
  -> send prepared context to chat model or AgentRuntime
```

## ContextCondenser

The condenser uses a configured model with capability `context`. Its job is to translate history and evidence into a compact `TranslatedContext`; it must not answer the user or operate the repo.

The condenser can produce:

- current goal;
- user instructions;
- assistant commitments;
- constraints;
- confirmed facts;
- decisions;
- references;
- recent changes;
- open questions;
- suggested next step.

It is skipped when:

- there is no previous translated context;
- there are no repo references;
- the literal recent messages fit inside `recentMessageCount`.

When the conversation grows, a background rollup can run while idle. Rollups are fingerprinted and cached so identical inputs are not recomputed.

Repository evidence is labeled with stable provenance IDs such as `ctx.repoMap.v1`. Conversation messages sent to the condenser also carry stable `msg.N` provenance IDs. After condensation, Nav validates structured `references` against the repository source IDs that were actually supplied and drops unsupported source IDs before the condensed context reaches the next model.

## NavBrain

NavBrain is a local reference layer for the workspace. It finds files, chunks and related snippets; it does not decide truth by itself.

Current behavior:

- automatic bootstrap reconciliation of existing snapshots, or initial indexing when none exists, for eligible workspaces;
- lexical search;
- embeddings through configured model profiles with capability `embedding`;
- Ollama embedding execution for the current implementation;
- semantic search when vectors are fresh;
- lexical fallback when embeddings are missing, stale or unavailable;
- debounced reconciliation for observed create/change/delete/rename events, reusing unchanged files and rechunking only changed sources;
- stale-vector preservation when a changed lexical index is saved;
- scheduled generation only for exact embedding inputs that cannot be reused from a compatible vector manifest;
- per-workspace storage outside the repository;
- manual cleanup of the current workspace NavBrain storage;
- in-memory cache with idle TTL.

NavBrain results should be treated as candidates. File reads and tool observations confirm facts before edits or final claims.

The bootstrap freshness gap was addressed on 2026-09-20: existing snapshots are reconciled against on-disk source versions before the lifecycle reports them as reconciled. The subsequent vector-reuse increment keeps stale rows as a rebuild cache and binds reusable rows to the SHA-256 of the exact embedding input plus provider/model/endpoint/template identity. Reads for search remain candidate retrieval, not a truth guarantee or a new retrieval gate. This is a reconciled and incrementally updated repository-retrieval foundation, not NavNeuron.

Implementation references: [`navBrainLifecycle.ts`](../../src/core/navBrain/navBrainLifecycle.ts), [`navBrainIndexUpdates.ts`](../../src/core/navBrain/navBrainIndexUpdates.ts), [`navBrainStore.ts`](../../src/core/navBrain/navBrainStore.ts), [`navBrainVectorState.ts`](../../src/core/navBrain/navBrainVectorState.ts) and [`navBrainCommands.ts`](../../src/commands/navBrainCommands.ts).

### NavBrain — Bootstrap Reconciliation Contract

Status: accepted and implemented on 2026-09-20, with deterministic acceptance coverage and an installed-extension reopening smoke. This section is the source of truth for the first NavBrain foundation increment.

**Persisted does not mean current.** On workspace open, any persisted index must be treated as a previous snapshot until reconciled with the current set of indexable files on disk. Reconciliation must include local modifications, new files, deletions and renames; Git state alone cannot establish freshness. An existing cache may remain a starting point, but loading it must never itself publish a currentness guarantee.

#### Reconciliation States

| State | Meaning |
| --- | --- |
| `unknown` | The persisted snapshot has not been verified in this workspace opening. A previous successful status does not survive reopening as a current guarantee. |
| `reconciling` | Comparison with the current indexable source set is in progress. |
| `reconciled @ revision` | The index has been confirmed against a specific observed source-set revision. This is not a permanent or repository-wide guarantee. |
| `dirty` | An observed relevant change made the previous guarantee insufficient, or a concurrent change remains pending during reconciliation. |
| `failed` | The attempted reconciliation did not complete successfully. No currentness guarantee may be published for that attempt. |

Opening begins at `unknown`; verification enters `reconciling`. A successful comparison and application of required deltas may publish `reconciled @ revision`. A relevant change after success transitions to `dirty`; another attempt enters `reconciling`. Errors transition to `failed`, not `reconciled`; a retry must verify again. Last-success metadata may remain for diagnosis, but cannot be presented as proof that the current state is reconciled. Dirty state is not equivalent to a failed attempt.

#### Observed Workspace Revision

A global pre-existing workspace revision is not required. Reconciliation can produce a fingerprint of the view it actually verified. The following is a conceptual shape, not a committed TypeScript API or storage schema:

```text
WorkspaceRevision
  scopeVersion
  sourceSetFingerprint
  observedAt
```

- `scopeVersion` identifies the effective indexing scope/policy: workspace roots, eligible sources, exclusions and selection limits. Scope changes require revalidation, not an automatic whole-repository claim.
- `sourceSetFingerprint` represents a canonically ordered set of source identities and content versions within that scope. Additions, deletions, content edits and path changes must affect this identity. A timestamp or Git HEAD alone is insufficient.
- `observedAt` records when verification occurred; it is metadata, not part of logical revision equality. A later unchanged verification must not manufacture a new content revision or force an index save.

The guarantee covers files on disk that NavBrain actually indexes, not unsaved editor buffers, excluded files or all of Git. Reconciliation enumerates matching workspace paths, filters eligible extensions/exclusions, sorts canonical URIs and selects at most 1,200 candidates before inspecting size and text eligibility; bounded selection must be stable and explicit. Incomplete discovery/read failures cannot be silently treated as a fully verified scope, nor as proof that unreadable files were deleted. A confirmed source manifest must distinguish absence from failure. A stable selection and an explicit coverage boundary are necessary before publishing `reconciled` for a limited view.

Keep identities separate: source identity locates a file within a workspace root; `sourceVersion` establishes the version of that source; chunk identity locates an indexed part; `embeddingInputHash` identifies the exact input sent for embedding. Vector reuse also matches provider, model, endpoint and input-template version; persisted rows must share one produced dimension. The input includes relative path plus a whitespace-normalized snippet bounded to 1,800 characters, so a rename can change the embedding input without changing source contents. These are distinct contracts, not interchangeable uses of one SHA.

#### Consistent Completion And Failure

Reconciliation must discover the current source set, compare source versions, preserve unchanged indexed files and apply only required additions, updates and removals. A rename may be represented as removal plus addition; stable rename detection is not required for this increment. Fingerprinting/reading a source for verification is not the same operation as rechunking/reindexing it.

`reconciled` may be published only if the verified revision still matches the current observed revision at completion. Relevant changes during discovery, reads or delta application must be incorporated and rechecked, or leave the process pending/`dirty`; a known superseded snapshot must never be published as reconciled. The implementation needs a completion guard coordinated with live updates, not just a boolean set when an asynchronous scan returns. This is a bounded observed-filesystem guarantee, not an atomic snapshot of an arbitrarily changing filesystem or a promise of permanent freshness. Later observed changes revoke the guarantee.

A failed or interrupted pass must not promote a partial result as verified or destroy the last usable snapshot merely because verification failed. If a last successful revision is retained, distinguish it from the current failed/pending state. No new retrieval policy is selected here: existing search results remain candidates requiring current file reads, and stale/unknown data must not be labeled as verified current data.

#### Idempotence And Vector Preservation

Reopening or reconciling an unchanged workspace may enumerate, stat, read and hash sources. With an existing compatible source manifest, an equivalent logical index and valid vectors for the same embedding configuration, it must cause:

- zero file reindexing/rechunking;
- zero unnecessary index or vector-file rewrites;
- zero vector invalidations;
- zero embedding requests caused by reopening or verification alone.

Updating transient verification status or `observedAt` does not justify rebuilding the index. A real index mutation marks prior vectors stale by source-index identity but preserves them as possible per-input rebuild cache; unchanged reconciliation must not call the index mutation path just to refresh a timestamp.

Legacy source snapshots may lack per-source versions. Establishing a compatible source manifest can require a one-time metadata migration and source inspection; that exception is explicit and tested, preserves an equivalent index and source-bound compatible vectors, and does not recur on the second unchanged opening. A legacy vector manifest without `sourceIndexIndexedAt` cannot prove currentness and is therefore stale.

Zero embedding requests assumes compatible vectors already exist. Missing or incompatible vectors still require generation. After a real index change, the second increment may reuse only rows whose exact embedding-input hash and embedding identity match; reopening alone must never destroy compatible vectors.

#### Acceptance Criteria

The following requirements now have deterministic coverage in [`navBrainReconciliation.test.ts`](../../src/test/navBrainReconciliation.test.ts), using source fixtures, real temporary storage, operation counters and controlled race/failure hooks. They are not a claim that reopening the installed extension has already been tested. No paid provider calls are needed.

| Scenario | Required result |
| --- | --- |
| Workspace changes while extension is closed | On open, detect changed/new/deleted/renamed sources, apply the correct delta and retain unchanged indexed files. Include local/untracked changes without changing Git HEAD. |
| Unchanged compatible workspace | Source verification may run; file reindexing, index/vector rewrites, vector invalidation and embedding requests caused by reconciliation all remain zero. |
| Second opening without changes | Same logical index and revision identity despite a different `observedAt`; compatible embeddings remain intact. |
| File changes during reconciliation | Include controlled changes during enumeration, source reads and just before publication. Incorporate/reverify or remain pending/dirty; never publish success for a known superseded snapshot. |
| Enumeration, read or application fails | State becomes `failed`, never `reconciled`; partial coverage is not success and a read error is not a deletion. |
| Source changes after reconciliation | State becomes `dirty` for the affected observed revision until a new verification completes. |
| Scope changes or bounded discovery is reordered | Scope identity/coverage are explicit; unchanged selection is deterministic, and policy changes cannot inherit an old currentness guarantee. |
| Legacy persisted snapshot | Establish version metadata once, preserve equivalent index/compatible vectors, and prove the next unchanged opening is a no-op for derived artifacts. |

#### Boundaries And Follow-Up

This first increment changed neither agent retrieval policy, A/B/C fixtures or harness behavior, nor embedding generation after real index changes. It did not implement proactive locators, structural analysis, associative activation, NavNeuron or epistemic invalidation. Minimal source-version tracking belongs here only to establish the reconciliation guarantee; public versioned source events and downstream invalidation belong to follow-up work.

The NavBrain progression is: trust the observed state; update derived artifacts without waste; improve discovery; manage derived understanding. Per-file lexical updates and lexical/semantic search already exist. Granular chunk/vector reuse, locator-only packets, structural relationships and activation are separate additions. A minimal NavNeuron requires versioned sources, observations, provenance and change events, but does not require a complete structural graph.

The selective-context v3 runner used lexical retrieval in [`selectiveContextExperiment.live.ts`](../../src/test/selectiveContextExperiment.live.ts), not embeddings. This foundation work is independent of its reliability failures and must not be used to reinterpret v3 as a semantic-retrieval evaluation. The [existing experiment follow-up](../arquitetura-e-evolucao.md#próximos-passos) remains a separate workstream.

#### Implementation And Validation — 2026-09-20

- [`navBrainWorkspaceSources.ts`](../../src/core/navBrain/navBrainWorkspaceSources.ts) produces canonical source snapshots with content SHA-256 and a scope fingerprint. Empty text files retain source versions even without chunks; read/enumeration errors are failures, not deletions.
- [`navBrainReconciler.ts`](../../src/core/navBrain/navBrainReconciler.ts) binds reuse to the source manifest and logical index fingerprint, applies source deltas, verifies the source set in a second pass and guards completion against observed changes. Concurrent requests for one workspace share one attempt.
- [`navBrainReconciliationState.ts`](../../src/core/navBrain/navBrainReconciliationState.ts) holds session-only validity and generation guards. Current revision is cleared on dirty/failed transitions; the last successful revision remains diagnostic metadata. Reopening never restores a persisted success flag.
- [`navBrainStore.ts`](../../src/core/navBrain/navBrainStore.ts) persists `navbrain-sources.json` alongside the existing index and vectors. It uses serialized mutations and temporary-file/rename publication for index/source metadata. Unchanged reconciliation bypasses index saving and vector invalidation; legacy migration writes only source metadata when the logical index is equivalent.
- The lifecycle coordinates bootstrap and debounced live reconciliation through the same path. `Nav: NavBrain Status` now reports validity and, on success, the observed fingerprint, scope and timestamp. Automatic embedding work is deferred while the known state is not reconciled. At this first-increment checkpoint the vector builder was intentionally unchanged; the following section records its subsequent replacement.

Verification: `npm test` passed **418 tests**, including **26 new reconciliation tests**, with type checking, lint and build. `npm run test:selective-context:fixtures` passed the v3 positive/negative controls for SC-1/2/3. No live model or embedding calls were made in that deterministic validation.

The subsequent [installed reopening smoke](../diagnostics/installed-vsix-smoke-2026-09-19.md#navbrain-bootstrap-reopening--2009) exercised `nav.nav@0.1.4` in three fresh Extension Host processes with isolated extension/user-data directories and local `nomic-embed-text`. The initial opening and the offline-change opening each issued one local `/api/embed` request. The unchanged third opening issued zero and preserved both SHA-256 and `mtime` for `navbrain-index.json`, `navbrain-sources.json`, `navbrain-vectors.json` and `navbrain-vectors.bin`. The status command completed in every phase.

Trade-off: each reconciliation performs two source-verification passes; verification is not zero I/O. Source reads may cover the bounded scope, while actual rechunking and index mutations remain incremental. This first slice establishes correctness, not a benchmark of large-repository startup latency. Measurement of verification cost in large repositories remains useful follow-up work and must be kept separate from vector generation cost.

### Incremental Vector Reuse - 2026-09-20

Status: implemented, covered deterministically and confirmed with the installed private VSIX.

The vector manifest now has two readable schemas. Schema v1 preserves compatibility with existing source-bound vector sets but has no per-input reuse data. Schema v2 adds an `embeddingTemplateVersion` and an `embeddingInputHashes` array aligned one-to-one with `chunkIds` and vector rows.

For template `path-snippet-v1`, the exact provider input is:

```text
relativePath
whitespace-normalized chunk snippet, capped at 1,800 characters
```

Its SHA-256 is the reuse key. A source edit can keep a chunk id while changing that key; a rename changes the path and therefore the key even when source bytes are identical. Conversely, source bytes may change outside the normalized/bounded embedding input without requiring a new vector. `sourceVersion` continues to answer whether an observation represents the current file; `embeddingInputHash` answers whether a vector represents the exact text sent to the embedding provider.

Reuse requires all of the following:

- schema v2 and the current input-template version;
- identical provider, model and endpoint identity;
- an aligned, dimension-consistent persisted vector set;
- an exact input-hash match for the row.

Only misses are sent to the provider, in bounded batches. Reused and generated rows are then assembled in current chunk order and published as one complete v2 vector set. If newly generated vectors reveal a different dimension under the same configured identity, provisionally reused rows are regenerated before publication so mixed dimensions are never stored. A legacy v1 set is readable but cannot supply per-input cache hits; a legacy set without a source-index revision is never considered current.

Stale vectors are cache, not retrieval evidence. `NavBrainStore.getVectorState`, automatic context, manual semantic search and the semantic search implementation reject source-index or active-profile mismatches. Lexical retrieval remains the fallback until a complete current vector set is saved.

Deterministic coverage validates exact hashes, single-entry edits, rename behavior, normalized-input reuse, provider/model/endpoint/template changes, legacy migration, dimension drift, malformed provider output, empty indexes, rebuild scheduling and stale-search rejection. The complete preflight passed **458 tests**, type checks, lint and the production build.

The final installed smoke exercised `nav.nav@0.1.5` (VSIX SHA-256 `71246cc6da9abf81753966628c98f9aca1c241db698c9a847510e82558ec6e90`) in three fresh Extension Host processes with isolated extension/user-data directories and local `nomic-embed-text`:

| Phase | Embedding calls | Inputs sent | Result |
| --- | ---: | ---: | --- |
| Initial three-file workspace | 1 | 3 | Complete v2 vector set created. |
| One offline file edit | 1 | 1 | Changed row regenerated; two compatible rows reused. |
| Unchanged reopen | 0 | 0 | All four persisted artifacts retained identical SHA-256 and `mtime`. |

The ignored evidence is `artifacts/navbrain-reopen-smoke/2026-09-20T21-05-31-710Z/report.json`. No paid/cloud provider was called. This small fixture proves update granularity and reopen idempotence, not large-repository latency or embedding quality. Versioned source-change events were implemented in the next increment below; locator packets, structural relations, progressive activation and NavNeuron remain later, distinct hypotheses.

### Versioned Source-Change Events - 2026-09-20

Status: implemented, covered deterministically and confirmed through the public API of the installed private VSIX.

The event boundary is the successful reconciliation commit, not a raw filesystem notification. A watcher event may mark state `dirty` and schedule work, but consumers receive a source event only after the source set has been scanned, verified again, committed and published as `reconciled @ revision`.

```text
filesystem signal or bootstrap
  -> reconciliation begins
  -> candidate source set and index
  -> second source verification
  -> atomic index/source-manifest commit
  -> tracker publishes reconciled revision
  -> build and publish source-change event
```

`NavBrainSourceChangeEvent.schemaVersion = 1` contains:

- workspace name and the newly confirmed `revision`;
- optional previous source-set identity;
- `baseline`, `scopeChanged` and `indexChanged`;
- deterministic URI-sorted `added`, `updated` and `removed` deltas;
- `relativePath` and `sourceVersion` only, never file contents or model-derived claims.

An initial source manifest produces one baseline event whose entries are additions. Same-identity path/version changes are updates. A rename remains a removal plus addition because path participates in source identity and embedding input. Scope changes are observable even when the bounded source list is otherwise equal.

No event is published for an unchanged source set under the same scope, or from failed, dirty, superseded or uncommitted attempts. Concurrent reconciliation requests share one attempt, so one committed revision produces at most one event through that path. Listeners receive independent structured clones. A synchronous exception or rejected listener promise is reported but cannot stop other listeners or roll back the already committed revision.

The extension activation API is versioned separately:

```ts
interface NavExtensionApi {
  schemaVersion: 1;
  navBrain: {
    onDidReconcileSources: vscode.Event<NavBrainSourceChangeEvent>;
  };
}
```

This is infrastructure for future consumers. It does not mark claims stale, create observations, run NavNeuron, alter Agent retrieval or persist a new epistemic graph. A consumer must still define its own versioned dependency and revalidation rules.

Deterministic coverage validates ordering, baseline/scope/no-op behavior, update identity, content exclusion, listener isolation, reconciliation failure/race paths and single publication under concurrent callers. The complete preflight passed **465 tests**, type checks, lint and production build.

The installed `nav.nav@0.1.6` smoke (VSIX SHA-256 `b76f2ff8702a24e77446cc71de39fe1aeaabac0d630814d282b48ba39a4ad811`) subscribed through the API returned by `extension.activate()`. It observed:

| Phase | Source events | Delta | Embedding inputs |
| --- | ---: | --- | ---: |
| Fresh three-file workspace | 1 | baseline: 3 × `added` | 3 |
| One offline edit to `src/a.ts` | 1 | 1 × `updated` | 1 |
| Unchanged reopen | 0 | none | 0 |

The ignored report is `artifacts/navbrain-reopen-smoke/2026-09-21T01-56-58-963Z/report.json`. Only local Ollama `nomic-embed-text:latest` was used; no paid/cloud provider was called.

### Associative Retrieval Direction

The architectural metaphor is human associative memory, not a claim that embeddings reproduce a biological brain. A user goal activates an initial repository clue; that clue can expose identifiers, calls, contracts or decisions that justify a new targeted retrieval. The process continues only while each hop adds evidence needed by the current decision.

```text
goal or question
  -> activate an initial clue
  -> follow a justified relationship
  -> acquire current evidence
  -> update the active frontier
  -> consolidate the useful relationships
  -> reason over a small working set
```

This differs from one-shot top-k RAG. Retrieval is iterative and stateful: new evidence may change the next query, while irrelevant branches leave the active frontier. The raw files, index entries and prior artifacts remain outside the prompt and recoverable by stable reference. Remembering should mean knowing where evidence lives, why it matters and whether it must be revisited—not copying the entire memory or discovery trajectory back into every model call.

The intended roles are:

| Layer | Memory role |
| --- | --- |
| Workspace files and versioned artifacts | authoritative long-term evidence |
| NavBrain index | associative address and candidate discovery |
| ProjectMemory | curated durable facts, decisions and conventions |
| Active retrieval frontier | unresolved relationships worth following |
| Agent working memory | small set required for the current decision |
| ContextCondenser | consolidation of useful facts, relations and references |

Associative expansion must be bounded. Each hop should record its parent evidence, retrieval reason, query, path/range and SHA/version. Depth, fan-out, characters, tool calls and elapsed time require explicit budgets. Novelty and utility checks should stop cycles, repeated evidence and branches that no longer reduce a concrete uncertainty. Source reads still confirm truth before edits; condensation remains derived state and must retain references needed to recover literal code.

The retrieval path and the result have different lifetimes. Intermediate hops can be removed after they establish a stronger relation or select authoritative evidence. The consolidated conclusion keeps the minimal supporting edges needed for audit and targeted recovery. This allows an activation chain such as `LoginForm -> authenticate -> AuthResult -> requiresMfa` to end with the relevant contract and unresolved consequence instead of four complete file reads and the entire reasoning trace.

The normative terminology, node/edge model, authority/validity split, frozen invariants and implementation boundary are defined in [`epistemic-memory.md`](epistemic-memory.md). This section remains the bridge from the implemented context pipeline to that future architecture.

## Agent Working Memory

Agent context is designed as a bounded working set rather than an append-only transcript. The budget is derived from the selected model's context window and output limit.

- initial RepoMap, ProjectMemory and recent conversation receive a bounded context slice;
- follow-up turns keep a smaller context slice so fresh tool evidence has room;
- recent observations remain available within the history budget;
- older tool steps become compact receipts containing tool name, input hints, paths, SHA values, status and error metadata;
- full content can be fetched again with `navbrain.search`, `workspace.readFile` or `workspace.readRange`;
- the tool surface is paged: discovery and planning tools appear first, then only tools required by the declared change set are added.

This lets an 8K model replace stale data with current evidence without losing the durable state needed to continue the run.

The selective-context v3 calibration exposed a boundary violation in native replay. Original assistant content and reasoning are attached to tool decisions as non-enumerable transient metadata. Step selection estimates history with serialized public step fields, then native message reconstruction adds that hidden content. The final prompt counter sees the added text, but selection has already happened. A multi-tool assistant response is also split into operational steps, each carrying the same response reasoning. The runtime can therefore respect the public-step budget while exceeding its intended active-history budget. B1.8 adds request-effective measurement for this boundary: the final provider-bound request is counted after message reconstruction, and telemetry exposes prompt-budget delta plus duplicated reasoning/assistant replay chars. This is measurement only; selection and replay policy remain unchanged until the B1 A/B gate or a later correction slice requires it.

For planned file subtasks, the same rule extends across child runs: a completed child contributes a compact `SubtaskReceipt`, changed-path SHA values and verification evidence. Its full prompt and tool transcript are not copied into later children. A dependent child rereads current files when it needs exact content, while ProjectMemory remains reserved for durable repository facts rather than temporary orchestration state. The full packet and invalidation rules are in [`subtask-orchestration.md`](subtask-orchestration.md).

## Evidence Lifecycle

Selection answers what should enter context. Retention must separately answer how long it should remain active. The intended lifecycle is:

```text
discovered
  -> active for a named decision
  -> consumed
  -> compacted or removed from the active prompt
  -> still recoverable by stable reference
```

Evidence identity should include its source, path or artifact reference, SHA/version, relevant range and acquisition reason. Retention should be tied to unresolved decisions rather than merely recency. Exact code needed for a write can remain active until the mutation and immediate verification complete; exploratory search output can become a compact reference after it selects a file; an obsolete version must be invalidated when SHA changes.

Three kinds of waste require distinct telemetry and policy:

- operational redundancy repeats the same operation or unchanged read;
- semantic redundancy reacquires information already available through another source;
- temporal redundancy retains evidence after the decision that required it is complete.

Large tool outputs should eventually be eligible for artifact-backed storage with a bounded preview and stable reference. The agent can recover exact ranges through search, head/tail-style reads or repository tools. This must preserve literal identifiers, paths, numbers and code spans; generative summaries alone are not authoritative editing evidence.

## Workspace Attachments

The composer can attach files or folders from the workspace. The Extension Host revalidates each URI, limits collected text/listings and sends the evidence into the context package.

Attachments are explicit repo intent and can trigger context collection even when the text message is short.

## ProjectMemory

ProjectMemory is durable workspace memory for facts that should survive the current chat window:

- architecture facts;
- decisions;
- conventions;
- completed agent run summaries;
- known constraints.

It should stay curated and factual. It is not a dump of the whole conversation.

## Decisions

- Context is a pipeline, not a single prompt string.
- Agent tool history is replaceable working memory, not permanent prompt history.
- NavBrain references are evidence, not final truth.
- Condensation is optional and must justify its cost.
- Recent instructions from the user override older summaries.
- Provider selection for context is role-based through capability `context`.
- Provider selection for NavBrain embeddings is role-based through capability `embedding`.
- Long-running agent work should preserve observations into ProjectMemory when useful.
- Multi-file orchestration should exchange bounded receipts and current file evidence, not concatenate child-agent histories.

## Open Work

- Measure NavBrain bootstrap verification I/O/latency on larger repositories separately.
- Evaluate small locator packets, structural relations and progressive activation as separate retrieval hypotheses before connecting them to epistemic invalidation.
- Continue moving any remaining source-specific context gathering out of `ChatViewProvider` as `ContextOrchestrator` grows.
- Extend provenance from source/message IDs to richer per-observation citation edges in persisted run history.
- Improve persisted conversation/history support.
- Add aggregate p50/p95 and TTFT diagnostics for context stages.
- Validate receipt compaction and SHA invalidation in the implemented file-subtask orchestrator during live continuation/resume tests.
- After the frozen v3 comparison, make working-memory selection account for native assistant content and reasoning before choosing retained steps, then assert that the effective request respects the same budget model.
- Preserve one cognitive assistant turn with multiple tool operations without multiplying its reasoning across reconstructed messages, while maintaining DeepSeek transport validity.
- Add privacy-preserving component telemetry for unique/replayed characters, evidence age, replay count, package/retrieval overlap and retention area.
- Define decision-scoped evidence expiry and artifact-backed recovery, then evaluate it under a separately versioned protocol rather than changing v3 in place.
