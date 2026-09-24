# NavBrain Discovery Evaluation

Status: Experiment E complete on Z.AI and DeepSeek; dense/sparse lifetime, adaptive policy, pre-gated recovery, default-off AgentRuntime projection and bounded fast commit-turn measured; production enablement still default-off
Updated: 2026-09-23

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

### Experiment E -- Evidence Acquisition

The live microbenchmark is now frozen as `navbrain-evidence-v1`. It uses the four existing tasks, two representations and three counterbalanced repetitions, for 24 cells:

| Variant | Initial representation | Evidence rule |
| --- | --- | --- |
| `full-snippets` | Ranked metadata plus current source text | Included text is available evidence; reading again is optional and measured. |
| `locators` | The same ordered path/range, source version and query signals, without source text | Metadata is orientation only. Required sources must be loaded through `evidence.readCandidates` before they count as acquired. |

Both variants within a batch receive the same question, model, system instruction, JSON answer contract, tool schema, candidate order and budgets. Each attempt permits at most three provider calls with a frozen 2,048-token output ceiling. The experimental read tool accepts only ranks from the frozen candidate set, returns current text plus `sourceVersion`, allows at most three ranks per call and five unique candidates per attempt, and performs no write. This isolates representation and selective loading; it does not evaluate open-ended repository discovery.

A batch has exactly one frozen target. The supported targets are `deepseek` (`deepseek-v4-flash`) and `zai` (`glm-5.3-flash` through the configured OpenAI-compatible Z.AI endpoint). Each target receives its own 24-cell batch and summary. Attempts from different targets must never share a batch ID or be pooled into the primary paired metrics; a second target is an independent replication, not extra repetitions of the first.

The explicitly prepared DeepSeek target may activate its otherwise disabled profile only inside the Extension Test Host. This exception is unavailable to production commands, does not rewrite `nav.models`, still requires the exact configured profile and Secret Storage key, and does not select a fallback model.

The runner preserves native assistant/reasoning replay for provider protocol correctness but does not persist reasoning. Its artifacts contain the structured answer, source/version citations, read ranks, hashes, elapsed time and provider size/usage telemetry. An apparently correct locator answer fails if it cites required files without first reading them. Unsupported paths, stale versions and any fixture mutation also fail.

Primary cost is cumulative provider `inputTokens` across the whole attempt. Cumulative serialized request characters are a separate structural proxy and are never substituted for missing usage. Additional metrics are:

- initial packet characters;
- provider calls and elapsed time;
- calls/time to first current evidence;
- requested, unique, repeated and invalid candidate reads;
- returned read-observation characters;
- required-source acquisition and citation recall;
- read precision and deterministic answer assertions.

The frozen batch gate requires all 24 cells and 12 pairs, complete token usage, no provenance failure or repeated candidate read, and at least 2/3 median locator read precision. Each arm must pass at least 11/12 overall and 2/3 per task; locator passes must also be no fewer than `full-snippets`. The cost gate requires at least 20% median paired reduction in cumulative input tokens. This is an admission gate for a runtime candidate, not evidence of the broader 35--40% product target.

The protocol deliberately tests the distinction between available memory and active attention. The 72.7% offline result says the same ranked candidates can be represented much more cheaply before reading. Experiment E asks whether that advantage survives confirming reads and replay. A negative net result would reject the representation under the current lifetime policy; it would not erase the offline representation result.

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
3. Run the frozen bounded full-snippet versus locator-only evidence-acquisition batch.
4. Decide whether the representation is worth a runtime candidate.
5. Separately prototype structural edges with parser/version fixtures.
6. Only then compare fixed top-k against progressive activation.

Mixing these steps would make a reduction or regression scientifically ambiguous.

Experiment E completed step 4 with the same negative net-cost result on both configured targets. Before adding another discovery mechanism, the next scoped experiment is Evidence Lifetime/Replay v2: preserve the compact locator orientation, load current evidence on demand, and prevent acquired source text plus obsolete assistant/tool history from being replayed after the supporting decision closes. It requires its own versioned protocol and fresh calibration. Structural relations remain separate and do not begin until this measured replay/lifetime bottleneck is addressed or explicitly deferred.

## Current Result

The isolated LocatorPacket contract and five deterministic unit tests are implemented. The synthetic five-result test renders the packet at less than 25% of the corresponding full-snippet payload while preserving current source versions.

The versioned offline fixture suite freezes four repository-discovery tasks, questions, deterministic answer assertions and required source paths. It runs the current lexical query expansion and ranking once per task, then projects the exact same ranked results as either the full-snippet control or LocatorPacket. This prevents a ranking change from being misattributed to the representation.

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

The repository-wide preflight passed with 471 tests, type checking, lint and production build after the locator checkpoint.

The evidence-acquisition harness, frozen 24-cell ordering, artifact manifests and batch summarizer are implemented separately from production. Their common versioned envelope preserves candidate identity and currently shows a **74.0% median initial character reduction** for locators (range 69.0%--75.3%). This second number is not a live saving: it only validates the exact representation that the live runner will receive.

The fixture definitions live in [`scripts/test/fixtures/navbrain-discovery`](../../scripts/test/fixtures/navbrain-discovery), and the reproducible command is:

```powershell
npm run test:navbrain:discovery-fixtures
npm run test:navbrain:evidence-fixtures
```

To prepare a whole target-specific batch without calling a provider:

```powershell
npm run test:navbrain:evidence-prepare-batch -- deepseek main-deepseek-YYYY-MM-DD
npm run test:navbrain:evidence-prepare-batch -- zai main-zai-YYYY-MM-DD
```

Prepare only the target authorized for the current run. Each prepared `workspace/` is then run explicitly with the VS Code profile that owns the configured model/key, `--extensionDevelopmentPath=<repo>` and `--extensionTestsPath=<repo>/out/test/navBrainEvidenceAcquisition.live.js`. After all cells, aggregate only that target's batch:

```powershell
npm run test:navbrain:evidence-run-batch -- main-zai-YYYY-MM-DD --max-provider-calls=72
npm run test:navbrain:evidence-summarize -- main-zai-YYYY-MM-DD
```

The batch runner is resumable and sequential. It validates each prepared workspace, skips only already-passed cells, starts the next Extension Test Host on a distinct local inspector port, stops on the first failed cell, enforces the explicit aggregate provider-call cap and invokes the same summarizer after all 24 cells. It never copies or prints the configured key.

Preparation and deterministic validation do not start VS Code, access Secret Storage or call a provider. Main-batch preparation also requires a clean Git checkout. The live command must not be started until its paid-call budget is explicitly accepted.

### Live calibration checkpoint -- 2026-09-21

One paired `auth-result-contract` calibration completed independently on each target. All four cells passed deterministic answer assertions, current-source citation/acquisition checks and workspace immutability. Both locator cells read exactly the two required candidates in one tool call, with precision 1 and no repeated or invalid read.

| Target | Full input tokens | Locator input tokens | Net locator change | Full calls | Locator calls | Initial characters |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Z.AI / GLM-5.3-Flash | 1,269 | 2,009 | **+58.3%** | 1 | 2 | 3,480 -> 859 (-75.3%) |
| DeepSeek V4 Flash | 1,419 | 2,095 | **+47.6%** | 1 | 2 | 3,480 -> 859 (-75.3%) |

Request characters also increased after acquisition/replay: 4,983 -> 7,229 (+45.1%) on Z.AI and 4,983 -> 6,533 (+31.1%) on DeepSeek. Thus the calibration validates the harness and confirms the architectural distinction: the locator representation is much smaller, but the current two-round acquisition/replay path can cost more overall. This is one task and one repetition per model, not the frozen 12-pair decision batch; it neither passes nor fails the main gate.

The first Z.AI launch failed authentication before producing a response or usage and is excluded from the valid pair. After the operator replaced the key, the newly prepared clean-revision attempt passed. No credential value was exported or persisted in experiment artifacts.

### Z.AI main batch -- 2026-09-21

Batch `main-2026-09-21-zai-v2` completed all 24 cells and 12 pairs on the clean revision `561d71e`. One Extension Host did not expose its local inspector before any attempt/provider start; the resumable runner revalidated the untouched cell, changed the local port range and continued without repeating the 17 completed cells. This infrastructure interruption is not a model attempt and contributed no usage.

| Metric | Full snippets | Locators | Paired/result |
| --- | ---: | ---: | ---: |
| Passed cells | 12/12 | 12/12 | quality non-inferiority passed |
| Provider calls | 12 | 25 | 37 total; cap 72 |
| Total input tokens | 14,841 | 29,758 | locator +100.5% total |
| Median input tokens/cell | 1,266.5 | 2,259.5 | paired median **+83.4%** |
| Total request characters | 57,807 | 110,273 | locator +90.8% total |
| Median request characters/cell | 4,977 | 8,070.5 | paired median **+71.3%** |
| Median elapsed time | 23,621 ms | 29,718 ms | locator +25.8% |
| Median locator read precision | n/a | 1.0 | read-discipline gate passed |

All 12 pairs had provider token usage. Both arms passed all three repetitions of every task. Locator attempts acquired and cited every required current source, produced no unsupported/stale/unacquired citation and never reread a candidate. One `login-mfa-consumer` locator attempt used the allowed third provider call to load rank 3 after ranks 1--2; it still passed with read precision 2/3, but consumed 5,281 input tokens. The median result remains negative without depending on that outlier.

The Z.AI decision status is **failed** solely because `netInputTokenReduction` failed; completeness, quality, provenance and read discipline passed. Under the current two/three-round acquisition and replay policy, locator-only loading is therefore rejected as a Z.AI runtime candidate. This does not reject the 72.7% smaller locator representation. It establishes that representation savings alone do not survive current evidence acquisition/replay, exactly the distinction Experiment E was designed to test.

### DeepSeek main batch -- 2026-09-21

Batch `main-2026-09-21-deepseek-v1` completed all 24 cells and 12 pairs on clean revision `40ca068`. All cells ran once, without infrastructure retry, and used 36 of the authorized 72-call cap.

| Metric | Full snippets | Locators | Paired/result |
| --- | ---: | ---: | ---: |
| Passed cells | 12/12 | 12/12 | quality non-inferiority passed |
| Provider calls | 12 | 24 | 36 total; cap 72 |
| Total input tokens | 16,449 | 27,497 | locator +67.2% total |
| Median input tokens/cell | 1,416 | 2,245.5 | paired median **+70.8%** |
| Total request characters | 57,807 | 86,599 | locator +49.8% total |
| Median request characters/cell | 4,977 | 7,192 | paired median **+53.4%** |
| Median elapsed time | 2,622.5 ms | 3,676.5 ms | locator +40.2% |
| Median locator read precision | n/a | 2/3 | read-discipline gate passed |

All 12 pairs had provider token usage. Both arms passed all three repetitions of every task. Every locator attempt acquired and cited all required current sources, with no unsupported, stale or unacquired citation, no invalid candidate read and no reread. Every locator cell completed in exactly two provider calls. The model usually loaded one extra non-required candidate on three of the four tasks, yielding the exact allowed 2/3 median read precision; this did not affect correctness or the provenance gate.

The DeepSeek decision status is **failed** solely because `netInputTokenReduction` failed. The independent result agrees with Z.AI on direction and decision: locator-only loading preserves measured answer quality and provenance but costs materially more under the current acquisition/replay policy. Experiment E is therefore closed for both configured targets. Locators remain a valid compact orientation format, but they are not a runtime candidate until a separately versioned lifetime/replay policy demonstrates a positive end-to-end cost result.

