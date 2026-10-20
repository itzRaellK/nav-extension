# Decisions

Status: active
Updated: 2026-09-24

## Purpose

Record durable project decisions in one place.

## Scope

Use this file for decisions that should survive context compaction and future refactors. Keep detailed implementation notes in the relevant architecture document.

Keep architecture decision records consolidated here. New records include a stable ID, date, status, context, decision, alternatives, consequences and evidence. Existing entries remain historical decisions; do not invent missing dates or retroactive evaluations.

## Current State

These decisions are active and should guide implementation unless a future decision explicitly replaces them.

## Decisions

### Nav Owns The Agent Runtime

Decision: Nav is the agent runtime; models are replaceable resources selected by role and capability.

Reason: This keeps the extension useful across local models, free endpoints and paid providers without coupling the system to one model family.

### Intent Is Orchestrated Before Routing

Decision: intent is resolved by `IntentOrchestrator`; `ModelRouter` only selects a model from an already resolved intent.

Reason: regex-based router intent made product behavior brittle and hid the real orchestration problem.

### Agent Tools Are The Boundary

Decision: the model can only request declared tools. Filesystem, terminal, Git, diagnostics and VS Code APIs stay behind tool implementations.

Reason: this keeps execution observable, permissioned, cancelable and testable.

### Validation Is A Runtime Concern

Decision: `AgentVerifier` owns post-edit verification using existing tools such as `git.diff`, `diagnostics.get` and `tests.run`.

Reason: validation must be consistent across models and should not depend on a model remembering to run checks.

### ProjectMemory Is Durable Context

Decision: stable project facts, conventions and completed agent run summaries are persisted per workspace.

Reason: long-running development should not depend only on the current context window.

### NavBrain Embeddings Are Capability-Based

Decision: NavBrain uses configured model profiles with capability `embedding` instead of a hardcoded embedding model setting.

Reason: embedding models are replaceable resources like chat, context and agent models; NavBrain should fail with clear onboarding when no embedding-capable model is configured.

### Broad Tasks Use Bounded Subtask Orchestration

Decision: broad Agent Mode work should be decomposed into sequential, dependency-aware subtasks with focused context packets. Each child uses the existing `AgentRuntime`, produces a compact receipt and is verified before dependent work continues.

Reason: Nav's job is to help any model focus. Small models need bounded tasks to fit in memory and avoid tool-loop drift. Larger models still benefit from explicit contracts, lower context waste, better auditability, safer undo/resume and verification boundaries.

Constraints:

- this is core orchestration, not an unrestricted multi-agent swarm or a small-model-only fallback;
- root and child work have independent budgets;
- child size is adaptive by model profile, risk, coupling and available context;
- child runs inherit the root change set and cannot mutate undeclared paths;
- runtime operation kinds stay closed; artifact `kind` and `role` labels stay open and semantic, optionally supplied by `workspace.planChanges` operation metadata;
- executable tool input shapes are reinforced through prompt shape cards and deterministic normalization before execution;
- exact file content is reread when required; child transcripts are replaced by receipts;
- execution is sequential until conflict detection and undo composition support safe parallelism.

### ADR-2026-09-18-01: Match Structured Command Evidence

Date: 2026-09-18. Status: accepted.

Context: a planned `node --check script.js` operation was not recognized because the terminal records the executable and arguments separately. The previous comparison ignored the arguments.

Decision: parse the planned literal command into executable and ordered arguments and compare them to the latest matching execution. Completion requires a confirmed zero exit code and no timeout. Reject malformed quoting and shell expressions in this comparison; preserve exact argument boundaries and case.

Alternatives: retaining string-only comparison preserves the reproduced defect. Comparing only the executable would accept different commands. Neither satisfies the evidence requirement.

Consequences: the verifier recognizes the correct execution without relaxing success criteria. This parser compares evidence; it does not execute shell syntax or change terminal permissions.

