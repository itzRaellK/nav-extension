# Bounded Decision Turn

Status: first implementation measured; primary economic gate not yet passed
Updated: 2026-09-23

## Purpose

`BoundedDecisionTurn` is the next AgentRuntime experiment after the default-off `contextProjection` smoke. The runtime smoke proved that compact checkpoint projection can materially reduce provider input in the real Extension Development Host path, but Z.AI/GLM still spent more output, reasoning and latency on the compact branch.

This gate targets that remaining cognitive-cost tax.

The hypothesis is:

```text
If the system has already determined that a decision is sufficient,
fresh and gap-free, the next provider call should not be framed as
open-ended investigation.

It should be framed as a bounded commitment turn:
evidence -> outcome -> stop.
```

The goal is not to control hidden reasoning directly. The goal is to reduce the action space and decision ambiguity that cause the model to deliberate about questions the deterministic runtime has already answered.

## Why Prompt Guidance Alone Is Insufficient

The current `contextProjection` wording already tells the model not to reacquire or re-explain covered evidence solely for reassurance. That helps, but the call still looks like a normal agent decision:

```text
Decide the next action for this agent state.
```

And the ordinary tool surface remains available unless another runtime rule removes it.

That means a model can still spend reasoning on:

- whether more evidence might be useful;
- whether a source should be rechecked;
- whether a closed requirement should be reconsidered;
- whether to explain the investigation history;
- whether another file could clarify the answer.

For a sufficient checkpoint, those questions are redundant cognitive work. The runtime has already assessed sufficiency, freshness and open gaps.

## Concept

`BoundedDecisionTurn` combines two controls.

First, a hard runtime boundary:

```text
commit phase + sufficient checkpoint
        ->
no investigative tools exposed for this turn
```

Second, an explicit cognitive frame:

```text
Decision phase:
COMMIT

Investigation:
complete

Evidence:
sufficient, fresh, no material gaps

Allowed action:
FINAL only
```

The important shift is that the prompt no longer asks the model to decide whether to investigate. It tells the model that the investigation phase has ended and this call belongs to the commitment phase.

## Proposed Contract

The first shape can live under `AgentRuntimeContextProjection` because this gate is specifically scoped to sufficient checkpoint projection:

```ts
interface AgentRuntimeContextProjection {
  enabled: boolean;
  checkpoint?: AgentRuntimeDecisionCheckpointProjection;
  maxProjectionChars?: number;
  decisionTurn?: AgentRuntimeDecisionTurnProjection;
}

interface AgentRuntimeDecisionTurnProjection {
  phase: "commit";
  objective: string;
  epistemicState: {
    sufficiency: "sufficient";
    freshness: "fresh";
    openMaterialGaps: 0;
    criticalConflicts: 0;
    requiredContracts: "satisfied";
  };
  allowedActions: ["final"];
  stopCondition: "grounded_decision_emitted";
  outputContract: "concise_grounded_decision";
}
```

The exact names can change during implementation, but the contract must preserve these invariants:

- the model may receive the state, but it does not decide the state;
- the runtime remains the authority for sufficiency and freshness;
- the model gets a single cognitive objective;
- the allowed action set is final-answer only;
- the output contract is intentionally small.

## Admission Conditions

The runtime may enter a commit-only bounded turn only when all of these are true:

- `contextProjection.enabled === true`;
- checkpoint exists;
- checkpoint status is `sufficient`;
- checkpoint freshness is `fresh`;
- checkpoint provenance is complete and current;
- material gap count is zero;
- critical conflict count is zero or unavailable because the current runtime slice does not yet model conflicts;
- ordinary projection validation passes;
- the caller explicitly requests the experimental bounded turn.

If any condition fails, the runtime must fall back to the existing behavior.

## Runtime Behavior

For the first experiment, a commit-only bounded turn should:

- omit investigative tools from the provider request;
- preserve no-provider and live smoke comparability with the existing raw/projection branches;
- preserve checkpoint summary and sourceVersion provenance;
- preserve retained observations that are not consumed by the checkpoint;
- keep production callers default-off;
- keep all mutation, permission, verification and undo authority unchanged.

For the first slice, the safest tool behavior is:

```text
commit-only turn
        ->
tools = []
```

This is deliberately narrower than a general production policy. It tests the effect of a final-only microtask in a synthetic bounded smoke, not a broad agent behavior.

## Prompt Frame

The projected turn should say something equivalent to:

```text
Decision state:
SUFFICIENT

Phase:
COMMIT

Objective:
Produce only the grounded decision.

Already established by the runtime:
- required support is satisfied;
- sources are current;
- no material gaps remain;
- no critical conflicts remain;
- additional evidence acquisition is not required.

Your task in this turn:
1. Use the supplied support.
2. Produce the decision.
3. Cite the supplied provenance.
4. Stop.

Do not:
- search for additional evidence;
- request additional files;
- reconsider whether more evidence is necessary;
- reopen resolved requirements;
- restate the investigation history;
- speculate about missing information not represented as an open gap.

Allowed action:
FINAL only.
```

For JSON-driver requests, the user payload should be framed as final-decision production rather than general next-action selection.

For native-driver requests, the system/user prompt should carry the same phase and allowed-action boundary while preserving native tool-history correctness for retained tool turns.

## Output Contract

The minimum test output should be small and auditable:

```json
{
  "outcome": "...",
  "support": [
    {
      "path": "src/auth.ts",
      "sourceVersion": "sha-auth-current"
    }
  ],
  "uncertainties": []
}
```

The output should not include:

- investigation history;
- alternative explorations;
- requests for more files;
- speculative missing context;
- long explanatory essays.