The cross-model result identifies the next bounded question rather than authorizing production integration: can the system discard acquired literal evidence and obsolete round history from active attention after a decision closes, while retaining a versioned recovery path and the same verification quality? That is the Evidence Lifetime/Replay v2 experiment; it must not reuse these v1 attempts as repetitions.

### Evidence Lifetime/Replay v2 deterministic checkpoint -- 2026-09-21

The first test-only v2 slice is implemented without production integration or provider calls. One locator acquisition must first pass the existing answer, acquisition and provenance evaluator. The harness captures its native continuation transiently in memory, creates a compact checkpoint, then forks the same accepted state into a raw-replay control and a fresh checkpoint projection for the next decision. Branch order is explicit and can be counterbalanced.

The checkpoint contains one supported claim, uncertainties and consumed observation references with path, range, exact `sourceVersion` and validity. It omits the original locator packet, literal source observations, tool request/response and provider reasoning. A failed/unacquired decision cannot be promoted. A changed or missing source version marks its observation stale, marks the claim `needs_revalidation` and blocks projection until refreshed.

Twelve deterministic lifetime tests now cover checkpoint promotion, omission of raw/reasoning state, next-decision fork equivalence, bounded literal recovery, invalid/repeated recovery rejection, stale propagation, projection blocking, the four-task dense fixture, independent dense/sparse selectivity metrics, semantic-equivalence coverage for negative branch descriptions and bounded per-source support summaries. The synthetic fork requires more than 40% reduction in serialized message characters while both branches satisfy the same deterministic follow-up assertions and exact citations. Recovery accepts at most three current paths already present in the checkpoint; its raw observation remains transient. This is an offline structural gate, not a provider-token result.

One dense follow-up decision per evidence task and three counterbalanced branch orders are frozen in `lifetime-cases.json`. The immutable preparer, 12-cell target-specific matrix, isolated Extension Host runner and batch summarizer are now implemented. Each live call is classified and aggregated separately as acquisition, raw replay, checkpoint projection or recovery. Manifests expose only the question/follow-up contract; required paths and assertions remain in the evaluator-only manifest. Summaries retain structural telemetry and evaluated answers, never provider reasoning, raw provider responses, literal recovery output or credentials.

The retention gate compares the two follow-up branches after their common accepted acquisition. All 12 pairs require provider token coverage; raw replay and checkpoint must each pass at least 11/12 and 2/3 per task; checkpoint cannot pass fewer cells than raw replay; current-source provenance and read/recovery discipline must remain clean; and median checkpoint-plus-recovery follow-up input must be at least 20% below raw replay. Acquisition-inclusive end-to-end reduction is reported separately so the isolated lifetime effect is not confused with the already-measured acquisition cost.

### DeepSeek v2 calibration and evaluator revision -- 2026-09-21

The first DeepSeek batch, `main-lifetime-deepseek-2026-09-21-v1`, started from clean revision `49d41d2` and was deliberately stopped after its second cell. The first `auth-result-contract` cell passed acquisition, raw replay and checkpoint in four provider calls with no recovery. Its raw follow-up used 1,823 input tokens versus 956 for the checkpoint, a **47.6% reduction**; serialized retained context fell from 5,968 to 2,628 characters, a **56.0% reduction**. Both branches cited the required current sources, acquisition read two of three candidates with precision 1.0, and there was no reread, invalid read or workspace mutation.

The next `login-mfa-consumer` cell also produced semantically correct answers with current-source provenance in both branches. Each answer said that neither the authenticated branch nor the rejected branch continues, but evaluator revision 1 recognized only forms such as `not`, `does not` and `is not`. It therefore rejected the valid `neither ... nor` construction in both branches. The measured cost signal remained positive: raw follow-up used 2,234 input tokens versus 991 for the checkpoint, a **55.6% reduction**; retained characters fell from 7,544 to 2,696, a **64.3% reduction**. Acquisition read three candidates for two required sources, with no reread or invalid read.

This was an evaluator defect, not a model, checkpoint, provenance or read-discipline failure. The stop-on-first-failure rule worked as designed: revision 1 ended after two cells and eight provider calls. Those attempts remain diagnostic evidence but are excluded from the primary 12-pair decision.

Evaluator revision 2 versioned the fixture, runtime manifest and private evaluator manifest together and accepted a bounded `neither ... nor` form. Its clean batch again passed `auth-result-contract`. In `login-mfa-consumer`, raw replay correctly said `neither the authenticated branch (onAuthenticated(result.user.id)) nor the rejected branch ... executes`, while the checkpoint used `do not run`; both retained exact current-source provenance. The checkpoint passed, but the raw branch exposed a second evaluator-only defect: revision 2 used `[^.]` between `neither` and `nor`, so the dots inside `result.user.id` terminated the match. The runner again stopped after two cells/eight calls. Raw follow-up used 2,234 input tokens versus 984 for checkpoint, a **56.0% reduction**; retained characters fell from 7,544 to 2,672, a **64.6% reduction**.

Evaluator revision 3 replaced that punctuation-sensitive span with a bounded any-character span and carried the exact live dotted-expression answer as its regression. Revision-1 and revision-2 attempts were not reused or silently reclassified; the primary DeepSeek matrix started under a new batch ID from a clean revision.

The offline protocol commands are:

```powershell
npm run test:navbrain:lifetime-fixtures
npm run test:navbrain:lifetime-prepare-batch -- deepseek main-lifetime-deepseek-YYYY-MM-DD
npm run test:navbrain:lifetime-run-batch -- main-lifetime-deepseek-YYYY-MM-DD --list
npm run test:navbrain:lifetime-run-batch -- main-lifetime-deepseek-YYYY-MM-DD --max-cells=1 --max-provider-calls=9
npm run test:navbrain:lifetime-run-batch -- main-lifetime-deepseek-YYYY-MM-DD --continue-on-cell-failure --max-provider-calls=108
```

Main-batch preparation requires a clean Git checkout. Before releasing the whole matrix, the first live calibration should use `--max-cells=1 --max-provider-calls=9`; the resumable runner executes one previously incomplete cell, records its summary and pauses without pretending that the batch is complete. By default, a failed cell still stops execution for human diagnosis. After a failure is confirmed as a valid model result rather than an evaluator/protocol defect, `--continue-on-cell-failure` explicitly skips that immutable result and continues the remaining cells. This is necessary because the frozen quality gate permits one failure per branch (at least 11/12); it never reruns, reclassifies or hides the failed cell. Each cell launches one isolated Extension Host and remains capped at nine provider calls. DeepSeek and Z.AI require separate batch IDs, summaries and decisions. Sparse evidence remains a later, separately reported fixture regime: replay/lifetime savings cannot be credited to candidate selectivity, and vice versa.

The completed primary DeepSeek batch `main-lifetime-deepseek-2026-09-21-v3` made 48 provider calls across all 12 pairs, with no recovery call. Raw replay passed 12/12. The reference-only checkpoint passed 10/12 and therefore missed the 11/12 non-inferiority gate, although every task retained at least 2/3 passes. Token coverage and read/recovery discipline passed. Median checkpoint follow-up input was **51.7% lower** than raw replay; including their common acquisition, median end-to-end input was **24.0% lower**. Median follow-up request characters fell **57.0%**.

The first checkpoint failure was genuine provenance loss. Both branches correctly answered `false` for rejected `AuthResult`; raw replay cited `authTypes.ts` and `authService.ts`, while checkpoint cited only `authTypes.ts`, so required-source citation recall was 0.5. The second failed cell had complete provenance and a correct decision, but said `authenticated branch` instead of spelling `onAuthenticated`; that is an evaluator false negative under the frozen revision-3 text assertion. Correcting it after the fact would raise semantic checkpoint quality to 11/12 but cannot repair the first provenance failure, so the primary decision remains **failed** and no revision-3 attempt is reclassified.

The failure exposed a checkpoint representation defect: acquisition returns a compact `supports` statement for each cited source, but checkpoint schema 1 discarded those per-source attributions and retained one monolithic claim plus bare recovery references. Checkpoint schema 2 preserved a derived support summary of at most 240 characters on each versioned observation reference and explicitly asked the projection to cite every contributing reference. The summary is not literal evidence or source authority; exact text still requires bounded recovery. Evaluator revision 4 also accepted the question-equivalent phrase `authenticated branch`. `checkpointRevision: 2` was frozen into the runtime hash, so prior manifests could not execute under that representation.

The complete support-aware DeepSeek batch `main-lifetime-deepseek-2026-09-21-v4` also made 48 calls and improved checkpoint quality from 10/12 to **11/12**. Raw replay remained 12/12. Median follow-up input fell **47.4%**, acquisition-inclusive input fell **22.2%**, and follow-up request characters fell **48.8%**. Token coverage and read/recovery discipline passed, but the batch still failed quality/provenance because the one remaining checkpoint failure omitted `authService.ts`; no checkpoint invoked recovery.

That failure is not another generic attribution loss. In its acquisition, the compact support summary for `authService.ts` described `authenticate` but did not preserve the later-needed fact that `requiresSecondFactor` returns `result.requiresMfa`. The next decision introduced `requiresSecondFactor`; schema 2 had its source reference but no active fact connecting that symbol to the result field. The model answered correctly from insufficient active support and cited only `authTypes.ts`. This separates **attribution of a consolidated fact** from **sufficiency for a new decision**.

Checkpoint schema 3 therefore adds a minimal, decision-scoped sufficiency signal. It extracts code-like identifiers from the new question, compares them with the active claim and per-source support summaries, and renders only the missing identifiers as potential support gaps. Those gaps are explicitly not evidence or mandatory reads. The projection must recover the smallest likely current reference when a material assertion depends on an uncovered fact instead of filling it from model knowledge. `checkpointRevision: 3` enters the runtime hash. Deterministic coverage confirms that `requiresSecondFactor` is flagged when absent and disappears when its support summary is active, while raw source, tools and reasoning remain expired.

The complete DeepSeek checkpoint-revision-3 batch `main-lifetime-deepseek-2026-09-21-v5` **passed every frozen gate** in 48 calls. Raw replay and checkpoint each passed 12/12 and 3/3 per task; provenance, token coverage and read/recovery discipline were complete. Median checkpoint follow-up input was **44.7% lower** than raw replay, median acquisition-inclusive input was **20.9% lower**, and median follow-up request characters were **47.0% lower**. This is the first target-specific positive end-to-end lifetime result.

The causal limit is equally important: all 12 acquisitions happened to include the identifiers needed by their follow-up decisions. Every `checkpointProjectionGaps` list was empty and no recovery call occurred. The batch therefore validates checkpoint revision 3 as a complete policy on DeepSeek, but it does **not** demonstrate that gap detection or reactivation caused the improvement or repaired the prior missing-support scenario. A separate gap-forced protocol must exercise `missing active support -> bounded recovery -> grounded decision`; its result cannot be inferred from this batch.

No model, embedding provider or paid API was called while implementing and deterministically validating checkpoint schema 3. The excluded evaluator revisions 1 and 2 made eight DeepSeek calls each. The complete reference-only and support-aware batches made 48 calls each and failed their frozen gates. Checkpoint revision 3 made 48 calls and passed DeepSeek.

### Z.AI checkpoint-revision-3 replication -- 2026-09-21

The independent frozen batch `main-lifetime-zai-2026-09-21-v1` completed all 12 cells in 51 provider calls and **failed** its official gate. The automatic evaluator recorded raw replay 9/12 and checkpoint 9/12; raw task minimum fell to 1/3 and checkpoint task minimum remained 2/3. One checkpoint provider call had no token usage, so the required 12/12 token coverage was 11/12 and both official input-token medians remained unavailable. The complete request-character metric was still available and showed a **57.2% median follow-up reduction**.

The four failed cells have different causes and must not be pooled as one quality regression:

