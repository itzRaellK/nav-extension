# Epistemic Memory Architecture

Status: accepted conceptual architecture; decision-state through recovery pre-gate and default-off runtime projection slice passed; production NavNeuron not implemented
Updated: 2026-09-23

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

The experimental [`navBrainExecutiveControllerHarness.ts`](../../src/test/navBrainExecutiveControllerHarness.ts) now implements the minimum policy boundary as a pure advisory function over one named DecisionState in an active ActivationSession. It recomputes structured sufficiency, derives blocking need identities, snapshots remaining transition/projection/character/checkpoint budgets and evaluates explicit evidence options against blocker type, authorized current references, expected decision impact and bounded acquisition cost. Its only outputs are `recover | verify | act | ask_user | answer_with_uncertainty | stop` plus an auditable next-step category, reason codes and candidate evaluation. `stop` explicitly means that investigation stops once sufficiency is present; the authoritative reducer still owns commitment and closure.

The controller cannot execute a tool, mutate DecisionState, grant permission or determine truth. Execution requires an externally supplied permission state; high-risk or irreversible mutation cannot proceed without a verification policy; uncertain answers are limited to low-risk read-only work with at least one current support and no critical conflict or revalidation state. Recommendations are deeply immutable. Nine deterministic regressions cover evidence-value selection, pending recovery, stopping at sufficiency, approval, verification, uncertainty, budgets/risk, stale evidence, purity and terminal closure. This remains experimental and makes no claim about the dense/sparse economics that follow.

### Open reasoning versus bounded control

The dense, sparse, adaptive and recovery-pre-gate results point to a second architectural distinction beyond memory versus attention. Some agent work needs open generative reasoning: interpreting code, explaining behavior, proposing edits and handling ambiguous user intent. Other work is a bounded control decision over structured state: `allow | narrow | deny`, `recover | verify | act | stop`, retain or release evidence, keep using the current model or escalate.

External System-One-style model discussions are useful as a design analogy because they ask what the smallest adequate decision primitive is for a workflow step. Nav should treat that as a hypothesis source, not a product dependency. A future controller may combine deterministic rules, measured provider profiles and possibly cheap typed classifiers for frequent microdecisions, while reserving large-model reasoning for cases where open interpretation or generation is actually needed.

This does not relax authority. A typed or probabilistic microdecision is still only a signal until the authoritative runtime accepts it through public state, source validity, provenance, sufficiency, permission and verification contracts. In particular, a model or classifier may rank recovery options or propose that no more evidence is worth acquiring, but it cannot make stale evidence fresh, convert an observation into support, close a decision or authorize an edit.

The practical near-term implication is measurement. After literal replay and denied-recovery handshakes are reduced, the next cost can move into output tokens, hidden reasoning and latency. PromptProjection and AgentRuntime smoke tests therefore must report cognitive-cost metrics alongside input-context reduction, because a compact prompt that causes a model to deliberate longer may still be economically worse for some providers.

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

No single context policy is optimal for every evidence regime. The completed dense x sparse matrix now authorizes the next experimental gate, specified in [`adaptive-evidence-policy.md`](adaptive-evidence-policy.md). The controller should choose among representations using measured selectivity, structured sufficiency and acquisition cost:

| Situation | Candidate representation |
| --- | --- |
| Few candidates, all likely necessary | Current bounded snippets may be cheaper than an extra inference. |
| Many candidates, few likely necessary | Compact locators followed by selective reads. |
| Current supported fact, exact syntax not needed | Claim plus provenance and recovery reference. |
| Exact edit, numeric boundary or literal identifier required | Temporary current source range. |
| Source version changed | Block the stale claim and perform targeted revalidation. |
| Large terminal, test or web result | Bounded preview plus artifact reference and targeted recovery. |

This makes `full snippets` versus `locators` a policy choice, not an ideology. Dense and sparse candidate regimes must be measured independently. Evidence retention must also remain independent from candidate selectivity: avoiding thirteen candidates and expiring one acquired observation are different mechanisms with different metrics.