The final production-facing formatting can remain separate. This experiment is about provider cost and grounded decision shape.

## A/B Design

The first measurement should compare:

```text
A. Projection normal
   same checkpoint
   same retained evidence
   normal agent decision framing
   normal experimental tool surface

B. Bounded Decision Turn
   same checkpoint
   same retained evidence
   commit-only framing
   no investigative tools
   final-only output contract
```

Everything else should stay frozen:

- same synthetic evidence;
- same model profile;
- same VS Code Secret Storage path;
- same Extension Development Host smoke mechanism;
- same output cap unless the gate intentionally varies it;
- same report format plus new bounded-turn fields.

## Metrics

The primary Z.AI expectation is:

```text
input      roughly equal or lower
reasoning  lower
output     lower
latency    lower
calls      unchanged
quality    unchanged
provenance unchanged
```

The smoke report should capture at least:

- request characters;
- input tokens;
- output tokens;
- reasoning tokens when reported;
- elapsed provider time;
- provider call count;
- visible provenance assertions;
- response content hash;
- whether tools were offered;
- whether the bounded-turn contract was active.

DeepSeek may show little change because its compact branch is already relatively stable. The Z.AI result is the main diagnostic.

## Pass Gate

The deterministic gate passes when:

- commit-only activation is admitted only for sufficient/fresh/gap-free checkpoints;
- stale, unsupported, insufficient or gap-bearing checkpoints cannot enter commit-only mode;
- JSON prompt framing changes from open next-action selection to final decision production;
- native prompt framing carries the commit phase while preserving retained native tool-history requirements;
- commit-only requests expose no investigative tools in the smoke;
- ordinary projection mode remains unchanged.

The live gate passes when both configured targets:

- produce correct grounded decisions;
- cite required checkpoint provenance;
- retain the input-token savings of projection;
- do not add provider calls;
- show no safety or provenance regression.

For Z.AI specifically, the desired acceptance signal is materially lower reasoning/output/latency than the current compact checkpoint smoke.

## Non-Goals

This gate must not:

- introduce a production NavNeuron service;
- add a new model dependency;
- infer truth from the model;
- lower evidence or provenance requirements;
- hide ordinary tools outside the explicitly bounded test turn;
- change workspace mutation authority;
- bypass approvals, verification or undo;
- force or inspect hidden chain-of-thought;
- split one sufficient decision into multiple extra calls.

## Relationship To DecisionState

Conceptually, this is the runtime-facing version of a closed investigation phase:

```text
DecisionState sufficient
        ->
PromptProjection provides compact support
        ->
BoundedDecisionTurn commits the outcome
```

It is not a replacement for `DecisionState`, `SufficiencyAssessment` or `Executive Controller`. It consumes their result as an explicit phase signal for the provider call.

In other words:

```text
DecisionState answers:
"Do we know enough?"

BoundedDecisionTurn answers:
"Given that we know enough, how small can the final inference be?"
```

## Implementation Sequence

1. Add the experimental decision-turn contract to `AgentRuntimeContextProjection`.
2. Add a pure helper that admits commit-only mode only for sufficient/fresh/gap-free checkpoints.
3. Make JSON and native prompt builders render the commit phase and final-only stop condition.
4. Filter tools to `[]` only for the bounded commit smoke path.
5. Add deterministic prompt/tool-surface tests.
6. Extend the dev-host projection smoke to run normal projection versus bounded projection.
7. Run DeepSeek and Z.AI live smokes with explicit call caps.
8. Update this document and the discovery evaluation with measured results before considering production enablement.

## First Implementation Result -- 2026-09-23

The first implementation added the default-off decision-turn contract, deterministic admission helper, JSON/native commit-phase framing, runtime hard boundary (`tools = []`) for admitted commit-only turns, prompt/tool-surface regressions and a three-branch dev-host smoke:

```text
raw
projection
boundedProjection
```

The deterministic gate passed:

- sufficient/fresh/gap-free checkpoints can activate commit-only mode;
- insufficient checkpoints fall back to ordinary tool selection;
- JSON and native prompts carry `COMMIT`, `FINAL only` and grounded-decision stop framing;
- normal projection remains unchanged;
- the full suite passed 591 tests.

The live smoke passed quality/provenance on both configured cloud targets, but the primary Z.AI economic hypothesis did not pass in this first wording.

| Target | Branch | Input tokens | Output tokens | Reasoning tokens | Elapsed |
| --- | ---: | ---: | ---: | ---: | ---: |
| DeepSeek | raw | 2,140 | 151 | unavailable | 2,578 ms |
| DeepSeek | projection | 822 | 158 | unavailable | 1,465 ms |
| DeepSeek | boundedProjection | 1,020 | 134 | unavailable | 1,387 ms |
| Z.AI/GLM | raw | 1,829 | 528 | 340 | 15,493 ms |
| Z.AI/GLM | projection | 732 | 290 | 156 | 7,622 ms |
| Z.AI/GLM | boundedProjection | 918 | 528 | 340 | 12,226 ms |

DeepSeek showed the expected tradeoff shape: bounded projection added 198 input tokens versus normal projection, but reduced output by 24 tokens and latency by 78 ms.

Z.AI showed the opposite of the desired effect relative to normal projection:

```text
boundedProjection vs projection
input      +186
output     +238
reasoning  +184
latency    +4,604 ms
```

Interpretation:

- the hard runtime boundary is implemented;
- the explicit commit-phase wording is recognized and remains grounded;
- the first prompt frame appears too heavy for Z.AI and can cause it to re-enter a raw-like reasoning/output pattern;
- the gate should not be considered economically passed;
- the next revision should reduce the bounded prompt surface and/or add a smaller output contract before another live measurement.

