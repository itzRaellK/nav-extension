# Bounded Decision Turn

Status: fast-effort cognitive-cost gate passed; downstream runtime continuation and provider-aware economic gates passed; production remains controlled/default-off
Updated: 2026-09-24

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

## Compact Prompt Revision Result -- 2026-09-23

The second implementation kept the same default-off decision-turn contract and hard runtime boundary, but intentionally reduced the bounded prompt surface:

- the working-memory projection now emits one compact line: `BoundedDecisionTurn: COMMIT; FINAL only; evidence sufficient; no investigation.`;
- JSON/native system prompts no longer repeat the full decision objective, epistemic state block, stop condition or available empty tool list;
- the JSON payload no longer includes the full `decisionTurn` object;
- the user instruction changed from open next-action selection to a short commitment command;
- normal projection and production callers remain unchanged.

Deterministic validation still passed:

- `npm run check-types`;
- `npm run lint`;
- `npm run compile-tests`;
- `npm test` with 591 passing tests.

The live Extension Development Host smoke was rerun with three calls per provider:

```powershell
npm run test:agent:projection-smoke -- --targets=deepseek:deepseek-v4-flash --max-provider-calls=3 --max-output-tokens=1024 --timeout-ms=120000 --allow-unavailable-profile=true
npm run test:agent:projection-smoke -- --targets=zai:glm-5.3-flash --max-provider-calls=3 --max-output-tokens=4096 --timeout-ms=180000 --allow-unavailable-profile=true
```

Both providers passed quality/provenance and the bounded branch remained final-only with no investigative tools.

| Target | Branch | Request chars | Input tokens | Output tokens | Reasoning tokens | Elapsed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DeepSeek | raw | 8,321 | 2,140 | 66 | unavailable | 1,986 ms |
| DeepSeek | projection | 3,551 | 822 | 85 | unavailable | 1,266 ms |
| DeepSeek | boundedProjection v2 | 3,072 | 732 | 107 | unavailable | 1,214 ms |
| Z.AI/GLM | raw | 8,321 | 1,829 | 1,425 | 1,330 | 33,916 ms |
| Z.AI/GLM | projection | 3,551 | 732 | 518 | 398 | 5,080 ms |
| Z.AI/GLM | boundedProjection v2 | 3,072 | 644 | 588 | 434 | 13,674 ms |

DeepSeek now has the desired bounded-versus-projection direction on input and latency:

```text
boundedProjection v2 vs projection
request    -479 chars
input      -90 tokens
output     +22 tokens
latency    -52 ms
```

Z.AI also improved the bounded prompt economics versus the first wording on input and total tokens, but did not clear the cognitive-cost target:

```text
boundedProjection v2 vs projection
request    -479 chars
input      -88 tokens
output     +70 tokens
reasoning  +36 tokens
latency    +8,594 ms
```

Interpretation:

- shrinking the prompt fixed the obvious input-token regression;
- DeepSeek accepts the compact commit framing well in this smoke;
- Z.AI still spends more output, reasoning and latency than ordinary projection despite receiving fewer input tokens;
- the remaining tax is no longer evidence delivery or tool availability, but provider behavior around compact commit instructions and final-answer generation;
- production enablement remains blocked.

The next bounded-turn gate should focus on the output/reasoning side of the microtask, not on adding more evidence controls. Candidate directions are stricter structured final output, smaller completion caps for commit-only turns, or another prompt variant that removes even more explanatory affordance. Any such revision must be measured against normal projection before enabling it outside the experimental path.

## Fast-Effort Commit Result -- 2026-09-23

The third implementation kept the compact v2 prompt and changed the bounded commit branch from a prompt-only intervention into a small cognitive-control policy:

```text
commit-only bounded turn
        ->
latencyPreference: "fast"
```

For OpenAI-compatible GLM-5.3 models, `fast` maps to:

```json
{
  "reasoning_effort": "low"
}
```

The policy is applied through provider request defaults, so explicit user/profile request options still win. The smoke runner also gained experimental overrides:

```text
--reasoning-effort=low
--request-options-json='{"reasoning_effort":"low"}'
```

The final accepted smoke does not rely on a profile override. It leaves `raw` and normal `projection` at `latencyPreference: "balanced"` and uses `latencyPreference: "fast"` only for `boundedProjection`.