1. In repetition 2, `login-mfa-consumer` raw replay was semantically correct and cited the required current sources. It said that `onAuthenticated` was **never invoked**, but evaluator revision 4 recognized `not`, `does not`, `is not` and bounded `neither ... nor`, not `never`. The checkpoint branch passed.
2. In repetition 2, `order-receipt-total` was factually correct in both branches and preserved the exact current `sourceVersion` values. The checkpoint serialized `path` as `src/orders/orderTotals.ts:1-38` and `src/orders/orderReceipt.ts:1-32`. The strict evaluator treated those line-qualified locators as unsupported because the canonical references omit the suffix. This is a structured provenance-contract failure, not stale or fabricated evidence.
3. In repetition 3, `checkout-rollout-flag` raw replay completed, then the checkpoint call consumed its full output allowance in hidden reasoning and returned no visible content (`finish_reason=length`, 9,267 reasoning characters). The provider raised `empty_response`. Because revision 3 aborted the fork on that exception, the already-completed raw result was not retained in the cell result and the pair lacked checkpoint token usage.
4. In repetition 3, `login-mfa-consumer` raw replay was again correct but hit the same missing-`never` evaluator form. The checkpoint call reached exactly 2,048 output tokens, including 1,721 reasoning tokens, and its visible structured answer could not be parsed; no checkpoint decision was available to evaluate.

The batch also produced the first live bounded-recovery evidence for this checkpoint family. Two cells invoked recovery with empty support-gap lists: `auth-result-contract` recovered exactly `authService.ts` and `authTypes.ts`, and `checkout-rollout-flag` recovered exactly `featureFlags.ts`. Both passed with no repeated or invalid path. This proves that Z.AI can choose and complete the bounded reactivation path, but it does **not** prove the schema-3 causal chain because the lexical gap detector did not trigger either recovery. Recovery was expensive in this dense regime: those two cells had follow-up input changes of **+87.2%** and **+32.7%** versus raw replay, while the normal one-call checkpoint cells generally retained a large reduction.

For diagnosis only, the 11 pairs with complete provider usage had a median checkpoint-plus-recovery follow-up input reduction of **55.4%** and a median acquisition-inclusive reduction of **28.6%**. These values are not substituted into the frozen gate: the official batch remains failed because complete token coverage, quality, provenance and discipline were not all satisfied.

Checkpoint runtime revision 4 and evaluator revision 5 address the general defects exposed by this batch without mutating its artifacts. Revision 5 recognizes `never`. Evidence paths may carry a trailing `:line` or `:start-end` only when removing that suffix resolves to an already-authorized checkpoint reference; the exact `sourceVersion` is still mandatory, so normalization cannot create new authority. The prompt also requests canonical paths explicitly. A branch-level provider failure now returns a failed branch result and allows its counterfactual sibling to finish, preserving diagnostic evidence. Finally, the frozen output allowance rises from 2,048 to 4,096 tokens for both targets so provider reasoning is less likely to starve the visible JSON.

The Z.AI v1 batch remains immutable and failed. A new Z.AI batch must calibrate and evaluate revision 4/5 under a new ID; no old cell may be rerun or reclassified. Forced-gap reactivation remains a separate later experiment.

The hardened revision passes the complete **492-test** suite, type checking, lint and the production build. No live provider call is part of that deterministic validation.

Two immutable follow-up batches then refined the operational budget. `main-lifetime-zai-2026-09-21-v2` passed its first four cells plus the revision-4/5 calibration. In repetition 2, its checkpoint branch completed correctly with 3,535 output tokens, including 3,117 reasoning tokens; this directly confirms that the 4,096 ceiling prevented the prior visible-answer starvation. The subsequent raw branch failed with a categorized network error before returning usage. Branch isolation preserved the valid checkpoint result, but the 12/12 token-coverage gate had become impossible, so the remaining seven cells were intentionally not launched.

`main-lifetime-zai-2026-09-21-v3` then exposed a different and more architectural boundary in its first calibration. The acquisition left `requiresSecondFactor` absent from active support, so schema 3 emitted that exact support gap. The checkpoint branch recovered `authTypes.ts` and then `authService.ts` in two sequential, valid calls with no reread or unsupported path. Its two-call branch budget was exhausted immediately after the second observation, leaving no terminal inference in which to produce the grounded decision. Raw replay passed with complete provenance. This is the first live causal evidence for `active support gap -> bounded recovery`, but not yet for `-> grounded decision`, because the controller budget conflated evidence-acquisition turns with the final decision turn.

Checkpoint runtime revision 5 reserves that terminal turn by increasing `maxBranchCalls` from 2 to 3 and the cell ceiling from 7 to 9. This does not mandate more reads or forgive repeated/invalid recovery; it only permits two sequential bounded recovery rounds followed by one answer. The full-matrix cap is therefore 108 calls. A deterministic regression reproduces exactly `recover types -> recover service -> answer` and requires both source versions and the final decision. Revision-4 and revision-5 batches remain distinct and immutable.

Runtime revision 5 passes the complete **493-test** suite, type checking, lint and the production build.

The complete revision-5 Z.AI batch `main-lifetime-zai-2026-09-21-v4` **passed every frozen gate**. Raw replay and checkpoint each passed 12/12 and 3/3 per task; provenance, read/recovery discipline and provider-token coverage were complete. Across 50 calls, median checkpoint-plus-recovery follow-up input was **55.2% lower** than raw replay, median acquisition-inclusive input was **28.5% lower**, and median follow-up request characters were **55.9% lower**.

Ten cells used the normal two acquisition calls plus one call per branch. One `order-receipt-total` acquisition used its allowed third acquisition call and still passed. One `checkout-rollout-flag` checkpoint recovered `featureFlags.ts` and `checkoutFlow.ts` together in a single bounded tool turn, with no invalid or repeated path, then passed. That recovery cell individually cost **42.7% more follow-up input** and **23.4% more acquisition-inclusive input** than raw replay, demonstrating why median policy results must coexist with per-cell recovery accounting. The other eleven pairs reduced follow-up input.

Every revision-5 support-gap list was empty, so its new third branch-call allowance was not exercised in the passing matrix. Cross-model replication is now positive: DeepSeek checkpoint revision 3 passed at 44.7% median follow-up and 20.9% acquisition-inclusive reduction; Z.AI revision 5 passed at 55.2% and 28.5%, respectively. The revisions are reported separately because the Z.AI runtime includes later robustness and budget controls.

This result demonstrates net retention savings in the frozen **dense** microbenchmark with quality and provenance preserved. It does not yet authorize production integration or prove completed gap-triggered reactivation. The v3 calibration observed `requiresSecondFactor -> two valid recoveries` but ended before the answer; revision 5 completes that sequence only deterministically. The next bounded experiment is therefore the already-required forced-gap protocol, followed separately by a sparse-evidence regime and an adaptive delivery policy.

### Next protocol -- decision-state forced gap

Status: complete on DeepSeek and Z.AI; no runtime adoption.

The next experiment must isolate the unresolved causal path rather than extend or reinterpret any completed lifetime batch:

```text
DecisionState.open
  -> typed mandatory MaterialGap
  -> bounded recovery from current authorized references
  -> versioned Observation
  -> support and SufficiencyAssessment update
  -> grounded DecisionNode
  -> required verification
  -> DecisionState.closed
  -> DecisionCheckpoint
```

The harness contains the minimum `DecisionState`, `MaterialGap`, `DecisionSupport`, `SufficiencyAssessment` and `ClosureAssessment` contracts plus the deterministic reducer. The lexical identifier detector creates an inspectable signal, and the lifetime harness reuses the same detector to prevent policy drift. The live protocol now materializes separate versioned public and evaluator manifests. The public manifest contains no evaluator-required recovery identity, answer assertion or private gold mapping; those fields are loaded only after the terminal provider response. Required contracts come from public task constraints and the experimental action/verification policy. The next artifact is a completed capped provider calibration, not another schema revision.

The first fixture is the existing `auth-result-contract` family, narrowed to one causal recovery. Its public next-decision question is:

```text
Decide whether requiresSecondFactor returns true or false for a rejected AuthResult and explain why.
```

The checkpoint must expose current versioned references for `authTypes.ts` and `authService.ts`. Its active support deliberately preserves these already-established facts:

```text
authTypes.ts:
  rejected AuthResult has requiresMfa = false

authService.ts:
  authenticate returns AuthResult
```

It must not preserve the later-needed relationship:

```text
requiresSecondFactor(credentials) returns result.requiresMfa
```

That relationship remains available only by recovering current literal evidence from the authorized `authService.ts` reference. The question exposes the decision subject, not its result. Runtime input contains neither `false` as the expected answer, evaluator-required paths, required-recovery paths nor answer assertions. The private evaluator knows that a valid answer composes the active rejected-variant support with the recovered method behavior, but it runs only after the provider response.

This single-recovery fixture is preferred for the first causal gate because it isolates gap detection, acquisition and support update. The existing deterministic `types -> service -> answer` sequence remains a controller-budget regression; it must not be confused with the first live causal fixture.

The expected observable state trace is:

```text
D1 open
  -> assessing with the checkpoint
  -> lexical GapSignal(requiresSecondFactor, undetermined)
  -> public decision contract classifies G1 mandatory
  -> insufficient
  -> acquiring against an authorized reference selected by the model
  -> Observation O3 from current authService.ts
  -> DecisionSupport C3: requiresSecondFactor returns result.requiresMfa
  -> C3 resolves G1 and enters D1.supportIds
  -> assessing
  -> sufficient
  -> model outcome: false for rejected AuthResult
  -> committed
  -> execution not_required
  -> awaiting_verification
  -> private semantic/provenance/recovery evaluator passes
  -> closed
  -> immutable DecisionCheckpoint
```

The recovery request must identify `decisionId`, `gapId` and an already-authorized `referenceId`. Receiving literal source creates an observation but does not satisfy the gap. The gap becomes `satisfied` only after a `DecisionSupport` explicitly links its claim to the recovered observation and names that gap; sufficiency is then recalculated. The literal recovery output remains transient.

For this read-only decision fixture, `committed` means that a concrete supported answer has passed structural and provenance admission. No repository mutation is executed, so execution is `not_required`. `closed` occurs only after the external evaluator verifies semantics, exact current provenance and recovery discipline. In later Agent integration, the same boundary becomes `committed -> AgentRuntime execution -> awaiting_verification -> verifier passed -> closed`.

Deterministic release gates:

- valid and invalid lifecycle transitions are covered;
- only the deterministic reducer can change decision status; provider output can only propose recovery, support or outcome events;
- a lexical absence begins as an `undetermined` signal and cannot become a material gap without public decision-policy classification;
- a mandatory open gap prevents `sufficient` and `closed`;
- stale required support prevents sufficiency and opens `needs_revalidation`;
- recovery with an exact current source version creates an observation but satisfies no gap by itself;
- a current `DecisionSupport` must link observation, decision and gap before the gap can become satisfied;
- pending verification permits `sufficient` and `committed` but prevents `closed`;
- required verification keeps a committed decision in `awaiting_verification`;
- invalid, stale, repeated or unauthorized recovery remains rejected;
- two decision identities cannot consume, close or revalidate each other's state;
- returned results omit literal recovery output, provider reasoning and credentials.

Live release order:

1. freeze the fixture, public runtime manifest, private evaluator manifest, protocol/runtime hashes, provider-call ceiling and stop rules;
2. run one capped DeepSeek calibration, diagnose without mutating the artifact, then complete a new immutable batch if the protocol is valid;
3. independently repeat on Z.AI under its own batch ID;
4. report each target separately before any cross-model conclusion;
5. do not start `RetentionLease` or production integration if either target cannot complete the causal path reliably.