Evidence: [diagnosis, regression and focused live verification](../diagnostics/deepseek-2026-09-17.md#evidencia-de-comando-reproducao-e-correcao-em-1809), [implementation](../../src/core/agent/agentSubtaskCompletion.ts), [regression tests](../../src/test/agentSubtaskCompletion.test.ts).

Extension on the same date: the four-file contract migration exposed the same representation mismatch in the command scope guard before execution. Both comparisons now use the [shared literal parser](../../src/core/agent/agentCommandLine.ts). Scope matching preserves executable/argument boundaries, case and internal spaces; a bare executable does not authorize additional arguments. Explicit tool-name declarations retain their existing meaning, and terminal approval policy remains separate. [Runtime regressions](../../src/test/agentRuntime.test.ts) cover valid quoting and mismatches; the [live rerun](../diagnostics/deepseek-2026-09-17.md#mudanca-de-contrato-entre-quatro-arquivos-em-1809) executed the declared inline check successfully. This extends enforcement consistency without allowing placeholders or fuzzy matching.

The subsequent [verify.command regression](../diagnostics/deepseek-2026-09-17.md#escopo-de-verifycommand-no-terminal-em-1809) extends the scope filter consistently: both terminal and test tools consider concrete `command` and `verify` declarations. Previously, the terminal rejected a valid verification in mixed plans and ignored restrictions in verification-only plans. Structural matching and approval requirements remain unchanged. Five focused scenarios and the 330-test suite passed; the live mixed-plan check executed with exit code zero.

### ADR-2026-09-18-02: Read Companion Artifacts Within Subtask Write Boundaries

Date: 2026-09-18. Status: accepted.

Context: the CSS creation subtask could not read the HTML produced earlier. Its receipt omitted the selectors it needed. Enabling this read also exposed a merge defect: reading a previously created file could erase its mutation marker from the aggregate working set.

Decision: allow creation subtasks to read relevant workspace files and provide references to completed artifacts when reading tools are available. Keep each child's write scope enforced. When merging working sets, a later read refreshes the SHA while preserving the prior mutation operation.

Alternatives: relying only on the truncated receipt leaves exact interfaces unavailable. Expanding write permissions is unnecessary for consulting those interfaces. A richer Receipt V2 and explicit ContextEnvelope remain separate, unimplemented proposals.

Consequences: child tasks can consult current code and reuse its identifiers; cross-child reads preserve files for final verification. Reading is still model-directed and can be redundant. The change does not guarantee that the model interprets every interface correctly.

Evidence: [diagnosis, regression and live result](../diagnostics/deepseek-2026-09-17.md#integracao-htmlcss-em-1809), [subtask architecture](../architecture/subtask-orchestration.md), [scope tests](../../src/test/agentSubtasks.test.ts), [runner integration tests](../../src/test/agentConversationRunner.test.ts) and [working-set tests](../../src/test/agentCorrection.test.ts).

### ADR-2026-09-18-03: Preserve Fresh Reread Evidence

Date: 2026-09-18. Status: accepted.

Context: after executing an unchanged file read, the runtime replaced its content with a reference to a previous step. Bounded memory could omit that previous observation, leaving the model unable to recover the code through a reread.

Decision: preserve the content returned by file and range reads; apply the existing prompt limits afterwards. Keep loop guards and budgets unchanged.

Alternatives: retaining the SHA-based substitution reproduces the missing-evidence defect. Conditional deduplication would need to prove that the referenced content remains available in the actual prompt; that optimization is deferred.

Consequences: rereads can restore omitted evidence. This may send more content within the existing context limit; it does not establish fewer tool calls or lower token cost. Historical cache metrics must not be interpreted as a current redundancy measurement.

Evidence: [regressions and captured live requests](../diagnostics/deepseek-2026-09-17.md#releitura-e-memoria-limitada-em-1809), [runtime](../../src/core/agent/agentRuntime.ts), [native/JSON request regression tests](../../src/test/agentRuntime.test.ts).

### ADR-2026-09-18-04: Preserve Mutation Confirmations Across Plan Revisions

Date: 2026-09-18. Status: accepted.

Context: refining the validation commands of an already applied change set made the runtime request the same four edits again. Completion only consulted tool results after the latest plan observation.

Decision: retain confirmed workspace operations across consecutive revisions of the same change-set ID while their kind and path/rename endpoints remain in scope. Reset evidence for a different plan; discard removed operations and never restore their old confirmations merely because they are reintroduced. Failed writes and new operations remain pending. The rule applies within one runtime run.

Alternatives: counting all historical writes ignores plan boundaries; resetting on every revision reproduces unnecessary mutation requests. Matching explanatory prose would also discard confirmations when reasons are rephrased. Structural evidence remains distinct from functional verification.

Evidence: [trace, regressions and replay](../diagnostics/deepseek-2026-09-17.md#conclusao-apos-revisao-de-plano-em-1809). The 325-test suite passed. The live rerun produced correct code but failed on a separate verification path, so it is not evidence of reliable end-to-end completion.

### ADR-2026-09-18-05: Reserve Review Context For Recent Outcomes

Date: 2026-09-18. Status: accepted.

Context: unbounded tool inputs and metadata exhausted the review context before the latest successful verification. The reviewer saw earlier blocked attempts and reported that validation had never executed.

Decision: keep the 22K character limit, bound the introductory sections and individual evidence fields, and prioritize recent tool/verifier entries regardless of success or failure. Record execution outcomes before long text and preserve both ends of long observations. Mark omitted entries and truncated content explicitly; missing evidence is not a recorded failure.

Alternatives: increasing the overall limit postpones the same failure; retaining only successful evidence can conceal a later regression. Suppressing the warning without correcting its evidence would weaken review. No review bypass or new context architecture was introduced.

Consequences: recent results survive oversized plans, inputs and prose, but older or intermediate content may still be omitted. Structured status does not replace functional assertions or guarantee a complete review.

Evidence: [regressions, original-trace replay and live request](../diagnostics/deepseek-2026-09-17.md#evidencia-recente-no-contexto-do-revisor-em-1809), [implementation](../../src/core/agent/agentReviewer.ts), [tests](../../src/test/agentReviewer.test.ts). The 333-test suite passed; the live rerun completed with clean review and independent acceptance checks.

### ADR-2026-09-18-06: Ignore Negated Actions In Deterministic Fallback

Date: 2026-09-18. Status: accepted.

Context: the counter diagnostic exhausted the root planning steps without a structured change set. Deterministic inference matched `crie` inside `nao crie arquivos`, turning an edit request into creation subtasks over existing files. One attempt hit an already-exists error before overwriting the file.

Decision: infer fallback operation kinds from affirmative clause prefixes, normalizing accents and apostrophes. Ignore the remainder of a clause after a recognized negation, including coordinated verbs, while allowing subsequent sentences to express positive requests. Keep structured-plan selection, budgets and mutation approval/scope unchanged.

Alternatives: raising the planning budget does not repair classification; changing this fixture's wording hides the defect. A general natural-language intent parser is outside this correction. Conservative omission can leave ambiguous phrasing to the regular runtime instead of manufacturing a mutation request.

Evidence: [six failing regressions, 339-test suite and live rerun](../diagnostics/deepseek-2026-09-17.md#negacao-na-inferencia-de-operacoes-em-1809). The real fallback switched to `edit` with identical inputs and functional checks passed. A separate duplicated assignment remained in the generated JavaScript and was flagged by review; this decision does not claim to solve unnecessary edits or review completion policy.

### ADR-2026-09-18-07: Preserve Alternative File Scope

Date: 2026-09-18. Status: accepted.

Context: a counter fix allowed edits to `index.html e/ou src/app.js` as necessary. Deterministic fallback created both child mutations, and coverage normalization would also add the JS file to an HTML-only plan. The correct JS became a required mutation target.

Decision: recognize explicit alternative lists (`and/or`, `e/ou` with multiple file paths in the same clause). Do not infer a mandatory multi-file plan or add omitted mutations for those lists. Clarify this distinction in the root planning prompt. Keep concrete model plans, mutation evidence, approvals and existing runtime limits intact.

Alternatives: loosening completion evidence would allow an unperformed required write to pass. Blocking every review warning would also reject advisory findings and would not fix the invented obligation. A general natural-language scope parser is outside this correction.

Evidence: [four failing regressions, preserved multi-file planning and live rerun](../diagnostics/deepseek-2026-09-17.md#arquivos-alternativos-nao-sao-mutacoes-obrigatorias-em-1809); 344 tests, types, lint and build passed. The live run avoided the forced child graph and passed external acceptance, but still made and repaired an unnecessary JS mutation. This decision does not claim minimal edits or automatic handling of semantic issues mentioned only in prose.

### ADR-2026-09-18-08: Preserve Declared Subtask Issues Through Completion

Date: 2026-09-18. Status: accepted.

Context: a child introduced a duplicate assignment and acknowledged it in its final prose. Successful mutation evidence and diagnostics still produced a completed receipt with no unresolved issues; advisory review did not initiate correction.

Decision: carry `unresolvedIssues` on structured final decisions and require an explicit array for child completion. Combine declared issues with operation and verifier evidence. Missing/nonempty reports enter the existing bounded correction; reassess its final result and preserve failures in receipts instead of releasing downstream tasks. Keep the general runtime's prose compatibility and global review policy unchanged.

Alternatives: parsing arbitrary prose would make completion depend on uncertain text inference. Rejecting every review warning would conflate advice with known in-scope defects. A model declaration alone cannot replace operation evidence or independent validation.

Evidence: [eight failing regressions, 352-test suite and controlled replay](../diagnostics/deepseek-2026-09-17.md#pendencias-estruturadas-na-conclusao-de-subtarefas-em-1809). The replay entered real correction and removed the duplicate, but failed later on recovery budget after a scope violation. It remains a failed attempt; this decision establishes honest completion gating, not reliable autonomous recovery.

### ADR-2026-09-18-09: Preserve Correction State Across Child Continuations

Date: 2026-09-18. Status: accepted.

Context: a live child correction removed its declared defect, then attempted an out-of-scope HTML plan and exhausted the correction block's recovery budget. Its automatic continuation reused the generic child continuation goal. Although recent steps still showed the rejected path, the new request no longer carried the correction objective, the issue that triggered it or an explicit closed mutation-path list.

Decision: correction continuations use a dedicated goal that carries the bounded correction objective, the required structured final report and the child `writeSet`. Rejected out-of-scope work must be abandoned; if the prior block already applied the fix, the continuation should inspect only an allowed target when necessary and report completion. Keep tool scope enforcement, correction attempts, recovery limits and continuation counts unchanged.

Alternatives: increasing budgets would allow more drift without restoring intent. Reusing only the generic child goal keeps the original task but loses why the correction exists. Treating any out-of-scope attempt as success would bypass the required final issue report.

Evidence: [deterministic reproduction, 353-test validation and completed live DeepSeek replay](../diagnostics/deepseek-2026-09-17.md#preservacao-do-objetivo-na-continuacao-da-correcao-em-1809). The isolated replay completed with an empty issue report, preserved the child scope and left `index.html` unchanged.

### ADR-2026-09-19-10: Preserve Compatible-Provider Reasoning Across Tool Rounds

Date: 2026-09-19. Status: accepted.

Context: the focused DeepSeek replay reached the corrected continuation but failed on its second native round with HTTP 400 because thinking mode requires the prior assistant `reasoning_content`. The compatible-provider parser observed that field for diagnostics but discarded it from the normalized response. A response may contain multiple tool calls even when parallel calls are discouraged; the runtime queues them as separate assistant/tool pairs.

Decision: carry optional reasoning content in the internal provider message/response contract, parse it from compatible responses and serialize it back only on assistant history. Keep it transient in the native driver, keyed by run and tool-call ID, and associate the same response reasoning with every tool call from that response. Preserve it in the JSON repair exchange as well. Account for its size in prompt estimates, but do not expose its contents in agent steps, receipts or logs.

Alternatives: disabling thinking would change the selected provider behavior instead of honoring its protocol. Keeping the value only for the first tool call fails when the runtime serializes a returned batch as multiple assistant turns. Persisting it in public agent steps would unnecessarily expose internal reasoning.

Evidence: [failed transport replay and completed follow-up](../diagnostics/deepseek-2026-09-17.md#preservacao-do-objetivo-na-continuacao-da-correcao-em-1809), plus protocol and runtime regressions in the **353-test** preflight. The final replay completed in 8.302 seconds across three real DeepSeek calls.

### ADR-2026-09-19-11: Preserve Accepted Work Across Main Runtime Continuations

Date: 2026-09-19. Status: accepted.

Context: a main-runtime task had already applied its correct single-file edit, then exhausted the 28-step block after a rejected verification command and continued reading/searching through all three continuations. Result merging kept steps and working-set evidence but dropped the accepted change set, while the continuation prompt did not distinguish completed mutations from rejected verification.

Decision: retain the effective latest change set in both `AgentRunResult` and `AgentWorkingSet` whenever results are merged. Build continuation state from all merged steps, including the accepted plan, still-pending workspace operations, mutation count and command outcomes. Tell the model to avoid restarting completed work, treat a rejected verifier as distinct from a code defect, try at most one useful alternative and finalize when no concrete work remains. Keep runtime budgets, approval policy and completion evidence unchanged.

Alternatives: increasing step or continuation budgets would allow more drift without restoring lost state. Treating every rejected command as proof of completion could hide a real defect. Automatically completing without a model final would change the runtime contract and user-facing report.

Evidence: [two failing regressions, 354-test preflight and focused DeepSeek replay](../diagnostics/deepseek-2026-09-17.md#checkpoint-de-conclusao-na-continuacao-do-runtime-principal-em-1909). The replay crossed the real 28-step boundary, preserved the accepted HTML edit and completed in one continuation with two real provider calls; the protected companion remained unchanged.

### ADR-2026-09-19-12: Keep Child Budgets Adaptive Unless A Model Profile Overrides Them

Date: 2026-09-19. Status: accepted.

Context: child context, step and artifact-grouping budgets were selected only from broad context-window bands. Different local and cloud executors can need different limits even when their advertised context sizes are similar, but replacing adaptive behavior with required values would invalidate existing profiles.

Decision: add optional `agentSubtaskBudget` settings to each model profile for child context window, maximum output tokens, steps and artifacts per task. Resolve all four values centrally before graph construction. Missing or invalid persisted values retain the existing adaptive defaults; explicit values retain hard ceilings, and child context/output can never exceed the selected executor profile. Expose the same fields in the Settings Hub and configuration schema.

Alternatives: global settings would couple unrelated executors. Model-name conditionals would make routing provider-specific. Requiring all four values would create migration work and turn safe defaults into user-owned configuration.

Consequences: existing profiles behave identically until edited. E2E harnesses that load a configured profile now honor its child settings. Evidence-volume limits remain separate future work, and the numeric values still require model-specific calibration.

Evidence: focused resolver, orchestration-wiring and Settings Hub tests, followed by the full deterministic preflight.

### ADR-2026-09-19-13: Select Resumable Graphs By Evidence, Not Only Recency

Date: 2026-09-19. Status: accepted.

Context: the subtask store retained up to 20 graph states, but a resume request loaded only `latestRunId`. A newer unrelated or already-completed run could therefore hide the incomplete work the user meant to continue.

Decision: enumerate all incomplete persisted graphs before resume. Select an explicit root run ID first, then exact artifact paths and meaningful goal terms. Use update recency only to break a positive semantic tie, and directly select a sole incomplete candidate. If several candidates have no defensible match, return their run IDs, summaries and progress without calling children or mutation tools. The user must identify a run or its objective/path. Resume always keeps the selected graph's original change set; selection wording cannot add mutation scope.

Alternatives: always choosing the latest preserves convenience but can resume unrelated work. Asking the model to choose spends provider context and gives an untrusted inference control over mutation scope. Silently abandoning orchestration would send a generic continuation request into the main runtime without identifying the intended prior state.

Consequences: generic resume requests may require one clarifying turn when several unrelated graphs remain incomplete. Run IDs become a stable user-facing disambiguator, while ordinary single-candidate resumes remain unchanged.

Evidence: deterministic coverage for explicit IDs, artifact/goal matching, positive recency ties, ambiguity, completed-state exclusion, persisted ordering and zero provider/tool execution on ambiguity, followed by the full deterministic preflight.

### ADR-2026-09-19-14: Separate Orchestration Policy From Graph And Receipt Mechanics

Date: 2026-09-19. Status: accepted.

Context: `agentSubtasks.ts` mixed contracts, graph construction, validation and state transitions, while child verification, SHA freshness checks and receipt materialization were split across the runner, orchestrator, completion and resume modules. The behavior was covered, but ownership remained difficult to review and change safely.

Decision: assign graph construction to `agentTaskGraphBuilder.ts`, graph invariants to `agentTaskGraphValidator.ts`, child/result and receipt-freshness checks to `agentSubtaskVerifier.ts`, and receipt/SHA materialization to `agentSubtaskReceipts.ts`. Keep `agentSubtasks.ts` as the contract plus graph state/scheduling boundary. Preserve existing imports through compatibility reexports where they already serve consumers.

Alternatives: leaving helpers near their callers avoids new files but keeps policy and mechanics interleaved. Moving all orchestration code into one larger service would reduce imports while making review boundaries less explicit. A broad contract redesign was unnecessary for this behavior-preserving step.

Consequences: the orchestrator remains responsible for sequencing, while graph, verification and receipt mechanics can evolve and be tested behind narrower module boundaries. No mutation scope, budget, approval, resume or completion rule changes as part of this split.

Evidence: the complete deterministic preflight passed 368 tests together with type checking, lint and production build.

### ADR-2026-09-19-15: Bind DeepSeek Reasoning Replay To Native Decisions

Date: 2026-09-19. Status: accepted.

Context: the v2 selective-context batch stopped during cell 10 when DeepSeek rejected the 25th call with HTTP 400 because a thinking-mode tool history omitted `reasoning_content`. The earlier replay policy indexed transient reasoning only by run and provider call id. That remains useful, but it is not a complete identity boundary when a compatible endpoint omits or normalizes a call id. The rejected request had no usage, so the experiment's exact-cost gate correctly stopped the batch.

Decision: attach the original assistant content and optional reasoning content as non-enumerable transient metadata to each interpreted native tool decision. Reconstruct assistant history from that decision-bound metadata first and retain the call-id map as a fallback. Never serialize the metadata into public steps, receipts, events or logs. For DeepSeek thinking requests carrying tools, reject any assistant tool history that lacks reasoning content before transport instead of fabricating an empty value or paying for a request known to violate the provider contract.

Alternatives: disabling thinking changes the frozen model behavior. Replaying an empty string violates the requirement to return the original reasoning. Depending only on call ids preserves the observed failure mode. Persisting reasoning in public agent state expands sensitive diagnostic surface unnecessarily.

Consequences: native replay is robust to a missing or synthesized call id and retains the assistant content returned by the provider. A future missing replay fails locally and visibly. Because effective requests change, v1/v2 experimental attempts remain historical and protocol v3 requires a fresh calibration and main comparison.

Evidence: the preserved v2 artifacts show 24/25 calls with usage followed by the DeepSeek 400, while offline verification found no scope violation. Deterministic regressions cover missing call ids and pre-transport validation; the complete preflight passes 392 tests with type checking, lint and build.

### ADR-2026-09-19-16: Adopt Epistemic Memory As Nav's Conceptual Architecture

Date: 2026-09-19. Status: accepted conceptually; implementation deferred until after selective-context v3.

Context: the selective-context v3 calibration showed that initial context size is only one part of agent cost. In B, the focused packet represented about 3.1% of accumulated request characters, while retained history and native reasoning replay dominated the total. The investigation also exposed a mismatch between public-step working-memory estimation and the effective native prompt, duplication of one cognitive response across multiple operational tool steps, and three distinct forms of waste: operational, semantic and temporal. Treating context only as text or retrieval output cannot express what the agent merely located, directly observed, inferred, decided, invalidated or still needs for an open decision.

Decision: adopt [`epistemic-memory.md`](../architecture/epistemic-memory.md) as the official conceptual architecture. Keep NavBrain as the umbrella retrieval and memory subsystem. Define NavNeuron as a future, separately bounded engine that coordinates activation, provenance, lifetime and validity without determining truth, executing tools or expanding mutation authority. Represent future run-scoped epistemic state through typed locator, observation, claim, decision and receipt nodes connected by explicit edges. Keep authority separate from validity, preserve `stale` as a revalidation state rather than falsehood, exclude provider `reasoning_content` from epistemic evidence, and make persistence opt-in. Separate the full EpistemicGraph, the decision-scoped WorkingSet and the bounded PromptProjection.

Alternatives: expanding current NavBrain into one search/reasoning/memory/execution component creates a monolith and hides authority boundaries. Treating every model statement as memory promotes inference without evidence. Persisting a universal graph from the start replaces prompt bloat with storage bloat. Keeping only prompt summaries loses source versions, invalidation and auditability. Modeling provider reasoning as knowledge preserves the retention defect and gives hidden inference undeserved authority.

Consequences: the architecture can retain compact claims plus provenance, validity and recovery paths while allowing raw evidence and transient reasoning to leave active attention. Source changes can mark dependent claims, decisions and receipts for revalidation without declaring them false. The first implementation remains deliberately small and run-scoped; most nodes die with `ActivationSession`, while only selected receipts and durable supported facts can be promoted. The frozen 27-cell v3 comparison cannot include any NavNeuron, graph, projection or lifetime behavior. Implementation begins only in a separately versioned post-v3 protocol with fresh calibration.

Evidence: the [v3 retention-tax autopsy](../diagnostics/selective-context-metrics.md#autópsia-do-imposto-de-retenção-em-b), the [frozen experiment interpretation](../diagnostics/selective-context-experiment.md#calibração-paga) and the accepted conceptual contract in [`epistemic-memory.md`](../architecture/epistemic-memory.md).

### ADR-2026-09-20-17: Reconcile Persisted NavBrain State Before Claiming Freshness

Date: 2026-09-20. Status: accepted, implemented and confirmed by the installed reopening smoke.

Context: NavBrain already updates lexical entries per file, but opening an existing index does not reconcile changes made while the extension was closed. Saving a changed index invalidates the whole vector store, and rebuilding embeddings processes all indexed chunks. These are separate lifecycle limitations; the lexical-only selective-context v3 experiment does not evaluate vector retrieval quality.

Decision: adopt the [Bootstrap Reconciliation Contract](../architecture/context-pipeline.md#navbrain--bootstrap-reconciliation-contract) as the first NavBrain foundation increment. Treat disk state as a previous snapshot, verify indexable on-disk sources independently of Git HEAD, and track unknown/reconciling/reconciled-at-revision/dirty/failed states. A successful revision identifies the observed indexing scope and source set, not a permanent truth flag; observation time is not revision identity. Incorporate concurrent changes or leave the result pending/dirty. Require idempotence and preservation of compatible vectors on unchanged reopening.

Alternatives: trusting a persisted index misses offline changes. Using Git HEAD alone misses local and untracked changes. Rebuilding everything on each open wastes work and invalidates usable vectors. Adding incremental embeddings, structural analysis and NavNeuron in the same increment obscures the freshness contract and expands the validation surface.

Consequences: minimum source-version metadata and an explicit legacy migration are needed, without fixing storage/API formats in this decision. Unchanged verification may read sources but must not reindex or rewrite derived artifacts. Real index changes keep the existing embedding policy for now; input-keyed vector reuse is a separate next increment. Versioned source events later support epistemic validity without requiring a complete structural graph. Agent retrieval policy, A/B/C behavior and the reliability recalibration remain unchanged.

Evidence: [`navBrainReconciler.ts`](../../src/core/navBrain/navBrainReconciler.ts), lifecycle/store/status integration and [`navBrainReconciliation.test.ts`](../../src/test/navBrainReconciliation.test.ts). The first-increment preflight passed 418 tests, including 26 new reconciliation cases, with types, lint and build; the frozen v3 fixture controls also passed offline. The implementation uses a separate source manifest, two source-verification passes and session generation guards. The installed `nav.nav@0.1.4` smoke confirmed one offline change followed by an unchanged reopen with zero embedding calls and no artifact rewrites. Large-repository latency remains unbenchmarked; vector reuse was kept separate and is decided below.

### ADR-2026-09-20-18: Reuse NavBrain Vectors By Exact Embedding Input

Date: 2026-09-20. Status: accepted, implemented and confirmed by the installed private VSIX.

Context: after bootstrap reconciliation, a real one-file edit still retained no reusable vector identity and rebuilt embeddings for every indexed chunk. Chunk ids and source versions cannot answer whether a persisted vector represents the exact provider input: an in-place edit can preserve a chunk id, a rename can preserve source bytes while changing the path included in the input, and provider/model/template changes can invalidate otherwise unchanged text. Preserving stale vectors is useful only if semantic retrieval cannot consume them as current evidence.

Decision: adopt [incremental vector reuse](../architecture/context-pipeline.md#incremental-vector-reuse--2026-09-20) as the second NavBrain foundation increment. Persist schema-v2 manifests with provider, model, endpoint, produced dimension, input-template version and one SHA-256 `embeddingInputHash` per aligned chunk/vector row. Reuse a row only when the exact input hash and configured identity match; send only misses to the provider, then publish one complete dimension-consistent vector set in current chunk order. Treat source-index or active-profile mismatches as stale across status, automatic context, manual semantic search and the search engine itself. Retain stale rows as rebuild cache, never as current retrieval evidence.

Alternatives: rebuilding every row is simple but wastes embedding work. Reusing by chunk id can silently attach an old vector to changed content. Reusing by source SHA misses the fact that only a bounded normalized snippet is embedded and makes renames ambiguous. Deleting stale vectors before a successful rebuild loses recoverable cache and the last internally consistent set. Mixing source freshness and embedding-input identity into one SHA prevents each contract from answering its own question.

Consequences: schema v1 remains readable but supplies no granular cache hits; a legacy manifest without a source-index revision is always stale. Rename normally generates a new vector because the path is part of the input. A source edit outside the normalized/bounded input may legitimately reuse a vector while still changing `sourceVersion`. If a new row reveals dimension drift under the same configured identity, provisionally reused rows are regenerated before publication. Provider dimension cannot be predicted without a request, so silent dimension drift is detected when generation next occurs rather than by reopening alone. Source-change events, structural relationships, locators and NavNeuron remain separate increments.

Evidence: [`navBrainVectorBuilder.ts`](../../src/core/navBrain/navBrainVectorBuilder.ts), vector-manifest/store/currentness integration and [`navBrainVectorBuilder.test.ts`](../../src/test/navBrainVectorBuilder.test.ts). The full preflight passed 458 tests with types, lint and build. The final installed `nav.nav@0.1.5` smoke sent 3 local embedding inputs initially, 1 after a single offline file edit and 0 on the unchanged reopen; two hashes were reused after the edit and all four persisted artifacts retained identical SHA-256 and `mtime` on the final phase. The tested VSIX SHA-256 is `71246cc6da9abf81753966628c98f9aca1c241db698c9a847510e82558ec6e90`. No paid/cloud model was called.

### ADR-2026-09-20-19: Publish Source Changes Only From Committed Reconciliations

Date: 2026-09-20. Status: accepted, implemented and confirmed by the installed private VSIX.

Context: future provenance/validity consumers need to know when an indexed source changes, but raw filesystem notifications do not prove which source set was successfully observed or committed. Publishing before the reconciliation concurrency guards finish could mark downstream knowledge stale for a revision the NavBrain never accepted. Publishing file contents would also turn a lifecycle event into another context transport.

Decision: publish a schema-versioned source-change event only after the source manifest/index commit and successful `reconciled @ revision` transition. Include the confirmed revision, optional prior source-set identity, baseline/scope/index flags and deterministic `added | updated | removed` source-version deltas. Exclude file contents, embeddings, claims and reasoning. Preserve rename as remove plus add. Emit nothing for no-op, failed, dirty, superseded or uncommitted attempts. Clone payloads per listener and isolate listener/publisher failure from the committed reconciliation. Expose the event through `NavExtensionApi.schemaVersion = 1`.

Alternatives: publishing watcher notifications is low-latency but not reconciled evidence. Diffing only index chunks misses empty or index-equivalent source changes. Sending complete source text increases retention and data exposure. Coupling the event immediately to NavNeuron or automatic claim invalidation would combine infrastructure with an unvalidated epistemic policy.

Consequences: consumers receive a stable post-commit fact about source versions and can build explicit revalidation rules later. Scope-only changes remain observable. The event does not say that a source is semantically relevant, that a prior claim became false or that any content should enter a prompt. Since the event follows commit, consumer failure cannot roll back NavBrain state.

Evidence: [`navBrainSourceEvents.ts`](../../src/core/navBrain/navBrainSourceEvents.ts), reconciliation/activation integration and deterministic event/race tests. The complete preflight passed 465 tests with types, lint and production build. The installed `nav.nav@0.1.6` smoke observed one three-addition baseline event, one update event after an offline single-file edit and zero events on an unchanged reopen. The tested VSIX SHA-256 is `b76f2ff8702a24e77446cc71de39fe1aeaabac0d630814d282b48ba39a4ad811`; no paid/cloud model was called.

### ADR-2026-09-21-20: Measure Locator Acquisition Before Runtime Adoption

Date: 2026-09-21. Status: accepted and completed on both configured targets; locator-only rejected under v1 acquisition/replay.

Context: the offline `LocatorPacket v1` gate preserved the exact ranked candidates and required-source recall while reducing median initial representation characters by 72.7%. That result measures available orientation, not cumulative agent cost. A locator can require extra provider turns and source reads; under the current replay policy those additions may erase or reverse the initial saving. Treating 72.7% as an agent-token reduction would therefore overstate the evidence.

Decision: freeze `navbrain-evidence-v1` as an isolated, model-specific 24-cell microbenchmark: four versioned questions, `full-snippets` versus `locators`, and three counterbalanced repetitions on one configured target. The supported targets are DeepSeek V4 Flash and GLM-5.3-Flash through Z.AI. Each target requires a distinct batch ID and independent summary; cross-model attempts are never pooled into the primary paired metrics. Hold ranking, candidate identity, prompt contract, tool schema and budgets constant within each batch. In the locator variant, candidate metadata never counts as source evidence; required files must be loaded through the bounded rank-based read tool and cited with their exact `sourceVersion`. Measure cumulative provider input tokens as the primary cost and report serialized request characters only as a separate proxy. Require complete provenance, no candidate reread, at least 2/3 median locator read precision, at least 11/12 passes and 2/3 per task in both arms, locator quality no worse than control, and at least 20% median paired cumulative input-token reduction before considering a runtime candidate for that target.

Alternatives: integrating locators directly into Chat or Agent would mix representation, retrieval policy and task behavior before net cost is known. Comparing only initial characters repeats the offline result rather than testing acquisition. Giving the locator arm unrestricted repository tools would confound representation with open-ended search quality. Using a judge model would add cost and evaluator variance where the synthetic fixtures permit deterministic assertions and source/version checks.

Consequences: the experiment tests the practical difference between information being available and being active without claiming a biological mechanism. A negative result rejects locator-only loading under the current acquisition/replay policy for the measured target but does not invalidate the compact representation result; it instead supplies evidence for lifetime/replay work. A positive result admits a separate runtime-candidate experiment but does not establish the broader 35--40% product target or authorize production integration. Agreement across DeepSeek and Z.AI would strengthen external validity, while disagreement must remain visible rather than being averaged away. Preparation, fixture validation and batch aggregation are deterministic and make no provider call; each paid cell remains an explicit operator action.

Evidence: [`navBrainEvidenceAcquisitionHarness.ts`](../../src/test/navBrainEvidenceAcquisitionHarness.ts), its deterministic regressions, [`prepare-navbrain-evidence-experiment.mjs`](../../scripts/test/prepare-navbrain-evidence-experiment.mjs), the resumable capped batch runner, and the [discovery evaluation protocol](../diagnostics/navbrain-discovery-evaluation.md). The common evidence envelope preserves identical ranked candidate identities and shows 74.0% median initial character reduction before reads. The current deterministic suite passes 489 tests with type checking, lint and the production build. Cross-model `auth-result-contract` calibration passed quality/provenance but showed higher locator input on both targets. The complete Z.AI batch passed 12/12 cells in each arm, provenance and read discipline, while locator cumulative input increased by a paired median 83.4% and request characters by 71.3%. The independent DeepSeek batch also passed 12/12 in each arm and every non-cost gate, while locator input increased by a paired median 70.8% and request characters by 53.4%. Both decisions failed solely on net cost. Locator-only loading is therefore not a runtime candidate under the v1 acquisition/replay policy on either configured target. The next bounded experiment is a separately versioned Evidence Lifetime/Replay v2; it must preserve provenance and recoverability while removing closed-decision evidence and obsolete round history from active replay.

### ADR-2026-09-21-21: Fork Accepted Evidence At A Decision Checkpoint

Date: 2026-09-21. Status: accepted experimental contract; dense checkpoint passed DeepSeek and hardened Z.AI matrices; forced-gap completion pending.

Context: Experiment E showed that locator representation and acquisition preserve quality/provenance but lose economically because a second inference replays the locator packet, assistant/tool turn and literal observation. Comparing a smaller initial packet against that cumulative replay conflates two independent variables: candidate selectivity and evidence retention. Deleting individual native tool messages inside an active provider conversation can also violate protocol requirements and would not prove that supported knowledge survives the deletion.

Decision: test lifetime at an explicit boundary between decisions. Run one locator acquisition, require the existing deterministic evaluator to accept it, and fork that same acquired state into a raw native continuation and a fresh checkpoint projection. The checkpoint carries a derived supported claim, uncertainties and only versioned path/range recovery references for consumed observations. It never carries literal source, tool transcript or provider reasoning. Failed or unacquired decisions cannot create checkpoints; stale support propagates `needs_revalidation` and blocks projection. Measure candidate/acquisition ratio separately from replay/projection characters. Keep the implementation in the experiment harness until a target-specific live protocol demonstrates quality and net-token benefit.

Alternatives: dropping tool turns in place risks invalid compatible-provider history. Summarizing arbitrary transcript text would blur hypotheses, observations and authority. Using only references would force every next decision to reread, while retaining literal observations would preserve the measured replay defect. Integrating this directly into Agent working memory would turn an uncalibrated experiment into production behavior.

Consequences: raw replay remains a protocol-correct control, while the checkpoint branch starts a new bounded inference from explicitly supported state. Recovery-on-demand is restricted to at most three current paths already supported by the checkpoint; repeated, invalid or stale requests fail discipline, and literal recovery output is not retained in the result. Dense and sparse evidence regimes can be evaluated without attributing selection gains to lifetime. Production Chat, Shadow, Agent, NavBrain search and provider transports remain unchanged.

Evidence: [`navBrainEvidenceLifetimeHarness.ts`](../../src/test/navBrainEvidenceLifetimeHarness.ts), its deterministic tests, the frozen dense [`lifetime-cases.json`](../../scripts/test/fixtures/navbrain-discovery/lifetime-cases.json), the immutable [`prepare-navbrain-evidence-lifetime-experiment.mjs`](../../scripts/test/prepare-navbrain-evidence-lifetime-experiment.mjs) and the isolated [`navBrainEvidenceLifetime.live.ts`](../../src/test/navBrainEvidenceLifetime.live.ts). Revisions 1 and 2 each stopped after two cells/eight calls on evaluator-only `neither ... nor` defects and are excluded. The complete revision-3 DeepSeek matrix made 48 calls: raw replay passed 12/12, reference-only checkpoint passed 10/12, median follow-up input fell 51.7%, acquisition-inclusive input fell 24.0%, token coverage and discipline passed, and the decision failed on quality/provenance. One checkpoint omitted a jointly required source; another semantically correct answer hit a frozen textual false negative. Neither is reclassified. The runner's explicit continuation preserved both results while making the 11/12 gate executable.

### ADR-2026-09-21-22: Use A Functional Cognitive Architecture As The Research Map

Date: 2026-09-21. Status: accepted conceptual direction; implementation remains hypothesis-driven.

Context: the locator representation gate reduced initial characters by 72.7%, while the live acquisition experiment increased cumulative input tokens by 70.8% on DeepSeek and 83.4% on Z.AI with quality and provenance preserved. The result separates two problems: selectivity determines how much candidate content is avoided, while retention determines how long acquired evidence and obsolete cognition remain active. Existing Nav components already resemble distinct functional memory and control systems, but treating all of them as generic `context` obscures ownership, lifetime and experimental variables. Biological examples such as indexing, sparse activation, active forgetting, consolidation, versioned what/where/when memory and externalized coordination provide useful hypotheses, but do not establish implementation validity.

Decision: adopt the [Functional Cognitive Architecture](../architecture/epistemic-memory.md#functional-cognitive-architecture) as the research map. Keep NavBrain responsible for retrieval/addressability and source freshness. Keep NavNeuron responsible for activation, typed epistemic state, provenance, validity and lifetime. Keep decision-scoped salience, WorkingSet and PromptProjection explicit. Define executive control as a separate policy boundary that asks which decision is open, which uncertainty matters, what evidence is worth acquiring and when investigation should stop; it may initially be implemented adjacent to AgentRuntime but must not become NavNeuron truth or bypass runtime permissions. Treat ProjectMemory as curated durable memory, receipts as externalized consequences and verifier output as versioned feedback. Translate each biological inspiration into a falsifiable engineering hypothesis before adding a production component.

Alternatives: building a monolithic `NavNeuronService` for retrieval, truth, planning, tools and memory would collapse authority boundaries and make causal evaluation impossible. Naming implementation modules after brain anatomy would add metaphor without contracts. Continuing with only prompt-size heuristics would ignore decision lifetime, hidden native replay and the difference between available memory and active attention. Creating a second overlapping cognitive-architecture document would violate the repository's single-source-of-truth rule.

Consequences: [`epistemic-memory.md`](../architecture/epistemic-memory.md) remains the normative owner and may be deliberately renamed, rather than duplicated, if its scope later outgrows epistemic memory. `context-pipeline.md` owns transport, replay and evidence expiry mechanics; `agent-runtime.md` owns action execution and enforcement; `subtask-orchestration.md` owns distributed receipt coordination; diagnostics own experiments. The immediate sequence remains lifetime/replay measurement, effective-prompt telemetry, native replay correction and a minimal run-scoped epistemic slice before adaptive salience, stopping or associative expansion. Optimization reports must cover quality, provenance, safety, tokens, request characters, latency, rereads and corrective work rather than claiming success from context reduction alone.

Evidence: the cross-model [`navbrain-evidence-v1` result](../diagnostics/navbrain-discovery-evaluation.md#live-calibration-checkpoint----2026-09-21), the [retention-tax autopsy](../diagnostics/selective-context-metrics.md#autópsia-do-imposto-de-retenção-em-b), the [evidence lifecycle contract](../architecture/context-pipeline.md#evidence-lifecycle), the implemented working-memory and native-replay boundaries, and the test-only Evidence Lifetime/Replay v2 checkpoint.

### ADR-2026-09-21-23: Preserve Bounded Per-Source Attribution In Decision Checkpoints

Date: 2026-09-21. Status: accepted experimental revision; DeepSeek comparison complete and rejected on one remaining sufficiency/provenance failure.

Context: the complete reference-only DeepSeek lifetime batch demonstrated large replay savings but failed the quality/provenance gate. Raw replay passed 12/12; checkpoint passed 10/12. In the genuine failure, the checkpoint answer was correct but cited only `authTypes.ts` for a decision jointly supported by `authTypes.ts` and `authService.ts`. Acquisition had already produced a compact `supports` statement for each citation, but checkpoint schema 1 discarded those source-to-fact mappings and retained a monolithic claim plus bare references. This made information available without preserving enough attribution to project provenance reliably.

Decision: checkpoint schema 2 stores a whitespace-normalized `supportSummary` derived from each accepted citation, capped at 240 characters and attached to that observation's path, range and exact `sourceVersion`. PromptProjection labels it as derived rather than literal source and asks the model to cite every contributing reference needed by the answer. Exact syntax still requires the bounded recovery tool. Freeze `checkpointRevision: 2` into the runtime hash, and increment the deterministic evaluator revision for semantic branch-label equivalence. Do not expose evaluator-required paths or assertions to the model.

Alternatives: forcing every checkpoint answer to cite every acquired source would inflate provenance and leak irrelevant references. Injecting evaluator-required paths would contaminate the experiment with its gold answer. Retaining literal snippets would restore the replay cost being tested. Keeping only the monolithic claim ignores the causal failure observed live.

Consequences: the checkpoint grows slightly, so cost must be remeasured rather than assumed. Source attribution becomes explicit and independently invalidatable while remaining compact and recoverable. A support summary is a derived claim fragment, not source authority; stale `sourceVersion` still blocks projection. The change remains isolated from production Chat, Shadow, Agent and NavBrain search. The DeepSeek batch improved checkpoint passes from 10/12 to 11/12 while retaining 47.4% median follow-up input reduction, but one decision required a fact absent from every active summary and did not recover it. Z.AI replication remains blocked.

Evidence: checkpoint schema 2 and evaluator revision 4 in [`navBrainEvidenceLifetimeHarness.ts`](../../src/test/navBrainEvidenceLifetimeHarness.ts) and [`lifetime-cases.json`](../../scripts/test/fixtures/navbrain-discovery/lifetime-cases.json), including exact regressions for both live semantic forms and a 240-character support bound. Its complete 48-call DeepSeek batch passed 11/12 checkpoints versus raw 12/12, reduced median follow-up input by 47.4% and acquisition-inclusive input by 22.2%, and failed exact provenance once. The failed reference-only and support-aware batches remain immutable evidence in the [discovery evaluation record](../diagnostics/navbrain-discovery-evaluation.md#deepseek-v2-calibration-and-evaluator-revision----2026-09-21).

### ADR-2026-09-21-24: Reactivate Evidence When The Next Decision Exposes A Support Gap

Date: 2026-09-21. Status: accepted experimental revision; DeepSeek and Z.AI matrices passed, forced-gap validation pending.

Context: per-source support summaries preserve attribution only for facts that were actually consolidated. In the remaining schema-2 failure, the new question required `requiresSecondFactor`, but neither the active claim nor the `authService.ts` support summary mentioned that method. The checkpoint retained a recoverable current reference, yet the model answered from insufficient active support and cited only the type definition. This is a sufficiency/stopping problem, not another compression or source-ranking problem.

Decision: checkpoint schema 3 derives code-like identifiers from the next-decision question and compares them with the active claim plus support summaries. Render absent identifiers as potential support gaps. They are not facts, evidence, required paths or mandatory reads. Instruct the checkpoint branch to recover the smallest likely current reference when a material assertion depends on an uncovered fact, and never fill that gap from model knowledge. Persist the detected gap list in the experimental result and freeze `checkpointRevision: 3` into the runtime hash.

Alternatives: always recovering every reference would collapse back toward raw replay. Injecting evaluator-required paths would leak the gold answer. Treating every natural-language token as a gap would create noisy mandatory exploration. Ignoring the missing support repeats the observed provenance failure.

Consequences: the policy introduces minimal decision-scoped metacognition and may add a provider/tool turn only when active memory is insufficient. Its cost must include recovery. Lexical absence is only a warning; it cannot prove a claim false or authorize a read by itself. Production paths remain unchanged. DeepSeek and the later hardened Z.AI matrix passed their complete comparisons, but neither passing matrix exposed a non-empty support gap. A separate forced-gap experiment remains mandatory before claiming that reactivation completes the causal path.

Evidence: deterministic projection marks `requiresSecondFactor` when absent from active support and removes the warning when a source-linked support summary contains it. The checkpoint still omits literal source, tool transcripts and reasoning; recovery limits and stale blocking remain unchanged. Fixtures, type checking, lint, production build and all 489 tests pass. The complete 48-call DeepSeek batch passed 12/12 in both branches with complete provenance, 44.7% median follow-up input reduction and 20.9% acquisition-inclusive reduction. All gap lists were empty and recovery calls were zero, so this is target-level policy evidence, not live causal evidence for reactivation.

### ADR-2026-09-21-25: Preserve Counterfactual Evidence And Canonicalize Bounded Source Locators

Date: 2026-09-21. Status: accepted experimental revision; Z.AI matrix passed, forced-gap completion pending.

Context: the first Z.AI checkpoint-revision-3 batch failed its frozen gate for four heterogeneous reasons. Two semantically correct raw answers used `never`, which evaluator revision 4 did not recognize. One correct checkpoint answer appended line ranges to two canonical evidence paths and was rejected as unsupported despite exact current source versions. One provider call returned only reasoning and no visible answer, and another exhausted the 2,048-token allowance before producing parseable JSON. The thrown provider error also discarded an already-completed sibling branch from the structured result. The same batch successfully completed two bounded recoveries, showing that recovery is operational but can cost more than raw replay in dense evidence.

Decision: create checkpoint runtime revision 4 and evaluator revision 5. Recognize `never` as an explicit negative branch statement. Ask models to copy checkpoint paths exactly, while accepting a trailing `:line` or `:start-end` only when its removal resolves to a reference already present in the checkpoint; continue requiring the exact `sourceVersion`. Treat an individual provider exception as a failed branch result unless the attempt signal is aborted, then continue the counterfactual sibling branch. Raise the frozen output allowance from 2,048 to 4,096 tokens for both model targets. Never mutate or reclassify the Z.AI v1 artifacts.

Alternatives: accepting arbitrary locator-like paths could conceal unsupported evidence and was rejected. Treating line-qualified current references as fabricated sources loses valid provenance unnecessarily. Retrying empty answers inside an immutable cell would blur stochastic failure rates and provider-call accounting. Keeping 2,048 tokens would knowingly repeat visible-answer starvation on a reasoning-heavy target. Raising only Z.AI's allowance would weaken cross-target protocol parity.

Consequences: canonicalization remains authority-neutral because it can only collapse onto a pre-existing versioned reference. Provider failures remain failures, but no longer erase the successfully completed sibling branch. The larger output ceiling is a capacity bound, not a promise to consume those tokens, and output usage remains observable. Revision 4/5 requires a new immutable Z.AI batch and does not alter Chat, Shadow, Agent or production NavBrain behavior.

Evidence: `main-lifetime-zai-2026-09-21-v1` completed 12 cells/51 calls, automatically scored 9/12 in each branch and failed. Eleven token-complete pairs showed diagnostic medians of 55.4% lower follow-up input and 28.6% lower acquisition-inclusive input; the official medians were unavailable and remain so. Two exact bounded recoveries passed, one line-qualified checkpoint answer was semantically correct, and two generation paths failed to yield parseable visible checkpoint output. Deterministic regressions for negative language, bounded path canonicalization and provider-failure isolation pass within the complete 492-test suite together with types, lint and build. The detailed immutable audit is in the [discovery evaluation record](../diagnostics/navbrain-discovery-evaluation.md#zai-checkpoint-revision-3-replication----2026-09-21).

### ADR-2026-09-21-26: Reserve A Decision Turn After Sequential Evidence Recovery

Date: 2026-09-21. Status: accepted experimental revision; Z.AI matrix passed, forced-gap completion pending.

Context: the first cell of `main-lifetime-zai-2026-09-21-v3` produced the first non-empty live schema-3 gap, `requiresSecondFactor`. Z.AI responded by recovering `authTypes.ts`, then `authService.ts`, both from current checkpoint references and without reread. The frozen checkpoint branch allowed only two provider calls, so it exhausted its budget after receiving the second observation and never had a turn in which to answer. Raw replay passed. This is a controller-budget failure: two valid evidence acquisitions do not themselves constitute the terminal decision.

Decision: checkpoint runtime revision 5 increases `maxBranchCalls` from 2 to 3 and the theoretical per-cell provider ceiling from 7 to 9. The third turn is an opportunity to decide after at most two sequential recovery rounds; it does not expand the authorized reference set, per-call path limit, source-version policy or read-discipline rules. The same ceiling applies to both branches and both providers, and every call remains measured.

Alternatives: requiring the model to request all references in parallel is cheaper when it works but is not a reliable controller invariant. Treating the second tool result as an implicit answer would invent a decision the model did not make. Unbounded recovery would reintroduce exploratory cost and weaken stopping guarantees. Special-casing this task would leak benchmark knowledge.

Consequences: the theoretical full-batch cap becomes 108 calls, although normal no-recovery cells still use four calls total. Sequential recovery can now complete a grounded answer, and its full token cost is charged to the checkpoint branch. Repeated, stale or unsupported recovery still fails. This revision remains test-only and requires a new immutable batch.

Evidence: the v3 calibration made five calls: two acquisition, one successful raw replay and two sequential checkpoint recovery calls. `checkpointProjectionGaps` contained only `requiresSecondFactor`; recovery delivered exactly the two current auth references and stopped at `call_budget_exhausted`. A deterministic regression reproduces two sequential recoveries followed by a sixth total provider call that must pass the final assertion and provenance checks. The complete revision-5 Z.AI matrix passed 12/12 in both branches and all gates across 50 calls, reducing median follow-up input by 55.2% and acquisition-inclusive input by 28.5%. Its only recovery cell fetched two current references in one turn and passed, but no cell exposed a support gap; live completion of the sequential gap path therefore remains pending. The complete 493-test suite, type checking, lint and production build pass.

### ADR-2026-09-21-27: Make Open Decisions The Unit Of Attention And Lifetime

Date: 2026-09-21. Status: accepted; deterministic core, cross-model forced-gap, RetentionLease and WorkingSet complete; PromptProjection unblocked.

Context: the lifetime checkpoint now has positive dense-matrix results on both configured targets, but the test harness still creates a checkpoint mechanically after an accepted answer and identifies the closed decision with an administrative string. Schema-3 gaps are lexical warnings, not typed decision state. Production working memory remains primarily recency/budget based, and the passing matrices did not exercise the complete live path from a non-empty gap through recovery to a grounded terminal decision. Adding a broad persistent epistemic graph now would build above an unproven control and lifetime mechanism.

Decision: make a named, mutable `DecisionState` the next experimental unit. A deterministic reducer exclusively owns status transitions, reference/version admission, support linkage, sufficiency, budgets and closure. The model may interpret observations and propose recovery, materiality, support claims and outcomes, but cannot promote its own state. Freeze three distinctions: `GapSignal != MaterialGap`, `Observation != DecisionSupport` and `SufficiencyAssessment != ClosureAssessment`. A lexical absence begins as undetermined; reading a source creates an observation but resolves no gap until an explicit current support links observation, gap and decision; sufficient evidence permits commitment but does not release attention before required execution and verification close the decision. Preserve the distinction between mutable `DecisionState` and committed `DecisionNode`. Prove the complete forced-gap path on DeepSeek and Z.AI before adding consumer-driven retention. Then introduce `RetentionLease`, decision-oriented WorkingSet, bounded PromptProjection, lifecycle-driven immutable checkpoints, a run-scoped `ActivationSession` and a minimum executive controller in that order. Compare dense and sparse regimes before deriving an adaptive evidence policy. Production integration is the last gate and includes only demonstrated contracts.

Alternatives: implementing a monolithic NavNeuron first would entangle retrieval, truth, control, lifetime and persistence before their causal effects are measured. Adding leases before explicit decisions would leave consumers without a stable lifecycle. Treating lexical absence as semantic necessity would force unnecessary reads. Integrating the existing checkpoint directly into Agent working memory would preserve its administrative decision identity and skip the unresolved forced-gap proof. A scalar model confidence was rejected because required contracts, freshness, conflicts and verification are independently auditable.

Consequences: the normative contracts and stage gates live in [`epistemic-memory.md`](../architecture/epistemic-memory.md#decision-scoped-state); the practical order lives in [`post-foundation-attack-plan.md`](post-foundation-attack-plan.md#5-decision-attention-and-lifetime); diagnostics continue to own immutable manifests and results. The first live fixture isolates one mandatory recovery: active `AuthResult.rejected` support supplies `requiresMfa = false`, while the relationship `requiresSecondFactor -> result.requiresMfa` is absent and recoverable only from a current authorized `authService.ts` reference. Private expected paths and assertions remain evaluator-only. A decision cannot become sufficient with a mandatory gap or stale required support. `committed` freezes the selected outcome, whereas `closed` requires execution/verification policy to pass; the first slice releases decision leases only at closure. Closing one decision releases only its consumers; shared evidence remains active for other decisions or verification. Historical checkpoint content remains immutable while a separate current-validity assessment may require revalidation. No stage broadens tool permissions, mutation scope or durable-memory promotion.

Evidence: the final forced-gap revision passed 3/3 on both models with exact recovery, complete provenance, linked support, semantic verification, closure, usage coverage and unchanged workspaces. Experimental `RetentionLease` then introduced explicit observation/claim ownership by decision, verification, subtask and receipt consumers. Its registry synchronizes rather than controls `DecisionState`; decision leases survive commitment and pending verification, release only at `closed`, and never remove another consumer's lease. Last-consumer release removes a node from active attention while leaving it recoverable, and orphans are excluded. The derived WorkingSet now includes only validly leased nodes, deduplicates shared evidence while preserving consumer/reason metadata and reports stored, working and externally selected projected ids separately. Projection of inactive or duplicate nodes is rejected. Eleven lifetime/attention regressions pass. This authorizes measured PromptProjection, not production integration.

### ADR-2026-09-22-28: Make PromptProjection A Consumer-Scoped Measured Boundary

Date: 2026-09-22. Status: accepted; deterministic PromptProjection gate complete; lifecycle-driven DecisionCheckpoint unblocked.

Context: the WorkingSet distinguished storage from active attention but accepted only an externally chosen node subset. It did not decide which open consumer owned the current inference, close claim provenance, choose compact versus literal representation, emit prompt text or measure replay. Counting projected nodes alone could not show whether raw reasoning, consumed locators, old tool turns or literal evidence remained in the effective representation.

Decision: keep PromptProjection test-only and pure. Each call names one active decision, verification, subtask or receipt consumer and a purpose (`assess`, `acquire`, `act` or `verify`). Select only nodes retained for that consumer and automatically add active observation supports required by selected claims. Render claims as supported compact claims; render observations as source-bound summaries, recovery references during acquisition, or bounded literal evidence only when an explicit request and an `exact_edit`/`pending_verification` lease establish current need. Reject stale/needs-revalidation nodes, malformed provenance, unsupported claims, inactive consumers, unauthorized literal reads and hard character-budget overflow. Never render provider reasoning, consumed locators or obsolete tool turns. Decompose the output into stable fragments and count total, unique and replayed serialized characters across calls; separately count deliberately excluded transient/literal characters.

Alternatives: allowing the caller to provide arbitrary projected ids was insufficient because selection and representation remained unmeasured. Projecting every WorkingSet node would confuse active lifetime with current conscious presence. Automatically retaining literal source for all valid observations would recreate the replay tax. Silently dropping stale or over-budget state was rejected because it could produce a plausible but unsupported prompt.

Consequences: unrelated evidence owned by another decision cannot enter or block the current call; claim projection preserves source-bound provenance; literal source remains exceptional and auditable; and character replay is now directly measurable without claiming provider-token savings. PromptProjection still does not assign authority, mutate lifecycle state, execute recovery or alter AgentRuntime. The next stage may emit a lifecycle-driven immutable `DecisionCheckpoint`; live dense/sparse economics and production integration remain blocked.

Evidence: [`navBrainPromptProjectionHarness.ts`](../../src/test/navBrainPromptProjectionHarness.ts) implements consumer selection, support closure, representation choice, hard budgets, exclusions and fragment accounting. Six focused regressions cover isolation/provenance, forbidden replay omission, literal gating, open-gap recovery projection, validity/support/budget rejection and exact unique/replayed counts. The full 526-test suite, typecheck, lint and build pass without provider calls.

### ADR-2026-09-22-29: Emit Immutable Checkpoints Only From Authoritative Closure

Date: 2026-09-22. Status: accepted; lifecycle-driven DecisionCheckpoint gate complete; ActivationSession unblocked.

Context: the evidence-lifetime benchmark had a useful schema-3 checkpoint, but it was created mechanically after evaluator acceptance and used an administrative decision id. It did not prove that checkpoint creation followed the real `DecisionState` lifecycle, distinguish outcome supports from unrelated active claims, preserve execution/verification consequence, or separate immutable historical validity from later source freshness.

Decision: introduce a new test-only lifecycle checkpoint rather than mutate the frozen benchmark protocol. A wrapper around the authoritative reducer emits only when an event transitions the decision to `closed`; direct construction requires the same sufficient, closable terminal state and authoritative final transition. Deep-freeze the resulting schema. Retain objective, outcome, satisfied/waived requirements, only supports cited by the outcome, exact source identity/path/range/version, bounded derived support summaries, execution/verification consequences, the closing transition and remaining optional uncertainty. Omit literal source, reasoning, locators, tool transcripts and complete transition history. Assess current source validity in a separate object; changed/missing evidence makes the checkpoint non-projectable, identifies affected support and supplies a seed for a new revalidation decision without mutating the closed aggregate or checkpoint.

Alternatives: reusing the benchmark checkpoint would preserve its evaluator-driven creation semantics. Mutating a historical checkpoint to `stale` would rewrite what was known at closure. Automatically reopening the closed `DecisionState` would violate terminal historical causality. Persisting raw execution or tool history would recreate the retention tax the checkpoint exists to avoid.

Consequences: checkpoint emission now has a precise causal moment; historical and current validity are auditable independently; and later sessions can consume a compact consequence or start revalidation without inheriting the original transcript. This still does not persist checkpoints, compose multiple decisions or integrate with AgentRuntime. Those responsibilities belong to the next `ActivationSession` and later production gates.

Evidence: [`navBrainDecisionCheckpointHarness.ts`](../../src/test/navBrainDecisionCheckpointHarness.ts) implements transition-time emission, eligibility checks, deep freezing, compact payload construction and external freshness assessment. Nine focused regressions cover pre-closure rejection, exact emission timing, outcome-support filtering/provenance, execution and verification, summary bounds, optional uncertainty, immutability and current/changed/missing validity. The full 535-test suite, typecheck, lint and build pass without provider calls.

### ADR-2026-09-22-30: Keep ActivationSession Ephemeral And Compositional

Date: 2026-09-22. Status: accepted; run-scoped ActivationSession gate complete; minimum Executive Controller unblocked.

Context: DecisionState, RetentionLease, WorkingSet, PromptProjection and DecisionCheckpoint had passed separately, but no bounded owner proved that they could coexist across multiple open decisions. A new session layer could easily become a second lifecycle reducer, retain rendered prompts, leak one decision's claim through a shared observation summary, mutate closed history during invalidation or silently turn ephemeral graph state into durable memory.

Decision: implement `ActivationSession` only in the experimental harness as a run-scoped coordinator. Preserve DecisionState as lifecycle and sufficiency authority, RetentionLease as lifetime authority, PromptProjection as rendering authority and the checkpoint wrapper as the sole closure consequence. The session owns only composition: decision aggregates, a derived minimum graph, current-source identities, WorkingSet, explicit transition/projection/character/checkpoint budgets, compact projection replay telemetry and opt-in checkpoint promotion. Deduplicate shared observations while keeping claims and projections decision-scoped. Persist fragment hashes and counts, never the rendered prompt. Propagate source invalidation to every active dependent decision and reassess closed-checkpoint freshness separately without mutating historical payloads. On session end, erase decisions, nodes, leases, graph, sources, projections and unpromoted checkpoints.

Alternatives: a monolithic session reducer was rejected because it would duplicate established authority. Retaining complete projected prompts would create another replay/history store. Merging all claims attached to a shared observation was rejected because it leaks unrelated decision state. Automatically persisting every checkpoint or graph node was rejected because session completion must not become implicit ProjectMemory promotion.

Consequences: the first NavNeuron-like composition now has an explicit lifetime and budget boundary, supports shared evidence and independently timed closures, and can measure projection replay without retaining provider-facing text. It remains test-only: there is no AgentRuntime integration, live provider economic result, executive action policy or durable epistemic database. The next gate may choose only among `recover | verify | act | ask_user | answer_with_uncertainty | stop`; it must consume the observable session state without taking truth, permission or tool-execution authority.

Evidence: [`navBrainActivationSessionHarness.ts`](../../src/test/navBrainActivationSessionHarness.ts) and its eight focused regressions cover shared observation deduplication, decision-isolated projection, partial and last-consumer release, dynamic recovery/support admission, mid-session invalidation with immutable checkpoints, atomic budgets, ephemeral teardown with explicit promotion and inconsistent identity rejection. The full 543-test suite, typecheck, lint and production build pass without provider calls.

### ADR-2026-09-22-31: Make Executive Control Pure, Typed And Advisory

Date: 2026-09-22. Status: accepted; minimum Executive Controller gate complete; dense x sparse matrix unblocked.

Context: ActivationSession made decision, evidence, attention, projection, checkpoint and budget state jointly observable, but nothing yet answered whether another recovery was worthwhile, whether execution or verification should happen next, whether user input was required, or whether investigation should stop. Putting that choice directly in the model would let a proposal silently become authority; putting it in NavNeuron would confuse activation and validity with action policy; and using a scalar confidence would hide mandatory contracts, stale sources, conflicts, permissions and cost.

Decision: implement a test-only pure controller over one explicitly named DecisionState in an active ActivationSession. Recompute structured sufficiency rather than trusting prose. Derive typed blocker identities and remaining session budgets. Accept evidence options only when they target the matching gap, requirement, conflict or stale support; reference already-authorized current sources; have required/material expected impact; are available; and fit transition, projection and character budgets. Rank accepted options categorically by expected impact, cost, projected size and stable identity. Emit only `recover | verify | act | ask_user | answer_with_uncertainty | stop`, an inspectable next-step category, typed reason codes, candidate audit and budget snapshot. Deep-freeze the recommendation.

Keep `stop` precise: it stops investigation as soon as deterministic sufficiency exists, but it does not commit or close the decision. The existing reducer remains the only lifecycle authority. Execution advice requires externally supplied permission state and never grants approval. High-risk or irreversible mutation requires a verification policy. `answer_with_uncertainty` is allowed only for low-risk read-only work with at least one current support and no critical conflict or revalidation state. The controller does not schedule among decisions, execute tools, mutate state, determine truth or replace runtime safety.

Alternatives: asking the model whether it knows enough was rejected because its answer is neither structurally auditable nor authoritative. A numeric Value-of-Information score was rejected until real measurements justify weights. Automatically choosing a representation was deferred to the dense/sparse and adaptive-policy gates. Treating `stop` as terminal closure was rejected because sufficiency, commitment, execution, verification and closure remain distinct.

Consequences: bounded curiosity now has a deterministic policy seam and a directly measurable stopping outcome. Candidate rejection explains whether evidence was irrelevant, unavailable, stale, unlikely to change the decision or over budget. The implementation remains decision-scoped and experimental; cross-decision scheduling, provider economics, representation selection and AgentRuntime integration are still absent.

Evidence: [`navBrainExecutiveControllerHarness.ts`](../../src/test/navBrainExecutiveControllerHarness.ts) and its nine regressions cover lowest-cost material recovery, pending acquisition, immediate stopping at sufficiency, execution/approval separation, verification routing, bounded uncertainty, budget and high-risk policy, stale-source failure, immutable pure advice and terminal closure. The full 552-test suite, typecheck, lint and production build pass without provider calls.

### ADR-2026-09-22-32: Freeze Sparse Selectivity Without Rewriting Dense Retention Evidence

Date: 2026-09-22. Status: accepted; dense x sparse experimental gate complete; adaptive evidence policy unblocked.

Context: dense Evidence Lifetime/Replay v2 already passed on both targets, but each task exposed only a few good candidates and usually acquired two of three. Replacing those fixtures with a larger candidate set would invalidate the historical control and blur two different mechanisms: candidate selectivity before acquisition and evidence retention after acquisition. A sparse benchmark must expose enough irrelevant-but-plausible choices to test attention while preserving the same paired raw-replay/checkpoint fork for retention.

Decision: keep `navbrain-evidence-lifetime-v2` unchanged and introduce `navbrain-dense-sparse-matrix-v1` as a separate sparse protocol. Each of the four existing task families exposes exactly 15 versioned locators and exactly two evaluator-required material sources. Required sources are distributed at ranks `2/11`, `5/13`, `4/12` and `8/14`, preventing a trivial top-k policy. Public model context contains only paths, line ranges, source versions and query signals; required paths and semantic assertions remain evaluator-only. Reuse the checkpoint fork while carrying explicit protocol identity through the checkpoint and result. Freeze three counterbalanced repetitions, three-read acquisition cap, three-call branch cap, provider-call ceiling, source/fixture/runtime/context hashes and unchanged-workspace enforcement.

Measure selectivity and retention independently. Selectivity reports candidate count, acquired count/ratio, avoided candidates and locator-versus-full-snippet initial characters. Its live gate requires all 12 cells and median acquisition ratio no greater than 20%. Retention compares raw replay with checkpoint plus any recovery after the identical acquisition and retains the existing minimum 20% median follow-up input reduction, quality non-inferiority, provenance, read/recovery discipline and token-coverage gates. Character reduction cannot be reported as token reduction, and acquisition-ratio savings cannot be credited to checkpoint lifetime.

Alternatives: modifying dense v2 was rejected because it would reinterpret passing evidence. Relying on a synthetic `2/15` unit metric alone was rejected because it proves arithmetic, not model acquisition behavior. Deriving 15 candidates from a live lexical ranker was rejected for this gate because ranking drift would change the independent variable; explicit candidates and ordering make model/provider comparisons reproducible. Revealing required paths in the public fixture was rejected as evaluator leakage.

Consequences: the live runner executes separate sparse 12-cell batches for DeepSeek and Z.AI using the existing secure Extension Host bridge and phase telemetry. Both targets have now passed the frozen gate, so an evidence-based adaptive representation policy is unblocked. AgentRuntime integration remains blocked until that policy is derived and passes its own deterministic and live gates.

Provider-specific output capacity remains part of the frozen runtime rather than the evaluator. After DeepSeek revision 2 passed 12/12, Z.AI exhausted its 4,096-token ceiling almost entirely in hidden reasoning on an otherwise sufficient checkpoint and returned no JSON. Its next runtime therefore uses a 6,144-token ceiling while DeepSeek and all semantic, provenance, selectivity and retention gates remain unchanged. The old batch is preserved and cannot be resumed under the new runtime hash.

Evidence: [`dense-sparse-matrix.json`](../../scripts/test/fixtures/navbrain-discovery/dense-sparse-matrix.json), the isolated distractor workspace, the generalized lifetime preparer/runner and a focused regression freeze all candidate counts, material ratios, scattered ranks, branch orders and protocol compatibility. Offline validation reports a 13.3% required-source ratio for every task; the prepared auth manifest contains 15 current source identities, separates evaluator-only requirements and measures a 73.1% locator-versus-full-snippet character reduction. An initial DeepSeek calibration preserved a useful failure: acquisition and semantics passed, but checkpoint provenance was only 0.5 after an unsupported method-behavior assertion. Checkpoint revision 6 now states the generic public rule that asserting an uncovered identifier's behavior makes literal recovery mandatory. A fresh DeepSeek cell then passed in four calls with 2/15 acquisition, full provenance, unchanged workspace and follow-up input `2,545 -> 1,090` (-57.2%) without recovery because acquisition had consolidated the method behavior. The independent Z.AI cell passed in five calls with 2/15 acquisition, full provenance, unchanged workspace and one exact service recovery; checkpoint plus recovery input was `3,366` versus `2,769` raw (+21.6%). The frozen DeepSeek v1 main batch subsequently passed its first six cells, then preserved a seventh-cell acquisition failure: the provider returned a terminal answer on call one without reading any locator, so the harness correctly refused to create a checkpoint. Acquisition revision 2 now uses `toolChoice=required` only until the first locator read; the model still chooses ranks, and later calls return to `auto`. A deterministic regression freezes this boundary.

The fresh DeepSeek v2 batch then passed 12/12 raw and 12/12 checkpoint branches in 48 calls. Median acquisition was 20.0%, initial locator character reduction 73.1%, follow-up input reduction 59.7% and acquisition-inclusive input reduction 25.4%; no checkpoint recovery was needed. Z.AI v2 preserved a third-cell capacity failure after 13 calls: the otherwise valid checkpoint request spent the complete 4,096-token output allowance almost entirely on reasoning and returned no JSON. The exact task passed a bounded 6,144-token calibration. The fresh Z.AI v3 batch then passed 12/12 per branch in 51 calls with every quality, provenance, read/recovery-discipline, usage, selectivity and net-retention gate true. Its medians were 13.3% acquisition, 73.1% initial character reduction, 65.8% follow-up input reduction and 29.8% acquisition-inclusive input reduction. Three Z.AI cells used one bounded recovery each and were individually slightly more expensive than raw replay, while the batch median remained strongly positive. Together with the immutable dense controls (DeepSeek 44.7%/20.9%; Z.AI 55.2%/28.5% follow-up/end-to-end), this attributes selection and retention separately without relabeling character savings as token savings. The full 553-test suite, typecheck, lint and production build pass; production remains unchanged.

### ADR-2026-09-22-33: Start Adaptive Evidence Control As A Conservative Recovery Gate

Date: 2026-09-22. Status: accepted; live adaptive and recovery pre-gate complete; AgentRuntime integration boundary pending.

Context: the dense x sparse matrix proved positive checkpoint retention and sparse candidate selection on both providers, but its three Z.AI recovery cells isolated the remaining waste. One AuthResult cell had a real public support gap but recovered two references when one behavior source was sufficient. Two checkout cells had no support gap, conflict, stale source or missing contract; their checkpoints already contained the exact strict boundary and consequence, yet the model requested literal confirmation. All three answers remained correct, but follow-up input increased 1.4% to 8.6%, acquisition-inclusive input increased 0.6% to 4.0%, reasoning rose from 92--205 raw tokens to 810--1,137 compact-branch tokens, and provider time rose from 10.3--16.0 seconds to 27.0--47.4 seconds. Letting the model request recovery is therefore not equivalent to authorizing its economic cost.

Decision: implement step 12 first as a pure, deterministic, conservative policy over public runtime state. If structured sufficiency is present, mandatory gaps and critical conflicts are absent, required support is current and the checkpoint is fresh, reject model-initiated recovery by default. Permit recovery only for an inspectable blocker such as a mandatory gap, stale required support, discriminating critical conflict, uncovered public contract or exact current mutation/verification need. Select or narrow to the smallest authorized current reference set and require a remaining blocker plus additional expected value before a second recovery. Preserve the proposal and reason code for audit without retaining provider reasoning.

Keep epistemic invariants universal. Provider/model profiles may contribute measured estimates for calls, input, output/reasoning, latency, cache behavior, context/output ceilings and recovery threshold. They may not change truth, sufficiency, provenance, validity, permissions or verification requirements. Construct a separate typed policy input that cannot contain evaluator-only required paths, required recoveries, semantic assertions, private material labels, gold answers or unread literal source. Compare economic metrics only after quality, provenance, freshness and safety gates pass.

Alternatives: allowing every valid checkpoint reference on model request reproduced cautious recovery waste. A hard `no recovery after checkpoint` rule was rejected because real mandatory gaps and revalidation still require literal evidence. Provider-specific evidence standards were rejected because model identity cannot weaken epistemic requirements. A learned or scalar Value-of-Information function was deferred because the present evidence supports simpler deterministic prevention and does not justify numeric weights.

Consequences: the implementation has a narrow measurable target. Deterministic tests deny sufficient/fresh recovery, permit a mandatory gap, narrow an over-broad request, reject a second read without a remaining blocker, require revalidation for stale support and preserve exact-edit/verification literal needs. The controlled replay removed both checkout recoveries and reduced AuthResult to the smallest missing source. Schema v3 now admits a non-required material recovery only within every available ceiling of a versioned public-telemetry profile. Required evidence and exact literal needs cannot be economically vetoed, and unavailable reasoning/cache remains unavailable. Fresh DeepSeek/Z.AI adaptive batches remain required. AgentRuntime integration remains blocked.

Evidence: the full empirical record and exact per-cell cost are in [`../diagnostics/navbrain-discovery-evaluation.md`](../diagnostics/navbrain-discovery-evaluation.md#post-matrix-recovery-and-cost-autopsy). The normative inputs, exclusions, provider-aware boundary, conservative rules and acceptance conditions are in [`../architecture/adaptive-evidence-policy.md`](../architecture/adaptive-evidence-policy.md). The policy implementation is [`navBrainAdaptiveEvidencePolicyHarness.ts`](../../src/test/navBrainAdaptiveEvidencePolicyHarness.ts) with sixteen focused regressions, including measured-profile admission, required-evidence bypass and cache/availability discipline. The frozen profiles live in [`adaptive-provider-economic-profiles.json`](../../scripts/test/fixtures/navbrain-discovery/adaptive-provider-economic-profiles.json). [`navBrainAdaptiveRecoveryReplayHarness.ts`](../../src/test/navBrainAdaptiveRecoveryReplayHarness.ts), separate public/private replay fixtures and three additional regressions still produce `narrow | deny | deny` under policy revision 3 without any provider call.

The accepted live boundary is now `navbrain-adaptive-evidence-v1`. It preserves the sparse fixture, acquisition and raw replay, and invokes [`navBrainAdaptiveEvidenceLiveHarness.ts`](../../src/test/navBrainAdaptiveEvidenceLiveHarness.ts) only after a checkpoint recovery proposal. Uncovered public identifiers create mandatory gap targets; current proposed sources containing the identifier form complete narrowing options; otherwise a fresh sufficient checkpoint denies cautious recovery. Denial and narrowing remain charged tool turns inside the same three-call branch cap. Every manifest binds the complete provider profile and hash, recovery estimate, revisions, sources, runtime and evaluator separation. Offline validation and prepared cells for both targets pass, three focused regressions raise the suite to 575 tests, and no provider or production path was invoked. Fresh live batches remain required.

The first live DeepSeek calibration then showed that proposal control alone is insufficient: the checkpoint branch ignored the explicit public `requiresSecondFactor` gap, emitted a correct terminal answer without recovery and cited only one of two required contributing sources. Preserve that failed four-call cell. Add deterministic terminal gating to the adaptive branch: if a public material identifier gap remains open and no resolving source has been delivered, reject the terminal turn, request the smallest recovery and keep the retry inside the existing three-call branch ceiling. Record the rejection count and charge every output/call. This does not use private evaluator state or authorize evidence itself; it enforces the already-public gap contract. A new end-to-end regression passes the forced proposal, narrowed recovery and final cited decision, bringing the suite to 576. Re-freeze manifests before more provider calls.

The corrected DeepSeek calibration passed without recovery because its new acquisition summary covered the method and removed the public gap. A fresh main batch then preserved a different failure: the adaptive protocol name failed to activate the sparse matrix's mandatory first read, allowing a terminal answer before any locator acquisition. Treat sparse acquisition semantics as a property shared by both `navbrain-dense-sparse-matrix-v1` and `navbrain-adaptive-evidence-v1`, not as an accidental string identity. Keep first-call `toolChoice=required`, later calls `auto`, and add a protocol-specific regression. The suite reaches 577 tests; the stopped batch is not resumed under changed code.

The frozen adaptive batches then passed. DeepSeek `main-adaptive-deepseek-20260922-v3` passed 12/12 raw and checkpoint branches in 48 calls, with 20.0% median acquisition ratio, 59.7% follow-up input reduction and 25.7% acquisition-inclusive input reduction, and no recovery. Z.AI `main-adaptive-zai-20260923-v12` passed 12/12 raw and checkpoint branches in 49 calls, with 13.3% median acquisition ratio, 66.7% follow-up input reduction and 29.9% acquisition-inclusive input reduction. Its single checkpoint recovery proposal was denied after structural sufficiency and the answer remained correct, but the denial still required a second checkpoint turn and exposed a distinct cognitive-cost tax.

### ADR-2026-09-23-34: Pre-Gate Recovery Tools On Sufficient Checkpoints

Date: 2026-09-23. Status: accepted experimental gate; production boundary pending.

Context: Step 12 proved that a deterministic adaptive policy can control literal evidence delivery, but the Z.AI v12 `checkout-rollout-flag` repetition 3 cell still paid for a recovery/continuation handshake. The checkpoint was already sufficient and fresh, the policy denied recovery, and the answer passed, but the checkpoint side still used 2,905 input tokens, 2,089 output tokens, 1,663 reasoning tokens and 48.5s provider time. The remaining question was whether the runtime should expose a recovery tool at all when no public material gap remains.

Decision: add a test-only recovery tool availability mode, `checkpointRecoveryToolMode: "disabled-when-sufficient"`. In checkpoint branches with an adaptive controller, sufficient fresh public state and no uncovered identifiers, omit `evidence.recoverSources` from the provider request instead of exposing it and denying a later proposal. Preserve the previous `auto` mode by default. Public material gaps still expose the recovery tool, and any actual recovery proposal still flows through the deterministic `allow | narrow | deny` controller. The live preparer freezes this mode into the manifest, raises the adaptive checkpoint revision for this condition and the batch runner revalidates prepared attempts with the same frozen mode.

Alternatives: keeping denial as a tool observation preserved the observed waste. Globally hiding recovery tools was rejected because mandatory gaps and exact literal needs still require acquisition. Letting the model decide whether the checkpoint is sufficient was rejected because sufficiency is a reducer/controller responsibility, not model authority.

Consequences: the recovery handshake can be removed without weakening quality/provenance when the checkpoint is structurally sufficient. The controlled Z.AI batch `main-pregate-zai-20260923-v1` passed 12/12 raw and checkpoint branches in 48 calls, with 16.7% median acquisition ratio, 75.0% follow-up input reduction and 34.1% acquisition-inclusive input reduction. All 12 checkpoint calls hid the recovery tool (`offeredProviderCalls=0`, `disabledProviderCalls=12`) and no recovery phase ran. The old checkout r3 denial-risk cell moved from five calls to four and from 2,905 checkpoint+recovery input tokens to 778 checkpoint input tokens while preserving the evaluator.

This does not eliminate every Z.AI compact-checkpoint cost. In the same pre-gated batch, median checkpoint reasoning/output/latency remained higher than raw replay: 1,625.5 vs 154 reasoning tokens, 1,911.5 vs 482.5 output tokens and 39.4s vs 11.2s provider time. AgentRuntime integration should therefore carry only the demonstrated evidence/lifetime contracts and explicitly account for the remaining PromptProjection/instruction/cognitive-cost boundary. That gate passed with 586 tests; production remained unchanged.

### ADR-2026-09-23-35: Freeze Minimum AgentRuntime Integration Boundary

Date: 2026-09-23. Status: accepted boundary; default-off implementation complete; production enablement pending.

Context: Step 13 closed the recovery-deny handshake gate, leaving one macro step: integrate the demonstrated evidence-lifetime slice into `AgentRuntime`. The production runtime already owns tool execution, permissions, change-set enforcement, budgets, verification, review, undo, native tool-history replay and compact working-memory receipts. The experimental NavBrain/DecisionState harnesses own richer concepts such as DecisionCheckpoint, sufficiency, provenance, source validity, PromptProjection and recovery pre-gating. Moving too much of that architecture at once would mix proven contracts with still-experimental NavNeuron ideas.

Decision: integrate only a minimum, default-off, prompt/context boundary first. The slice may consume confirmed runtime evidence and produce compact checkpoint-style prompt projection with exact provenance/sourceVersion, freshness/sufficiency checks and omission of raw literal/tool-history replay when a checkpoint is sufficient. It may pre-gate only checkpoint-specific reacquisition guidance when no public material gap remains. It must not execute tools, approve tools, mutate state, determine truth, relax provenance/freshness, hide ordinary workspace read/discovery tools or replace any `AgentRuntime` safety authority.

The seam is after the `AgentStep[]` ledger exists and before `NativeAgentTurnDriver`/`JsonAgentTurnDriver` serializes the next provider request. The existing `AgentWorkingMemory` suffix-plus-receipt selector remains the fallback. Native provider protocol remains authoritative: any retained native tool turn must still replay the assistant tool call, tool result and required `reasoning_content`; checkpoint projection can only remove a consumed turn when doing so avoids replaying an incomplete native sequence.

Alternatives: implementing a full NavNeuron service was rejected because multi-hop association, structural graphs and procedural memory have not passed runtime gates. Hiding generic read tools was rejected because production tasks still need ordinary exploration. Replacing runtime budgets or verifier authority with sufficiency was rejected because sufficiency, commitment, execution, verification and closure remain distinct.

Consequences: the code slice is not a product-wide memory system. It is an experimental AgentRuntime projection flag, `AgentRunRequest.contextProjection.enabled`, with deterministic tests for sufficient-checkpoint omission, stale/unsupported rejection, material-gap evidence retention, ordinary tool availability, native `reasoning_content` preservation and telemetry that separates stored, replayed, receipted, consumed and projected evidence. A bounded no-provider prompt-diff smoke now compares the effective Native and JSON provider requests with and without projection: the projected request omits only consumed raw literal evidence, injects checkpoint summary/provenance/telemetry where applicable, preserves retained evidence and reduces serialized prompt characters. Production behavior remains unchanged because no production caller enables the flag by default and the slice does not execute, approve, filter or mutate tools. The later live dev-host smoke also passes through the real VS Code profile/Secret Storage path. The full suite passes 593 tests after the bounded fast-effort slice.

### ADR-2026-09-23-36: Treat Bounded Commit Turns As A Separate Cognitive-Cost Gate

Date: 2026-09-23. Status: accepted experimental gate; production enablement default-off.

Context: default-off `contextProjection` reduced provider input through the real Extension Host path, but Z.AI still spent more output, reasoning and latency on compact checkpoint prompts. Step 13 had already removed literal recovery delivery and denied-recovery handshakes as dominant causes. The remaining hypothesis was that a sufficient/fresh/gap-free checkpoint should not be presented as an open next-action agent turn.

Decision: add `BoundedDecisionTurn` as a default-off commit-only microtask under `AgentRuntimeContextProjection`. Admission requires a sufficient, fresh checkpoint with complete provenance and zero public material gaps. When admitted, the runtime exposes no investigative tools for that turn and the JSON/native prompt builders frame the call as final commitment rather than open investigation. The model may produce the final grounded answer; it does not own sufficiency, freshness, provenance validation, tool authority, mutation authority, verification or closure.

Alternatives: relying on ordinary projection wording preserved the model's opportunity to deliberate about more evidence. Hiding tools without changing the cognitive frame would remove action authority but not necessarily reduce deliberation. Enabling a full NavNeuron/controller in production was rejected because the measured integration slice is still prompt/context only.

Consequences: the hard runtime boundary is implemented and tested, but live economics decide whether the bounded turn is useful. The first prompt wording passed quality/provenance but regressed Z.AI versus normal projection. The compact v2 wording reduced request/input size and improved DeepSeek bounded-versus-projection input/latency economics. Z.AI v2 fixed the input regression and slightly reduced total reported tokens versus normal projection, but still increased output, reasoning and latency.

The accepted correction is effort control, not more prompt text. Commit-only bounded turns now request `latencyPreference: "fast"`. For GLM-5.3/5.3-Flash, the OpenAI-compatible request policy maps fast to `reasoning_effort: "low"` unless the profile already sets an explicit value. The final smoke left raw/projection on balanced and used fast only for boundedProjection. BoundedProjection beat projection on DeepSeek (`822 -> 732` input, `152 -> 137` output, `1.734s -> 1.159s`) and on Z.AI (`732 -> 644` input, `556 -> 71` output, `456 -> 0` reasoning, `13.766s -> 3.654s`). Therefore the synthetic cognitive-cost gate is passed. Production callers still must not enable the projection/commit path by default until a separate real-task enablement gate is defined.

The follow-up controlled runtime branch entered `AgentRuntime.run()` itself. It registered a fake read tool and failed unless the admitted bounded commit turn hid tools before the provider call, made exactly one model decision, executed no tool and preserved quality/provenance markers. An empty `consumedStepIndexes` checkpoint correctly failed admission and exposed tools; the passing synthetic checkpoint branch used declared consumed evidence. DeepSeek runtimeBoundedProjection measured `314` input / `92` output tokens; Z.AI/GLM measured `312` input / `78` output / `0` reasoning tokens. This proves the boundary survives the runtime loop, but production callers still remain default-off.

Evidence: [`bounded-decision-turn.md`](../architecture/bounded-decision-turn.md) records the contract and live smoke results. The implementation changes are in `AgentRuntimeContextProjection`, `AgentWorkingMemory`, `JsonAgentTurnDriver`, `NativeAgentTurnDriver`, `AgentRuntime` tool filtering, `modelRequestPolicy` and the dev-host projection smoke. The full suite passes 593 tests, and both final DeepSeek/Z.AI fast-effort smokes plus the controlled real-runtime smoke passed through the real Extension Host profile path with sanitized hash/usage/latency artifacts.

### ADR-2026-09-24-37: Enable Continuation Projection Only Behind An Explicit Caller Flag

Date: 2026-09-24. Status: accepted experimental slice; production enablement default-off.

Context: after the controlled `runtimeBoundedProjection` smoke proved the projection boundary can survive `AgentRuntime.run()`, the next dependency was a real caller that builds projection from actual runtime evidence instead of synthetic fixture state. The safest candidate is a recoverable continuation, because the previous `AgentRunResult` already contains real `AgentStep[]` observations, working set metadata and source hashes.

Decision: add continuation projection as a default-off caller capability. `runAgentTaskWithContinuations` accepts an optional `buildContinuationContextProjection` hook. `AgentConversationRunner` wires it only when `enableContinuationContextProjection` is explicitly true. `buildAgentTaskContinuationContextProjection` projects only successful tool observations with `path` and `sha256`/`sourceVersion` metadata, emits path/version support summaries without raw observation text, and marks consumed recent steps as covered by the continuation checkpoint. It does not activate `BoundedDecisionTurn`, so ordinary tools remain available.

Alternatives: enabling projection for every continuation was rejected because live economics have not been measured. Summarizing observation content deterministically was rejected after the first regression exposed raw literal leakage inside support summaries. Hiding read tools was rejected because continuation often still needs investigation or repair.

Consequences: a deterministic real-caller gate proves continuation projection can be built from actual runtime evidence, omit raw literals from the effective request and preserve the read tool surface. The full suite passes 594 tests. The measured live/dev-host comparison also passed on DeepSeek and Z.AI/GLM through the real VS Code profile/Secret Storage path. DeepSeek raw/projected continuation used one call per branch and moved request chars/input/elapsed from `8,849/2,700/2.015s` to `5,282/1,466/1.064s`, with output unchanged at `29` tokens. Z.AI/GLM moved request chars/input/output/reasoning/elapsed from `8,849/2,256/531/330/15.261s` to `5,280/1,303/238/83/9.660s`. The projected requests omitted the raw literal marker, exposed checkpoint projection, preserved the `workspace.readFile` tool definition and executed no tool. This validates the continuation projection caller gate, but it remains default-off; the next decision must define a narrow production enablement policy rather than globally enabling projection.

### ADR-2026-09-24-38: Gate Continuation Projection With Deterministic Admission And Raw-Replay Fallback

Date: 2026-09-24. Status: accepted deterministic gate; live real-conversation smoke pending.

Context: the Step 17 continuation smoke showed that projected continuation can reduce request/input and, for Z.AI in that fixture, output/reasoning/latency. However, allowing any caller-provided projection to enter a continuation would make the experimental path too easy to enable broadly or with incomplete checkpoint state. A production-facing slice needs a deterministic policy boundary before wider use.

Decision: move admission into `runAgentTaskWithContinuations`. Projection is admitted only when the caller explicitly enables it, the previous result is recoverable, the builder returns an enabled checkpoint projection, the checkpoint is sufficient/fresh/gap-free, provenance contains current path/sourceVersion references and every consumed step index exists in the previous result. Missing builders, empty projections, builder exceptions, disabled projections, missing checkpoints, insufficient/stale/gap-bearing checkpoints, missing/invalid provenance and invalid consumed steps all fall back to raw continuation replay.

Alternatives: relying on the caller to decide admission was rejected because every caller would need to reimplement provenance and fallback rules. Failing the task on projection errors was rejected because projection is an optimization and should not make a recoverable continuation less reliable. Hiding ordinary tools was rejected again because continuation is not necessarily a commit-only turn.

Consequences: main and correction continuations now share the same admission/fallback policy while preserving tools, approvals, budgets, verification and mutation authority. `onContinuationProjectionDecision` reports `disabled | admitted | denied | error`, reason, projected paths, reference count, consumed step count and builder errors without storing prompt text. Deterministic coverage includes disabled default, valid admission, empty projection, builder error, invalid consumed step, admitted runner request shape and unversioned-evidence raw fallback. The original next gate was a live real-conversation continuation smoke; ADR-39 subsequently closed that gate, ADR-40 added the provider-aware economic layer, ADR-42 later wired lifecycle-driven continuation projection and ADR-44 added request-effective measurement. The current full suite passes 612 tests after the B1.8 measurement slice.

### ADR-2026-09-24-39: Pass Real AgentConversationRunner Continuation Projection Gate

Date: 2026-09-24. Status: accepted live gate; production enablement still default-off.

Context: after deterministic admission and the lower-level provider smoke, the remaining Step 18 question was whether `AgentConversationRunner` itself could traverse the continuation projection policy and emit auditable projection telemetry through the real Development Host/Secret Storage path. The gate needed to exercise the caller wiring, not just direct `AgentRuntime` request construction.

Decision: add a controlled conversation continuation smoke behind `npm run test:agent:conversation-continuation-projection-smoke`. The fixture scripts only the pre-continuation read decisions needed to force a recoverable `max_steps` stop, then delegates the continuation turn to the real provider. The projected branch enables `enableContinuationContextProjection`; the raw branch leaves it disabled. The smoke fails if projected continuation does not report `admitted`, if raw continuation admits projection, if consumed raw literals remain visible, if checkpoint projection is absent, if the read tool surface disappears, or if projected input tokens are not lower than raw.

Consequences: run `conversation-continuation-projection-2026-09-24T12-08-02-695Z` passed on DeepSeek and Z.AI/GLM. DeepSeek reduced request chars/input/latency from `11,760/3,118/1.745s` to `8,234/1,881/1.030s`, with output unchanged at `31` tokens and one live provider call per branch. Z.AI/GLM reduced request chars/input from `11,329/2,545` to `8,120/1,752`, with output/reasoning increasing from `512/397` to `598/441` and latency essentially flat at `12.927s -> 12.856s`. Both projected branches recorded `admitted`, projected 8 references, hid the consumed raw literal sentinel and preserved the read tool surface. The gate closes Step 18 policy admission; it does not yet authorize default production enablement. Remaining work should focus on the next planned enablement/integration step and keep provider-specific reasoning/output cost visible.

### ADR-2026-09-24-40: Add Provider-Aware Economic Gate After Continuation Projection Admission

Date: 2026-09-24. Status: accepted deterministic and live gate; production remains controlled.

Context: Step 18 proved that continuation projection can be admitted safely from real runtime evidence, but repeated profile matrices showed different economics by provider. DeepSeek repeatedly converted smaller continuation input into stable latency savings. GLM/Z.AI repeatedly reduced input but showed profile-dependent output, reasoning and latency costs. This means projection admission needs an economic layer, but that layer must not weaken the universal evidence rules.

Decision: add provider-aware economics as a layer after the deterministic admission gate. `runAgentTaskWithContinuations` still validates recoverability, sufficiency, freshness, material gaps, provenance and consumed step indexes first. Only after those pass can an optional `continuationProjectionEconomicPolicy` admit projection, deny it with raw-replay fallback or report a provider effort preference. The telemetry adds `decisionKind` so downstream code can distinguish `denied_epistemic`, `denied_economic` and `admitted_with_provider_preference`; optional `economics` metadata records provider/model/policy/reason/preference without prompt or raw-response storage.

Alternatives: changing GLM globally to `reasoning_effort=high` was rejected because repeated runs did not improve median latency. Letting economics run before freshness/provenance checks was rejected because cost cannot override truth or source validity. Making economic denial fail the continuation was rejected because projection is an optimization and raw replay remains the safe fallback.

Consequences: deterministic tests now cover economic denial after successful epistemic admission, stale-checkpoint rejection before economics and admitted provider-preference telemetry. The real conversation smoke gained a third branch, `economicDeniedConversationContinuation`. Run `conversation-continuation-projection-2026-09-24T15-45-59-794Z` passed in 6 live calls. DeepSeek raw/projected/economic-denied input was `3118 / 1881 / 3118`; Z.AI/GLM was `2545 / 1753 / 2545`. The economic-denied branches reported `denied / economic_policy_denied / denied_economic`, rendered raw replay, exposed no checkpoint projection and did not add provider calls. The full local suite passed 603 tests after the Step 19 additions, 608 tests after the B1 lifecycle base, 610 tests after the explicit B1 lifecycle-continuation wiring and 612 tests after B1.8 request-effective measurement. This closes the Step 19 enablement gate: continuation projection can be controlled by epistemic admission plus provider-aware economics while preserving ordinary tools, approvals, verification and mutation authority.

### ADR-2026-09-24-41: Start Production Decision Loop With A Default-Off Lifecycle Base

Date: 2026-09-24. Status: accepted implementation base; runtime wiring pending.

Context: the Decision, Attention and Lifetime block closed through Step 19. The remaining gap is no longer whether the pieces work in isolation; it is whether a real Agent path can produce, close and reuse its own decision knowledge instead of receiving a fixture-synthesized checkpoint. Production has controlled/default-off projection slices, but `DecisionState`, lifecycle-driven checkpoints, leases and full WorkingSet semantics still live mostly in harnesses.

Decision: define the next block as **Production Decision Loop** and make B1, **Real Decision Lifecycle Projection**, the first gate. Add a pure production-facing lifecycle module under `src/core/agent/agentDecisionLifecycle.ts` without enabling it globally. The module preserves the forced-gap invariants: a tool read creates a versioned `Observation`, not `DecisionSupport`; support must explicitly link a claim to current observations and requirements/gaps; sufficiency is deterministic; closure is distinct from sufficiency/commitment; and checkpoint emission requires authoritative `closed` state. The module can project a lifecycle checkpoint into the existing `AgentRuntimeContextProjection` shape and derive minimum decision leases, but it does not execute tools, mutate workspace state, grant permissions, select providers or replace `AgentRuntime`.

Alternatives: enabling the existing continuation projection broadly was rejected because the runtime still does not emit lifecycle checkpoints. Building a monolithic `NavNeuronService` was rejected because B1 only needs one real decision path and must remain attributable. Starting with mutation-heavy tasks was rejected because verification, undo, subtasks and correction would obscure whether the lifecycle itself works.

Consequences: B1 now has a production-code base and focused deterministic tests. The full suite passed 608 tests after this base. The next implementation step is to choose one narrow real Agent path, likely read/continuation, and wire the lifecycle behind an explicit flag so real observations can become decision observations, support can be admitted deterministically, and lifecycle closure can emit the checkpoint consumed by continuation projection. Economic claims remain blocked until effective request parity and reasoning-duplication telemetry are visible.

### ADR-2026-09-24-42: Wire Lifecycle-Driven Checkpoints Into Explicit Continuation Projection

Date: 2026-09-24. Status: accepted narrow B1 implementation slice; B1 later closed by ADR-45.

Context: ADR-41 introduced the lifecycle module, but the runtime still consumed continuation checkpoints synthesized by a helper rather than checkpoints emitted from a lifecycle state. B1 needs the smallest real Agent path where actual tool observations can become lifecycle observations, close a decision and feed the already-proven continuation projection without enabling the mechanism globally.

Decision: use conversation continuation after read-tool observations as the first real B1 path. `AgentConversationRunner` adds `enableContinuationDecisionLifecycleProjection`. When this explicit flag is true, the runner uses `buildAgentTaskContinuationDecisionLifecycleProjection(result)` instead of the legacy continuation projection builder. The lifecycle builder converts successful versioned tool steps into `Observation`s, admits a minimal deterministic continuation support, reaches `closed`, emits a `DecisionCheckpoint` and projects it into the existing `AgentRuntimeContextProjection` shape. When the flag is absent, the runner reports `flag_disabled` and keeps raw replay.

Alternatives: replacing the existing continuation projection path was rejected because B1 must stay default-off and comparable against the already-measured path. Starting with semantic model-proposed support was deferred because the first gate should isolate lifecycle closure and projection plumbing before introducing model judgment. Starting with mutation-heavy Agent tasks remains deferred because verifier, undo, subtasks and correction would obscure attribution.

Consequences: focused lifecycle tests prove the explicit flag path emits checkpoint projection from a closed lifecycle state, omits consumed raw literals from the continuation request and preserves the default-off raw replay path when the flag is missing. This closes B1's first path-selection and lifecycle-to-projection wiring items, but not the full gate. The slice still uses minimal deterministic continuation support; model-proposed semantic support, request-effective measurement and real A/B task evidence remained open at this ADR; ADR-44 later closed the measurement prerequisite and ADR-45 later closed the narrow continuation A/B gate.

### ADR-2026-09-24-43: Add B1 Retention Metadata To Lifecycle Continuation Projection

Date: 2026-09-24. Status: accepted narrow B1 implementation slice; B1 later closed by ADR-45.

Context: the lifecycle module already had `deriveAgentRuntimeRetentionLeases`, but the explicit continuation path did not expose whether the real B1 decision held evidence active before closure and released it after closure. B1 needs this lifetime proof without replacing the general chronological Working Memory or adding a persistent NavNeuron service.

Decision: add optional retention metadata to `AgentRuntimeContextProjection` for the explicit lifecycle-continuation path. `buildAgentTaskContinuationDecisionLifecycleProjection(result)` now derives leases after support/commit while the decision is still active, closes the decision, derives leases again, records released lease ids/counts, and keeps recoverability via checkpoint provenance and sourceVersion references. This metadata is attached to the projection for telemetry/admission inspection; it is not rendered into the prompt and does not change tools, approvals, mutation authority or general memory selection.

Alternatives: integrating leases into the whole `AgentWorkingMemory` immediately was rejected because B1 is intentionally one narrow path. Rendering lease ids to the model was rejected because the model needs the checkpoint/provenance, not internal lifetime bookkeeping. Persisting leases beyond the run was rejected because B1 remains run-scoped and default-off.

Consequences: focused conversation-runner coverage now proves the lifecycle continuation branch has 9 active leases before closure for 8 observations plus 1 support, releases all 9 after `closed`, keeps zero active leases after closure and retains 8 recoverable provenance references. This closes the B1 minimum `RetentionLease` item only for the explicit continuation projection. General consumer-driven WorkingSet, broad Agent lifecycle integration and real A/B task evidence remained open at this ADR. ADR-44 later closed the request-effective measurement prerequisite and ADR-45 later closed the narrow continuation A/B gate.

### ADR-2026-09-24-44: Measure Provider-Bound Request Shape Before B1 Economic Claims

Date: 2026-09-24. Status: accepted measurement prerequisite; behavior unchanged.

Context: B1 had lifecycle-driven continuation projection and retention metadata, but economic interpretation was still blocked by a known measurement gap. Working Memory selects public `AgentStep` history before the native driver restores non-enumerable assistant content and `reasoningContent`; JSON repair turns can also create a second provider-bound request. Without measuring the final request shape, projected context savings could be contaminated by hidden reasoning replay, assistant output replay or repeated turn construction.

Decision: add request-effective measurement as a pure Agent Working Memory utility. `measureAgentProviderRequestShape()` counts final provider-bound prompt chars, message count, tool definition chars, message content chars, assistant replay chars, tool observation chars, reasoning chars, tool-call chars, assistant tool-call messages, tool observation messages, reasoning-bearing messages and duplicated reasoning/assistant replay chars. `measureAgentEffectiveRequest()` compares that final shape with the selected prompt budget and Working Memory telemetry. Native and JSON turn drivers log these counters only after request construction; JSON repair requests also log their shape. The telemetry does not store prompt text or raw reasoning content.

Alternatives: correcting native selection immediately was rejected because B1 first needs a reliable measurement baseline before changing replay policy. Adding the telemetry to prompts was rejected because it would inflate the very requests being measured. Storing hashes/content of duplicated reasoning was rejected because counts are enough for the B1 gate and safer for prompt/privacy hygiene.

Consequences: deterministic coverage now proves the pure shape counters match the existing prompt-char estimator, compare against budget, and expose duplicated native reasoning in the real provider-bound replay produced by a multi-tool assistant response. This closes B1's request-effective measurement prerequisite but does not yet claim net economy, remove duplicated replay or replace chronological Working Memory. The next B1 step was real A/B evidence on the same workspace/provider/permissions/verifier; ADR-45 later closed that narrow continuation gate. The full local suite passes 612 tests after this measurement slice.

### ADR-2026-09-24-45: Close B1 With Real Continuation Lifecycle A/B

Date: 2026-09-24. Status: accepted B1 gate for the narrow continuation path.

Context: B1 had a default-off lifecycle base, explicit continuation wiring, retention metadata and request-effective measurement. The remaining question was whether a real AgentConversationRunner continuation could produce and reuse lifecycle-driven compact knowledge without doing less work than raw replay or depending on a fixture-synthesized checkpoint.

Decision: extend the real conversation continuation smoke with a fourth branch, `lifecycleConversationContinuation`, alongside raw replay, legacy projection and economic-denied fallback. The lifecycle branch enables `enableContinuationDecisionLifecycleProjection`, so the previous real read-tool observations become lifecycle observations, support is admitted deterministically, the decision reaches authoritative `closed`, a lifecycle checkpoint is projected into the continuation request and retention metadata is reported. The branch must preserve the same final consequence/provenance markers, hide consumed raw literals, preserve the read-tool surface, use the same scripted read sequence and make one live provider call.

Evidence: run `conversation-continuation-projection-2026-09-24T17-36-41-393Z` passed on DeepSeek `deepseek-v4-flash` and Z.AI/GLM `glm-5.3-flash` through the Development Host profile/Secret Storage path. DeepSeek raw/projected/lifecycle input was `3118 / 1881 / 1867`, request chars `11760 / 8234 / 8139`, output `31 / 31 / 31` and elapsed `3.765s / 1.092s / 1.107s`. Z.AI/GLM raw/projected/lifecycle input was `2249 / 1752 / 1738`, output `926 / 630 / 697`, reasoning `789 / 500 / 457`, request chars `10081 / 8120 / 8025` and elapsed `20.178s / 14.767s / 15.643s`. Both lifecycle branches reported admitted projection, no raw literal visibility, checkpoint visibility, preserved read-tool surface, `activeLeaseCountBeforeClose=9`, `activeLeaseCountAfterClose=0`, `releasedLeaseCountOnClose=9` and `recoverableReferenceCount=8`. Economic-denied branches fell back to raw replay as expected.

Consequences: Gate B1 is closed for the narrow continuation path. The result proves a real Agent path can turn actual versioned read observations into a closed lifecycle checkpoint, release decision-scoped leases and reuse compact projection in the next continuation while preserving the final task consequence and provenance. This does not enable projection by default, does not add semantic model-proposed support for arbitrary decisions, does not replace chronological Working Memory, does not create a persistent `NavNeuronService`, and does not generalize the lifecycle to mutation-heavy Agent tasks. The next plan should start from this closed B1 snapshot rather than adding new conceptual layers on top of an unintegrated harness.

### ADR-2026-09-24-46: Start Experimental Evaluation Program After B1

Date: 2026-09-24. Status: accepted planning gate.

Context: B1 closed the narrow real continuation lifecycle path after the earlier Decision, Attention and Lifetime gates proved locators, acquisition, checkpoints, adaptive recovery admission, bounded commit turns, provider effort profiles and lifecycle projection slices. The project now has enough mechanisms that adding a full `NavNeuronService`, persistent multi-hop graph, broader controller or more projection layers without a measured bottleneck would make the architecture harder to attribute. Existing evidence also shows that a single intermediate metric can mislead: locators reduced initial representation sharply but became expensive before lifetime/checkpointing fixed replay, and Z.AI/GLM later showed that input savings can be offset by reasoning/output/latency.

Decision: define the next block as **Experimental Evaluation Program** and make C1, **Fixed Task Benchmark And Cost-Per-Correct-Task Baseline**, the first gate. C1 freezes speculative architecture and builds the measurement layer before any new intervention: a versioned benchmark manifest, a cost-per-verified-correct-task report schema, deterministic negative tests for unsafe optimization, fixed task classes, baseline arms and repeated provider runs where needed. Every future implementation change in this phase must start from a recorded hypothesis tied to an observed cost or quality problem, and the preferred metric is task success with provenance and verification divided by the complete trajectory cost rather than input, reasoning or latency alone.

Alternatives: continuing the roadmap as feature implementation was rejected because B1's result moved the project from mechanism discovery to attribution. Building a complete production NavNeuron, persistent structural graph, association multi-hop or broad Executive Controller immediately was rejected because those pieces remain unjustified until a fixed benchmark identifies the next bottleneck. Enabling projection broadly by default was rejected because C1 must first prove when the narrow lifecycle slice helps, hurts or falls back on representative real tasks.

Consequences: the immediate next work is not another architecture layer. It is C1.1-C1.3: define the benchmark manifest, define the report schema and add deterministic/no-provider coverage for reporting plus negative optimization cases. The fixed task ladder should include local read-only continuation, local edit, contract-plus-consumer, distant bug, multi-file change, test-fail correction, distractor/near-duplicate, stale/invalidation, long multi-decision and subtask handoff classes. C1 passes only when at least five task classes are versioned and reproducible, each run reports correctness/provenance/cost/lifecycle/tool trajectory without leaking prompts or secrets, DeepSeek and Z.AI/GLM have repeated comparable baseline/projection cells on the same task class, and the final report names the next measured bottleneck or declares the data insufficient.

### ADR-2026-09-24-47: Define C1 Fixed-Task Benchmark Manifest Contract

Date: 2026-09-24. Status: accepted C1.1 implementation slice.

Context: C1 needs a reproducible task ladder before any new runtime intervention. Without a typed manifest, live/e2e benchmark cases could accidentally mix public task state, private evaluator knowledge, provider secrets, raw prompt text or raw provider responses, making cost-per-correct-task evidence hard to trust.

Decision: define `agent-fixed-task-benchmark-v1` in `src/test/agentBenchmarkManifestHarness.ts` as a harness-only contract. A task records class, objective, workspace setup, provider profile ids, autonomy, permissions, verifier expectations, success assertions, required provenance, allowed mutations, linked hypotheses and optional private evaluator fields. Validation normalizes safe relative paths, requires known provider/hypothesis references, rejects read-only mutation allowance and blocks forbidden prompt/raw-response/secret-bearing field names. `projectAgentBenchmarkPublicManifest()` strips private evaluator data before public/runtime-facing use.

Alternatives: storing free-form fixture JSON without validation was rejected because it would make future A/B comparisons and artifact hygiene non-auditable. Putting this in production runtime code was rejected because C1.1 is benchmark scaffolding, not Agent behavior. Collapsing private evaluator expectations into public success assertions was rejected because it could leak the hidden answer into the run.

Consequences: C1.1 is complete with deterministic coverage in `src/test/agentBenchmarkManifestHarness.test.ts`. The suite passed 617 tests after this slice. The manifest itself does not execute providers, mutate workspaces or enable projection. ADR-48 later completed the run report schema for cost per verified correct task.

### ADR-2026-09-24-48: Define C1 Cost-Per-Verified-Correct-Task Report Schema

Date: 2026-09-24. Status: accepted C1.2 implementation slice.

Context: C1.1 defined reproducible task manifests, but the experimental program still needed a sanitized artifact format that can answer the central metric question: how much did a verified-correct task cost across provider, tool, lifecycle and context-area dimensions? The report must remain independent from raw prompts/responses and must distinguish failed/blocked runs from successful verified work.

Decision: define `agent-fixed-task-report-v1` in `src/test/agentBenchmarkReportHarness.ts` as a harness-only report contract. A report records manifest identity, task identity, branch identity, provider profile, hypotheses, timestamps, sanitized artifact hashes, correctness, provider cost, tool trajectory, lifecycle trajectory and context-area metrics. Validation can be run against a manifest to reject unknown tasks/provider profiles/hypotheses and task-class mismatches. Scoring marks a run verified-correct only when final status, required verifier, required assertions, required provenance, mutation equivalence and unsafe-fallback checks all pass. Aggregation computes total cost and cost per verified correct task, while preserving `unavailable` for provider metrics that are not reported.

Alternatives: using input tokens as the primary report metric was rejected because prior experiments showed input savings can be offset by acquisition, reasoning, output or latency. Treating failed runs as zero-cost successes was rejected because it would reward doing less work. Storing raw provider prompts/responses was rejected for artifact hygiene and because shape/hash/metric data is enough for C1.

Consequences: C1.2 is complete with deterministic coverage in `src/test/agentBenchmarkReportHarness.test.ts`. The suite passed 622 tests after this slice. ADR-49 later completed deterministic/no-provider coverage for negative optimization cases.

### ADR-2026-09-24-49: Add C1 Negative Optimization Gates

Date: 2026-09-24. Status: accepted C1.3 implementation slice.

Context: C1 needs evidence not only that compact projection can save cost, but also that the benchmark harness catches situations where optimization must not apply. The risk is that a future task benchmark might look cheaper because it projected stale/incomplete evidence, entered bounded commit with open gaps, released shared evidence too early or treated changed sourceVersion as still current.

Decision: add `src/test/agentBenchmarkNegativeOptimization.test.ts` as deterministic/no-provider coverage for the C1 negative gates. The tests reuse production/harness primitives instead of adding runtime behavior: `selectAgentWorkingMemory()` and `isCommitOnlyDecisionTurn()` prove stale checkpoints, material gaps and invalid provenance do not project or enter bounded commit; `NavBrainRetentionLeaseHarness` proves a shared observation remains active while another decision still consumes it; `assessNavBrainDecisionCheckpointValidity()` proves sourceVersion changes mark a checkpoint `needs_revalidation` and non-projectable.

Alternatives: relying only on positive projection/report tests was rejected because C1 explicitly treats unsafe optimization as a first-class failure mode. Duplicating production admission logic inside the benchmark harness was rejected where exported primitives already exist. Running live provider tests for these negatives was rejected because the gate is structural and should fail fast without cost or model variance.

Consequences: C1.3 completed with 627 tests passing and made C1.4 the next step at that point: build the first fixed task ladder fixtures, starting with read-only continuation, local edit, contract/consumer, distractor/near-duplicate and stale/invalidation before mutation-heavy or subtask cases. ADR-50 later completed that fixture slice.

### ADR-2026-09-24-50: Add C1 Fixed Task Ladder Fixtures

Date: 2026-09-24. Status: accepted C1.4 implementation slice.

Context: C1.1-C1.3 defined the benchmark manifest, report schema and negative optimization gates, but there was not yet a versioned, reproducible fixed-task ladder for running real baseline/projection comparisons. Without concrete fixtures, the next live measurements would still depend on ad hoc task selection and could confuse public task state with private evaluator expectations.

Decision: add the first five C1 task classes under `scripts/test/fixtures/c1-fixed-task-benchmark/`: local read-only continuation, local edit, contract/consumer, distractor/near-duplicate and stale/invalidation. `manifest.public.json` carries the public task ladder, provider profiles, hypotheses, permissions, verifier expectations, required provenance and allowed mutations. `evaluator.private.json` carries hidden outcome patterns and material-evidence notes and remains outside the runtime-facing public projection. `src/test/agentBenchmarkFixtures.test.ts` validates public manifest loading, first-five class coverage, public/private separation, evaluator alignment, resolvable fixture/provenance/mutation paths and a changed stale source pair.

Alternatives: running the first C1 pilot against the production repo was rejected because it would make measurement less reproducible and risk conflating benchmark setup with real workspace noise. Putting private evaluator requirements in the public manifest was rejected because it could leak hidden answers to the model. Building all ten task classes at once was rejected because mutation-heavy, long-running and subtask cases should follow after the first baseline arms are established.

Consequences: C1.4 is complete and the suite passed 633 tests after that slice. The fixtures are scaffolding only: they do not call providers, enable projection broadly or add runtime architecture. C1.5 later defined the baseline arms: Arm A as current runtime/raw replay and Arm B as the narrow B1 lifecycle projection only where the task reaches continuation.

### ADR-2026-09-24-51: Define C1 Baseline Arms

Date: 2026-09-24. Status: accepted C1.5 implementation slice.

Context: after C1.4, the benchmark had five reproducible task fixtures but still lacked a frozen comparison plan. Running the pilot directly from the task manifest would leave too much discretion about when to compare raw replay against B1 lifecycle projection, and it could accidentally measure projection on task shapes where continuation is not yet in scope.

Decision: define `agent-fixed-task-baseline-arms-v1` in `src/test/agentBenchmarkBaselineArmsHarness.ts`. Arm A is the raw-replay control and must cover every task. Arm B is the B1 lifecycle projection candidate and may appear only on continuation-eligible task plans. Additional arms are rejected unless they carry a written manifest hypothesis. `scripts/test/fixtures/c1-fixed-task-benchmark/baseline-arms.public.json` freezes the first pilot matrix: 10 raw baseline cells across five tasks and two providers, plus two B1 projection cells only for `read-only-continuation-auth`. `expandAgentBenchmarkBaselineRunCells()` turns this into deterministic task-provider-arm cells for the diagnostic pilot.

Alternatives: enabling B1 projection on every fixture was rejected because C1.5 is not a broad production enablement gate and several fixtures do not yet force a continuation path. Keeping arm selection implicit in the pilot runner was rejected because it would weaken attribution. Adding projection-control or custom arms now was rejected because additional variables must wait for a written hypothesis tied to an observed bottleneck.

Consequences: C1.5 is complete and the suite now passes 640 tests. The next step is C1.6: run a diagnostic pilot on DeepSeek and Z.AI/GLM with strict call caps. The first pilot remains debugging data only; repeated runs are still required before claiming provider-specific behavior.

### ADR-2026-09-24-52: Run C1 Fixed-Task Diagnostic Pilot

Date: 2026-09-24. Status: accepted C1.6 diagnostic slice.

Context: C1.5 froze Arm A as raw replay across all five initial fixed tasks and Arm B as B1 lifecycle projection only on the continuation-eligible task. The next need was not another architecture layer, but a live diagnostic pilot that exercises the frozen public task manifest and baseline arms through the same VS Code Extension Host profile/Secret Storage path used by the other operator-approved smokes.

Decision: add `scripts/test/run-agent-fixed-task-diagnostic-pilot.mjs` and the `test:agent:c1-diagnostic-pilot` npm script. The runner opens the real Extension Host, reads `manifest.public.json` plus `baseline-arms.public.json`, expands the 12 deterministic task/provider/arm cells, executes one provider call per cell under a strict call cap, and writes sanitized hash/usage/latency reports under `artifacts/agent-fixed-task-diagnostic-pilot/`. The C1.6 request is bounded with `latencyPreference: "fast"` so existing provider request policy applies DeepSeek thinking defaults and GLM `reasoning_effort: low`; it does not store raw prompts, raw responses, reasoning text or credentials.

Evidence: the first live attempt `c1-fixed-task-diagnostic-pilot-2026-09-24T19-54-50-321Z` failed before producing cell results because GLM-5.3-Flash returned empty visible content after spending the completion on `reasoning_content` (`finish_reason=length`, `content_chars=0`, `reasoning_content_chars=3484`). The runner was corrected to send the C1.6 calls as bounded `fast` requests and to treat empty visible responses as diagnosable cell failures instead of aborting the entire report. The passing run `c1-fixed-task-diagnostic-pilot-2026-09-24T19-58-57-656Z` completed 12/12 diagnostic cells with 12 provider calls and 0 failed diagnostics. Totals were `4511` input tokens, `1292` output tokens, `19848` request chars, `5730` response chars and `27744 ms` elapsed provider time. GLM reported zero reasoning tokens on four cells and 12 reasoning tokens on two cells; DeepSeek did not report reasoning tokens in this run. The full local suite still passes 640 tests after the runner.

Consequences: C1.6 is complete as diagnostic/debugging evidence. It proves the frozen C1 matrix can run through the real profile/Secret Storage path with call caps and sanitized artifacts, and it confirms that GLM can waste a call in reasoning unless the bounded fast policy is applied. It does not prove statistical stability, does not prove broad provider behavior, and does not yet run full Agent mutation/verification equivalence on every task. The next C1 step is C1.7: repeat only the stable pilot cells enough times to measure provider variance before making provider-specific claims or selecting the next intervention.

### ADR-2026-09-24-53: Repeat C1 Fixed-Task Pilot For Provider Variance

Date: 2026-09-24. Status: accepted C1.7 diagnostic slice.

Context: C1.6 proved the frozen 12-cell fixed-task matrix could run once through the real Extension Host profile/Secret Storage path, but a single pass was still diagnostic only. The next C1 requirement was repeated measurement of the same frozen public cells before interpreting provider-specific behavior, projection savings or reasoning/latency outliers.

Decision: add repeat support to the C1 diagnostic runner and expose it through `npm run test:agent:c1-repeat-pilot`. The runner keeps the same frozen cells from `manifest.public.json` and `baseline-arms.public.json`, repeats them in one Extension Host session, enforces a total provider-call cap, writes sanitized per-cell reports and records aggregate `stableCellSummaries`. The repeated report stores usage, latency and hashes only; it does not store raw prompts, raw responses, reasoning text or credentials.

Evidence: commit `a752941` added the repeated pilot runner. The deterministic suite passed 640 tests after the change. The live run `c1-fixed-task-diagnostic-pilot-2026-09-24T20-11-31-567Z` executed 10 repetitions of the 12 frozen cells, completing 120/120 diagnostic cells with 120 provider calls and 0 failed diagnostics. Totals were `45110` input tokens, `13292` output tokens, `198480` request chars, `59260` response chars, `312154 ms` elapsed provider time and `59244` known model tokens. DeepSeek did not expose reasoning tokens in this run. GLM/Z.AI exposed reasoning on some cells, including projection outliers.

The repeated continuation pair shows the current narrow projection signal. DeepSeek `read-only-continuation-auth` raw medians were `363` input tokens, `105` output tokens, `1202.5 ms` elapsed and `468` known model tokens; projection medians were `317` input tokens, `82.5` output tokens, `1059.5 ms` elapsed and `399.5` known model tokens. GLM/Z.AI raw medians were `367` input tokens, `122` output tokens, `0` reasoning tokens, `3700 ms` elapsed and `495` known model tokens; projection medians were `329` input tokens, `108.5` output tokens, `0` reasoning tokens, `2560 ms` elapsed and `437.5` known model tokens. GLM/Z.AI projection still had outliers, with `231` max reasoning tokens, `300` max output tokens and `6714 ms` max elapsed on the projection cell.

Consequences: C1.7 is complete. The repeated pilot confirms the frozen matrix is stable enough for a bottleneck analysis and keeps the same conclusion boundaries: this is still prompt-level diagnostic evidence, not full Agent mutation/verifier equivalence. The next C1 step is C1.8: produce the bottleneck report from the C1.6/C1.7 artifacts before adding new benchmark arms or production behavior.

### ADR-2026-09-24-54: Use C1 Bottleneck Report Before New Interventions

Date: 2026-09-24. Status: accepted C1.8 diagnostic report.

Context: C1.6 and C1.7 produced live diagnostic artifacts for the frozen fixed-task matrix. The plan required a bottleneck report before adding new benchmark arms, runtime behavior or architecture. The key risk was misattribution: input/request shape, provider completion variance, projection scope and full Agent task equivalence can otherwise be confused.

Decision: accept `docs/diagnostics/c1-fixed-task-bottleneck-report-2026-09-24.md` as the C1.8 bottleneck report. It analyzes only sanitized C1.6/C1.7 artifacts and makes no new provider calls. The report names GLM/Z.AI completion-side output/reasoning/latency variance as the next observed cost bottleneck and benchmark coverage as the main attribution limitation. It explicitly does not treat rereads, recovery, post-sufficiency calls, mutation verifier cost or subtask handoff as current C1.7 conclusions because the repeated diagnostic matrix is one-call prompt-level evidence.

Evidence: C1.7 passed 120/120 diagnostic cells with 0 failures. Input tokens and request characters were exactly deterministic relative to C1.6 multiplied by ten, while output rose `+2.9%`, response chars `+3.4%`, known model tokens `+1.7%` and elapsed provider time `+12.5%`. The only raw/projection comparison, `read-only-continuation-auth`, improved median input/output/elapsed/known tokens on both providers: DeepSeek `363/105/1202.5 ms/468 -> 317/82.5/1059.5 ms/399.5`, and GLM/Z.AI `367/122/3700 ms/495 -> 329/108.5/2560 ms/437.5`. GLM/Z.AI still produced outliers, including `distractor-user-service-active` raw replay at `15205 ms`, `274` output tokens and `142` reasoning tokens, plus the projection cell at `6714 ms`, `300` output tokens and `231` reasoning tokens.

Consequences: C1.8 is complete. C1.9 must define either a targeted completion-side outlier-control/completion-shape gate or an explicit benchmark expansion before runtime behavior changes. It must not add a production `NavNeuronService`, persistent multi-hop graph, broad projection enablement or a new controller layer without a measured task-level bottleneck.

### ADR-2026-10-19-55: Expand C1 To Full Tasks And Accept The C1.10 Report

Date: 2026-10-19. Status: accepted C1.9 decision and C1.10 diagnostic report.

Context: C1.8 named GLM/Z.AI completion variance from one-call diagnostic cells with pre-rendered evidence. That evidence could not say whether the variance dominates cost in a real read, edit, verify, correct and review trajectory.

Decision: C1.9 expands the benchmark to complete tasks before any runtime change. Benchmark revision 2 adds `test-fail-correction-price`; the full-task pilot runs Arm A raw replay through the real `AgentConversationRunner`, judges behavior by an independent test run plus provenance and mutation scope, and attributes provider cost by phase. Accept `docs/diagnostics/c1-full-task-bottleneck-report-2026-10-19.md` as the C1.10 report.

Evidence: run `c1-full-task-pilot-2026-10-19T20-03-23-610Z`, 30/30 cells, 366 calls, 9/30 verified correct. GLM/Z.AI input per call equals DeepSeek (median `4221` vs `4192` tokens) while median call latency is `11.5s-15.7s` vs `1.6s-2.1s`; calls over 30s carry 69% of GLM provider time and the executor phase carries `81%-92%`. DeepSeek losses are behavioral: ending without an edit and with a question (3/5 on test-fail correction) and out-of-scope mutations including a test file (5/5 on contract/consumer).

Consequences: `h-full-task-completion-variance` is supported for GLM/Z.AI and not for DeepSeek. No runtime intervention is authorized by the report alone. The next gate must choose one variable: a GLM completion-shape request-option arm (C1.11 candidate) or an executor action-discipline guard (C1.12 candidate).

### ADR-2026-10-20-56: Reject Reasoning Effort As A GLM Cost Lever

Date: 2026-10-20. Status: accepted C1.11 result.

Context: C1.10 found GLM/Z.AI cost dominated by executor completion latency with input equal to DeepSeek. The configured GLM profile ran with provider-default reasoning. Disabling thinking is rejected by Z.AI for `glm-5.3-flash`, so C1.11 compared default reasoning with `reasoning_effort: "low"`, interleaved per cell over 5 repetitions.

Decision: keep the GLM profile at provider-default reasoning. Do not use reasoning effort to reduce GLM cost on agent tasks.

Evidence: run `c1-full-task-pilot-2026-10-20T13-10-09-523Z`, 30/30 cells. Default verified 11/15, low verified 1/15. Low cut reasoning by 95% but provider time per verified task rose from 514s to 2,875s and tokens per verified task from 150k to 1.16M. Low skipped required evidence (refund and cart tests) and hit the step limit on contract/consumer. See `docs/diagnostics/c1-11-glm-reasoning-effort-report-2026-10-20.md`.

Consequences: C1.12 (executor action discipline) proceeds next. Provider network resilience becomes a tracked candidate after C1.12, because network-failed runs, not reasoning, explained most of the gap between C1.10 and C1.11 GLM correctness.

### ADR-2026-10-20-57: Keep Executor Action Discipline Guards On

Date: 2026-10-20. Status: accepted C1.12 result.

Context: C1.10 showed DeepSeek losing correctness to stopping without editing and to editing test files the goal did not mention.

Decision: keep both guards in `src/core/agent/agentActionDiscipline.ts` enabled by default through `enableActionDiscipline`. The unrequested-test-edit guard rejects a change set that edits tests once and accepts an insisted resubmission. The premature-confirmation guard rejects once a final answer that asks permission on an explicit change goal before any mutation attempt.

Evidence: run `c1-full-task-pilot-2026-10-20T15-48-49-671Z`, DeepSeek, guards off and on interleaved over 5 repetitions. Test edits fell from 2/5 to 0/5 on contract/consumer with every guarded run then passing the verifier and the independent test; local-edit cost unchanged. The premature-confirmation guard fired once; the stop-without-editing mode also occurs without a question, which it does not catch. See `docs/diagnostics/c1-12-action-discipline-report-2026-10-20.md`.

Consequences: C1.12b broadens the premature-stop trigger and revises the contract/consumer benchmark scope. Provider network resilience follows.

### ADR-2026-10-20-58: Default The Premature-Stop Guard To Before-Mutation

Date: 2026-10-20. Status: accepted C1.12b result.

Context: C1.12 showed DeepSeek also stops without editing by explaining a fix, which the permission-request trigger misses. Broadening the trigger first broke 12 runtime and runner tests by nudging continuations, subtasks and custom write tools.

Decision: the premature-stop guard uses `before_mutation` by default, applies only to user-goal runs and corrections (set by the conversation runner), judges intent from `userGoal`, carries `priorMutationAttempted` into continuations and counts any write, destructive or execute tool as a mutation attempt. Benchmark revision 3 allows `src/auth/authTypes.mjs` in `contract-consumer-mfa`.

Evidence: run `c1-full-task-pilot-2026-10-20T16-37-04-004Z`, DeepSeek, 28/30 verified; the broadened trigger nudged once with no false positives or cost increase. The targeted stop mode did not recur, so its direct effect remains unmeasured. See `docs/diagnostics/c1-12b-premature-stop-report-2026-10-20.md`.

Consequences: provider network resilience is next, measured on GLM.

### ADR-2026-10-20-59: Back Off On Provider Network Errors

Date: 2026-10-20. Status: accepted C1.13 result.

Context: C1.10 lost 5 GLM runs to short connectivity drops because a `network` error on a model decision got one retry after 250ms. C1.11 showed GLM default reasoning reaches 5/5 on two tasks when the connection holds.

Decision: model decisions use `providerNetworkRetry: "backoff"` by default: up to 4 retries at 1s, 2s, 4s and 8s for `network` errors, honoring a longer `Retry-After`. Other error categories keep their previous retry policy.

Evidence: run `c1-full-task-pilot-2026-10-20T16-58-26-077Z` with deterministic injected outages on DeepSeek: `single` 0/15 verified (all network-ended), `backoff` 13/15 with no network-ended runs. See `docs/diagnostics/c1-13-network-retry-report-2026-10-20.md`.

Consequences: watch network-ended runs on GLM in the next live runs to confirm on real traffic. Track `package.json` edits as a possible verification-weakening path.

## Open Work

- Promote only durable decisions here.
- Keep exploratory notes in `../archive/` until they become policy.