The first policy is conservative rather than predictive. When a decision is sufficient, mandatory gaps and critical conflicts are absent, required support is current and the checkpoint is fresh, model-requested recovery is rejected by default. A mandatory gap, stale required support, discriminating conflict, uncovered public contract or exact mutation/verification need can justify recovery. The controller must then select the smallest authorized current reference set, narrow over-broad requests and require a remaining blocker plus sufficient expected value before a second recovery.

Provider awareness is economic only. Provider/model profiles may change estimated call, output/reasoning, latency, caching and recovery thresholds. They cannot change truth, support coverage, provenance, validity, permission or verification requirements. Evaluator-only paths, assertions, material-source labels and gold answers never enter policy input. Input tokens are reported alongside output/reasoning availability, calls, latency, rereads, recovery and cost per correct decision; no economic improvement can compensate for a quality, provenance, freshness or safety regression.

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

The experimental [`navBrainActivationSessionHarness.ts`](../../src/test/navBrainActivationSessionHarness.ts) now implements this boundary in memory without changing production. It composes, rather than replaces, the authoritative `DecisionState` reducer, RetentionLease registry, derived WorkingSet, measured PromptProjection and lifecycle-driven checkpoint wrapper. The session owns run scope, explicit budgets, a derived minimum graph, current-source registry, compact projection telemetry and opt-in checkpoint promotion. It never grants truth, transition or tool authority. Projection records retain node identities, character counts and fragment hashes, but not provider prompt text.

Shared observations are deduplicated while leases remain decision-specific. Closing one decision emits its checkpoint and releases only that consumer; another decision can keep the same observation active. Mid-session invalidation updates every active dependent decision and separately reassesses closed-checkpoint freshness without mutating historical payloads. Ending the session clears decisions, graph, sources, leases, working state, projection telemetry and unpromoted checkpoints. Eight deterministic regressions cover shared evidence, consumer-isolated projection, differently timed closure, newly recovered evidence, invalidation, budgets, ephemeral teardown/promotion and inconsistent identity rejection. At completion of this gate, the full suite passed 543 tests. This remains a test-only composition proof; it does not establish provider-token economics or AgentRuntime integration.

## Decision-Scoped State

The next experimental slice makes the open decision the operational unit that binds uncertainty, evidence, attention and lifetime. This refines the existing `DecisionNode`; it does not replace it:

```text
DecisionState = mutable question or objective while evidence is still being acquired and assessed
DecisionNode  = committed action or conclusion produced by that state
```

The minimum experimental contract is:

```ts
interface DecisionState {
  id: string;
  objective: string;
  status:
    | "open"
    | "acquiring"
    | "assessing"
    | "sufficient"
    | "committed"
    | "awaiting_verification"
    | "closed"
    | "needs_revalidation"
    | "blocked";

  requirementIds: string[];
  supportIds: string[];
  gapIds: string[];
  conflictIds: string[];
  sufficiency: SufficiencyAssessment;

  outcomeId?: string;
  blockedReason?: string;
  execution: {
    status: "not_required" | "pending" | "running" | "succeeded" | "failed";
    observationIds: string[];
  };
  verification: {
    required: boolean;
    status: "not_required" | "pending" | "passed" | "failed";
    observationIds: string[];
  };
}
```

Source validity is derived from the decision's support graph rather than stored independently on `DecisionState`. This prevents a decision from claiming `valid` while one of its required observations is already `stale`.

The model never writes `status` directly. It may propose recovery, support updates or a concrete outcome. A deterministic reducer validates the event and owns every transition:

| From | To | Accepted event and owner |
| --- | --- | --- |
| absent | `open` | Harness/controller creates a named decision. |
| `open` | `assessing` | Reducer loads the initial checkpoint and public requirements. |
| `open`, `assessing`, `needs_revalidation` | `acquiring` | Model proposes recovery; controller validates decision, gap, reference, budget and authority. |
| `acquiring` | `assessing` | Harness receives a current authorized observation. Delivery alone does not resolve a gap. |
| `assessing` | `sufficient` | Deterministic sufficiency calculation passes over structured state. |
| `assessing` | `acquiring` | A mandatory gap still needs obtainable evidence. |
| `assessing` | `blocked` | Required evidence, authority, budget or user input is unavailable. |
| `sufficient` | `committed` | Model proposes a concrete outcome; harness validates structure, support links and provenance. |
| `sufficient` | `assessing` | New evidence, conflict or invalidation arrives before commitment. |
| `committed` | `awaiting_verification` | Required execution succeeds, or execution is not required, and verification remains pending. |
| `committed` | `closed` | Execution and verification are both explicitly `not_required`. |
| `committed` | `assessing` | Execution produces a corrective observation while recovery budget remains. |
| `awaiting_verification` | `closed` | Required verification passes. |
| `awaiting_verification` | `assessing` | Verification produces a correctable failure observation. |
| `awaiting_verification` | `blocked` | Verification fails without remaining authority or budget. |
| any non-closed state | `needs_revalidation` | A required support becomes stale before closure. |
| any non-closed state | `blocked` | An unrecoverable authority, budget or external-input condition occurs. |

Invalid transitions fail deterministically. `committed` is not equivalent to `closed`: it freezes the selected outcome, while execution and verification still retain the evidence needed to establish its consequence. A closed historical decision is never silently rewritten; later invalidation affects the checkpoint's current-validity projection and may open a new revalidation decision rather than mutating history.

Two decisions may share the same evidence without sharing lifecycle. Closing one decision removes only its own retention reason. Evidence remains active while another open decision, verification, dependent subtask or receipt still consumes it.

## Material Gaps And Sufficiency

The current checkpoint schema exposes a lexical absence signal. The next protocol must keep the signal distinct from the decision-scoped gap: detection says that active support does not mention something; policy determines whether that absence is material to the current decision.

```ts
interface GapSignal {
  kind: "lexical" | "contract" | "conflict" | "verification" | "model";
  value: string;
  source: string;
}

interface EvidenceNeed {
  kind: "behavior" | "contract" | "literal" | "dependency" | "verification";
  subject: string;
  description: string;
}

interface SupportRequirement {
  id: string;
  decisionId: string;
  description: string;
  required: boolean;
  status: "pending" | "satisfied" | "stale" | "waived";
  supportIds: string[];
}

interface MaterialGap {
  id: string;
  decisionId: string;
  description: string;
  status: "open" | "satisfied" | "waived" | "blocked";
  materiality: "undetermined" | "mandatory" | "optional";
  signal: GapSignal;
  evidenceNeed: EvidenceNeed;
  selectedReferenceIds: string[];
  resolvedBySupportIds: string[];
  resolutionReason?: string;
}

interface DecisionSupport {
  id: string;
  decisionId: string;
  claim: string;
  observationIds: string[];
  resolvesGapIds: string[];
  validity: "valid" | "needs_revalidation" | "stale";
}

interface SufficiencyAssessment {
  result: "sufficient" | "insufficient" | "blocked";
  satisfiedRequirementIds: string[];
  missingRequirementIds: string[];
  openMandatoryGapIds: string[];
  unresolvedCriticalConflictIds: string[];
  staleSupportIds: string[];
  reasons: string[];
}

interface ClosureAssessment {
  result: "closable" | "not_closable" | "blocked";
  executionStatus: DecisionState["execution"]["status"];
  verificationStatus: DecisionState["verification"]["status"];
  reasons: string[];
}
```

The lifecycle is explicit:

```text
lexical detector finds an absent identifier
  -> GapSignal(materiality unknown)
  -> decision policy classifies materiality against the public objective
  -> MaterialGap when evidence is genuinely needed
  -> recovery produces a versioned Observation
  -> model proposes a DecisionSupport linked to that observation and gap
  -> validated support satisfies the gap
  -> sufficiency is recomputed
```