The primary gate is a completed, correctly cited and verified decision after a genuinely non-empty material gap. Secondary measures include total input/output tokens, request characters, latency, provider calls, recovery calls, recovered sources, rereads, invalid reads, stale citations and cost per correct closed decision. Raw replay remains the control where protocol-compatible; checkpoint/lifetime cost includes every recovery and terminal decision call. Passing this protocol validates decision-scoped reacquisition only. Consumer-driven retention, WorkingSet construction, sparse selectivity and an adaptive policy remain separate experiments.

Implementation evidence: [`navBrainDecisionStateHarness.ts`](../../src/test/navBrainDecisionStateHarness.ts) and [`navBrainDecisionStateHarness.test.ts`](../../src/test/navBrainDecisionStateHarness.test.ts) cover reducer authority, invalid early commitment, gap classifications, conflicts, blocking, revalidation, closure and decision isolation. [`navBrainDecisionForcedGapHarness.ts`](../../src/test/navBrainDecisionForcedGapHarness.ts), its focused tests and the explicit live entry point add the causal two-call protocol: one decision/gap/reference-bound recovery, one support-plus-outcome response, deterministic provenance admission, then private evaluation and verification-gated closure. The public fixture contains only the objective, active support, contracts, material-gap policy and two authorized current references. The private evaluator alone marks `ref-auth-service` as the required recovery and owns semantic assertions. Projection, fixture, runtime and workspace identities are hashed; the summary omits provider reasoning, raw response, literal recovered source and credentials. At completion of this gate, sixteen focused regressions and the then-current 509-test suite passed with types, lint and production build.

The first externally authorized cell from `calibration-decision-deepseek-20260921-v2` made one completed provider call. It used 925 input and 26 output tokens, returned no native tool call, performed zero recoveries and was rejected as `invalid_answer` because the parsed object lacked the required `support`. The decision remained `assessing` and insufficient, the mandatory gap stayed open, no evaluator assertion passed accidentally and the workspace remained unchanged. This is a protocol-boundary failure rather than a semantic or provenance result: `toolChoice=auto` allowed a terminal-shaped answer before mandatory acquisition.

The harness now derives tool policy from state. Before any delivered recovery the provider request uses `toolChoice=required`; after the observation it uses `toolChoice=none`, reserving the second call for support consolidation and outcome. The private evaluator, fixture contents, exact required recovery and semantic/provenance gates were not relaxed. Fifteen focused tests pass with this boundary.

The fresh immutable calibration `calibration-decision-deepseek-20260922-v3` then ran one of its three cells and paused at the explicit two-call cap. It passed in 3,504 ms with 2,054 input tokens, 356 output tokens and 2,410 total tokens. The trace was `open -> assessing -> acquiring -> assessing -> sufficient -> committed -> awaiting_verification -> closed`; exactly one recovery delivered `ref-auth-service`; the recovered observation was linked to the admitted support and material gap; citation recall was 1.0 with zero unsupported or stale citations; all answer/support assertions passed; and the workspace hashes were unchanged. The remaining two calibration cells were not run. This validates the corrected protocol once but does not substitute for the frozen 3/3 DeepSeek main batch or independent Z.AI replication.

The frozen DeepSeek batch `main-decision-deepseek-20260922-v1` then passed 3/3 on revision `f64bfde`, using exactly two calls per repetition and the six-call batch ceiling. Median input was 2,054 tokens, median output 356, median serialized request size 7,581 characters and median provider duration 3,215 ms. Every repetition recovered exactly `ref-auth-service`, linked the new observation into current support, cited all required current sources, closed after verification and preserved workspace hashes.

The independently frozen `main-decision-zai-20260922-v1` stopped after its first cell, preserving the failure. Call one recovered `ref-auth-types`, even though active support already satisfied the rejected-result contract; the decision therefore still lacked the method behavior. Call two spent 59,589 ms and ended `finish_reason=length` with 10,171 reasoning characters, no visible content and no usage record. The cell reported `provider_failure/empty_response`, one valid but semantically unhelpful recovery, zero support linkage, an unchanged workspace and 805 input plus 1,015 output tokens on the one call whose usage was available. Repetitions two and three were not started.

This failure changes two public runtime controls without using evaluator-only knowledge. Selection policy now says not to reacquire a contract already satisfied by active support and, for a behavior gap, to select the locator most likely to contain the named subject's implementation. Z.AI also returns to a 4,096-token output ceiling, matching the earlier model-specific calibration that showed long hidden reasoning; DeepSeek remains at 2,048. Exact recovery, one-read discipline, semantic assertions and provenance gates remain unchanged. Because the projection changed, new calibration and frozen evidence are required rather than reclassifying either preserved batch.

The first prepared post-failure Z.AI calibration, `calibration-decision-zai-20260922-v2`, was rejected before provider execution: inspection showed that the target-level 4,096 value was not propagated by `runtimeFor()` into the immutable manifest. No cell or provider call ran. Runtime construction now requires a positive target-specific ceiling and serializes it into the runtime hash; v2 remains a superseded preparation artifact.

The corrected-ceiling calibration `calibration-decision-zai-20260922-v3` completed both calls but still selected `ref-auth-types`. Unlike the earlier main failure, the 4,096-token ceiling allowed a visible terminal proposal: 2,253 input tokens, 1,241 output tokens and 3,494 total. Its proposed answer and support passed textual semantics and structural observation linkage, but exact recovery failed and required-source recall was only 0.5. Verification therefore moved the committed decision to `blocked`; no unsupported or stale citation was admitted, and the workspace remained unchanged. This isolates candidate ordering from output capacity.

The next projection adds deterministic decision-state salience without evaluator knowledge. Authorized references whose active support already satisfies a required contract are ordered after references that do not cover an already-satisfied contract, with original order retained as the stable tie-break. In this fixture, the type contract is already satisfied, so `ref-auth-service` is projected before `ref-auth-types`. The model still selects the recovery and every private exact-recovery/provenance gate remains unchanged. This tests whether a compact public WorkingSet can steer attention through structure rather than repeated prose alone.

`calibration-decision-zai-20260922-v4` confirmed that salience changed acquisition: the model recovered exactly `ref-auth-service`, completed both calls in 25,350 ms, linked the recovered observation to the material gap and produced the correct semantic answer. It still cited only the recovered service source while naming `support-rejected` in the outcome, so required-source recall remained 0.5 and verification correctly changed the committed decision to `blocked`. Usage was 2,363 input plus 747 output tokens; the workspace remained unchanged.

This is not evaluator-only policy. The public support graph already knows which current observations back every `outcome.supportId`. The next admission gate therefore requires `outcome.evidence` to contain the current path and `sourceVersion` of every observation used by those supports, including checkpoint and recovered support. Missing coverage now prevents `committed` before private evaluation. The prompt states the same obligation, and a focused regression proves that a semantically correct answer lacking the active `authTypes` citation remains `sufficient` but is rejected before commitment.

The provenance-admitted calibration `calibration-decision-zai-20260922-v5` passed its single capped cell with exact service recovery, full source recall, linked support, semantic assertions, closure and unchanged workspace. It used 2,422 input and 1,306 output tokens in 30,934 ms.

The final same-revision batches on commit `68dea16` both passed. `main-decision-zai-20260922-v2` completed 3/3 and six calls with median 2,527 input tokens, 1,919 output tokens, 9,957 serialized request characters and 45,841 ms provider duration. `main-decision-deepseek-20260922-v2` completed 3/3 and six calls with median 2,156 input tokens, 367 output tokens, 8,177 request characters and 3,181 ms. Every one of the six cells recovered exactly `ref-auth-service` once, linked the recovered observation to the mandatory gap, cited both current sources, passed all semantic assertions, closed only after verification, reported usage and preserved workspace hashes. This completes the forced-gap causal gate; it does not yet prove consumer-driven retention or production integration.

The next deterministic slice implements consumer-driven retention in [`navBrainRetentionLeaseHarness.ts`](../../src/test/navBrainRetentionLeaseHarness.ts). It registers observation/claim nodes separately from decision/verification/subtask/receipt consumers and treats a node as active only while at least one non-orphan lease exists. It consumes authoritative decision snapshots rather than assigning decision status. Closing a decision releases only its leases; commitment and pending verification retain them; other consumers remain independent; the last lease removes the node from attention but not recoverable storage. Six focused tests cover shared ownership, partial and final release, verification lifetime, orphan exclusion, inactive-consumer rejection and terminal decisions. The complete suite now passes 515 tests. This is deterministic mechanism evidence only; WorkingSet construction and token economics remain unmeasured.

The derived [`navBrainWorkingSetHarness.ts`](../../src/test/navBrainWorkingSetHarness.ts) then separates storage from active attention. It includes only nodes with valid leases, deduplicates shared nodes while retaining every consumer and reason, surfaces orphan identities and leaves the underlying node store unchanged after release. Attention accounting records an externally selected projected subset only if it is unique and belongs to the WorkingSet. Five tests cover stored/working/projected counts, shared metadata, orphan exclusion, post-closure attention and invalid projection. At this stage the full suite passed 520 tests. It emitted no prompt text and claimed no token saving; PromptProjection was the next measured boundary.

The measured [`navBrainPromptProjectionHarness.ts`](../../src/test/navBrainPromptProjectionHarness.ts) completes that deterministic boundary. A call targets one active decision/verification/subtask/receipt consumer and one purpose, projects only its retained state, automatically includes active observation supports required by selected claims, and renders compact claims, source-bound summaries, stable recovery references or explicitly authorized literal evidence. It rejects stale state, malformed or unsupported evidence, unauthorized literal projection and character-budget overflow. Raw reasoning, consumed locators, obsolete tool turns and unneeded literal source have no rendering path and their excluded characters are reported. Stable prompt fragments provide exact total, unique and replayed character accounting across calls. Six regressions also prove that stale evidence owned only by another decision neither enters nor blocks the current projection. The full suite passes 526 tests. No provider was called, no live quality/token claim is made and AgentRuntime remains unchanged; lifecycle-driven `DecisionCheckpoint` is the next gate.

The lifecycle-driven [`navBrainDecisionCheckpointHarness.ts`](../../src/test/navBrainDecisionCheckpointHarness.ts) replaces the mechanical checkpoint creation contract for the next architecture layer. A reducer wrapper emits only on the event that transitions a sufficient, closable decision to `closed`. The deeply frozen schema retains outcome, requirements, cited supports, bounded source summaries, exact path/range/sourceVersion provenance, execution/verification consequences and optional remaining uncertainty; it omits literal evidence and transient acquisition/runtime history. Freshness is evaluated separately against current source identities. Changed or missing sources leave the historical payload untouched, set `projectable: false`, identify affected supports and generate a revalidation seed. Nine regressions cover the lifecycle, immutability and validity boundaries. At completion of that gate, the full suite passed 535 tests and `ActivationSession` became the next gate. This slice remains test-only and made no provider call.

The run-scoped [`navBrainActivationSessionHarness.ts`](../../src/test/navBrainActivationSessionHarness.ts) now composes those experimental mechanisms without changing their authority. Multiple DecisionStates share a deduplicated observation store while retaining independent leases and decision-scoped projections. Recovery can add a versioned observation and linked support during the session; closure routes through the checkpoint-emitting reducer and releases only that decision's leases; source invalidation updates every active dependent decision and separately reassesses immutable checkpoint freshness. Explicit limits bound transitions, projections, projected characters, per-projection size and checkpoints. Projection telemetry stores node ids, counts and SHA-256 fragment identities rather than prompt text, and ending the session discards all ephemeral state except checkpoints explicitly selected for promotion. Eight regressions cover composition, shared lifetime, recovery, invalidation, budgets and teardown. At completion of that gate, the full suite passed 543 tests and the minimum Executive Controller became the next gate. No provider was called and no production path changed.

