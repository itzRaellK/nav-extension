# Epistemic Memory Architecture

Status: accepted conceptual architecture; experimental lifetime checkpoint implemented, production NavNeuron not implemented
Updated: 2026-09-21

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

## Functional Cognitive Architecture

Nav uses biological systems as a source of engineering hypotheses, not as an implementation taxonomy. The architecture does not attempt to reproduce a brain and should not introduce components named after anatomical structures. Each inspiration must be translated through the following chain:

```text
biological mechanism
  -> computational problem
  -> falsifiable Nav hypothesis
  -> existing architectural owner
  -> isolated experiment
  -> production component only after evidence
```

The central architectural distinction is between available memory and active attention. Repository knowledge may remain addressable through NavBrain, ProjectMemory, receipts or artifacts without being present in the current provider request. Context is therefore a temporary projection assembled from multiple memory systems, not a synonym for memory itself.

```text
large recoverable memory != small active WorkingSet != smaller PromptProjection
```

### Functional layers

| Function | Question | Nav owner or intended boundary |
| --- | --- | --- |
| Environment | What is the current external state? | Workspace, Git, terminal, diagnostics, browser, web and provider-visible tools. |
| Perception | What changed or was just observed? | Context sources, tool observations, workspace/version events and verifier output. |
| Retrieval | Where might relevant evidence exist? | NavBrain indexing, lexical/vector search, locators and source reconciliation. |
| Epistemic activation | What does the evidence support, and is it still valid? | Future NavNeuron `ActivationSession`, typed nodes/edges, provenance and validity propagation. |
| Salience | Which available items can materially affect the current decision? | Decision-scoped attention policy over the EpistemicGraph and runtime state. |
| Working memory | What must remain active while a decision is unresolved? | WorkingSet and bounded runtime memory. |
| Prompt projection | What is the minimum representation needed for this inference? | PromptProjection plus provider-specific transport. |
| Executive control | What is missing, what is worth acquiring, and when should investigation stop? | A policy boundary adjacent to AgentRuntime; not NavBrain search and not NavNeuron truth. |
| Action selection | Which permitted operation should happen next? | Model decision under AgentRuntime tools, budgets, approvals and change-set invariants. |
| Error correction | How did observed results differ from the expected consequence? | Verifier, diagnostics, tests, reviewer and correction loop. |
| Consolidation | Which transient experience should become a compact claim, receipt or durable fact? | Evidence lifetime policy, receipts and explicit ProjectMemory promotion. |

These are functional responsibilities, not a requirement for one class per row. Early implementations may keep policy inside existing runtime modules while preserving the boundaries in types, telemetry and tests.

### Cognitive control loop

```text
goal and constraints
  -> open decision
  -> current uncertainty
  -> salience selects a sparse WorkingSet
  -> PromptProjection renders the minimum active representation
  -> model selects a permitted action
  -> tool or environment returns a versioned observation
  -> verifier compares expected and observed consequences
  -> state is updated
       |- uncertainty remains: retrieve or act again
       |- decision closes: consolidate and expire transient evidence
       `- support changed: invalidate and reactivate targeted evidence
