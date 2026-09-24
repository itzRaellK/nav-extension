# Adaptive Evidence Policy

Status: accepted experimental design; live adaptive, recovery pre-gate, default-off runtime projection and provider-aware continuation economics gates complete
Updated: 2026-09-24

## Purpose

Define the next experimental gate after the completed dense x sparse matrix: choose among `snippet`, `locator`, supported `claim`, literal recovery and `checkpoint` without weakening quality, provenance, freshness or runtime safety.

The first policy is intentionally conservative. It prevents demonstrated waste before attempting a general Value-of-Information optimizer.

## Current Implementation Slice

The first deterministic slice exists in [`navBrainAdaptiveEvidencePolicyHarness.ts`](../../src/test/navBrainAdaptiveEvidencePolicyHarness.ts). It remains test-only and composes the existing run-scoped `ActivationSession`; it does not alter Chat, Agent, Shadow, NavBrain search or provider transport.

Subsequent gates carried the policy lesson into controlled runtime integration without making it a broad production default: recovery pre-gating, default-off AgentRuntime projection, bounded commit turns, continuation projection, deterministic admission/fallback and provider-aware economic fallback have all passed. Those runtime slices project confirmed evidence and can deny projection economically after epistemic admission, but they are still narrower than a production NavNeuron or a general adaptive representation policy for every task.

`createNavBrainAdaptiveEvidencePolicyInput(...)` constructs and deeply freezes a schema-versioned DTO from public session state only. The current schema contains:

- decision identity/status, recomputed structured sufficiency and checkpoint freshness;
- one literal-recovery proposal with an explicit blocker target and requested reference identities;
- reference authorization/currentness derived from the authoritative decision and session source map;
- public retrieval/selectivity signals;
- task kind, risk, reversibility and explicit literal need;
- remaining recovery/session budgets;
- a versioned provider/model cost profile containing only economic estimates.

The validator rejects unexpected fields at every policy-owned envelope boundary. In particular, a top-level private `evaluator`, gold answer or other undeclared field cannot enter through the typed policy contract. The selector returns a deeply frozen recommendation with an explicit authority declaration: advisory only, evaluator-free, no tool execution, no state mutation, no permission grant and no truth authority.

The schema-v3 selector emits `allow | narrow | deny`. Narrowing does not guess from evaluator truth or unread contents. The input can carry public recovery options whose contract is limited to a target identity, reference identities, categorical `complete | partial | none` coverage and an estimated projected-character cost. The selector considers only `complete` options for the exact current blocker, only references already contained in the model's request, only current authorized references and only options within the remaining projection budget. It then sorts deterministically by reference count, projected characters and stable option id. The completed no-waste rules are:

- deny when recovery/session budget is exhausted;
- deny unknown, unauthorized or non-current references;
- deny evidence declared unlikely to change the decision;
- deny a proposal that does not target an inspectable current blocker;
- deny cautious recovery when structured sufficiency and a fresh checkpoint already exist;
- allow a current authorized reference for a named mandatory gap, missing required contract, critical conflict or stale support;
- allow a current literal read for an explicit exact-edit or verification need;
- narrow a multi-reference proposal only when a strictly smaller public option completely covers the same blocker;
- reject a multi-reference request when no public complete option can establish a safe smallest set;
- after one recovery, require both a still-open blocker and `required` expected impact before paying for another.

Provider cost travels with the recommendation for audit, but does not change sufficiency. Deterministic regressions prove that cheap and expensive provider profiles produce the same epistemic result. Eleven focused policy regressions cover the contract, conservative denial, smallest-set narrowing and second-recovery boundary. Three additional controlled-replay regressions cover the frozen negative Z.AI cells, evaluator disagreement and rejection of evaluator leakage.

## Controlled Replay Result

`navbrain-adaptive-recovery-replay-v1` replays the three recorded negative cells from `main-matrix-zai-20260922-v3` without calling a provider. The public fixture contains the recorded proposal, public DecisionState/sufficiency, authorized current references, public recovery options, recorded answer/provenance and measured usage. Expected disposition, selected references, semantic assertions and required citation paths remain in a separate evaluator fixture. The harness computes every policy recommendation before validating or applying that evaluator.