The minimum [`navBrainExecutiveControllerHarness.ts`](../../src/test/navBrainExecutiveControllerHarness.ts) now consumes one named decision inside that session and emits only an immutable advisory category: `recover`, `verify`, `act`, `ask_user`, `answer_with_uncertainty` or `stop`. It recomputes categorical sufficiency, identifies blocking gaps/requirements/conflicts/stale support, accounts for remaining session budgets and accepts recovery only when an explicit option targets a real blocker through current authorized references with material expected impact and affordable cost. It stops investigation at sufficiency, separates execution from approval, requires verification policy for high-risk or irreversible mutation, and permits an uncertain answer only for low-risk read-only work with current partial support. Nine regressions also prove stale blocking, input immutability and absence of tool/state/permission/truth authority. The full suite passed 552 tests at that gate. No provider was called and no production path changed.

The next protocol is now frozen offline as `navbrain-dense-sparse-matrix-v1`. It preserves the completed dense v2 batches as the dense control and adds a separate sparse regime over the same four task families. Each case presents 15 explicit current locators, exactly two private evaluator-required sources and three counterbalanced raw/checkpoint repetitions. Material ranks are `2/11`, `5/13`, `4/12` and `8/14`; this prevents a fixed top-two shortcut while retaining deterministic candidate identity across providers. Seven plausible distractor files extend the eight-file dense workspace to 15 sources. Initial public packets contain no literal source or required-path labels, and the evaluator is loaded separately by the live Extension Host entry point.

The preparer now records both axes explicitly. `selectionBaseline` compares locator characters with the same 15 candidates rendered as full snippets, while runtime `checkpoint.selectivity` records what the model actually acquired. Paired phase telemetry continues to compare raw replay with checkpoint plus recovery after the same acquisition. The sparse batch gate requires 12/12 prepared/completed cells, the established quality/provenance/read-discipline/token-coverage gates, median acquired-candidate ratio <= 20% and median checkpoint follow-up input reduction >= 20%. Offline validation passes all four cases at 2/15 (13.3%); the auth packet measures 2,692 locator characters versus 10,008 full-snippet characters (73.1% reduction).

`calibration-matrix-deepseek-20260922-v1` then preserved a four-call failure. Acquisition read exactly ranks 11 and 2 with precision 1.0, phase-one and raw replay passed, and the checkpoint request was 59.7% smaller by serialized characters. The checkpoint nevertheless asserted `requiresSecondFactor` behavior from a representation that did not contain that method behavior and cited only `authTypes.ts`; semantic assertions passed, required-source recall was 0.5 and the cell correctly failed. Checkpoint revision 6 now makes a generic public requirement explicit: when an answer will assert an uncovered identifier's behavior, current literal evidence must be recovered first. It does not reveal a required path or private assertion.

The fresh `calibration-matrix-deepseek-20260922-v2` passed in four calls. Acquisition again selected exactly the two material sources from 15 with precision 1.0; this time the accepted acquisition claim itself consolidated the method behavior, so the support-gap list was empty and no recovery was necessary. Both branches had full semantic/provenance recall, the workspace was unchanged, and follow-up input fell from 2,545 raw tokens to 1,090 checkpoint tokens (-57.2%). Total usage was 7,248 input and 846 output tokens.

The independent `calibration-matrix-zai-20260922-v1` passed in five calls. It acquired 2/15 with precision 1.0 and performed one valid, non-repeated recovery of `src/auth/authService.ts`; both branches had full quality and provenance and the workspace remained unchanged. This cell demonstrates the recovery tax: raw follow-up used 2,769 input tokens, while checkpoint projection plus recovery used 3,366 (+21.6%). Total usage was 9,742 input and 2,894 output tokens. The two passing calibrations validate the protocol boundary but cannot decide economics; separate frozen 12-cell batches and their medians remain required. The full suite passes 553 tests, and production is unchanged.

The first frozen DeepSeek main batch `main-matrix-deepseek-20260922-v1` was stopped and preserved after its seventh cell. Cells 1--6 all passed acquisition, raw replay and checkpoint. Cell 7 (`checkout-rollout-flag`, repetition 2, checkpoint-first order) received a completed 1,564-input/142-output-token provider response on its first acquisition call, but the provider emitted a terminal answer instead of `evidence.readCandidates`. With no literal evidence acquired, the phase-one evaluator rejected the run and the fork correctly refused to create a checkpoint. The batch stopped after 25 total calls; this was not a transport, parsing or source-validity failure.

The cause is a missing runtime boundary: a locator-only packet cannot support a terminal answer, yet acquisition used `toolChoice=auto`. Matrix evaluator revision 2 now requires the first acquisition response to be a native read tool call and returns to `auto` after at least one candidate is delivered. This does not prescribe evaluator-required paths or top-k ranks; the model still selects which candidates to inspect, so actual selectivity remains measured. A deterministic request-level regression proves `required -> auto`, and the complete 553-test suite, typecheck, lint and build pass. The v1 batch remains immutable evidence; fresh DeepSeek and Z.AI batches are required on the new revision.

The fresh DeepSeek batch `main-matrix-deepseek-20260922-v2` passed every gate. All 12 raw and 12 checkpoint branches passed, every task passed 3/3 per branch, provenance/read discipline/token coverage were complete and the 48 observed calls remained below the frozen 108-call ceiling. Median acquisition ratio was 20% (three of 15 candidates; two cells used only two), median initial locator character reduction was 73.1%, median follow-up input reduction was 59.7%, and acquisition-inclusive input reduction was 25.4%. No checkpoint recovery was needed. This completes the sparse DeepSeek half of the matrix.

The corresponding Z.AI batch `main-matrix-zai-20260922-v2` passed its first two cells, then preserved a third-cell output-capacity failure. On `order-receipt-total`, acquisition read exactly the two required sources with precision 1.0, raw replay passed with full provenance, and the checkpoint projection was 64.5% smaller by serialized characters. The checkpoint request used 1,086 input tokens but consumed the entire 4,096-token output ceiling, including 4,071 reasoning tokens, and returned no parseable JSON. The call completed at the transport level after 101.7 seconds; the batch stopped after 13 cumulative calls. This is not a selection, freshness or checkpoint-semantics result. The next immutable Z.AI runtime raises only its target-specific output ceiling to 6,144, preserving every evaluator and economic gate. It must pass the same task in a bounded calibration before a fresh 12-cell batch.

The exact failed task then passed as `calibration-matrix-zai-order-20260922-v3` under the frozen 6,144-token ceiling. It acquired 2/15 candidates, completed in four calls, used 7,936 input and 3,250 output tokens, required no recovery, preserved complete quality/provenance and left the workspace unchanged. Its raw follow-up used 3,087 input tokens versus 1,085 for checkpoint projection, a 64.9% reduction. This authorized a fresh full batch without reclassifying the preserved v2 failure.

`main-matrix-zai-20260922-v3` then passed every frozen gate. All 12 raw and 12 checkpoint branches passed, every task passed 3/3 per branch, all 12 pairs reported provider usage, provenance and workspace hashes remained current, and read/recovery discipline remained clean. The batch completed in 51 calls under the 108-call ceiling. Median acquisition ratio was 13.3% (two of 15 candidates; five cells used three), median initial locator character reduction was 73.1%, median follow-up input reduction was 65.8%, median acquisition-inclusive input reduction was 29.8% and median follow-up request-character reduction was 60.6%. Three cells used one bounded checkpoint recovery each; those three individual pairs cost 1.4% to 8.6% more follow-up input than raw replay, while the other nine saved 65.1% to 70.5%. This preserves the earlier finding that recovery has a real per-turn tax while showing that sparse selection plus compact retention remains strongly positive at batch level.

The frozen four-quadrant result is therefore:

| Regime | Target | Quality/provenance | Median acquired candidates | Initial locator characters | Follow-up input | Acquisition-inclusive input |
| --- | --- | --- | --- | --- | --- | --- |
| Dense raw vs checkpoint | DeepSeek | 12/12 vs 12/12 | not a selectivity gate | not reported | -44.7% | -20.9% |
| Dense raw vs checkpoint | Z.AI | 12/12 vs 12/12 | not a selectivity gate | not reported | -55.2% | -28.5% |
| Sparse raw vs checkpoint | DeepSeek | 12/12 vs 12/12 | 20.0% of 15 | -73.1% characters | -59.7% | -25.4% |
| Sparse raw vs checkpoint | Z.AI | 12/12 vs 12/12 | 13.3% of 15 | -73.1% characters | -65.8% | -29.8% |

The attribution is deliberately limited. Dense batches prove that compact checkpoint retention can reduce replay even when most candidates are relevant. Sparse batches prove that the model can select only two or three of 15 locators and that checkpoint retention still saves provider input after that common acquisition. The 73.1% locator-versus-full-snippet figure is a serialized-character baseline, not an observed provider-token reduction against a live full-snippet arm. The next gate may derive an adaptive `snippet | locator | claim | literal recovery | checkpoint` policy from these measurements; production AgentRuntime integration remains blocked.

## Post-Matrix Recovery And Cost Autopsy

DeepSeek's 20% median acquisition ratio means three of 15 candidates, not a fractional average. It acquired three candidates in 10/12 cells and exactly two in the other two. Every third read was semantically adjacent but outside the private material set: `authTypes.ts` in all three LoginForm cells, `checkoutFlow.ts` in all three order-receipt cells, `LoginForm.tsx` in two AuthResult cells and `domain-overview.md` in two checkout cells. Those cells therefore had read precision 2/3. The correct classification is evaluator-nonmaterial but publicly plausible; provider reasoning is not persisted, so the batch cannot distinguish deliberate caution from an internal false positive. Z.AI acquired exactly two candidates in 7/12 cells and three in 5/12, explaining its 13.3% median.

The three Z.AI checkpoint recoveries had different causes:

| Cell | Public gaps before the call | Recovered paths | Classification |
| --- | --- | --- | --- |
| `auth-result-contract`, repetition 1 | `requiresSecondFactor` | `authTypes.ts`, `authService.ts` | Publicly justified but over-broad. The checkpoint covered the rejected type and `requiresMfa`; only the helper implementation remained absent. |
| `checkout-rollout-flag`, repetition 1 | none | `featureFlags.ts`, `checkoutFlow.ts` | Cautious. The claim and summaries already contained `customerBucket < rolloutPercentage`, the 100-percent configuration and the regional/standard consequence. |
| `checkout-rollout-flag`, repetition 3 | none | `featureFlags.ts` | Cautious. The exact strict boundary was already supported. |

No private evaluator required a recovery path in these cells. Recovery remained legal because the branch tool used `toolChoice=auto` and accepted any current checkpoint reference within its read budget. The AuthResult gap came from the public uncovered-identifier detector; the checkout reads were model-initiated confirmation after structured sufficiency was already available.

The input tax remained negative after the shared acquisition was included:

| Cell | Raw follow-up input | Checkpoint + recovery input | Follow-up delta | Raw end-to-end input | Compact end-to-end input | End-to-end delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| AuthResult repetition 1 | 2,985 | 3,055 | +2.3% | 6,807 | 6,877 | +1.0% |
| Checkout repetition 1 | 3,404 | 3,696 | +8.6% | 7,362 | 7,654 | +4.0% |
| Checkout repetition 3 | 2,874 | 2,913 | +1.4% | 6,494 | 6,533 | +0.6% |

The broader operational tax was larger:

| Cell | Raw output | Compact output | Raw reasoning | Compact reasoning | Raw provider time | Compact provider time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| AuthResult repetition 1 | 302 | 1,162 | 92 | 810 | 10.6s | 27.0s |
| Checkout repetition 1 | 508 | 1,612 | 205 | 1,137 | 16.0s | 47.4s |
| Checkout repetition 3 | 438 | 1,230 | 131 | 855 | 10.3s | 28.5s |

The complete sparse call accounting was 48 on DeepSeek (24 acquisition, 12 raw, 12 checkpoint, zero recovery) and 51 on Z.AI (24 acquisition, 12 raw, 12 checkpoint, three recovery). At branch median, DeepSeek raw/checkpoint provider time was 1.84s/1.82s with 260.5/298.5 output tokens; separate reasoning usage was unavailable. Z.AI raw/checkpoint-plus-recovery provider time was 12.58s/28.89s with 505.5/1,452 output tokens and 175/1,075 reasoning tokens. The median Z.AI compact branch still had one call because only three cells recovered, but the reasoning and latency distribution remained materially worse.

These measurements refine the next hypothesis. The checkpoint representation did not fail in the two checkout cells; automatic permission to reacquire literal evidence allowed model caution to override already-demonstrated sufficiency. Recovery must therefore become a controller decision that can allow, narrow or reject a model proposal. The first adaptive policy will be a conservative waste-prevention gate rather than a learned optimizer. Its normative contract, allowed/forbidden signals, provider-aware economic boundary and acceptance tests are frozen in [`../architecture/adaptive-evidence-policy.md`](../architecture/adaptive-evidence-policy.md).

### Adaptive policy deterministic slice

The first step-12 slice is now implemented only in the experimental harness. A schema-versioned builder projects public state from one `ActivationSession` decision into a deeply immutable input: structured sufficiency, checkpoint freshness, proposal target, current/authorized references, retrieval signals, task risk/reversibility/literal need, remaining budgets and a versioned provider cost profile. Unexpected policy-envelope fields are rejected, and a regression explicitly proves that an injected private `evaluator` field cannot cross the boundary.

The pure selector now denies cautious recovery after fresh deterministic sufficiency, as well as exhausted-budget, unknown/stale-reference, unlikely-impact and non-blocking proposals. It allows only an inspectable public blocker or explicit exact-edit/verification literal need. Provider costs are copied into immutable audit output but do not alter sufficiency: the same supported decision is denied recovery under both cheap and expensive profiles. The recommendation cannot execute tools, mutate DecisionState, grant permission or determine truth.

Eight regressions raised the complete local suite from 553 to 561 tests. No provider call or production path changed in that slice.

The next deterministic increment advances the policy input to schema v2 with public recovery options. Each option names the same inspectable blocker, a bounded reference set, categorical `complete | partial | none` coverage and estimated projected characters. The selector never adds a source outside the proposal and never reads evaluator state or unread source content. Among complete, current, authorized and in-budget subsets it deterministically chooses the fewest references, then the fewest projected characters, then stable option id. A smaller set produces `narrow`; a multi-reference request without a complete public option is denied rather than guessed.

The second-recovery gate now requires a blocker that remains open after the first acquisition and proposal impact categorized as `required`, in addition to the existing source and budget checks. Three new regressions cover AuthResult-shaped two-to-one narrowing, refusal to narrow from partial evidence and second-recovery denial/allowance. At that boundary the complete suite passed 564 tests. No provider was called and production remained unchanged.

### Controlled replay of the negative Z.AI cells

The immutable offline protocol `navbrain-adaptive-recovery-replay-v1` now replays the exact three recovery proposals and accepted final answers recorded by `main-matrix-zai-20260922-v3`. It uses two separate fixtures:

- the public fixture contains only runtime-visible DecisionState/sufficiency, proposal, current authorized references, public recovery options, retrieval/task/budget/provider telemetry and the recorded result;
- the private evaluator contains expected policy dispositions, expected selected references, semantic patterns and required citation paths.

All three policy recommendations are computed before the evaluator is validated or applied. Injecting evaluator state into the public policy input is rejected. Tampering with the evaluator can fail the assessment but cannot change the previously computed recommendation.

| Cell | Disposition | Selected | Suppressed | Avoided literal chars |
| --- | --- | --- | --- | ---: |
| AuthResult r1 | `narrow` | `authService.ts` | `authTypes.ts` | 635 |
| Checkout r1 | `deny` | none | `featureFlags.ts`, `checkoutFlow.ts` | 1,359 |
| Checkout r3 | `deny` | none | `featureFlags.ts` | 683 |

The replay passed 3/3 disposition, selected-reference, semantic, provenance and current-source checks. Totals were one selected reference, four suppressed references and 2,677 withheld literal characters. Only complete denial is credited as an avoided call: the two checkout cells sum to two calls, 19,943 serialized request characters, 4,479 input tokens, 1,151 output tokens, 380 reasoning tokens and 27,396 ms of recorded provider time. AuthResult still requires one call and is credited only with eliminating the redundant type source.

This is a controlled counterfactual accounting result. It proves that the deterministic policy classifies the recorded cases as intended without evaluator leakage and that their already-recorded accepted answers/provenance satisfy the frozen evaluator. It does not prove that a fresh model call under the new denial/narrowing path would emit the same answer, token usage or latency. That remains the responsibility of the later frozen DeepSeek/Z.AI adaptive batch. No external call or production change occurred. Three replay regressions raised the complete local suite to 567 tests.

### Versioned provider-aware economics

Adaptive policy schema v3 now replaces the old opaque `highCostSecondCall` flag with two explicit public objects: a versioned measured provider profile and an estimate for the proposed recovery. The profile records provider/model identity, source protocol and batch ids, sample count, availability for input/output/reasoning/latency/cache and categorical ceilings derived from the frozen raw follow-up baseline. The estimate records additional calls, input, cached input, output, reasoning and latency without evaluator state.

The first profiles deliberately preserve missing data. DeepSeek's 12-cell sparse batch exposes a raw follow-up median of 260.5 output tokens and 1.84 seconds, so its integer ceilings are 261 and 1,840 ms; the repository does not freeze an absolute raw median input, separate reasoning or cache value, so those thresholds remain `unavailable`. The Z.AI negative-cell cohort exposes raw medians of 2,985 input, 438 output, 131 reasoning tokens and 10.6 seconds across the same three cells being controlled. Its cache value is unavailable. No unavailable field is treated as zero or a cache discount.

Threshold admission is intentionally asymmetric:

```text
material blocker + estimate within every available ceiling
  -> economically admissible

material blocker + any available ceiling exceeded
  -> deny optional recovery

mandatory/required evidence or exact literal need
  -> remain admissible
  -> record every exceeded metric for audit
```

Five new deterministic regressions cover material pass/fail, required-evidence bypass, unavailable reasoning/cache behavior, both frozen profiles and reported-cache discounting. The controlled Z.AI replay remains 3/3 under policy revision 3. AuthResult exceeds the Z.AI output/reasoning/latency ceilings but remains `narrow` because its mandatory gap requires evidence; both already-sufficient checkout recoveries remain denied before economics can weaken sufficiency. The complete suite now passes 572 tests. No provider was called and no production path changed. Frozen live adaptive batches are the next gate.

### Frozen adaptive live runner

The test-only protocol `navbrain-adaptive-evidence-v1` now carries schema-v3 advice into the existing Extension Host live path. It deliberately reuses the sparse matrix's four tasks, exact candidate ordering, three branch orders, workspace sources and evaluator assertions. Acquisition and raw replay are unchanged. Only checkpoint tool proposals cross the new seam:

```text
model recovery proposal
  -> public checkpoint gap/current-reference projection
  -> schema-v3 allow | narrow | deny
  -> selected literal source or compact denial observation
  -> terminal answer still evaluated privately
```

Uncovered identifiers come from the already-public checkpoint projection rule. A non-empty identifier becomes a mandatory gap target; complete recovery options are limited to proposed, authorized, current sources whose acquired literal content contains that identifier. With no uncovered identifier, the fresh checkpoint is structurally sufficient and a cautious support reread is denied. This reproduces the intended AuthResult narrowing and checkout denial classes without consulting required evaluator paths.

Prepared manifests freeze evaluator revision 1, checkpoint revision 7, policy revision 3, provider/model, complete economic profile plus profile hash, recovery estimate, source/fixture/runtime/context hashes, three-read and three-call branch caps, and unchanged-workspace checks. DeepSeek and Z.AI preparations were each validated locally without a provider call. Three new focused regressions prove sufficient denial, exact-gap narrowing and evaluator-free input construction; the complete suite passes 575 tests. Fresh adaptive quality/economics remain unmeasured until the separate live batches run, so AgentRuntime integration remains blocked.

The first DeepSeek live calibration reached the provider and preserved a useful control failure. Acquisition and raw replay passed; checkpoint semantics passed with 60% lower input (`2,544 -> 1,108`) and no recovery, but it cited only `authTypes.ts` while the private provenance gate required both current contributing sources. The public projection had already exposed `requiresSecondFactor` as an uncovered identifier, and the prompt required recovery before asserting its behavior, but the model emitted a terminal answer anyway. Four provider calls used 7,265 input tokens in 7.36 seconds. This was not a policy allow/deny result because no recovery proposal reached the controller.

The protocol response is deterministic rather than prompt-only: under an adaptive controller, a terminal answer cannot be accepted while a public material identifier gap remains open and no resolving recovery has been delivered. The runner adds a compact controller notice, reserves the existing third branch call for recovery plus terminal answer, and records `terminalAnswerRejections`. A new regression proves `premature terminal -> forced proposal -> narrow to authService.ts -> accepted cited answer` within the three-call checkpoint cap. The suite therefore moves to 576 tests. Because the code changed after calibration, the original main manifests remain historical and fresh revision-bound manifests must be prepared before the next live run.

The revision-bound DeepSeek v2 calibration then passed in four calls. Its acquisition summaries already covered `requiresSecondFactor`, so the public gap set was empty, neither terminal rejection nor recovery was needed, and both branches cited both current sources. Follow-up input fell from 3,032 to 1,225 tokens (**-59.6%**); acquisition-inclusive input fell from 7,005 to 5,198 (**-25.8%**). This validates the complementary path: the deterministic gate does not force literal recovery when consolidation has already covered the identifier.

The subsequent DeepSeek v2 main batch passed its first three cells and stopped on the fourth before checkpoint creation. `checkout-rollout-flag` returned a terminal acquisition answer on call one instead of reading any locator. The source was a protocol-alias bug: `requireInitialRead` recognized `navbrain-dense-sparse-matrix-v1` but not the adaptive protocol that reuses the same sparse fixture. The evaluator correctly rejected the unacquired answer. Both sparse protocol identities now require the first read while later acquisition calls remain `auto`; a dedicated regression freezes that equivalence. The complete suite passes 577 tests. The stopped 13-call batch remains historical, and new manifests are required.

The adaptive live gate is now closed experimentally. DeepSeek's frozen adaptive batch `main-adaptive-deepseek-20260922-v3` passed 12/12 raw and 12/12 checkpoint branches in 48 calls. It acquired a 20.0% median of the 15 candidates, needed no checkpoint recovery, reduced median follow-up input 59.7% and reduced acquisition-inclusive input 25.7%. Z.AI's revision-bound `main-adaptive-zai-20260923-v12` passed 12/12 raw and 12/12 checkpoint branches in 49 calls after the acquisition prompt was made more generally implementation/contract aware. It acquired 13.3% of candidates at the median, reduced follow-up input 66.7% and acquisition-inclusive input 29.9%, with complete provenance, discipline and usage coverage.