Recovery does not resolve a gap merely because a file was read. A `DecisionSupport` must state the derived claim, cite current observation IDs and name the gaps it resolves. The reducer validates identity, version and linkage; the model remains responsible for semantic interpretation, and the external evaluator tests that interpretation without feeding its gold answer into runtime input.

Sufficiency is categorical and auditable, not a fabricated universal confidence score. Its calculation is deterministic over structured state:

```text
sufficient =
  every required SupportRequirement has current support
  AND no mandatory MaterialGap remains open
  AND no critical conflict remains unresolved
  AND no required support is stale
```

Budget exhaustion never creates sufficiency; unresolved required evidence plus exhausted budget produces `blocked`. An optional gap may remain visible without preventing sufficiency when policy records why it cannot materially change the selected action.

The inputs to this calculation are mixed by design. State transitions, reference authorization, source versions, support linkage, requirement coverage, gap status, conflicts, budgets and verifier results are deterministic. The model may propose the semantic meaning of an observation, a support claim, materiality for non-contractual gaps and the final outcome. Those proposals do not gain authority until the reducer binds them to current observations, and live evaluation remains external.

Sufficiency and closure are separate. `SufficiencyAssessment` asks whether current evidence supports committing an outcome. `ClosureAssessment` asks whether the committed outcome completed the required execution and verification. Pending verification therefore does not prevent `sufficient`; it prevents `closed`.

The lexical detector may emit only a `GapSignal`; if policy promotes that signal into a `MaterialGap`, its initial materiality is `undetermined`. In the forced-gap fixture, the public question itself makes the named method behavior mandatory, so classification is deterministic. In general tasks the model may propose materiality with an inspectable reason, but controller policy accepts or rejects it. Experimental runtime input must never include evaluator-only required paths, assertions or a private gold answer. Required contracts must come from public task constraints, action policy, current source relationships or verifier requirements.

### Decision-scoped recovery

The current experimental tool accepts paths and records delivered paths globally. The forced-gap protocol must bind every request to the decision and gap that justify its cost:

```json
{
  "decisionId": "decision-rejected-second-factor",
  "requests": [
    {
      "gapId": "gap-requires-second-factor",
      "referenceId": "observation-auth-service"
    }
  ]
}
```

`referenceId` resolves only to an already-authorized current checkpoint reference. The tool does not accept a new source merely because the model names a path. Delivery creates a new versioned `Observation`; it does not add support or satisfy the gap automatically. A later model response proposes `DecisionSupport`, the reducer validates its observation and gap links, then `DecisionState.supportIds` and `MaterialGap.resolvedBySupportIds` are updated before sufficiency is recomputed.

```text
RecoveryRequest(decision D1, gap G1, reference R1)
  -> Observation O3 @ current sourceVersion
  -> DecisionSupport C3 derived from O3
  -> C3 resolves G1 and supports D1
  -> G1 satisfied
  -> assess(D1)
```

## Retention Leases

Evidence lifetime should be represented through explicit consumers rather than inferred only from age or prompt capacity:

```ts
interface RetentionLease {
  nodeId: string;
  consumerType: "decision" | "verification" | "subtask" | "receipt";
  consumerId: string;
  reason:
    | "material_support"
    | "exact_edit"
    | "pending_verification"
    | "dependency_contract"
    | "unresolved_conflict";
}
```

A valid lease makes a node eligible for the WorkingSet; it does not force that node into every PromptProjection. Releasing one consumer must not affect other consumers. A node leaves active attention when its last valid lease is removed, while its source or artifact reference remains recoverable. Orphaned leases are invalid state and must be detected rather than retaining evidence forever.