```

The controller should not ask only which information is semantically related. It should ask:

1. Which decision is currently open?
2. Which uncertainty prevents that decision?
3. Which available or obtainable evidence would reduce that uncertainty?
4. What is the cost and authority of acquiring it?
5. Could it change the selected action?
6. Is current evidence already sufficient?
7. Which evidence can leave active attention after the decision closes?

This creates bounded curiosity. Investigation continues while new evidence can materially change a decision and stops when the decision is sufficiently supported under its risk level. A high-risk mutation may require literal current source and verification; a low-risk explanatory answer may be supportable from a current compact claim.

### Salience and sparse attention

Salience is dynamic and decision-scoped. It is not a second static embedding score. An item can become more or less salient when a diagnostic appears, a test passes, a dependency changes, a decision closes or a source becomes stale.

Initial salience policy should use categorical, inspectable factors rather than a fabricated universal confidence number:

- relevance to the named open decision;
- expected uncertainty reduction;
- source authority and current validity;
- direct dependency on the planned action;
- surprise, failure or contradiction signals;
- cost of recovery or reacquisition;
- whether another active item already provides equivalent support;
- whether the item has a current consumer and retention reason.

The intended result is sparse activation: a repository may expose thousands of recoverable items while only a few participate in the current decision. Closing the decision removes its retention reason unless another open decision, dependent receipt or immediate verification still consumes the evidence.

### Memory classes

The following classes describe different lifecycle needs. They do not require separate databases in the first implementation.

| Memory class | Example | Intended treatment |
| --- | --- | --- |
| Sensory/transient | raw tool output, diagnostic batch, literal source just read | Short-lived; validate, extract relevant observations and expire or move to an artifact. |
| Working | exact code for the current edit, active constraint, unresolved failure | Small, decision-scoped and directly projectable. |
| Episodic | this run changed X, then test Y failed, then correction Z passed | Bounded run history or receipt; retain consequences rather than the complete transcript. |
| Semantic | this project uses `AuthResult` for authentication outcomes | Curated supported claim, eligible for explicit ProjectMemory promotion. |
| Procedural | after changing this generated schema, run script X and typecheck Y | Future validated workflow knowledge; never infer a durable procedure from one unverified episode. |

ProjectMemory remains the current durable curated store. The table does not authorize automatic promotion or imply that the existing store already implements typed episodic, semantic and procedural subsystems.

### Adaptive evidence delivery

No single context policy is optimal for every evidence regime. The controller should eventually choose among representations using measured selectivity, uncertainty and acquisition cost:

| Situation | Candidate representation |
| --- | --- |
| Few candidates, all likely necessary | Current bounded snippets may be cheaper than an extra inference. |
| Many candidates, few likely necessary | Compact locators followed by selective reads. |
| Current supported fact, exact syntax not needed | Claim plus provenance and recovery reference. |
| Exact edit, numeric boundary or literal identifier required | Temporary current source range. |
| Source version changed | Block the stale claim and perform targeted revalidation. |
| Large terminal, test or web result | Bounded preview plus artifact reference and targeted recovery. |

This makes `full snippets` versus `locators` a policy choice, not an ideology. Dense and sparse candidate regimes must be measured independently. Evidence retention must also remain independent from candidate selectivity: avoiding thirteen candidates and expiring one acquired observation are different mechanisms with different metrics.

### Consolidation and reversible forgetting

Consolidation replaces retention of the acquisition path with the smallest supported state that preserves the next decision and auditability:

```text
locator + read request + literal result + provider reasoning
  -> supported claim + source identity/version + recovery reference
```

Forgetting means removal from active attention, not destruction of recoverability. Provider reasoning, obsolete locators and consumed tool transcripts can expire once their supported consequence is represented. Literal evidence may also expire after mutation and immediate verification, while its path, range and source version remain available for targeted recovery.

Consolidation must not silently convert summaries into authority. A compact claim preserves explicit support edges; if its source version changes, projection is blocked until revalidation. Durable promotion to ProjectMemory remains explicit and selective.

### Biological inspirations as testable hypotheses

| Inspiration | Engineering interpretation | Candidate Nav experiment |
| --- | --- | --- |
| Hippocampal indexing | Retain an address that can reactivate distributed evidence instead of retaining all literal content. | Locator/checkpoint versus literal replay with equal provenance. |
| Pattern separation | Distinguish implementation, test, legacy and similarly named sources before association. | Measure wrong-source activation under near-duplicate candidates. |
| Pattern completion | Recover a larger verified dependency chain from a partial clue. | Progressive activation versus fixed top-k after lifetime is controlled. |
| Sparse coding | Activate a very small task-conditioned subset of a large repository. | Dense versus sparse evidence regimes with acquisition precision. |
| Active forgetting | Remove consumed evidence from attention to reduce interference. | Decision-scoped expiry versus recency-only history. |
| Replay/consolidation | Reprocess completed experience into fewer durable consequences. | Raw run transcript versus claim/receipt projection on continuation. |
| Stigmergy | Coordinate through durable consequences left in the environment. | Subtask receipts versus inherited child transcripts. |
| What/where/when memory | Bind a fact to source identity and observed version. | Claim/path/sourceVersion freshness and targeted revalidation. |
| Distributed control | Let bounded children solve local work and export compact consequences. | Scoped child autonomy with receipt-based parent coordination. |

These analogies are explanatory only. A mechanism is accepted because it improves measured coding-agent behavior, not because it resembles a biological system.

### Optimization objective

The objective is not minimum tokens in isolation. Nav should minimize the combined cost of attention, retrieval, reasoning, latency, error and rework subject to hard quality constraints:

```text
minimize:
  active-context cost
  + evidence-acquisition cost
  + reasoning/replay cost
  + latency
  + error and rework cost

subject to:
  correctness
  provenance
  freshness
  safety and permissions
  required verification
