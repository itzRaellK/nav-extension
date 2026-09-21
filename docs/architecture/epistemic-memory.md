# Epistemic Memory Architecture

Status: accepted conceptual architecture; experimental lifetime checkpoint implemented, production NavNeuron not implemented
Updated: 2026-09-20

## Purpose

Define how Nav should represent, activate, validate, retain and project knowledge for coding-agent decisions. This architecture turns the selective-context findings into a durable contract without claiming that the proposed NavNeuron or epistemic graph already exists.

## Scope

This document owns the conceptual boundaries between repository retrieval, epistemic state, active attention, prompt projection, execution, orchestration and durable project memory. Concrete prompt budgets and provider transport remain owned by [`agent-runtime.md`](agent-runtime.md). Current collection and condensation remain owned by [`context-pipeline.md`](context-pipeline.md). Experimental measurements remain in [`../diagnostics/selective-context-metrics.md`](../diagnostics/selective-context-metrics.md).

## Motivation

The selective-context v3 calibration showed that reducing initial context is not enough. In the B calibration, the focused packet represented about 3.1% of accumulated request characters; repeated history and native reasoning replay dominated the volume. The runtime also selects public steps before non-enumerable assistant content and reasoning are reconstructed, so the working-memory estimate and effective request can diverge.

The resulting problem is broader than retrieval:

```text
What does the agent suspect?
What did it observe?
What did it infer?
Why does it believe a claim?
Is that support still valid?
Which knowledge is needed for the next decision?
What should survive the current run?
```

Nav therefore needs an epistemic-state model, not only a larger prompt, a vector search layer or a persistent transcript.

## Architectural Definition

```text
NavBrain         = where to find possible evidence
NavNeuron        = what to activate, relate, retain and invalidate
EpistemicGraph   = what was located, observed, inferred or decided
WorkingSet       = what still participates in open decisions
PromptProjection = the minimum representation needed for this call
AgentRuntime     = what action to take
Orchestrator     = how work and consequences move across subtasks
ProjectMemory    = what deserves to survive across runs
```

NavBrain remains the umbrella memory and retrieval subsystem. NavNeuron is a future component inside that conceptual subsystem but should have a separate implementation boundary because it coordinates state beyond indexing and search.

NavNeuron is not an oracle. It does not determine truth, edit files, grant permissions or choose the final repository mutation. It coordinates activation, provenance, lifetime and validity transitions based on typed observations and explicit graph relationships.

## Canonical Flow

```text
user goal
  -> ActivationSession
  -> NavBrain returns LocatorNodes
  -> workspace tools confirm ObservationNodes
  -> model proposes hypotheses or ClaimNodes
  -> observations support or contradict claims
  -> NavNeuron updates EpistemicGraph and WorkingSet
  -> PromptProjection renders the minimum active knowledge
  -> AgentRuntime makes and executes a DecisionNode
  -> orchestrator exports a ReceiptNode or consequence
  -> selected durable knowledge may be promoted to ProjectMemory
```

The retrieval path and its result have different lifetimes. Intermediate locators and observations may leave active attention once a compact supported claim exists. Their provenance and recovery path remain available so exact source evidence can be loaded again.

## Epistemic Nodes

`EpistemicNode` is a conceptual tagged union, not yet a TypeScript contract:

```ts
type EpistemicNode =
  | LocatorNode
  | ObservationNode
  | ClaimNode
  | DecisionNode
  | ReceiptNode;
```

| Kind | Meaning | Default lifetime |
| --- | --- | --- |
| `LocatorNode` | Search hit, symbol, path or association that may lead to evidence. It is a candidate, not truth. | Until confirmed, rejected or superseded. |
| `ObservationNode` | Source content or tool result confirmed against a concrete version or execution state. | Active for the decision that needs literal evidence; afterward recoverable by reference. |
| `ClaimNode` | Hypothesis or derived claim proposed from observations. It is not authoritative merely because a model emitted it. | While supported sources remain valid and a consumer or open decision needs it. |
| `DecisionNode` | Chosen action under a goal, constraints and supported claims. A decision is not itself evidence. | Through execution and verification; afterward retained only as useful run history or consequence. |
| `ReceiptNode` | Bounded consequence exported to another task or run, with supporting references and unresolved issues. | Until consumers complete or its dependencies require revalidation. |

Search results remain locators until a current read or tool observation confirms the relevant fact. Provider reasoning is not an epistemic node.

## Epistemic Edges

Relationships belong to typed edges rather than being embedded as unstructured node properties:

```ts
type EpistemicEdge =
  | SupportsEdge
  | ContradictsEdge
  | DerivedFromEdge
  | DependsOnEdge
  | SupersedesEdge
  | ConsumedByEdge
  | ExportedAsEdge;
```

```text
Observation A
   | supports
   v
Claim B
   | supports
   v
Decision C

Observation D
   | contradicts
   v
Claim B
```

The first implementation must not attempt a universal semantic ontology. `supports` and `dependsOn` are the minimum useful relationships; other edges should be introduced only with demonstrated coding-agent cases and deterministic semantics.