| Cell | Recorded request | Policy result | Literal characters withheld |
| --- | --- | --- | ---: |
| AuthResult repetition 1 | `authTypes.ts` + `authService.ts` | `narrow` to `authService.ts` | 635 |
| Checkout repetition 1 | `featureFlags.ts` + `checkoutFlow.ts` | `deny`; retain checkpoint | 1,359 |
| Checkout repetition 3 | `featureFlags.ts` | `deny`; retain checkpoint | 683 |

The replay passed 3/3 expected dispositions, selected-reference sets, recorded-answer semantic assertions, required provenance and current-source discipline. It selected one reference, suppressed four and withheld 2,677 literal characters. The two denied checkout reads would have avoided two complete recorded recovery calls: 19,943 serialized request characters, 4,479 input tokens, 1,151 output tokens, 380 reasoning tokens and 27,396 ms of provider time. The narrowed AuthResult cell withholds 635 literal characters but is not credited with avoiding its call because one recovery remains necessary.

These are deterministic counterfactual savings over recorded usage, not a new provider measurement. The recorded accepted answers still satisfy the frozen evaluator, but this replay cannot prove which answer or usage a model would produce after denial/narrowing. That claim remains reserved for the frozen live adaptive comparison. No Chat, Agent, Shadow, NavBrain search or provider path changed.

## Evidence Baseline

The frozen controls and sparse batches passed complete quality and provenance gates:

| Regime | Target | Median acquisition | Follow-up input reduction | Acquisition-inclusive input reduction |
| --- | --- | --- | --- | --- |
| Dense | DeepSeek | not a selectivity gate | 44.7% | 20.9% |
| Dense | Z.AI | not a selectivity gate | 55.2% | 28.5% |
| Sparse | DeepSeek | 20.0% of 15 | 59.7% | 25.4% |
| Sparse | Z.AI | 13.3% of 15 | 65.8% | 29.8% |

The sparse locator packet was 73.1% smaller by serialized characters than the same 15 full snippets. This is a representation baseline, not a live provider-token comparison against a full-snippet arm.

The result separates two mechanisms:

```text
selectivity = evidence never activated
retention   = acquired evidence no longer replayed literally
```

Dense evidence proves that compact retention is useful even when most candidates matter. Sparse evidence proves that models can activate only two or three of 15 candidates and still preserve quality. The difference between dense and sparse medians is not treated as a pure causal estimate because candidate pools, runtime revisions and stochastic provider behavior differ.

## Observed Selection Behavior

DeepSeek acquired three candidates in 10/12 sparse cells and exactly two in 2/12. Its ten evaluator-nonmaterial third reads were semantically adjacent rather than random:

- `src/auth/authTypes.ts` in three LoginForm cells;
- `src/orders/checkoutFlow.ts` in three order-receipt cells;
- `src/ui/LoginForm.tsx` in two AuthResult cells;
- `docs/domain-overview.md` in two checkout cells.

Z.AI acquired exactly two candidates in 7/12 cells and three in 5/12. The candidate order, source versions, task and fixture were frozen across repetitions and providers. The model selected reads; the ranker did not automatically acquire them. Provider reasoning is not persisted, so the evidence supports `evaluator-nonmaterial but semantically plausible`, not a claim about internal intent.

## Recovery Taxonomy

Recovery is both an epistemic operation and an economic decision. The policy distinguishes:

1. **Necessary and precise:** a mandatory gap exists and the smallest authorized current reference can resolve it.
2. **Necessary but over-broad:** a real gap exists, but the model requests more references than the gap needs.
3. **Cautious:** structured state is already sufficient, current and conflict-free, but the model requests literal confirmation.

The final Z.AI sparse batch contained all relevant failure shapes:

| Cell | Public support gap | Recovery | Classification |
| --- | --- | --- | --- |
| AuthResult repetition 1 | `requiresSecondFactor` | `authTypes.ts` + `authService.ts` | Necessary, but broader than needed; service behavior was missing while the type fact was already supported. |
| Checkout repetition 1 | none | `featureFlags.ts` + `checkoutFlow.ts` | Cautious; the checkpoint already contained the strict comparison and shipping-mode consequence. |
| Checkout repetition 3 | none | `featureFlags.ts` | Cautious; the checkpoint already contained the exact boundary rule. |

The private evaluator required no recovery path in these cells. The AuthResult recovery was justified entirely by the public uncovered-identifier rule. The checkout recoveries were voluntary model choices.

## Economic Evidence

All three Z.AI recovery cells remained correct but became more expensive than raw replay:

| Cell | Follow-up input delta | Acquisition-inclusive delta | Raw vs compact latency | Raw vs compact reasoning |
| --- | --- | --- | --- | --- |
| AuthResult repetition 1 | +2.3% | +1.0% | 10.6s vs 27.0s | 92 vs 810 |
| Checkout repetition 1 | +8.6% | +4.0% | 16.0s vs 47.4s | 205 vs 1,137 |
| Checkout repetition 3 | +1.4% | +0.6% | 10.3s vs 28.5s | 131 vs 855 |

At sparse-batch median, DeepSeek raw replay and checkpoint each used one follow-up call; provider duration was 1.84s versus 1.82s and output was 260.5 versus 298.5 tokens. DeepSeek did not report a separate reasoning-token count. Z.AI raw replay used one call with median 12.58s, 505.5 output tokens and 175 reasoning tokens. Z.AI checkpoint plus recovery had a median of one call, but three cells used two; median provider duration was 28.89s, output was 1,452 and reasoning was 1,075.

Input reduction is therefore necessary but insufficient. The policy must report input, output, reasoning when available, calls, latency, recovery/reread count and correctness. A single universal scalar is not required. Quality, provenance, freshness and safety remain hard gates; economic measurements are compared only among candidates that pass them.

## Authority Boundary

The model may propose:

- a candidate read;
- a material gap;
- a literal recovery;
- a supported claim or outcome.

The deterministic policy may allow, narrow or reject the proposed acquisition. It does not determine repository truth and does not alter the authoritative DecisionState reducer.

```text
model:      "I want to reread featureFlags.ts"
controller: "no material blocker remains; current support is sufficient;
             the expected value does not justify another call"
```

Sufficiency, provenance and validity are provider-independent invariants. Provider awareness is restricted to economic and operational policy.

## System-One-Shaped Control Insight

External discussion around System-One-style typed decision models, including Jev, is useful here as an architectural analogy rather than as a dependency, benchmark or vendor claim. The relevant lesson is not that Nav should adopt a specific model. The lesson is that a coding agent may need two different classes of intelligence:

```text
open reasoning:
  understand code, infer behavior, explain, design and edit

bounded control:
  choose among typed options such as allow | narrow | deny,
  stop | recover | verify | act, retain | release, cheap | expensive
```

The completed adaptive-policy gates already follow this split. The provider can interpret evidence and propose a recovery, but the controller receives structured public state and applies typed deterministic policy. This prevents a generative model from turning "I would like to confirm" into automatic literal evidence delivery or an extra provider turn.

Future work may test whether some frequent microdecisions should be handled by a cheaper typed classifier/router or a deterministic rule before involving a large generative model. Candidate decisions include:

- whether a recovery proposal has enough expected value to pay for;
- which public option is the smallest current source set for a named blocker;
- whether a gap is still material after support changes;
- whether to continue acquisition, verify, answer with uncertainty or stop;
- whether retained evidence still has an active consumer;
- whether to escalate from a compact controller decision to open model reasoning.

Typed output is not truth authority. A bounded probabilistic decision can still choose the wrong option. Therefore any System-One-shaped component must remain advisory unless its output is independently accepted by Nav's existing deterministic contracts: source validity, provenance, sufficiency, permission, verification and reducer-controlled lifecycle transitions.