The first lease implementation remains conservative: all leases owned by a decision survive through `committed` and `awaiting_verification`; only `closed` releases that decision's leases. Other consumers remain untouched. Later evidence may justify earlier release of specific exact-edit or acquisition leases, but that optimization is outside the first slice. Automatic expiry cannot enter production until deterministic coverage proves shared consumers, last-consumer release, retention through verification, invalidation and absence of orphan retention.

The experimental implementation now lives in [`navBrainRetentionLeaseHarness.ts`](../../src/test/navBrainRetentionLeaseHarness.ts). It maintains registered observation/claim nodes, discriminated decision/verification/subtask/receipt consumers, explicit reasons and an auditable transition log. The registry never promotes a decision status: it synchronizes a minimal `DecisionState` snapshot produced by the authoritative reducer and reacts to `closed`. Decision leases survive `committed` and `awaiting_verification`; closure removes only that decision's leases. Explicit release is available only for non-decision consumers. A node is active only when at least one lease names an existing node and active consumer. Audit reports unknown-node, unknown-consumer and inactive-consumer orphans and excludes them from active attention. Removing the last lease leaves the node registered and recoverable.

Six deterministic regressions prove shared decision consumers, partial release, last-consumer eviction, retention through verification, independent verifier lifetime, orphan exclusion, inactive-consumer rejection and terminal decision behavior. This slice is still test-only and does not yet construct a WorkingSet or alter AgentRuntime prompts.

## Decision Checkpoints And Receipts

A closed decision produces a compact historical consequence:

```text
DecisionState (mutable)
  -> committed action/conclusion
  -> required verification
  -> DecisionCheckpoint (immutable payload)
```

The checkpoint carries the outcome, supported claims, bounded per-source summaries, source identities/versions, verification consequence and remaining uncertainties. It excludes provider reasoning, consumed locators, raw tool transcripts and literal source unless a separately authorized artifact reference is required. If a supporting source later changes, the immutable historical payload remains, while a separate current-validity assessment becomes `needs_revalidation` and blocks unsupported projection.

`DecisionCheckpoint` and `SubtaskReceipt` are not synonyms. A checkpoint is internal epistemic consolidation. A receipt is a bounded consequence exported across a task or run boundary. A checkpoint may supply selected data to a receipt, and a supported durable consequence may be explicitly promoted to ProjectMemory, but neither promotion is automatic.

The experimental [`navBrainDecisionCheckpointHarness.ts`](../../src/test/navBrainDecisionCheckpointHarness.ts) implements the lifecycle-driven form independently from the older benchmark-specific envelope. Its reducer wrapper emits a checkpoint only when the authoritative `DecisionState` transition enters `closed`; direct construction rejects non-terminal, insufficient, non-closable, pending-recovery or transitionless aggregates. The schema is deterministic and deeply frozen. It retains the decision objective, committed outcome, satisfied/waived requirements, only the supports cited by that outcome, exact observation/reference/range/sourceVersion provenance, bounded derived summaries, execution and verification consequences, the closing event and optional unresolved uncertainty. It contains no literal source, provider reasoning, locator packet, tool transcript or complete transition history.

Historical validity and current validity are separate objects. The checkpoint records what was valid at closure and never changes. A current-source assessment compares stable reference identity, path and source version, then reports `current` or `needs_revalidation`, marks whether projection is permitted, identifies observations and supports affected by changed/missing sources and emits a bounded seed for a new revalidation decision. It does not reopen or mutate the closed aggregate. Nine deterministic regressions cover rejection before closure, exact transition-time emission, outcome-support filtering, versioned provenance, execution/verification consequences, summary bounds, remaining uncertainty, deep immutability and current/changed/missing assessments. The full suite now passes 553 tests; production remains unchanged.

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

The experimental [`navBrainWorkingSetHarness.ts`](../../src/test/navBrainWorkingSetHarness.ts) now builds a pure derived view over the lease registry. It reports stored nodes, deduplicated working nodes, valid lease identities, consumer identities, retention reasons and orphan identities. It copies or promotes no evidence and owns no lifecycle state. A separate accounting function accepts an externally chosen projected subset only when every id is unique and already belongs to the WorkingSet. This records `stored`, `working` and `projected` counts without deciding representation, ordering or prompt text; those remain the next PromptProjection gate.