The v12 Z.AI anatomy separates the remaining cost from evidence correctness. Eleven cells had no recovery request. One `checkout-rollout-flag` cell requested `src/config/featureFlags.ts` and `src/orders/checkoutFlow.ts` after the checkpoint was already sufficient; the policy denied it with `decision_sufficient`, `no_material_blocker` and `recovery_denied`, and the final answer still passed. That denial avoided literal source delivery but still cost a recovery/continuation call: raw follow-up used 2,981 input tokens, 447 output tokens, 121 reasoning tokens and 11.9s provider time, while checkpoint plus denied recovery used 2,905 input, 2,089 output, 1,663 reasoning and 48.5s. Across Z.AI v12, median raw/checkpoint reasoning moved from 127.5 to 1,327 tokens and median latency from 14.1s to 35.5s, so the next gate targets cognitive-cost handshakes rather than evidence validity.

The first Step 13 slice is deterministic and test-only. `runNavBrainEvidenceLifetimeFork` now accepts `checkpointRecoveryToolMode: "disabled-when-sufficient"`. On checkpoint branches with an adaptive controller, no uncovered public identifiers and an otherwise sufficient checkpoint, the harness omits `evidence.recoverSources` from the provider request rather than exposing the tool and denying a later proposal. Branch results now persist `recoveryToolAvailability` counts for offered versus disabled provider calls. A paired regression proves sufficient checkpoints disable recovery tools, while a public `requiresSecondFactor` gap still exposes the tool and allows recovery. That gate passed with 586 tests.

The controlled Z.AI Step 13 batch `main-pregate-zai-20260923-v1` then passed 12/12 raw and 12/12 checkpoint branches in 48 provider calls. Median acquired-candidate ratio was 16.7%. Median follow-up input fell 75.0% and acquisition-inclusive input fell 34.1%. Every checkpoint branch hid the recovery tool before the provider call (`offeredProviderCalls=0`, `disabledProviderCalls=12`), so no recovery phase ran. The exact old v12 denial-risk cell, `checkout-rollout-flag` repetition 3, now used four total calls instead of five; its checkpoint side used 778 input tokens and 34.5s provider time instead of 2,905 checkpoint+recovery input tokens and 48.5s. Quality, provenance, freshness, read discipline, usage coverage and workspace immutability all passed.

This closes the denied-recovery handshake gate. It also exposes the next cost layer more cleanly. In the same pre-gated Z.AI batch, median checkpoint reasoning remained higher than raw replay (1,625.5 vs 154 tokens), median checkpoint output remained higher (1,911.5 vs 482.5 tokens) and median checkpoint latency remained higher (39.4s vs 11.2s). The remaining tax is therefore no longer caused by literal recovery delivery or deny handshakes; it is a PromptProjection/instruction/cognitive-cost behavior of the compact checkpoint path.

The first AgentRuntime integration smoke is now deterministic and no-provider. The default-off `AgentRunRequest.contextProjection.enabled` seam is exercised through the actual Native and JSON prompt builders on the same two-step runtime state, once with raw replay and once with checkpoint projection. In both protocols, the projected request omits only the consumed raw literal evidence, injects compact checkpoint summary and current provenance, preserves the retained evidence and reduces serialized prompt characters. The JSON path also surfaces projection telemetry in the payload. The suite now passes 588 tests. This proves effective request-shape control; live provider economics are measured by the separate bounded runtime/provider smoke.

The bounded provider smoke then passed on both configured cloud targets through the real Extension Development Host profile path. The runner now writes a versioned, non-secret `.nav-projection-smoke.json` manifest into an otherwise empty smoke workspace, launches VS Code with `--extensionDevelopmentPath` and lets the development extension auto-run the smoke from that marker. It no longer depends on `--extensionTestsPath` or the Extension Host inspector, so already-open normal profile instances can still pass target, report path, output cap and `allowUnavailableProfile` settings into the Extension Host while preserving Secret Storage access. It also normalizes the documented `zai` target to the configured OpenAI-compatible GLM provider profile. DeepSeek `deepseek-v4-flash` passed in 2 provider calls with request characters `8,333 -> 3,563` (-57.2%), input tokens `2,141 -> 823` (-61.6%), output tokens `65 -> 88` and provider elapsed time `2,320 ms -> 1,038 ms`. Z.AI/GLM `zai:glm-5.3-flash` passed in 2 provider calls with request characters `8,333 -> 3,563` (-57.2%), input tokens `1,829 -> 732` (-60.0%), output tokens `306 -> 454`, reasoning tokens `162 -> 346` and provider elapsed time `11,756 ms -> 13,029 ms`. Artifacts persist only hashes plus usage/latency metrics; prompts, raw responses and credentials are not stored. Production callers still leave `contextProjection` disabled by default.

The follow-up `BoundedDecisionTurn` smoke added a third branch that admits only sufficient/fresh/gap-free checkpoints, frames the turn as `COMMIT`, and removes investigative tools for that turn. Both targets passed quality/provenance in three calls, but the first commit wording did not pass the primary Z.AI economic hypothesis. DeepSeek bounded projection was mixed versus normal projection: input `822 -> 1,020`, output `158 -> 134`, elapsed `1,465 ms -> 1,387 ms`. Z.AI regressed versus normal projection: input `732 -> 918`, output `290 -> 528`, reasoning `156 -> 340`, elapsed `7,622 ms -> 12,226 ms`. The result validates the hard runtime boundary but shows that explicit commit framing can itself add enough prompt/cognitive surface to push Z.AI back toward raw-like output and reasoning.

The compact bounded-turn v2 revision then shrank the commit prompt and removed the full `decisionTurn` object from the JSON payload while preserving final-only semantics and the `tools = []` boundary. The full deterministic suite passed 591 tests, and both live dev-host smokes passed quality/provenance. DeepSeek boundedProjection v2 improved over normal projection: request chars `3,551 -> 3,072`, input `822 -> 732`, output `85 -> 107`, elapsed `1,266 ms -> 1,214 ms`. Z.AI boundedProjection v2 fixed the input regression and slightly reduced total reported tokens versus normal projection: request chars `3,551 -> 3,072`, input `732 -> 644`, total `1,250 -> 1,232`; however output, reasoning and latency remained worse: output `518 -> 588`, reasoning `398 -> 434`, elapsed `5,080 ms -> 13,674 ms`. The remaining failure was therefore narrower: the bounded commit turn controlled request/input size, but Z.AI still treated the compact final-generation path as cognitively more expensive than ordinary projection.

The accepted fast-effort bounded-turn slice then made commit-only bounded calls request `latencyPreference: "fast"`. For GLM-5.3/5.3-Flash, the OpenAI-compatible request policy maps that to `reasoning_effort: "low"` without changing the saved profile; explicit profile options still override the default. The smoke also records each branch's latency preference and accepts temporary `--reasoning-effort` / `--request-options-json` overrides for isolated experiments. In the final measured run, raw and normal projection used `balanced`, while boundedProjection used `fast`. DeepSeek passed with boundedProjection better than projection: request chars `3,551 -> 3,068`, input `822 -> 732`, output `152 -> 137`, elapsed `1,734 ms -> 1,159 ms`. Z.AI passed with boundedProjection better than projection across all reported dimensions: request chars `3,551 -> 3,068`, input `732 -> 644`, output `556 -> 71`, reasoning `456 -> 0`, elapsed `13,766 ms -> 3,654 ms`. Quality, provenance and usage coverage passed on both targets. This closes the synthetic bounded commit-turn cognitive-cost gate; production remains default-off until a controlled real-AgentRuntime enablement gate is defined.

The controlled real-AgentRuntime branch then passed in the Development Host smoke. The runner now also executes `runtimeBoundedProjection` through `AgentRuntime.run()` with a fake read tool registered in the tool registry. The smoke fails if the commit-only boundary is not admitted, if tools reach the provider, if a tool executes, if more than one model decision is made, or if quality/provenance markers are missing. The initial empty-consumed-index attempt failed as expected by exposing tools, proving incomplete checkpoints do not activate the boundary. The corrected run passed in 8 provider calls total across DeepSeek and Z.AI. DeepSeek runtimeBoundedProjection used request chars/input/output/elapsed `1,609/314/92/1,370 ms`; compared with normal projection this was `-1,942` request chars, `-508` input tokens and `-15` output tokens, with `+168 ms` elapsed. Z.AI/GLM used `1,609/312/78/1,832 ms` with `0` reasoning; compared with normal projection this was `-1,942` request chars, `-420` input, `-380` output, `-344` reasoning and `-2,409 ms` elapsed. The branch still uses synthetic checkpoint evidence and does not enable production callers.

The next deterministic slice added real-task caller enablement for continuations. `runAgentTaskWithContinuations` can now receive an explicit projection builder, and `AgentConversationRunner` uses it only when `enableContinuationContextProjection` is true. The projection is derived from the previous real `AgentRunResult`; it admits only successful observations with path plus source version metadata, records compact support without raw contents, and leaves ordinary tools available because the continuation is not a commit-only turn. The regression forces a real continuation after the per-round step budget, verifies `checkpointProjection` carries `src/fixture-19.ts @ sha-19`, verifies recent consumed steps are represented as `covered by continuation checkpoint`, and verifies the raw literal marker is absent from the effective request while `workspace.readFile` remains available. The full suite now passes 594 tests.

The live continuation comparison then passed through the same real Development Host profile path used by the bounded runtime smoke. Command: `npm run test:agent:continuation-projection-smoke -- --targets=deepseek:deepseek-v4-flash,zai:glm-5.3-flash --max-provider-calls=8 --max-output-tokens=1024 --timeout-ms=180000`. Run id: `continuation-projection-2026-09-24T11-26-25-796Z`; report artifact: `artifacts/agent-continuation-projection-smoke/continuation-projection-2026-09-24T11-26-25-796Z.json`. The report stores hashes plus usage/latency/inspection metadata, not prompts, raw model responses or credentials.

| Provider | Branch | Request chars | Input | Output | Reasoning | Elapsed | Calls | Inspection |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| DeepSeek `deepseek-v4-flash` | raw continuation | 8,849 | 2,700 | 29 | n/a | 2.015s | 1 | raw literal visible, no checkpoint, `workspace.readFile` visible |
| DeepSeek `deepseek-v4-flash` | projected continuation | 5,282 | 1,466 | 29 | n/a | 1.064s | 1 | raw literal omitted, checkpoint visible, `workspace.readFile` visible |
| Z.AI/GLM `glm-5.3-flash` | raw continuation | 8,849 | 2,256 | 531 | 330 | 15.261s | 1 | raw literal visible, no checkpoint, `workspace.readFile` visible |
| Z.AI/GLM `glm-5.3-flash` | projected continuation | 5,280 | 1,303 | 238 | 83 | 9.660s | 1 | raw literal omitted, checkpoint visible, `workspace.readFile` visible |

Projected continuation therefore reduced DeepSeek request chars by 3,567 and input by 1,234 tokens, with unchanged output and lower latency. It reduced Z.AI request chars by 3,569, input by 953 tokens, output by 293 tokens, reasoning by 247 tokens and latency by 5.601s. This is a narrower result than broad production readiness: the fixture is synthetic and single-turn, and ordinary tools remain available. It does close the Step 17 gate that the real caller can convert previous runtime evidence into a smaller provider-bound continuation request without losing provenance, tool surface or one-call finalization.