```

Spending more context is correct when it prevents a costly error or an unnecessary inference. Every new cognitive policy must therefore report quality, provenance, safety, tokens, request characters, latency, rereads and corrective work rather than optimizing a single proxy.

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

The checkpoint retains no source contents, tool-call transcript or provider reasoning. Checkpoint schema 1 kept only path, range, `sourceVersion`, validity and a recovery identity for each consumed observation. Its first complete DeepSeek batch showed that bare references can lose attribution: one correct checkpoint response cited only one of two jointly required sources. Schema 2 therefore also kept the accepted citation's whitespace-normalized, derived support summary, bounded to 240 characters per reference. This improved checkpoint passes from 10/12 to 11/12, but one later decision introduced `requiresSecondFactor`, a symbol absent from the active claim and support summaries; the model answered without reactivating `authService.ts`.

Schema 3 adds decision-scoped support-gap detection. Code-like identifiers in the next question are compared with the active claim and support summaries. Missing identifiers are projected as uncertainty hints, never as evidence or mandatory reads. If the answer materially depends on one, the checkpoint branch must recover the smallest likely current reference rather than fill the gap from model knowledge. This is the first minimal executive-control signal in the experiment: it asks whether active memory is sufficient for the open decision. Exact source text still requires recovery. A source-version mismatch marks the observation `stale`, propagates `needs_revalidation` to the supported claim and prevents that claim from entering a new PromptProjection. Failed or unacquired evidence decisions cannot create a checkpoint.

The harness also reports selectivity independently from retention: candidate count, acquired count, avoided count and acquisition ratio are separate from raw-replay versus checkpoint serialized characters. This permits later dense and sparse evidence regimes without treating a replay improvement as a retrieval improvement.

This is not a production NavNeuron or automatic expiry policy. The transient native continuation exists only in memory long enough to construct the raw control branch and is never included in the returned result. Recovery-on-demand is bounded to three already-supported, current references; invalid or repeated recovery fails read discipline, and recovered literal text is absent from the returned result. Dense follow-up decisions and counterbalanced branch orders are frozen for all four evidence tasks. Immutable manifests, phase-specific telemetry, the 12-cell Extension Host runner and batch summarizer are implemented. The reference-only DeepSeek batch reduced median follow-up input by 51.7% but passed 10/12 checkpoints. Support-aware schema 2 reduced input by 47.4% and passed 11/12. Schema 3 passed 12/12 in both branches with complete provenance, 44.7% median follow-up input reduction and 20.9% acquisition-inclusive reduction. None of its 12 cells exposed a support gap or used recovery.

The first Z.AI replication did not pass the frozen gate, but it clarified the operational boundary. Two cells completed bounded recovery against only current checkpoint references, with no reread or invalid path; both had negative retention economics because the extra provider turn outweighed the compact projection in this dense regime. Two other cells exhausted or consumed the 2,048-token output allowance before a parseable visible checkpoint answer. A line-qualified citation also showed that source identity and source location need distinct normalization: `path:line-range` may resolve to a canonical source only when that exact source is already in the checkpoint and its `sourceVersion` still matches. A locator suffix never grants new authority.

The next test-only runtime therefore preserves branch results independently, safely canonicalizes bounded line suffixes for evaluation, requests exact path serialization and raises the frozen output ceiling to 4,096 tokens. These are robustness controls, not production integration. A later Z.AI calibration then supplied the first non-empty support gap: `requiresSecondFactor` caused valid sequential recovery of `authTypes.ts` and `authService.ts`. The original two-call branch budget ended after the second tool result, before a terminal answer. Runtime revision 5 separates recovery opportunity from decision opportunity by permitting a third branch call. A bounded executive policy must budget the complete state transition `uncertainty -> observation(s) -> decision`, not count tool turns as if the last observation were already a decision.

The complete revision-5 Z.AI matrix then passed 12/12 in both branches with complete provenance and token coverage. Median follow-up input fell 55.2%, and acquisition-inclusive input fell 28.5%. One cell voluntarily recovered two current references and remained correct but cost more than raw replay, while the other eleven pairs saved follow-up input. This supports adaptive attention rather than universal recovery: a compact checkpoint is economical when sufficient, and literal reactivation must be charged when invoked. All support-gap lists in the passing matrix were empty, so completed gap-triggered validation and separate sparse-regime fixtures remain pending.

## Responsibility Boundaries

| Component | Owns | Must not own |
| --- | --- | --- |
| NavBrain index/search | chunks, lexical/vector lookup, source versions and candidate retrieval | truth, decisions or write authority |
| NavNeuron | activation frontier, epistemic nodes/edges, validity transitions and lifetime | repository mutation, hidden permissions or autonomous truth |
| Salience policy | decision-scoped priority over valid, recoverable knowledge | source authority, mutation authority or durable promotion |
| Working memory | bounded active set for current runtime work | durable repository truth |
| Prompt projection | minimal provider-facing rendering | persistence or epistemic promotion |
| Executive control | uncertainty, acquisition-value and stopping policy | treating relevance as truth or bypassing runtime invariants |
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
11. Salience changes attention, not authority or validity.
12. A closed decision removes its retention reason unless another explicit consumer remains.
13. Biological analogies do not create implementation requirements without a measurable hypothesis.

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
7. Add named open decisions, categorical salience reasons and explicit evidence consumers.
8. Add a bounded executive policy for evidence acquisition, sufficiency and stopping.
9. Export selected consequences to existing receipts; keep ProjectMemory promotion explicit.
10. Evaluate adaptive full-snippet/locator/claim/literal projection policies.
11. Evaluate associative frontier expansion separately against static/top-k retrieval.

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