Five deterministic regressions prove three-layer accounting, shared-node deduplication with consumer preservation, orphan exclusion, WorkingSet shrinkage after closure without storage deletion, and rejection of inactive or duplicate projected nodes.

The measured [`navBrainPromptProjectionHarness.ts`](../../src/test/navBrainPromptProjectionHarness.ts) now implements that next boundary without changing production. Each call names one active consumer and one purpose: `assess`, `acquire`, `act` or `verify`. The projector selects only nodes retained for that consumer, then closes any selected claim over its active observation supports so compact claims cannot lose provenance. Claims render as supported claims; observations render as source-bound summaries during assessment/action, stable recovery references during acquisition, or bounded literal evidence only when an `exact_edit` or `pending_verification` lease and an explicit literal request establish a current need. Unrelated state from another decision cannot block or enter the projection.

Projection fails closed for stale/needs-revalidation state, malformed observations, unsupported claims, inactive consumers, unauthorized literal requests and character-budget overflow. Provider reasoning, consumed locators and obsolete tool turns have no rendering path. Unneeded literal evidence also stays out, while the projector reports their excluded character counts for audit. Prompt output is decomposed into stable fragments so a sequence of calls measures exact total, unique and replayed serialized characters rather than inferring savings from node counts. Six deterministic regressions cover consumer isolation and provenance closure, forbidden-state omission, literal gating, open-gap/recovery-reference rendering, validity/support/budget rejection and exact replay accounting. Together with the prior gates, the complete suite now passes 526 tests. This establishes a deterministic measured boundary, not provider-token savings or AgentRuntime adoption.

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

The later `navbrain-dense-sparse-matrix-v1` closes that separate sparse-regime gate without changing the dense controls. Each of four task families exposed 15 current locators with exactly two privately required material sources at scattered ranks. Both targets passed 12/12 raw and 12/12 checkpoint branches with complete provenance and discipline. DeepSeek acquired a median 20.0% of candidates, then reduced checkpoint follow-up input 59.7% and acquisition-inclusive input 25.4%. Z.AI acquired 13.3%, then reduced them 65.8% and 29.8%. Both sparse targets measured 73.1% fewer initial serialized characters for locators than the same 15 full snippets; this is intentionally not called a provider-token saving. Three Z.AI cells needed one recovery and were individually more expensive than raw replay, confirming that literal reactivation must remain exceptional and costed. These results unblock an adaptive representation policy; they do not themselves define it or authorize production integration.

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
13. `GapSignal` is not `MaterialGap`; lexical absence starts with undetermined materiality.
14. `Observation` is not `DecisionSupport`; reading evidence does not resolve a gap by itself.
15. `SufficiencyAssessment` is not `ClosureAssessment`; commitment does not imply execution, verification or lease release.
16. Only the deterministic reducer changes `DecisionState.status`; model output proposes events and meaning, never its own authority.
17. Biological analogies do not create implementation requirements without a measurable hypothesis.

## Relationship To Selective-Context v3

The v3 A/B/C protocol remains frozen. It measures the three context-delivery policies under the current replay and retention behavior. This architecture is a consequence of the calibration diagnosis, not a change to the experiment.

No NavNeuron, epistemic node, edge, invalidation or prompt-projection behavior may be introduced into the 27-cell v3 comparison. Behavioral implementation requires a new protocol version, calibration and comparison; v3 attempts cannot be reused as v4 results.

## NavBrain Freshness Prerequisite