The follow-up deterministic Step 18 slice moved continuation projection from "caller passes a projection" to an explicit admission policy inside `runAgentTaskWithContinuations`. The policy admits only recoverable continuations with an enabled, sufficient, fresh, gap-free checkpoint, non-empty path/sourceVersion provenance and consumed step indexes that exist in the previous result. Every unsafe or incomplete case falls back to raw replay: disabled flag, missing builder, empty projection, builder error, disabled projection, missing checkpoint, insufficient/stale/gap-bearing checkpoint, missing/invalid provenance and invalid consumed steps. A new `onContinuationProjectionDecision` hook reports the disposition and reason without storing prompt text. Deterministic coverage added the disabled/default case, valid admission, empty-projection fallback, builder-error fallback, invalid consumed-step rejection, admitted `AgentConversationRunner` request shape and unversioned-evidence raw replay fallback. The suite now passes 600 tests. No provider call was made for this policy slice; the next live gate must traverse `AgentConversationRunner` with the policy enabled.

The lower-level dev-host continuation projection smoke was re-run after the policy code to confirm request economics were not disturbed. Run id `continuation-projection-2026-09-24T11-43-54-276Z` passed in 4 provider calls. DeepSeek raw/projected continuation used request chars `8,849 -> 5,282`, input `2,700 -> 1,466`, output `29 -> 29` and elapsed `1.826s -> 1.139s`. Z.AI/GLM used request chars `8,849 -> 5,280`, input `2,256 -> 1,303`, output `539 -> 336`, reasoning `206 -> 62` and elapsed `12.553s -> 10.362s`. Inspection again showed raw literal only in the raw branch, checkpoint projection only in the projected branch, `workspace.readFile` visible in both branches and no tool execution. This is a revalidation of the synthetic provider smoke, not the real-conversation policy gate.

### Reasoning/thinking profile calibration for continuation projection

The next exploratory calibration varied provider reasoning controls on the same synthetic continuation projection smoke. The first pass was a single-sample profile check, not a policy decision. The goal was to see whether compact continuation projection interacts differently with GLM reasoning effort and DeepSeek thinking mode.

| Provider profile | Run id | Raw input/output/reasoning/latency | Projected input/output/reasoning/latency | Projected delta |
| --- | --- | ---: | ---: | --- |
| Z.AI/GLM `reasoning_effort=low` | `continuation-projection-2026-09-24T11-48-37-642Z` | `2256 / 43 / 0 / 5.886s` | `1303 / 93 / 0 / 9.152s` | input down, output/latency up |
| Z.AI/GLM `reasoning_effort=high` | `continuation-projection-2026-09-24T11-49-29-189Z` | `2256 / 180 / 39 / 8.085s` | `1302 / 147 / 0 / 7.177s` | input/output/reasoning/latency down |
| Z.AI/GLM `reasoning_effort=max` | `continuation-projection-2026-09-24T11-50-21-753Z` | `2256 / 409 / 228 / 8.984s` | `1303 / 564 / 178 / 13.939s` | input/reasoning down, output/latency up |
| DeepSeek default | `continuation-projection-2026-09-24T11-51-18-606Z` | `2700 / 29 / n/a / 1.360s` | `1466 / 29 / n/a / 0.929s` | input/latency down |
| DeepSeek `thinking.type=disabled` | `continuation-projection-2026-09-24T11-53-36-325Z` | `2700 / 29 / n/a / 1.410s` | `1466 / 29 / n/a / 1.015s` | input/latency down |
| DeepSeek `thinking.type=enabled` | `continuation-projection-2026-09-24T11-53-54-968Z` | `2725 / 150 / 63 / 1.825s` | `1491 / 196 / 37 / 1.626s` | input/reasoning/latency down, output up |

Two observations matter for later policy work. First, DeepSeek accepted `thinking.type=enabled` and then reported reasoning tokens; default and explicit disabled behaved nearly identically in this fixture and did not report reasoning tokens. Second, GLM `low` is not automatically cheapest end-to-end for this continuation prompt: it zeroed reasoning but produced a slower projected branch in this single run. `high` was the best GLM sample here, while `max` increased projected output and latency. These results seeded the repeated profile matrix below before any provider-aware default change.

### Repeated continuation profile matrix

The follow-up matrix added `npm run test:agent:continuation-profile-matrix`, a sanitized live runner that repeats the same continuation projection smoke across a provider/profile matrix and stores aggregate usage/latency artifacts under `artifacts/agent-continuation-profile-matrix/`. The runner compiles first through the npm script, supports profile subsets, inter-run delay and request-option overrides, and records only child run ids, metrics, hashes/paths and pass/fail status.

DeepSeek was run until each profile had 10 successful provider reports. The first full batch had Development Host report timeouts, so targeted top-up batches filled the missing successful samples. Those timeouts are harness/host instability rather than model failures; all counted provider reports passed the smoke assertions.

| Provider profile | Successful reports | Raw input median | Projected input median | Input reduction | Output delta median | Reasoning delta median | Latency delta median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| DeepSeek default | 10 | `2700` | `1466` | `45.7%` | `0` | n/a | `-323 ms` |
| DeepSeek `thinking.type=disabled` | 10 | `2700` | `1466` | `45.7%` | `0` | n/a | `-465.5 ms` |
| DeepSeek `thinking.type=enabled` | 10 | `2725` | `1491` | `45.3%` | `-1.5` | `-4` | `-669.5 ms` |

DeepSeek therefore showed stable continuation input savings across repeated runs. Default and explicit disabled were effectively identical for this fixture. `thinking.type=enabled` exposed reasoning tokens and remained net positive on median, but with higher output/reasoning variance than the non-thinking/default paths.

Z.AI/GLM was run once across 10 repetitions per reasoning profile with a 5s inter-run delay; all 30 reports passed.

| Provider profile | Successful reports | Raw input median | Projected input median | Input reduction | Output delta median | Reasoning delta median | Latency delta median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GLM `reasoning_effort=low` | 10 | `2256` | `1303` | `42.2%` | `+39.5` | `0` | `+758 ms` |
| GLM `reasoning_effort=high` | 10 | `2256` | `1303` | `42.2%` | `-60` | `-34.5` | `+2071 ms` |
| GLM `reasoning_effort=max` | 10 | `2256` | `1303` | `42.2%` | `-69.5` | `-50.5` | `+2883.5 ms` |

The repeated matrix supersedes the single-sample impression that GLM `high` was the best general profile. `high` did reduce projected output and reported reasoning better than `low`, but it did not improve median latency. `max` reduced output/reasoning at the median but had the worst latency behavior and severe outliers. `low` is the cheapest-looking GLM continuation profile only on reasoning tokens, not on output or elapsed time. No GLM reasoning profile in this repeated continuation fixture clears a broad provider-default change by itself.

The architectural interpretation is therefore:

- continuation projection reliably reduces provider input for DeepSeek and GLM;
- DeepSeek turns that input reduction into stable latency savings in this fixture;
- GLM can spend the saved input budget on output/reasoning/latency depending on the effort profile;
- provider effort controls are valid experimental levers, but must be phase-specific and economics-gated;
- the next gate should not blindly switch GLM continuations to `high`; it should define a provider-aware production enablement policy that can admit, deny or constrain projection based on measured economics while preserving the universal sufficiency/provenance/freshness rules.

### Real AgentConversationRunner continuation projection gate

The next Step 18 gate moved from the lower-level continuation request smoke to a real `AgentConversationRunner` continuation path. The runner command was `npm run test:agent:conversation-continuation-projection-smoke -- --targets=deepseek:deepseek-v4-flash,zai:glm-5.3-flash --max-provider-calls=8 --max-output-tokens=1024 --timeout-ms=180000`. Run id `conversation-continuation-projection-2026-09-24T12-08-02-695Z` passed, with report artifact `artifacts/agent-conversation-continuation-projection-smoke/conversation-continuation-projection-2026-09-24T12-08-02-695Z.json`.

This smoke intentionally scripts the pre-continuation read decisions to force a recoverable `max_steps` stop, then delegates the continuation decision to the real configured provider through the normal Development Host profile and Secret Storage. That isolates the admission policy without spending live calls to manufacture the prior state. It still traverses `AgentConversationRunner`, `runAgentTaskWithContinuations`, `buildAgentTaskContinuationContextProjection`, `onContinuationProjectionDecision`, working-memory projection and provider request construction.

| Provider | Branch | Live calls | Scripted reads | Request chars | Input | Output | Reasoning | Latency | Projection telemetry |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| DeepSeek | raw | 1 | 28 | `11,760` | `3,118` | `31` | n/a | `1.745s` | `disabled / flag_disabled` |
| DeepSeek | projected | 1 | 28 | `8,234` | `1,881` | `31` | n/a | `1.030s` | `admitted / admitted`, 8 refs |
| Z.AI/GLM | raw | 1 | 20 | `11,329` | `2,545` | `512` | `397` | `12.927s` | `disabled / flag_disabled` |
| Z.AI/GLM | projected | 1 | 20 | `8,120` | `1,752` | `598` | `441` | `12.856s` | `admitted / admitted`, 8 refs |

Projected-vs-raw deltas were `-3,526` request chars and `-1,237` input tokens for DeepSeek, with output unchanged and latency down `715ms`; and `-3,209` request chars and `-793` input tokens for Z.AI/GLM, with output `+86`, reasoning `+44` and latency down `71ms`. Both projected branches hid the raw consumed literal sentinel, exposed checkpoint projection, preserved the read tool surface and recorded no extra live provider calls.

### Provider-aware continuation enablement gate

Step 19 then added an economic gate after the existing continuation projection admission policy. The ordering is explicit: epistemic admission still runs first and remains provider-independent. Only after a projection is sufficient, fresh, gap-free, backed by path/sourceVersion provenance and linked to valid consumed steps can the optional economic policy admit it, deny it or report a provider effort preference. The decision telemetry now includes `decisionKind`, separating `denied_epistemic` from `denied_economic` and `admitted_with_provider_preference`, plus sanitized `economics` metadata when present. No prompt text, raw model response or credential data is stored.

Focused deterministic coverage proves three boundary cases:

- otherwise valid projection denied by provider economics returns `denied / economic_policy_denied / denied_economic` and falls back to raw replay;
- stale or otherwise invalid checkpoint state stops at `denied_epistemic` and does not evaluate economics;
- an admitted provider effort preference is reported as telemetry without changing sufficiency, provenance or tool authority.

The real `AgentConversationRunner` smoke was extended from two branches to three:

```text
rawConversationContinuation
projectedConversationContinuation
economicDeniedConversationContinuation
```

Run `conversation-continuation-projection-2026-09-24T15-45-59-794Z` passed in 6 live provider calls through the normal Development Host profile/Secret Storage path. The economic-denied branch constructs a valid projection, rejects it only through the economic policy, and must render raw replay rather than checkpoint projection.

| Provider | Branch | Request chars | Input | Output | Reasoning | Latency | Telemetry |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| DeepSeek | raw | `11,760` | `3,118` | `31` | n/a | `1.851s` | `disabled / flag_disabled` |
| DeepSeek | projected | `8,234` | `1,881` | `31` | n/a | `1.228s` | `admitted / admitted` |
| DeepSeek | economic-denied | `11,760` | `3,118` | `88` | n/a | `1.053s` | `denied / economic_policy_denied / denied_economic` |
| Z.AI/GLM | raw | `11,329` | `2,545` | `714` | `533` | `19.016s` | `disabled / flag_disabled` |
| Z.AI/GLM | projected | `8,120` | `1,753` | `949` | `823` | `23.693s` | `admitted / admitted` |
| Z.AI/GLM | economic-denied | `11,329` | `2,545` | `768` | `603` | `20.776s` | `denied / economic_policy_denied / denied_economic` |

The key property is structural, not that the forced economic-denied branch is cheaper: request chars and input tokens match raw replay exactly for both providers, checkpoint projection is not visible, raw evidence remains visible, and live provider calls do not increase. This proves economic fallback can prevent projection admission without weakening the universal epistemic gate or changing ordinary tool, approval, verification and mutation authority.