## Authority And Validity

Authority and validity are independent dimensions:

```text
authority = what kind of source or derivation produced the node
validity  = whether that support still applies to the current workspace state
```

An observation read directly from `auth.ts` can have source authority while becoming stale after its SHA changes. A derived claim can remain structurally valid while carrying inferred authority. Authority should begin as categorical provenance, not an invented confidence score.

Initial validity states are intentionally small:

```text
valid
needs_revalidation
stale
contradicted
superseded
```

`stale` does not mean false. It means that the versioned support that justified the node no longer matches current state. Revalidation can restore, revise, contradict or supersede the dependent claim.

## Invalidation Propagation

```text
auth.ts changed from SHA1 to SHA2
  -> Observation O1 at SHA1 becomes stale
  -> Claim C1 supported only by O1 needs revalidation
  -> Decision D1 depending on C1 becomes potentially invalid
  -> Receipt R1 exported from D1 is marked affected
```

Propagation follows explicit edges. It must not erase knowledge automatically or assert that a claim became false. A new observation at SHA2 may support the same claim, contradict it or produce a replacement. Multiple independent supports must be evaluated independently rather than invalidated as one opaque summary.

Tool evidence has its own version boundary. A test result is an observation about a command, configuration and workspace snapshot; a compiler diagnostic belongs to the document/build version that produced it. The implementation may start with conservative invalidation before adding dependency-aware precision.

## Reasoning Boundary

`reasoning_content` is transient provider inference state, not Nav knowledge. It may be required to replay a compatible-provider conversation, but it does not gain epistemic authority and must not enter the graph automatically.

```text
provider reasoning
  -> proposes hypothesis
  -> source/tool observation verifies or contradicts it
  -> supported claim is consolidated with provenance
  -> provider reasoning may expire
```

A claim cannot cite hidden reasoning as its evidence. Once a compact claim has verifiable support, retaining thousands of characters of the path that proposed it is a transport/lifetime decision, not a knowledge requirement.

## ActivationSession

The first NavNeuron should operate per run or bounded investigation, not as a universal persistent knowledge graph.

```text
ActivationSession
  |- ephemeral locators
  |- confirmed observations
  |- proposed and supported claims
  |- open decisions
  |- minimal typed edges
  |- WorkingSet
  `- PromptProjections
```

Most nodes are ephemeral and die with the session. Persistence is opt-in:

- raw source remains recoverable from the workspace or a versioned artifact;
- completed decisions remain in bounded run history when useful;
- cross-task consequences become `SubtaskReceipt` data;
- only durable, supported facts and decisions should be candidates for ProjectMemory;
- rejected locators, temporary errors and provider reasoning do not become long-term memory by default.

This prevents replacing prompt bloat with an unbounded persistent graph.

## Graph, Working Set And Prompt Projection

Storage, active relevance and prompt presence are separate:

```text
EpistemicGraph: 20 traceable nodes
WorkingSet:       8 nodes related to open decisions
PromptProjection: 3 nodes needed for this inference
```

The same node can be projected differently according to the current decision:

- stable reference only;
- compact claim plus provenance;
- literal source excerpt for an exact edit;
- bounded consequence or unresolved issue;
- omitted from this call while remaining recoverable.

Projection never changes authority or validity. It is a rendering of existing state, not a new source of truth. The WorkingSet may exceed the prompt because recoverability does not imply conscious presence.

## Evidence Lifecycle

```text
located
  -> observed
  -> active for a named decision
  -> consumed
  -> compacted or removed from active attention
  -> recoverable by stable reference
  -> reactivated or invalidated when needed
```

Lifetime should be tied to open uncertainty and decisions, not recency alone. Exact code can remain active through mutation and immediate verification. Exploratory output can collapse into a locator or supported claim after selecting authoritative evidence. A receipt can survive longer because another subtask still depends on it.

The runtime should measure at least node age, active turns, projection count, unique versus replayed characters, last consumer and retention reason before any automatic expiry policy is trusted.

### Experimental decision checkpoint slice -- 2026-09-21

The first isolated Evidence Lifetime/Replay v2 slice now implements a test-only decision checkpoint. It begins only after the existing locator acquisition evaluator accepts the answer, required-source acquisition and exact source-version provenance. The accepted acquisition is then forked into two next-decision branches:

```text
accepted locator acquisition
  |- raw replay: original locator + assistant/tool turn + literal observation + answer
  `- checkpoint: supported claim + versioned recovery references + uncertainties
```

The checkpoint retains no source contents, tool-call transcript or provider reasoning. Each consumed observation keeps only path, range, `sourceVersion`, validity and a recovery identity. A source-version mismatch marks the observation `stale`, propagates `needs_revalidation` to the supported claim and prevents that claim from entering a new PromptProjection. Failed or unacquired evidence decisions cannot create a checkpoint.

The harness also reports selectivity independently from retention: candidate count, acquired count, avoided count and acquisition ratio are separate from raw-replay versus checkpoint serialized characters. This permits later dense and sparse evidence regimes without treating a replay improvement as a retrieval improvement.