This reframes the remaining Z.AI compact-checkpoint tax. Step 13 removed unnecessary evidence delivery, but compact prompts can still increase output, hidden reasoning and latency. The first Step 14 no-provider prompt-diff smoke now proves the effective Native and JSON requests omit consumed literal replay and carry checkpoint provenance as intended. The remaining integration smoke must measure the cost of cognitive negotiation itself, not only the amount of literal context removed. The Step 14 boundary remains unchanged: prompt/context projection first, no production enablement before runtime/provider reasoning/output/latency and safety invariants are measured.

## Allowed Policy Inputs

Only state available to the real runtime before private evaluation may enter the policy.

### Retrieval and representation

- candidate count;
- public rank, lexical/semantic/structural signals and score distribution when available;
- locator characters or estimated tokens;
- estimated bounded-snippet characters or tokens;
- current projected characters and representation kind;
- whether exact literal syntax is required by the public objective.

Candidate count alone is not a complete uncertainty signal. A future real ranker may expose a score distribution or categorical relevance bands such as `materially likely`, `plausibly related` and `low signal`. Such signals affect attention only; they never grant authority.

### Epistemic state

- active support coverage and required-contract status;
- mandatory and optional material-gap counts;
- unresolved critical conflicts;
- source validity and checkpoint freshness;
- current support and recovery-reference identities;
- whether the decision is already deterministically sufficient.

### Cost and budget

- recovery count and remaining recovery budget;
- estimated number of additional calls/transitions;
- estimated input, output, reasoning and latency cost from a versioned provider profile;
- remaining projection, character and checkpoint budgets;
- cached-input behavior when exposed by the provider.

### Decision and runtime policy

- read-only answer versus mutation;
- decision risk and reversibility;
- permission state;
- verification requirement and availability;
- provider/model capability profile, context/output ceilings and supported tool mode.

## Forbidden Policy Inputs

The policy must not receive:

- evaluator-only required paths, required recovery paths or semantic assertions;
- private material-source count or labels identifying the correct candidate;
- a gold answer or future pass/fail result;
- literal contents of an unread source;
- hidden provider reasoning;
- task-specific provider shortcuts that weaken evidence requirements;
- model identity as a proxy for truth, authority or permission.

The frozen benchmark manifest may contain private measurement metadata outside model input. The adaptive runtime contract must construct its policy input separately and prove that none of that evaluator state crosses the boundary.

## Provider-Aware Economics

One cognitive architecture may use different versioned cost profiles:

```text
universal:
  sufficiency, provenance, validity, conflicts, permissions, verification

provider-aware:
  expected call cost, output/reasoning tendency, latency, cache behavior,
  context/output ceilings and recovery threshold
```

Provider awareness must be expressed through measured cost, not rules such as `Z.AI requires less evidence`. A provider with expensive second calls may require higher expected decision impact before recovery. This changes the acquisition threshold, never the evidence required for a supported decision.

The implemented schema-v3 contract separates a versioned provider profile from the estimate for the proposed recovery. A profile is bound to provider/model identity, source protocol, immutable batch ids, sample count, metric availability and `raw_followup_median_ceiling` thresholds. The estimate contains additional calls, input, cached input when actually reported, output, reasoning when reported and latency. Its audit result records the exact exceeded metrics and the input assessed as uncached.

Two profiles are frozen in `adaptive-provider-economic-profiles.json`:

| Profile | Public source | Material-recovery ceiling |
| --- | --- | --- |
| DeepSeek V4 Flash sparse v1 | 12-cell `main-matrix-deepseek-20260922-v2` | 1 call; output 261; latency 1,840 ms; absolute input, reasoning and cache thresholds unavailable |
| Z.AI GLM-5.3-Flash sparse-negative v1 | three negative cells from `main-matrix-zai-20260922-v3` | 1 call; uncached input 2,985; output 438; reasoning 131; latency 10,600 ms; cache unavailable |