Persisted retrieval state is not automatically current evidence. The [NavBrain bootstrap reconciliation contract](context-pipeline.md#navbrain--bootstrap-reconciliation-contract) now has an implemented, deterministically tested foundation increment: verify the observed on-disk source set, distinguish unknown/reconciling/reconciled/dirty/failed state, detect concurrent changes and preserve compatible vectors on unchanged reopening. The [installed reopening smoke](../diagnostics/installed-vsix-smoke-2026-09-19.md#navbrain-bootstrap-reopening--2009) confirmed offline-change reconciliation and unchanged-reopen idempotence. This delivers source freshness, not NavNeuron or epistemic invalidation.

A minimal NavNeuron needs source identity/version, observations, provenance and versioned change/invalidation events. It does not require complete AST/LSP structural relationships or associative discovery. Source-version changes revoke support and require revalidation; they do not establish that a claim is false. Reconciliation metadata and future source events must not be mistaken for an implemented EpistemicGraph.

Keep this foundation work independent of the lexical-only v3 experiment. Incremental vector reuse follows bootstrap reconciliation separately; structural discovery and the epistemic implementation sequence below remain distinct workstreams.

## Decision-Scoped Experimental Development Sequence

The locator and lifetime experiments have already established the empirical foundation: compact locator representation, correct bounded acquisition, support-aware checkpoint projection and positive cross-model retention economics. The remaining work must proceed through the following gates; a later layer does not enter production merely because its types exist.

Current progress: stages 1 through 9 are complete in the experimental harness. The reducer owns lifecycle authority; acquisition, support and provenance remain deterministic gates; and the cross-model forced-gap batches pass 3/3. Leases and WorkingSet derive attention from active consumers; PromptProjection selects a bounded provider-facing representation and measures replay; lifecycle closure emits a deeply immutable DecisionCheckpoint whose historical truth is separate from current-source validity; ActivationSession composes concurrent decisions, shared evidence, budgets, projection accounting and invalidation for one bounded run; and the minimum Executive Controller now selects an auditable category without taking runtime authority. Sixty focused decision/lifetime/attention/projection/checkpoint/session/controller/matrix regressions and the full 553-test suite pass. Stage 10 is active: the sparse protocol is frozen offline, while its separate DeepSeek and Z.AI live batches remain pending.

`navbrain-dense-sparse-matrix-v1` does not rewrite the passing dense v2 evidence. It adds a separate sparse regime with four equivalent tasks, 15 versioned locators per task, exactly two material sources and required ranks deliberately distributed outside a trivial top-k prefix. The public packet contains candidate paths, versions and query signals only. Required sources and assertions remain in the private evaluator loaded by the Extension Host after manifest validation. The checkpoint fork is shared with v2 but carries the matrix protocol identity through checkpoint and result; runtime, fixture, initial context, source set and workspace are hash-bound. Selectivity is measured by acquired-candidate ratio and locator-versus-full-snippet characters; retention remains the paired raw-replay-versus-checkpoint-plus-recovery token/character comparison after the same acquisition. Neither metric may substitute for the other.

1. **Minimum `DecisionState` in the harness -- implemented.** Identity, question, lifecycle status, supports, gaps, source validity, required contracts and structured sufficiency now have a deterministic reducer and transition trace.
2. **Typed `MaterialGap` and `SufficiencyAssessment` -- implemented.** Lexical detection remains one signal; mandatory and optional gaps, missing contracts, critical conflicts, stale support, support coverage and closure state are separately inspectable without numeric confidence.
3. **Forced-gap live gate -- complete on both targets.** Public/private manifests, exact projection hashes, capped two-call execution, post-response evaluation and three-repetition summaries are implemented. On commit `68dea16`, Z.AI and DeepSeek independently completed 3/3 through `open -> gap -> bounded recovery -> versioned observation -> support update -> sufficient -> grounded decision -> verification -> closed`, without evaluator-only requirements entering model input. All quality, exact-recovery, provenance, lifecycle, workspace and token gates passed.
4. **Experimental `RetentionLease` -- implemented.** Observation and claim nodes can be retained by explicit decision, verification, subtask or receipt consumers. Decision snapshots are synchronized from the authoritative reducer; leases survive commitment/verification and release only at closure. Shared consumers, partial release, last-consumer eviction, verifier independence and orphan exclusion have deterministic coverage.
5. **Decision-oriented WorkingSet -- implemented.** Active membership is derived only from valid leases; shared nodes are deduplicated without losing consumer/reason metadata; orphans are excluded; and closure updates attention without deleting recoverable storage. Stored, working and externally declared projected subsets are reported independently.
6. **PromptProjection boundary -- implemented.** Render only the representation needed by the current inference: supported claim, source-bound summary, provenance, open gaps and recovery references. Consumer-scoped selection prevents unrelated decisions from entering the call. Literal source requires an explicit current edit/verification need; consumed locators, raw tool turns and provider reasoning remain excluded. Hard character budgets and fragment-level unique/replayed accounting make the boundary measurable.
7. **Lifecycle-driven `DecisionCheckpoint` and invalidation -- implemented.** The authoritative closing transition emits a compact deeply frozen historical payload. Current-source assessment is separate, blocks stale/missing projection, identifies affected supports and seeds a new revalidation decision without mutating closed history.
8. **Complete experimental `ActivationSession` -- implemented.** Decisions, observations, claims, minimum typed edges, gaps, leases, WorkingSet, projections, checkpoints and budgets now coexist in one bounded in-memory session. Shared evidence remains decision-scoped at projection, closures release consumers independently, invalidation propagates to active decisions and checkpoint freshness, and session teardown preserves only explicitly promoted checkpoints.
9. **Minimum executive controller -- implemented.** The pure decision-scoped policy selects `recover | verify | act | ask_user | answer_with_uncertainty | stop`, records typed reasons and budget/candidate audits, stops investigation at structured sufficiency, separates action from approval and verification from closure, and has no state, tool, permission or truth authority.
10. **Dense x sparse matrix.** Compare raw replay and checkpoint/lifetime under dense evidence, then repeat under 10--20 candidates with only 1--3 material sources. Attribute selectivity and retention gains independently.
11. **Adaptive evidence policy.** Use measured results to choose among snippet, locator, supported claim, literal recovery and checkpoint projection. Do not encode an intuition-only universal policy.
12. **Minimum production NavNeuron.** Integrate only the demonstrated run-scoped contracts into AgentRuntime: `ActivationSession`, `DecisionState`, observations/claims, provenance, validity, leases and projection. Keep multi-hop association, structural graph expansion, procedural memory and sophisticated salience outside this slice.

Component telemetry, effective-prompt budget parity and preservation of one cognitive turn across multiple operational tool calls remain runtime prerequisites and may proceed in parallel. They must be complete before production adoption can claim that measured WorkingSet and PromptProjection budgets match provider-visible requests.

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
- deterministic tests reject invalid `DecisionState` transitions and prevent sufficiency with mandatory gaps or stale required support;
- provider output cannot assign lifecycle status directly;
- lexical detection creates an undetermined signal before policy can create a material gap;
- recovery creates a versioned observation but cannot satisfy a gap without an explicit linked `DecisionSupport`;
- pending execution or verification can coexist with epistemic sufficiency but prevents closure and first-slice lease release;
- two decisions can share evidence without closing or evicting each other;
- live forced-gap runs complete on DeepSeek and Z.AI without private evaluator knowledge entering runtime input;
- stored, working and projected nodes plus tokens, latency, tool calls, recoveries, rereads, replay and cost per correct decision are reported separately;
- production integration remains blocked until the adaptive evidence policy is derived from the completed dense/sparse matrix and passes its own gates.

## Non-Goals

- Model human neurobiology literally.
- Build a universal knowledge graph before measured needs exist.
- Replace repository files as the source of truth.
- Treat embeddings, summaries or model confidence as verification.
- Persist every search hit, thought, tool output or failed branch.
- Modify the frozen v3 experiment.