This is not a production NavNeuron, automatic expiry policy or live token result. The transient native continuation exists only in memory long enough to construct the raw control branch and is never included in the returned result. Deterministic coverage passes as part of the 481-test suite; the four-task live protocol, recovery-on-demand branch and paid calibration remain pending.

## Responsibility Boundaries

| Component | Owns | Must not own |
| --- | --- | --- |
| NavBrain index/search | chunks, lexical/vector lookup, source versions and candidate retrieval | truth, decisions or write authority |
| NavNeuron | activation frontier, epistemic nodes/edges, validity transitions and lifetime | repository mutation, hidden permissions or autonomous truth |
| Working memory | bounded active set for current runtime work | durable repository truth |
| Prompt projection | minimal provider-facing rendering | persistence or epistemic promotion |
| AgentRuntime | tool choice, execution, approvals and verification loop | silent durable-memory promotion |
| Orchestrator | graph scheduling, dependency checks and receipts | provider reasoning as cross-task state |
| ProjectMemory | curated durable facts, decisions and conventions | ephemeral activation traces or complete transcripts |

## Frozen Invariants

1. A locator is a clue, not truth.
2. A model statement begins as a hypothesis, not a fact.
3. A claim becomes supported only through traceable provenance.
4. Authority and validity remain independent.
5. `stale` means revalidation is required; it does not mean false.
6. `reasoning_content` is transient provider state, not knowledge.
7. Persistence is opt-in; most session nodes are ephemeral.
8. Stored knowledge does not automatically enter the WorkingSet.
9. WorkingSet membership does not automatically enter the current prompt.
10. NavNeuron does not edit, execute tools, grant permissions or expand mutation scope.

## Relationship To Selective-Context v3

The v3 A/B/C protocol remains frozen. It measures the three context-delivery policies under the current replay and retention behavior. This architecture is a consequence of the calibration diagnosis, not a change to the experiment.

No NavNeuron, epistemic node, edge, invalidation or prompt-projection behavior may be introduced into the 27-cell v3 comparison. Behavioral implementation requires a new protocol version, calibration and comparison; v3 attempts cannot be reused as v4 results.

## NavBrain Freshness Prerequisite

Persisted retrieval state is not automatically current evidence. The [NavBrain bootstrap reconciliation contract](context-pipeline.md#navbrain--bootstrap-reconciliation-contract) now has an implemented, deterministically tested foundation increment: verify the observed on-disk source set, distinguish unknown/reconciling/reconciled/dirty/failed state, detect concurrent changes and preserve compatible vectors on unchanged reopening. The [installed reopening smoke](../diagnostics/installed-vsix-smoke-2026-09-19.md#navbrain-bootstrap-reopening--2009) confirmed offline-change reconciliation and unchanged-reopen idempotence. This delivers source freshness, not NavNeuron or epistemic invalidation.

A minimal NavNeuron needs source identity/version, observations, provenance and versioned change/invalidation events. It does not require complete AST/LSP structural relationships or associative discovery. Source-version changes revoke support and require revalidation; they do not establish that a claim is false. Reconciliation metadata and future source events must not be mistaken for an implemented EpistemicGraph.

Keep this foundation work independent of the lexical-only v3 experiment. Incremental vector reuse follows bootstrap reconciliation separately; structural discovery and the epistemic implementation sequence below remain distinct workstreams.

## Minimal Implementation Sequence After v3

1. Add component-level context telemetry without persisting sensitive content.
2. Make working-memory estimates account for native assistant content and reasoning before selection.
3. Preserve one cognitive assistant turn with multiple operational tool calls without multiplying reasoning.
4. Introduce in-memory `ActivationSession`, `ObservationNode`, `ClaimNode`, `supports` and `dependsOn` contracts.
5. Implement `valid`, `stale` and `needs_revalidation` propagation from source versions.
6. Add explicit WorkingSet and bounded PromptProjection with recovery references.
7. Export selected consequences to existing receipts; keep ProjectMemory promotion explicit.
8. Evaluate associative frontier expansion separately against static/top-k retrieval.

Later features such as generalized contradiction resolution, numeric confidence, universal semantic relations, artifact-backed tool outputs, extractive compression and specialized explorer models remain separate hypotheses.

## Acceptance Conditions For A First Slice

- unsupported model output remains a hypothesis;
- a source-backed observation records path/range and SHA or an equivalent execution version;
- a source-version change marks dependent state for revalidation without declaring it false;
- provider reasoning never appears as graph evidence or durable memory;
- ending an ActivationSession discards non-promoted ephemeral nodes;
- PromptProjection is bounded and its unique/replayed characters are measurable;
- no graph transition broadens tool permissions or mutation scope;
- deterministic tests cover promotion, invalidation, recovery and omission from the active prompt.

## Non-Goals

- Model human neurobiology literally.
- Build a universal knowledge graph before measured needs exist.
- Replace repository files as the source of truth.
- Treat embeddings, summaries or model confidence as verification.
- Persist every search hit, thought, tool output or failed branch.
- Modify the frozen v3 experiment.
