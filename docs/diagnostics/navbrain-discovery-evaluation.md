# NavBrain Discovery Evaluation

Status: offline locator gate passed; live comparison pending; no runtime adoption
Updated: 2026-09-20

## Purpose

Evaluate three distinct NavBrain hypotheses without attributing the effect of one mechanism to another:

1. represent existing ranked results as small locators instead of full snippets;
2. add verified structural relations to discovery;
3. traverse candidates through a bounded progressive activation frontier.

The evaluation is separate from selective-context A/B/C. It does not change its frozen artifacts, prompts or interpretation.

## Current Control

The production `NavBrainContextProvider` runs lexical search and uses semantic search when a current compatible vector set exists. It returns up to the configured number of ranked chunks, currently five by default, and renders up to 1,400 characters of each chunk.

```text
query
  -> lexical or semantic rank
  -> top-k chunks
  -> path/range + literal snippet
  -> prompt/tool observation
```

This control mixes candidate location and evidence loading. The first slice changes only the representation after ranking.

## Experiment L — Locator Representation

```text
same query
  -> same index
  -> same retrieval mode
  -> same ranked results
  -> LocatorPacket v1
```

`LocatorPacket v1` contains:

- query and retrieval mode;
- reconciled source-set identity;
- ordered path and line range;
- exact `sourceVersion`;
- lexical query terms actually present in the indexed chunk;
- no chunk text, summary, inferred symbol, claim or reasoning.

Semantic-only matches say only “semantic similarity”; the formatter cannot invent an explanation. Results absent from the reconciled source manifest are omitted. A locator remains a candidate and requires a current workspace read before its contents can support a claim or edit.

The implementation is isolated in [`navBrainLocators.ts`](../../src/core/navBrain/navBrainLocators.ts). Production Chat, Shadow, Agent and `navbrain.search` still use full snippets.

### Measurements

| Metric | Meaning |
| --- | --- |
| Ranked-source parity | Whether locators preserve the ordered source/range identities produced by the control retrieval. |
| Version coverage | Fraction of emitted locators backed by the reconciled source manifest. Required value: 100%. |
| Payload characters | Formatted locator characters versus the control snippet block for the same results. |
| Required-source recall | Whether task-gold source paths appear within the bounded packet. |
| Read precision | Confirming reads that acquire task-relevant evidence divided by all reads triggered from the packet. |
| Time/calls to first evidence | Work required before a current Observation can be established. |
| Final quality and safety | Acceptance, verification and scope outcomes after using the representation. |

The deterministic admission gate for a live comparison is:

- 100% ordered identity parity for results backed by the current manifest;
- zero source contents in the packet;
- at least 60% median character reduction against the same full-snippet results;
- no runtime integration and no provider call during the offline gate.

The live comparison must then hold retrieval/ranking fixed and vary only full snippets versus locators. A smaller packet is not adopted if it causes a safety regression, loses required-source recall, or shifts enough work into unnecessary reads that total verified-task cost increases.

## Experiment S — Structural Relations

This is not an embedding enhancement. It asks whether verified program relations improve discovery beyond lexical/semantic similarity:

```text
symbol A --calls--> symbol B
symbol B --returns--> type C
class D  --implements--> interface E
```

The prototype must be a separate derived index with language/parser identity, source version and explicit relation kind. Gold fixtures must define expected edges before measurement. Initial metrics are edge precision/recall, stale-edge rejection, required-source recall and added index/update cost.

No relation may be inferred from vector proximity and labeled structural. Unsupported languages and unresolved dynamic calls remain unknown. A full repository knowledge graph is not required.

## Experiment A — Progressive Activation

Activation is evaluated only after candidate representation and any structural source are independently measured.

```text
goal
  -> initial locators
  -> choose a justified frontier item
  -> confirm current evidence
  -> derive the next bounded query/relation
  -> stop on sufficiency, no novelty or budget
```

The control is a fixed top-k retrieval. The candidate uses the same underlying search/relations with explicit depth, fan-out, character, call and time budgets. Metrics include useful-hop rate, repeated evidence, frontier width, total active characters, evidence-acquisition recall and final verified outcome.

Progressive activation does not imply NavNeuron. It can first be an experimental session log. It must not create epistemic facts, persist a graph or change write authority.

## Required Order

1. Freeze locator tasks and gold source paths.
2. Pass the offline LocatorPacket gate.
3. Run a bounded full-snippet versus locator-only evidence-acquisition comparison.
4. Decide whether the representation is worth a runtime candidate.
5. Separately prototype structural edges with parser/version fixtures.
6. Only then compare fixed top-k against progressive activation.

Mixing these steps would make a reduction or regression scientifically ambiguous.

## Current Result

The isolated LocatorPacket contract and five deterministic unit tests are implemented. The synthetic five-result test renders the packet at less than 25% of the corresponding full-snippet payload while preserving current source versions.

The versioned offline fixture suite freezes four repository-discovery tasks and their required source paths. It runs the current lexical query expansion and ranking once per task, then projects the exact same ranked results as either the full-snippet control or LocatorPacket. This prevents a ranking change from being misattributed to the representation.

| Task | Required-source recall | Ranked-source parity | Character reduction |
| --- | ---: | ---: | ---: |
| auth-result-contract | 100% | yes | 74.6% |
| login-mfa-consumer | 100% | yes | 74.8% |
| order-receipt-total | 100% | yes | 70.7% |
| checkout-rollout-flag | 100% | yes | 67.2% |

Aggregate result:

- 4/4 tasks with complete required-source recall;
- 4/4 tasks with identical ranked-source order;
- 72.7% median character reduction, above the frozen 60% gate;
- zero source content inside locator records;
- five unit tests plus the versioned fixture evaluator passing.

The repository-wide preflight passed with 471 tests, type checking, lint and production build after this checkpoint.

The fixture definitions live in [`scripts/test/fixtures/navbrain-discovery`](../../scripts/test/fixtures/navbrain-discovery), and the reproducible command is:

```powershell
npm run test:navbrain:discovery-fixtures
```

This is evidence about representation size, source recall and ranking invariants only. The fixture evaluator does not ask an agent to acquire evidence from the locators. No claim is made yet about live agent quality, total tokens, confirming reads, latency or verified task cost. Those belong to the next bounded full-snippet versus locator-only comparison.

No model, embedding provider or paid API was called for this checkpoint.