| Target | Branch | Preference | Request chars | Input | Output | Reasoning | Elapsed |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| DeepSeek | raw | balanced | 8,321 | 2,140 | 119 | unavailable | 2,060 ms |
| DeepSeek | projection | balanced | 3,551 | 822 | 152 | unavailable | 1,734 ms |
| DeepSeek | boundedProjection | fast | 3,068 | 732 | 137 | unavailable | 1,159 ms |
| Z.AI/GLM | raw | balanced | 8,321 | 1,829 | 1,042 | 915 | 36,347 ms |
| Z.AI/GLM | projection | balanced | 3,551 | 732 | 556 | 456 | 13,766 ms |
| Z.AI/GLM | boundedProjection | fast | 3,068 | 644 | 71 | 0 | 3,654 ms |

Bounded versus normal projection:

| Target | Input | Output | Reasoning | Latency |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek | -90 | -15 | unavailable | -575 ms |
| Z.AI/GLM | -88 | -485 | -456 | -10,112 ms |

Interpretation:

- the hard runtime boundary remains intact;
- compact prompt/input savings remain intact;
- `latencyPreference: "fast"` removes the Z.AI reasoning/output/latency tax in this smoke;
- DeepSeek also improves versus normal projection;
- quality/provenance assertions passed on both targets;
- production callers still do not enable `contextProjection` or bounded commit turns by default.

This closes the experimental cognitive-cost gate for the synthetic sufficient-checkpoint smoke. The remaining production question is controlled enablement of the already default-off projection/commit path in real AgentRuntime tasks, not more proof that the synthetic bounded turn can be economical.

## Real AgentRuntime Branch Smoke -- 2026-09-23

The next controlled slice extended the Development Host smoke with a fourth branch:

```text
runtimeBoundedProjection
  -> AgentRuntime.run()
  -> AgentRuntimeContextProjection
  -> BoundedDecisionTurn admission
  -> tool surface filtered to []
  -> createAgentTurnDriver(...)
  -> real configured provider
```

This branch is still synthetic evidence, but it no longer bypasses `AgentRuntime.run()`. A fake `workspace.readFile` tool is registered in the runtime and the smoke fails if the provider request receives any tool definition or if the runtime executes a tool. The first attempt intentionally exposed a useful contract edge: a checkpoint with `consumedStepIndexes: []` is not admissible, so the commit-only boundary does not activate and the provider still receives tools. After the checkpoint declared a consumed evidence index, the same smoke passed.

Final measured run:

| Target | Branch | Preference | Request chars | Input | Output | Reasoning | Elapsed |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| DeepSeek | raw | balanced | 8,321 | 2,140 | 112 | unavailable | 1,538 ms |
| DeepSeek | projection | balanced | 3,551 | 822 | 107 | unavailable | 1,202 ms |
| DeepSeek | boundedProjection | fast | 3,068 | 732 | 98 | unavailable | 1,221 ms |
| DeepSeek | runtimeBoundedProjection | fast | 1,609 | 314 | 92 | unavailable | 1,370 ms |
| Z.AI/GLM | raw | balanced | 8,321 | 1,829 | 628 | 434 | 6,425 ms |
| Z.AI/GLM | projection | balanced | 3,551 | 732 | 458 | 344 | 4,241 ms |
| Z.AI/GLM | boundedProjection | fast | 3,068 | 644 | 90 | 0 | 1,790 ms |
| Z.AI/GLM | runtimeBoundedProjection | fast | 1,609 | 312 | 78 | 0 | 1,832 ms |

Runtime bounded versus normal projection:

| Target | Input | Output | Reasoning | Latency |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek | -508 | -15 | unavailable | +168 ms |
| Z.AI/GLM | -420 | -380 | -344 | -2,409 ms |

Interpretation:

- the commit-only admission gate works: incomplete checkpoints do not hide tools;
- once admitted, `AgentRuntime` removes investigative tools before the driver/provider call;
- `latencyPreference: "fast"` survives the real runtime path;
- quality/provenance assertions passed on both configured providers;
- artifacts still contain only hashes, usage and latency;
- this is controlled runtime proof with synthetic checkpoint evidence, not production enablement for arbitrary user tasks.

The downstream real-task enablement policy gate has now passed for the first narrow caller: conversation continuations may explicitly construct `contextProjection` from actual previous runtime evidence by path/sourceVersion, omit consumed raw literals, preserve ordinary tools and fall back to raw replay when admission fails. The later provider-aware economic gate also passed, adding `denied_economic` raw-replay fallback and `admitted_with_provider_preference` telemetry after epistemic admission. Broad/default production enablement remains intentionally off.