Unavailable is never converted to zero. When cached-input telemetry is unavailable, the complete estimated input is assessed as uncached. When it is reported, only the reported cached portion is discounted. A `material` recovery must stay within every available profile ceiling. A mandatory blocker or exact edit/verification need is not denied by economics: exceeded metrics remain visible, but admission is `required_evidence` or `required_literal_need`. Thus provider economics can prevent optional investigation but cannot weaken or suppress required evidence.

## Conservative Policy V1

The first implementation should prevent known waste:

```text
if decision is sufficient
and mandatory gaps = 0
and critical conflicts = 0
and required supports are current
and checkpoint is fresh
then reject model-initiated recovery by default
```

Recovery may proceed when an inspectable blocker exists:

- mandatory gap with an authorized current reference;
- stale required support needing revalidation;
- unresolved critical conflict that the evidence can discriminate;
- exact current syntax required for an edit or mandatory verification;
- public required contract not covered by active support.

When recovery is justified:

1. choose the smallest reference set capable of resolving the named blocker;
2. narrow or reject an over-broad request;
3. require additional justification for a second recovery;
4. stop acquisition immediately after deterministic sufficiency;
5. preserve the model proposal and controller reason code for audit without retaining hidden reasoning.

This policy does not yet attempt a learned or numeric Value-of-Information function.

## Representation Choice

The initial policy should choose only among already-demonstrated forms:

| Public state | Default representation |
| --- | --- |
| Few candidates with concentrated relevance and likely shared need | bounded snippets |
| Many candidates with sparse or uncertain relevance | locators |
| Current supported fact without literal need | claim + provenance + recovery reference |
| Mandatory semantic gap or exact mutation/verification need | smallest current literal range |
| Closed current decision reused later | DecisionCheckpoint |
| Stale or missing required support | block projection and revalidate |

No representation bypasses provenance or freshness checks.

## Step 12 Experimental Gate

Implementation order:

1. [x] freeze a typed, evaluator-free `AdaptiveEvidencePolicyInput` and immutable recommendation;
2. [x] implement the conservative no-waste allow/deny rules deterministically;
3. [x] add narrowing for over-broad recovery and a stricter second-recovery gate;
4. [x] replay the three negative Z.AI cells: deny both checkout recoveries and narrow AuthResult to the smallest missing source;
5. [x] verify that the recorded accepted answers retain frozen semantic, provenance and current-source evaluator coverage; fresh counterfactual quality remains part of the live gate;
6. [x] add versioned provider cost profiles derived only from public telemetry;
7. [x] implement and freeze the offline live-comparison protocol boundary;
8. [x] run a frozen DeepSeek/Z.AI adaptive comparison with input, output, reasoning, calls, latency, recoveries, rereads and correctness;
9. [x] measure cognitive-cost control by pre-gating recovery tools away from already-sufficient checkpoint calls;
10. authorize minimum AgentRuntime integration only after documenting the remaining prompt/reasoning tax and carrying only the demonstrated contracts.

Required deterministic cases include sufficient/fresh denial, mandatory-gap allowance, over-broad narrowing, second-recovery rejection, stale-support revalidation, conflict-targeted recovery and exact-edit/verification literal need.

### Frozen live protocol boundary

`navbrain-adaptive-evidence-v1` reuses the exact sparse task families, 15-candidate orders, three counterbalanced repetitions, source identities and private evaluator semantics from `navbrain-dense-sparse-matrix-v1`. It changes only checkpoint recovery authority. Acquisition and raw replay remain unchanged controls. On the checkpoint branch the model may still propose `evidence.recoverSources`, but the test-only controller decides `allow | narrow | deny` before any literal source is delivered.

The controller constructs schema-v3 input only from the public checkpoint and proposal: uncovered decision identifiers, current authorized checkpoint references, candidate source versions/content already acquired during phase one, retrieval size, budgets and the manifest-bound provider economic profile. Evaluator required paths, assertions and gold outcomes are loaded separately and never enter policy selection. A denied proposal receives a compact tool observation instructing the model to answer from the sufficient checkpoint; a narrowed proposal receives only the selected current source. If a model attempts a terminal answer while a public material identifier gap is still open, the runner rejects that terminal turn and requests the required recovery within the same frozen branch-call budget. All such turns are charged in the live result.

DeepSeek then passed the frozen adaptive batch with 12/12 raw and checkpoint branches, 48 calls, 20.0% median acquisition ratio, -59.7% median follow-up input and -25.7% acquisition-inclusive input, with no recovery. Z.AI passed the revision-bound v12 batch with 12/12 raw and checkpoint branches, 49 calls, 13.3% median acquisition ratio, -66.7% median follow-up input and -29.9% acquisition-inclusive input. Its single recovery proposal was denied after sufficiency and remained correct, but still incurred a second checkpoint/recovery turn with high reasoning and latency. This closes Step 12 experimentally while preserving a distinct cognitive-cost problem.

### Step 13 Cognitive-Cost Gate

The next test-only gate moves one control point earlier. If a checkpoint branch has an adaptive controller, the public checkpoint is already sufficient and no uncovered identifiers remain, the harness can omit the recovery tool from the provider request instead of waiting for the model to request recovery and then denying it. This is exposed as `checkpointRecoveryToolMode: "disabled-when-sufficient"` and recorded per branch as `recoveryToolAvailability.offeredProviderCalls` and `disabledProviderCalls`.

The deterministic boundary is intentionally narrow:

- sufficient/fresh/no-gap checkpoint calls may hide recovery tools;
- public material gaps still expose recovery tools;
- the controller still owns `allow | narrow | deny` whenever a recovery proposal is possible;
- raw replay and acquisition remain unchanged controls;
- no production AgentRuntime path uses this until the remaining prompt/reasoning tax is explicitly accepted or reduced.

Two regressions cover the new boundary. The frozen `main-pregate-zai-20260923-v1` live comparison then passed 12/12 raw and checkpoint branches in 48 calls. All 12 sufficient checkpoint calls hid the recovery tool (`offeredProviderCalls=0`, `disabledProviderCalls=12`), no recovery phase ran, median follow-up input fell 75.0% and acquisition-inclusive input fell 34.1%. The former Z.AI v12 checkout r3 denial cell moved from 5 calls, 2,905 checkpoint+recovery input tokens and 48.5s provider time to 4 calls, 778 checkpoint input tokens and 34.5s provider time while preserving quality and provenance. The later AgentRuntime prompt-diff slice raises the complete suite to 588 tests.

The gate therefore proves that denied-recovery handshakes can be removed at the tool-availability boundary. It does not prove that compact checkpoints reduce every cost dimension for Z.AI. Median checkpoint reasoning/output/latency remain higher than raw replay in this batch (1,625.5 vs 154 reasoning tokens, 1,911.5 vs 482.5 output tokens and 39.4s vs 11.2s provider time). The remaining work is a PromptProjection/instruction/cognitive-cost problem, not a literal evidence-delivery problem.

## Acceptance Conditions

- evaluator-only state never enters the policy input;
- a sufficient, fresh and conflict-free checkpoint denies unneeded recovery;
- a mandatory gap permits only authorized current evidence that can resolve it;
- an over-broad request is narrowed or rejected deterministically;
- a second recovery requires a remaining blocker and sufficient budget/value;
- quality, provenance, freshness, permissions and verification do not regress;
- provider-aware thresholds affect cost only, not truth or sufficiency;
- telemetry reports input, output, reasoning availability, calls, latency, recoveries, rereads and correct-decision outcome;
- no production AgentRuntime path changes before this gate passes.

## Non-Goals

- learned routing or reinforcement learning;
- a universal numeric confidence score;
- provider-specific evidence standards;
- evaluator-aware candidate selection;
- multi-hop association or a persistent NavNeuron graph;
- production integration before the experimental gate passes.
