# Post-Foundation Attack Plan

Status: active
Updated: 2026-10-19

## Purpose

Define the next execution plan after the first Codex-like foundation is complete.

## Scope

This is the practical attack list for hardening, improving UX, increasing editing quality, evolving memory/context and preparing a release. It is not a new infinite roadmap. New ideas must be added only when they fit one of these tracks or replace an existing task.

## Current State

The first Codex-like foundation is complete. Nav can route intent, run an agent loop, edit files, verify changes, correct failures once, review changed work, keep run history, undo changes, use ProjectMemory/NavBrain/context condensation and prove local plus cloud write E2Es.

Provider errors now have a shared `AIProviderError` shape with categories for rate limit, timeout, auth, network, unsupported tools, empty response, cancellation and unknown failures. NVIDIA, OpenAI-compatible and Ollama providers emit categorized errors while preserving existing fallback behavior for unsupported native tools. Agent runtime results, run history and performance logs preserve provider category, status and retry-after data. Rate limits are presented as provider failures with retry-after messaging when available. Transient provider failures during model decisions are retried once without rerunning tools. Live E2E cleanup is idempotent after early provider failures and artifact reads happen only after a completed run. Local/cloud live E2E command examples and expected skip/failure behavior are documented. Cloud provider failure normalization has regression coverage through the provider client boundary.

Agent UX now exposes the main runtime evidence without forcing users into raw logs. Plan cards are split into steps, risks and verification. Approval cards show risk, affected file count and a compact diff preview. Activity receipts show status, duration, changed files, commands, verifier/reviewer outcomes, provider failure category and undo availability. Long tool histories collapse to the latest entries, and provider/rate-limit failures have distinct visual states.

Editing quality has historical live coverage and deterministic regression tests. The runtime queues multiple native or textual tool calls one per step, rejects incomplete change-set completion and keeps bounded working memory. Broad task orchestration is implemented with dependency-aware child runs, scoped writes, persisted receipts and SHA-checked resume. Bounded continuations after recoverable runtime stops now preserve the accepted change set across merged rounds, expose pending workspace operations and carry an explicit completion checkpoint. Focused live replays cover both the child-correction continuation and the distinct main-runtime continuation without increasing budgets.

The 2026-09-17 restart prioritizes the user's reported provider timeouts and unfinished tasks. Test the configured DeepSeek V4 Flash only; Luna has no credit and is unavailable. Distinguish provider timeout, runtime budget exhaustion, failed verification and false completion using actual file/test evidence. The [diagnostic protocol](../diagnostics/agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17) owns the reproducible test.

Memory and context now have a stricter persistence policy. ProjectMemory records completed agent runs only when they leave durable signal, such as changed files, executed commands, failed verification or review findings. Read-only explanations and failed runs are skipped. Task entries are deduplicated and pruned, verifier/reviewer outcomes are stored only when useful, and the command palette can inspect a single memory entry by run/task. Runtime context now labels Workspace Attachments, NavBrain References and ProjectMemory as separate evidence sources, and each run logs context size/source composition.

The NavBrain discovery program has also moved beyond the initial representation question. Locators reduced initial representation by 72.7%, but evidence acquisition v1 increased cumulative input by 70.8% on DeepSeek and 83.4% on Z.AI because acquired evidence and native conversation state were replayed. The isolated Evidence Lifetime/Replay v2 checkpoint then passed the frozen dense matrix on both targets with complete quality and provenance: DeepSeek reduced median follow-up input by 44.7% and acquisition-inclusive input by 20.9%; Z.AI reduced them by 55.2% and 28.5%. Forced-gap live recovery, decision-scoped consumers, WorkingSet, measured PromptProjection, lifecycle-driven checkpointing, run-scoped ActivationSession and minimum Executive Controller now pass their deterministic gates. The frozen sparse matrix also passed 12/12 raw and checkpoint branches on both targets: DeepSeek acquired a median 20.0% of 15 candidates and reduced follow-up input 59.7% and acquisition-inclusive input 25.4%; Z.AI acquired 13.3% and reduced them 65.8% and 29.8%. The independent 73.1% initial locator character reduction remains a representation metric, not a provider-token claim. The adaptive evidence policy, recovery pre-gate, default-off runtime projection, bounded commit turn, continuation projection, deterministic admission/fallback and provider-aware economic gate have all passed their defined gates. This proves bounded experimental decision/attention mechanisms plus a controlled runtime projection slice, not a production NavNeuron or broad/default production enablement.

## Attack Order

1. Experimental Evaluation Program: freeze speculative architecture and build a fixed benchmark/reporting layer around cost per verified correct task.
2. Use B1 as the closed production-facing lifecycle slice: it proves one narrow continuation path, but does not authorize broad production enablement by itself.
3. Keep the completed Decision, Attention and Lifetime block as the experimental foundation; do not add new conceptual mechanisms until C1 identifies a measured bottleneck.
4. Existing hardening, UX, editing-quality and private-release tracks remain maintenance work unless new evidence reopens them.

## 1. Hardening

Goal: make failures predictable, recoverable and easy to diagnose.

Tasks:

- None open.

Completed:

- Normalize provider error categories: rate limit, timeout, auth, unsupported tools, empty response, cancellation, network and unknown failures.
- Surface provider categories in agent results, run history and performance telemetry.
- Add user-facing handling for `429 Too Many Requests`, including retry-after messaging when available.
- Add bounded retry policy for transient cloud failures where safe.
- Confirm E2E cleanup always runs even after early model/provider failure.
- Add live E2E matrix command examples for at least one local model and one cloud model.
- Add regression tests for cloud/provider failure normalization.

Done when:

- Rate limit and timeout failures are shown as clear agent run outcomes.
- E2E failures no longer produce misleading secondary filesystem errors.
- Normal test suite and live E2E harness both pass or skip with explicit reason.

## 2. Agent UX

Goal: make the agent understandable while it works.

Tasks:

- None open.

Completed:

- Improve plan card with clearer sections: plan, risk, verification.
- Improve approval cards with compact diff preview and affected file count.
- Add visible verifier/reviewer summaries in the activity receipt.
- Add a clearer undo affordance after completed runs with undo available.
- Add status copy for `Plan Only`, `Ask` and `Auto Edit` so users understand behavior.
- Add run history filtering/collapsing for long tool sequences.
- Add distinct UI state for provider/rate-limit failures.

Done when:

- A user can inspect what the agent planned, changed, verified, reviewed and can undo without reading raw tool logs.

## 3. Editing Quality

Goal: make the agent reliable on larger real tasks.

Tasks:

- None open.

Completed:

- Add `SubtaskOrchestrator` above `AgentRuntime` for broad Agent Mode work, following [`../architecture/subtask-orchestration.md`](../architecture/subtask-orchestration.md).
- Add first-pass `AgentTaskGraph`, `ArtifactRef`, `AgentSubtask`, `AgentSubtaskReceipt` and aggregate result contracts.
- Build task graphs from root change sets using operation kind, path ownership, repeated-path dependencies, semantic artifact hints and coherent role grouping.
- Keep runtime operations closed while leaving artifact `kind` and `role` labels open through optional `workspace.planChanges` operation metadata.
- Restrict each child run to declared mutation paths, filtered tools, scoped context and step budgets.
- Add model-adaptive child budgets for small, medium and large/cloud model profiles.
- Add in-memory orchestration state for graph status, active task and receipts as the resume foundation.
- Verify each child before unlocking dependents and allow one bounded child correction attempt.
- Mark dependents blocked/stale when prerequisite receipts are missing, failed or SHA-invalid.
- Persist orchestration state and receipts to workspace storage for resumable partial runs.
- Surface subtask graph status, child receipts, verification and unresolved issues in the existing activity history UI.
- Emit basic child progress activity and receipt handoff between subtasks.
- Route explicit multi-file create requests through the same bounded subtask graph used by edits.
- Fall back to deterministic root change sets when root planning omits or weakens explicit file operations.
- Reinforce valid tool input shapes with prompt cards plus deterministic input normalization.
- Add E2E for multi-file edit with read, patch, tests, diff and final summary.
- Add regression coverage for verifier failure followed by one successful autocorrection.
- Add regression coverage for denied approval and graceful final response.
- Add package-fixture coverage for `tests.run` and harden Windows npm execution for `terminal.run`/`tests.run`.
- Improve patch guidance when exact text matching fails.
- Add stale SHA guidance that asks the model to reread before patching.
- Add package install policy path so installs are blocked unless approved explicitly.
- Queue multiple native tool calls one per runtime step instead of failing large local-model turns.
- Validate correction and main-runtime continuations against focused DeepSeek V4 Flash replays. The main-runtime replay crossed the 28-step boundary with an accepted edit and rejected command verification, then completed in one continuation with two real provider calls, exact file-scope checks and unchanged budgets.
- Add optional per-model child context, output, step and artifact-grouping budgets in the Settings Hub and `nav.models`, while preserving adaptive defaults and capping child limits to the selected executor profile.
- Select resumable work across all persisted incomplete graphs by explicit run ID, artifact paths and meaningful goal terms. Use recency only for a positive semantic tie, preserve the original graph scope and request clarification without executing children when a generic resume remains ambiguous.
- Separate task-graph construction, graph validation, child verification and receipt materialization into `agentTaskGraphBuilder.ts`, `agentTaskGraphValidator.ts`, `agentSubtaskVerifier.ts` and `agentSubtaskReceipts.ts`. Keep `agentSubtasks.ts` focused on contracts and graph state/scheduling, with compatibility reexports for existing consumers.

Done when:

- Representative multi-file tasks pass locally through bounded decomposition.
- Failed validation can recover once without corrupting undo/history.
- Denied or blocked operations end with a useful final explanation.

## 4. Memory And Context

Goal: make long-running work coherent without bloating prompts.

Tasks:

- Execute the decision-scoped experimental program in section 5. The normative contracts remain owned by [`../architecture/epistemic-memory.md`](../architecture/epistemic-memory.md); this file owns execution order and gates.

Completed:

- Define post-run ProjectMemory policy around durable agent signal.
- Skip failed/read-only runs so prompt memory does not collect stale noise.
- Deduplicate memory entries and prune recent task memory to bounded limits.
- Add `ProjectMemory: Inspect Entry` for inspecting a specific task/run entry.
- Include verifier/reviewer outcomes only when they add useful signal.
- Label Workspace Attachments, NavBrain References and ProjectMemory separately in runtime context.
- Add context composition diagnostics for source size, model context size, strategy, cache and recent messages.
- Add regression coverage for memory plus condenser interaction after multiple agent runs.

Done when:

- Repeated tasks reuse useful facts without dragging stale implementation details into every prompt.

## 5. Decision, Attention And Lifetime

Goal: convert the demonstrated checkpoint savings into an explicit, testable architecture in which open decisions determine evidence acquisition, active attention and release.

Current completed foundation:

- locator representation gate: 72.7% median initial character reduction at identical ranking;
- evidence acquisition v1: quality/provenance passed on both targets, but cumulative input increased, isolating replay/lifetime as the dominant tax;
- support-aware checkpoint schemas: per-source summaries and exact versioned recovery references;
- dense Evidence Lifetime/Replay v2: 12/12 raw and checkpoint cells on DeepSeek and Z.AI with positive follow-up and acquisition-inclusive reductions;
- bounded recovery discipline, stale blocking, branch isolation and a reserved terminal decision turn have deterministic coverage;
- production Chat, Shadow, Agent and NavBrain behavior remain unchanged.

Active execution order:

1. [x] Add minimum `DecisionState` plus a deterministic reducer to the experimental harness. Provider output may propose recovery, support and outcome events but cannot assign lifecycle status. The reducer covers `open`, `assessing`, `acquiring`, `sufficient`, `committed`, `awaiting_verification`, `closed`, `needs_revalidation` and `blocked`.
2. [x] Add `GapSignal`, typed `MaterialGap`, `DecisionSupport`, `SufficiencyAssessment` and `ClosureAssessment`. The implementation freezes `GapSignal != MaterialGap`, `Observation != DecisionSupport` and `SufficiencyAssessment != ClosureAssessment`, and requires a committed outcome to cite the current support chain for every required contract and resolved mandatory gap.
3. [x] Promote the frozen single-recovery auth fixture into separate versioned public/private manifests and implement the capped live protocol. The model receives active support, public contracts and two authorized references; evaluator-only recovery requirements and assertions enter only after the terminal response. Projection, runtime, fixtures and workspace are hash-bound, and persisted summaries omit reasoning, raw response, literal recovery source and credentials.
4. [x] Complete the forced-gap live gate independently on DeepSeek and Z.AI. On the final common revision, both targets passed 3/3 with exact `ref-auth-service` recovery, explicit observation-to-support-to-gap linkage, complete current provenance, semantic verification, closed lifecycle, token coverage and unchanged workspaces. Median input/output was 2,527/1,919 tokens on Z.AI and 2,156/367 on DeepSeek.
5. [x] Add experimental `RetentionLease` with decision, verification, subtask and receipt consumers. The registry synchronizes authoritative decision snapshots, retains through `committed` and `awaiting_verification`, releases only the closing decision's ownership, preserves other consumers, leaves inactive nodes recoverable and excludes orphan leases from attention. Six focused regressions cover shared, partial, last-consumer, verifier and terminal behavior.
6. [x] Build a decision-oriented WorkingSet from valid consumers and report stored, working and projected nodes separately. The derived view deduplicates shared nodes while preserving consumers/reasons, excludes orphan leases, shrinks after last-consumer release without deleting storage and rejects inactive or duplicate projected ids.
7. [x] Make PromptProjection a measured boundary over that WorkingSet. The test-only projector scopes attention to one active consumer, closes claim provenance over current observations, renders supported claims, source-bound summaries, recovery references or explicitly needed literal evidence, enforces a hard character budget and rejects stale state. Raw reasoning, consumed locators, obsolete tool turns and unneeded literal evidence are excluded and counted. Six focused regressions cover decision isolation, provenance closure, omission, literal gating, gap/recovery rendering, validity/budget failures and exact unique/replayed character accounting.
8. [x] Emit a lifecycle-driven immutable `DecisionCheckpoint`. A wrapper around the authoritative reducer emits only on the exact transition to `closed`; direct construction also rejects non-closed, insufficient, non-closable, pending-recovery or transitionless state. The deeply frozen payload retains outcome, requirements, outcome supports, bounded source summaries, exact provenance, execution/verification consequence and remaining optional uncertainty, while omitting literal source and transient history. A separate current-source assessment reports `current | needs_revalidation`, blocks projection when stale/missing, identifies affected supports and produces a seed for a new revalidation decision without rewriting history. Nine focused regressions cover lifecycle timing, provenance, consequence capture, bounded summaries, uncertainty, immutability and current/changed/missing validity.
9. [x] Combine the proven pieces in a run-scoped, in-memory `ActivationSession`. The test-only coordinator composes authoritative DecisionState transitions, RetentionLease, WorkingSet, PromptProjection and lifecycle checkpoint emission without taking over any of their authority. It deduplicates shared evidence, scopes projections per decision, records only fragment hashes and character accounting rather than prompt text, enforces transition/projection/character/checkpoint budgets, propagates source invalidation to active decisions and closed-checkpoint freshness, and discards all non-promoted state at session end. Eight regressions cover shared consumers, isolated projection, differently timed closure, live recovery, mid-session invalidation, budgets, explicit checkpoint promotion and identity rejection.
10. [x] Formalize a minimum executive controller with `recover | verify | act | ask_user | answer_with_uncertainty | stop`. The pure test-only policy consumes one named DecisionState inside an ActivationSession, recomputes categorical sufficiency, audits remaining session budgets, filters evidence options by blocker identity, current authorized references, expected impact and bounded cost, then emits deeply immutable advice. It explicitly distinguishes stopping investigation from terminal closure, never executes tools or transitions state, never grants permission and never determines truth. Nine regressions prove recovery selection, pending acquisition, stopping at sufficiency, execution/approval separation, verification routing, bounded uncertainty, budget/risk handling, stale blocking, purity and terminal closure.
11. [x] Run the frozen dense x sparse matrix, separating candidate selectivity from evidence retention.
    - [x] Freeze `navbrain-dense-sparse-matrix-v1`: four tasks, 15 explicit locators per task, two material sources, nontrivial required ranks, three counterbalanced repetitions, private evaluator, runtime/fixture/source hashes and independent selectivity/retention metrics.
    - [x] Preserve dense Evidence Lifetime/Replay v2 as an immutable control instead of changing its candidates, budgets or historical results.
    - [x] Pass one bounded calibration on each target. DeepSeek acquired 2/15 and reduced follow-up input 57.2% without recovery; Z.AI acquired 2/15 and remained correct with one recovery, but that cell cost 21.6% more follow-up input than raw replay.
    - [x] Preserve the first DeepSeek main-batch failure after 6/6 passing cells: a later acquisition returned a terminal answer before reading any locator. Revision 2 now requires the first locator acquisition turn to call the read tool while leaving rank selection to the model.
    - [x] Complete the revision-2 DeepSeek batch: 12/12 per branch, 48 calls, 20% median acquisition ratio, -59.7% follow-up input and -25.4% acquisition-inclusive input.
    - [x] Re-run Z.AI after its revision-2 third cell exhausted all 4,096 output tokens in reasoning and returned no parseable checkpoint answer. The exact failed task passed a bounded 6,144-token calibration, then the fresh v3 batch passed all 12 cells in 51 calls.
    - [x] Complete separate 12-cell DeepSeek and Z.AI sparse batches with quality, provenance, read discipline, usage coverage, median acquisition ratio <= 20% and positive net checkpoint retention. DeepSeek passed at 20.0% median acquisition, -59.7% follow-up input and -25.4% acquisition-inclusive input; Z.AI passed at 13.3%, -65.8% and -29.8% respectively.
    - [x] Attribute the four quadrants without treating locator character reduction as provider-token reduction. Dense results isolate retention (-44.7%/-55.2% follow-up for DeepSeek/Z.AI); sparse selection avoided 80.0%/86.7% of candidates at the median, while sparse checkpoint retention independently reduced follow-up input 59.7%/65.8%. The 73.1% locator character reduction is reported separately.
12. [x] Derive an adaptive snippet/locator/claim/literal/checkpoint policy from those measurements.
    - [x] Freeze the architectural boundary and evidence baseline in [`../architecture/adaptive-evidence-policy.md`](../architecture/adaptive-evidence-policy.md). The first policy is a conservative recovery gate, not a learned or scalar Value-of-Information optimizer.
    - [x] Define an evaluator-free typed input and immutable recommendation. The test-only schema is built from one ActivationSession decision, recomputes structured sufficiency, derives reference authorization/currentness, includes public retrieval/task/budget/provider-cost signals, rejects undeclared private envelope fields and deeply freezes both input and advice. The recommendation is explicitly advisory and has no tool, mutation, permission or truth authority.
    - [x] Implement deterministic prevention of cautious recovery when a fresh, conflict-free decision is already sufficient. The first selector emits `allow | deny`, blocks unknown/stale references, exhausted budgets, unlikely evidence and non-blocking proposals, while preserving explicit exact-edit/verification literal needs. Provider cost is audited but cannot alter epistemic sufficiency.
    - [x] Narrow necessary-but-over-broad recovery to the smallest authorized reference set and require a remaining blocker plus additional value for a second recovery. Schema v2 accepts only public target/coverage/cost options, selects deterministically by reference count then projected characters and id, never adds a reference outside the proposal, and emits `narrow` only for a smaller complete current set. A second recovery additionally requires a still-open blocker and `required` impact.
    - [x] Replay the three negative Z.AI cells deterministically. `navbrain-adaptive-recovery-replay-v1` produced `narrow | deny | deny`: AuthResult retained only `authService.ts`, while both sufficient checkout confirmations were rejected. The frozen recorded answers remained 3/3 on semantic, provenance and current-source checks. Four requested references and 2,677 literal characters were suppressed; the two denied calls account for 4,479 input, 1,151 output, 380 reasoning tokens and 27.396 seconds of recorded provider time. These are counterfactual avoided costs, not a fresh live provider result.
    - [x] Add provider-aware economic thresholds over measured calls, input, output/reasoning availability, latency and cache behavior without changing universal epistemic requirements. Schema v3 separates a revisioned measured profile from the current recovery estimate, never turns unavailable metrics into zero, discounts only reported cache hits and applies thresholds only to non-required `material` recovery. Required evidence and exact literal needs bypass the economic veto while retaining exceeded-metric audit.
    - [x] Freeze the offline live protocol boundary as `navbrain-adaptive-evidence-v1`. It reuses the sparse 15-candidate fixtures and private evaluator, leaves acquisition/raw replay unchanged, and inserts policy authority only before checkpoint literal delivery. Manifests bind policy/profile hashes, provider identity, budgets and stop rules; denied requests return a compact denial observation and narrowed requests deliver only the selected current source. Offline validation and one no-provider prepared cell per target pass.
    - [x] Run frozen DeepSeek and Z.AI adaptive batches. DeepSeek passed 12/12 raw and checkpoint branches in 48 calls, with 20.0% median acquisition ratio, -59.7% follow-up input and -25.7% acquisition-inclusive input, and no recovery. Z.AI passed the revision-bound v12 batch 12/12 in 49 calls, with 13.3% median acquisition ratio, -66.7% follow-up input and -29.9% acquisition-inclusive input. Z.AI had one denied checkpoint recovery request; quality, provenance, discipline and token coverage passed.
    - [x] Classify the remaining tax before production integration. The adaptive policy controls evidence delivery, but Z.AI still pays higher reasoning/output/latency on compact checkpoint prompts and can pay a denial handshake even when recovery is blocked. Step 12 is complete experimentally; cognitive-cost control remains separate.
13. [x] Reduce cognitive-cost handshakes before AgentRuntime integration.
    - [x] Add a test-only checkpoint recovery pre-gate. `checkpointRecoveryToolMode: "disabled-when-sufficient"` omits the recovery tool entirely when a public checkpoint is fresh, sufficient and has no uncovered identifiers, while preserving tool availability for public material gaps. Results now report `recoveryToolAvailability` (`offeredProviderCalls`/`disabledProviderCalls`). Two regressions prove sufficient checkpoints do not expose recovery tools and gap-bearing checkpoints still do. That gate passed with 586 tests.
    - [x] Run a controlled Z.AI comparison against v12. `main-pregate-zai-20260923-v1` passed 12/12 raw and checkpoint branches in 48 calls, with 16.7% median acquisition ratio, -75.0% median follow-up input and -34.1% acquisition-inclusive input. The recovery tool was never offered on sufficient checkpoint calls (`offeredProviderCalls=0`, `disabledProviderCalls=12`) and no recovery phase ran. The previous v12 checkout r3 denial moved from 5 calls, 2,905 checkpoint+recovery input tokens and 48.5s provider time to 4 calls, 778 checkpoint input tokens and 34.5s provider time while preserving quality/provenance.
    - [x] Classify the remaining post-gate tax. Pre-gating removes the denied-recovery handshake and improves input economics, but Z.AI still spends more on compact checkpoint reasoning/output/latency than raw replay at the median: checkpoint reasoning 1,625.5 vs raw 154 tokens, checkpoint output 1,911.5 vs raw 482.5 tokens and checkpoint latency 39.4s vs raw 11.2s. This is now a PromptProjection/instruction/cognitive-cost problem, not an evidence-delivery problem.
14. [x] Integrate the minimum demonstrated NavNeuron slice into AgentRuntime without multi-hop association, structural graph expansion or procedural memory.
    - [x] Freeze the AgentRuntime integration boundary before code. The first production-facing slice may change only prompt/context assembly and checkpoint/recovery guidance; it must not execute tools, mutate state, grant permissions, determine truth, hide ordinary workspace read tools or replace AgentRuntime's existing change-set, approval, verification and safety authorities.
    - [x] Define the allowed contracts for the first slice: compact `DecisionCheckpoint`-style evidence summaries, exact provenance/sourceVersion, freshness/sufficiency checks, omission of raw literal/tool-history replay when a checkpoint is sufficient, and recovery pre-gate semantics only for checkpoint-specific reacquisition. Generic `workspace.readFile`, `workspace.readRange`, `workspace.searchText` and `navbrain.search` remain available according to the existing runtime tool policy.
    - [x] Define the first integration seam: after the current `AgentStep` ledger exists and before `NativeAgentTurnDriver`/`JsonAgentTurnDriver` serialize the next provider request. The existing `AgentWorkingMemory` suffix/receipt selector remains the fallback. Native `reasoning_content` replay for retained tool turns remains mandatory for provider protocol correctness.
    - [x] Implement the slice behind an experimental runtime flag with default-off behavior. `AgentRunRequest.contextProjection.enabled` must be set explicitly; no production caller enables it by default. The first projection accepts only a provided sufficient/fresh checkpoint with complete provenance and no public material gaps, injects a compact checkpoint summary, omits only explicitly consumed `AgentStep` indexes from replay and falls back to the existing `AgentWorkingMemory` suffix/receipt selector otherwise.
    - [x] Add deterministic integration tests proving sufficient checkpoints remove raw replay, stale/unsupported checkpoints are rejected, public material gaps keep evidence active, ordinary tools remain available and native `reasoning_content` is preserved for retained tool turns. Production safety/verification authorities are unchanged because the slice does not execute, approve, filter or mutate tools.
    - [x] Run a bounded no-provider prompt-diff smoke over the effective Native and JSON provider requests. The same two-step runtime state is rendered with and without `contextProjection`; the projected request removes only the consumed raw literal evidence, injects checkpoint summary/provenance/telemetry, preserves retained evidence and reduces serialized prompt characters. This proves the default-off seam changes the request shape as intended without calling a paid model.
    - [x] Run the bounded runtime/provider smoke. The explicit live harness now creates an empty workspace with a versioned, non-secret `.nav-projection-smoke.json` manifest and launches a real Extension Development Host through the user's configured VS Code profile. It no longer depends on `--extensionTestsPath` or the Extension Host inspector, so already-open profile reuse still receives the intended targets, report path, output cap and `allowUnavailableProfile` flag while using the real Secret Storage keys. It also accepts the documented Z.AI alias by mapping `zai:glm-5.3-flash` to the configured OpenAI-compatible profile (`provider: openai`) and permits an explicitly requested unavailable profile only inside this operator-approved smoke. DeepSeek passed in 2 calls: request characters 8,333 -> 3,563 (-57.2%), input tokens 2,141 -> 823 (-61.6%), output tokens 65 -> 88 and elapsed provider time 2,320 ms -> 1,038 ms. Z.AI/GLM passed in 2 calls: request characters 8,333 -> 3,563 (-57.2%), input tokens 1,829 -> 732 (-60.0%), output tokens 306 -> 454, reasoning tokens 162 -> 346 and elapsed provider time 11,756 ms -> 13,029 ms. Artifacts store only hashes, usage and latency metrics under `artifacts/agent-runtime-projection-smoke/`; no prompts, credentials or raw responses are persisted. Production callers still do not enable `contextProjection` by default.
15. [x] Test `BoundedDecisionTurn` as the next cognitive-cost gate.
    - [x] Freeze the proposed contract in [`../architecture/bounded-decision-turn.md`](../architecture/bounded-decision-turn.md). The gate combines a hard runtime boundary with explicit commit-phase framing: sufficient/fresh/gap-free checkpoint calls become final-only microtasks rather than open next-action turns.
    - [x] Add the experimental decision-turn contract under `AgentRuntimeContextProjection`, default-off.
    - [x] Admit commit-only mode only for sufficient, fresh, complete-provenance checkpoints with zero public material gaps.
    - [x] Render JSON and native prompts as `COMMIT` phase with explicit sufficiency, no open gaps, no reconsideration of evidence need, final-only allowed action and grounded-decision stop condition.
    - [x] Remove investigative tools only for the bounded commit path. Ordinary projection mode and production callers remain unchanged.
    - [x] Add deterministic tests proving admission/fallback, final-only tool surface, JSON/native prompt framing and unchanged normal projection. The full suite passes 591 tests.
    - [x] Extend the dev-host runtime/provider smoke to compare raw, normal projection and bounded projection with the same checkpoint.
    - [x] Run DeepSeek and Z.AI live smokes. Both passed quality/provenance with three provider calls. DeepSeek bounded projection used more input than normal projection (`822 -> 1,020`) but reduced output (`158 -> 134`) and latency (`1,465 ms -> 1,387 ms`). Z.AI bounded projection preserved raw-level reasoning/output and regressed versus normal projection: input `732 -> 918`, output `290 -> 528`, reasoning `156 -> 340`, latency `7.622s -> 12.226s`.
    - [x] Revise the bounded prompt surface and rerun the live smoke. The v2 prompt removes the repeated objective/state block and full `decisionTurn` payload while keeping final-only semantics. DeepSeek boundedProjection v2 improved versus normal projection on request size, input and latency (`822 -> 732` input; `1.266s -> 1.214s`). Z.AI boundedProjection v2 also improved input and total tokens versus normal projection (`732 -> 644` input; `1,250 -> 1,232` total), but still increased output, reasoning and latency (`518 -> 588` output; `398 -> 434` reasoning; `5.080s -> 13.674s`).
    - [x] Reduce the remaining output/reasoning/latency tax with provider effort control. Commit-only bounded turns now request `latencyPreference: "fast"`. For GLM-5.3/5.3-Flash this maps to `reasoning_effort: "low"` through the OpenAI-compatible request policy; explicit profile/user options still win. The final smoke leaves raw/projection balanced and uses fast only for boundedProjection. DeepSeek boundedProjection improved versus projection (`822 -> 732` input, `152 -> 137` output, `1.734s -> 1.159s`). Z.AI boundedProjection improved versus projection across every measured cost dimension (`732 -> 644` input, `556 -> 71` output, `456 -> 0` reasoning, `13.766s -> 3.654s`). Quality/provenance passed on both targets.
16. [x] Run the controlled real-`AgentRuntime` commit smoke.
    - [x] Extend the Development Host smoke with `runtimeBoundedProjection`, a fourth branch that enters `AgentRuntime.run()` instead of directly calling the prompt builder/provider. The branch registers a fake `workspace.readFile` tool and fails if the provider receives tools, a tool executes, more than one model decision occurs, usage is missing, or required quality/provenance markers are absent.
    - [x] Preserve the hard admission contract. The first attempt with an empty `consumedStepIndexes` array failed by exposing tools, proving incomplete checkpoints do not activate the commit boundary. The passing branch uses a sufficient/fresh synthetic checkpoint with declared consumed evidence.
    - [x] Run DeepSeek and Z.AI live through the real VS Code profile/Secret Storage path in 8 capped provider calls. DeepSeek runtimeBoundedProjection used `1,609` request chars, `314` input tokens, `92` output tokens and `1.370s`; versus normal projection this was `-1,942` request chars, `-508` input and `-15` output, with `+168 ms` elapsed. Z.AI/GLM used `1,609` request chars, `312` input, `78` output, `0` reasoning and `1.832s`; versus normal projection this was `-1,942` request chars, `-420` input, `-380` output, `-344` reasoning and `-2.409s`.
    - [x] Keep production default-off. This gate proves the bounded commit boundary survives the actual runtime loop with synthetic checkpoint evidence; it does not enable arbitrary user-task projection.
17. [x] Add default-off real-task continuation caller enablement.
    - [x] Add a continuation-level projection hook to `runAgentTaskWithContinuations`. The controller may now compute a `contextProjection` from the previous `AgentRunResult` before building the next continuation prompt, while callers that do not provide the hook remain unchanged.
    - [x] Add `buildAgentTaskContinuationContextProjection(result)`, a conservative helper that only projects successful tool observations with explicit `path` plus `sha256`/`sourceVersion` provenance. It records compact path/version support and consumed step indexes, but does not copy raw observation content into support summaries.
    - [x] Add the first real caller behind `AgentConversationRunRequest.enableContinuationContextProjection`. When enabled, conversation continuations build projection from actual runtime evidence and format consumed recent steps as `covered by continuation checkpoint`; ordinary tools remain available because this is not a bounded commit turn.
    - [x] Add deterministic coverage proving a real continuation after the per-round step budget receives `checkpointProjection`, carries current path/sourceVersion provenance, omits the raw literal marker from the effective request, preserves the read tool surface and stays default-off unless explicitly enabled. The full suite now passes 594 tests.
    - [x] Run a measured live/dev-host continuation smoke comparing continuation raw replay versus continuation projection on DeepSeek and Z.AI. The new `npm run test:agent:continuation-projection-smoke` runner reuses the real Extension Development Host profile/Secret Storage path and writes sanitized hash/usage/latency artifacts under `artifacts/agent-continuation-projection-smoke/`. In the measured run `continuation-projection-2026-09-24T11-26-25-796Z`, DeepSeek used one call per branch and reduced request chars/input/elapsed from `8,849/2,700/2.015s` to `5,282/1,466/1.064s`; output stayed `29` tokens and cache-miss input fell `2,700 -> 826`. Z.AI/GLM also used one call per branch and reduced request chars/input/output/reasoning/elapsed from `8,849/2,256/531/330/15.261s` to `5,280/1,303/238/83/9.660s`. The raw branch exposed the raw literal marker; the projected branch omitted it, exposed checkpoint projection, preserved the `workspace.readFile` tool surface and executed no tool. This closes the Step 17 live continuation comparison gate; production enablement remains default-off.
18. [x] Add the narrow continuation projection admission policy.
    - [x] Centralize admission inside `runAgentTaskWithContinuations` instead of letting callers pass any projection directly. The policy remains default-off unless `enableContinuationContextProjection` is true.
    - [x] Admit only recoverable continuations with a builder-produced, enabled, sufficient, fresh checkpoint, no material gaps, non-empty path/sourceVersion provenance and valid consumed step indexes from the previous result.
    - [x] Fall back to raw continuation replay instead of failing when the projection builder is missing, returns empty, throws, produces stale/insufficient/gap-bearing state, lacks provenance or references invalid consumed steps.
    - [x] Add an auditable `onContinuationProjectionDecision` hook reporting `disabled | admitted | denied | error`, reason, projected path count, consumed step count and builder errors without storing prompt text.
    - [x] Wire the same policy through main agent continuations and correction continuations while preserving ordinary read/search tools, approvals, budgets, verification and runtime safety authority.
    - [x] Add deterministic coverage for disabled policy, valid admission, empty projection fallback, builder-error fallback, invalid consumed-step rejection, admitted runner request shape and unversioned-evidence raw replay fallback. The full suite passed 603 tests after the Step 19 additions, 608 tests after the B1 lifecycle base, 610 tests after the explicit lifecycle-continuation wiring and 612 tests after B1.8 request-effective measurement.
    - [x] Re-run the lower-level measured dev-host continuation projection smoke after the policy change. Run `continuation-projection-2026-09-24T11-43-54-276Z` passed on DeepSeek and Z.AI in 4 total provider calls. DeepSeek reduced request chars/input/elapsed from `8,849/2,700/1.826s` to `5,282/1,466/1.139s`; Z.AI/GLM reduced request chars/input/output/reasoning/elapsed from `8,849/2,256/539/206/12.553s` to `5,280/1,303/336/62/10.362s`. This revalidates the lower-level request economics but does not exercise `AgentConversationRunner` policy admission.
    - [x] Run an exploratory reasoning/thinking profile matrix on the same continuation projection smoke. Z.AI/GLM passed `reasoning_effort=low|high|max`; DeepSeek passed default plus `thinking.type=disabled|enabled`. In this single sample, GLM `high` was the best projected-vs-raw profile across input/output/reasoning/latency, GLM `low` zeroed reasoning but made the projected branch slower, and DeepSeek `enabled` reported reasoning tokens while default/disabled behaved nearly identically. This is calibration evidence only, not a provider default change.
    - [x] Repeat the reasoning/thinking profile matrix before changing any provider-aware default. The new `npm run test:agent:continuation-profile-matrix` runner produced 10 successful reports per profile. DeepSeek remained stable: default and `thinking.type=disabled` both reduced continuation input `2700 -> 1466` with unchanged output and lower median latency; `thinking.type=enabled` reduced input `2725 -> 1491` and median reasoning by 4 tokens, but with higher variance. GLM reduced input `2256 -> 1303` in all modes, but no reasoning profile cleared a broad default change: `low` kept reasoning at zero but increased median output and latency, `high` reduced median output/reasoning but still increased median latency, and `max` had the worst latency/outlier behavior. This supersedes the single-sample impression that GLM `high` is generally best.
    - [x] Run a controlled real-conversation continuation smoke that traverses `AgentConversationRunner` with `enableContinuationContextProjection` and records the new projection-decision telemetry. Run `conversation-continuation-projection-2026-09-24T12-08-02-695Z` passed on DeepSeek and Z.AI/GLM through the Development Host profile/Secret Storage path. DeepSeek projected continuation was admitted, hid consumed raw literals, preserved the read tool surface and reduced request chars/input/latency from `11,760/3,118/1.745s` to `8,234/1,881/1.030s`. Z.AI/GLM projected continuation was also admitted and reduced request chars/input from `11,329/2,545` to `8,120/1,752`; output/reasoning increased from `512/397` to `598/441`, with latency essentially flat at `12.927s -> 12.856s`. This closes the Step 18 real-conversation policy gate; the remaining caveat is provider-specific reasoning/output cost, not projection admission.
19. [x] Define the provider-aware production enablement gate for continuation projection.
    - [x] Freeze the enablement policy before code. Continuation projection still passes through the existing epistemic gate first; economics can only admit, deny or annotate a provider effort preference after sufficiency/freshness/provenance/consumed-step validation succeeds.
    - [x] Keep universal epistemic requirements independent of provider economics: sufficient/fresh checkpoint, current path/sourceVersion provenance, zero public material gaps, valid consumed step indexes, ordinary tool/approval/verification authority unchanged.
    - [x] Add provider/profile economics only as an admission or preference layer. DeepSeek remains a candidate for broader continuation projection enablement because repeated runs show stable input and latency savings. GLM/Z.AI remains stricter because repeated runs show stable input savings but unstable output/reasoning/latency.
    - [x] Do not change GLM to `reasoning_effort=high` globally. The repeated matrix shows `high` can reduce output/reasoning versus raw, but does not reduce median latency for continuation projection.
    - [x] Add deterministic tests for economic admission/fallback telemetry before any live run. `AgentTaskContinuationProjectionDecision` now reports `decisionKind` (`admitted`, `admitted_with_provider_preference`, `denied_epistemic`, `denied_economic`, etc.) and optional sanitized `economics` metadata. Focused tests cover economic deny, epistemic-before-economic ordering and admitted-with-provider-preference telemetry without storing prompts or raw model responses.
    - [x] Run a controlled real-conversation smoke after the policy is implemented, comparing admitted and denied/fallback cases on DeepSeek and Z.AI/GLM with the same quality/provenance/freshness gates. Run `conversation-continuation-projection-2026-09-24T15-45-59-794Z` passed in 6 provider calls. DeepSeek raw/projected/economic-denied input was `3118 / 1881 / 3118`; Z.AI/GLM was `2545 / 1753 / 2545`. The economic-denied branches reported `denied_economic`, hid no raw replay, exposed no checkpoint projection and preserved the same live-call count, proving economic fallback without weakening the epistemic admission contract.

Gate policy:

- each stage starts with deterministic transition, provenance, validity and omission tests;
- recovery creates an observation only; a current linked support is required before a material gap can be satisfied;
- epistemic sufficiency permits commitment, while execution/verification policy exclusively controls closure;
- live provider work uses immutable manifests, separate DeepSeek/Z.AI batches and explicit call caps;
- the forced-gap gate blocks leases, WorkingSet and production integration if the complete causal path does not pass;
- production adoption requires quality, provenance, freshness and safety parity plus net economics, not prompt reduction alone;
- every comparison reports tokens, request characters, latency, tool calls, recoveries, rereads, retention/replay and cost per correct decision;
- a failed gate changes the hypothesis or representation before more architecture is added.

Done when:

- a real gap can be detected, recovered and resolved into a grounded verified decision on both configured cloud targets;
- closing one decision releases only its evidence consumers and never evicts support still needed elsewhere;
- literal evidence and raw acquisition history leave active attention without losing bounded recoverability;
- dense and sparse results identify whether savings came from selectivity, retention or both;
- only the passing minimum slice is eligible for production integration.

## 6. Production Decision Loop

Goal: prove the smallest production-shaped NavNeuron slice in a real Agent path. The question is no longer whether decision-scoped lifetime can work in a harness; it is whether the real runtime can create, close and reuse its own compact decision knowledge without fixture-synthesized checkpoints.

Gate B1: **Real Decision Lifecycle Projection**.

Scope rules:

- default-off only;
- one narrow Agent path first, preferably read/continuation before mutation-heavy tasks;
- no broad production enablement;
- no persistent `NavNeuronService`;
- no multi-hop association, structural graph expansion, procedural memory or new external decision model;
- existing tools, approvals, budgets, verifier, undo and mutation authority remain owned by `AgentRuntime`.

Active execution order:

1. [x] Define the production-facing lifecycle base in `src/core/agent/agentDecisionLifecycle.ts`. The first module is pure and default-off: it can create a real `DecisionState`, turn a real tool `AgentStep` into a versioned `Observation`, admit explicit `DecisionSupport`, recompute deterministic `SufficiencyAssessment`, commit, close and emit a lifecycle-driven `DecisionCheckpoint`.
2. [x] Preserve the core forced-gap invariants in production code: `Observation != Support`, `Sufficiency != Closure`, and checkpoints require authoritative `closed` state. Reading a file creates an observation only; support appears only after a claim is linked to current observation/provenance and admitted by the deterministic lifecycle layer.
3. [x] Add deterministic base coverage for the lifecycle module. The first tests prove that reading does not satisfy support, current linked support satisfies a requirement/gap, checkpoint emission is rejected before `closed`, lifecycle checkpoints project into the existing `AgentRuntimeContextProjection` shape, and retention leases exist only while the decision remains active.
4. [x] Select the first real Agent path for B1. The first path is a conversation continuation after successful read-tool observations, because it isolates observation -> support -> sufficiency -> checkpoint -> projection before mutation, verification, undo, subtasks or correction.
5. [x] Wire the lifecycle base behind an explicit B1 flag. `AgentConversationRunner` now exposes `enableContinuationDecisionLifecycleProjection`; only that flag selects the lifecycle-driven continuation builder. Without the flag, the runner records `flag_disabled` and keeps raw continuation replay.
6. [x] Make a lifecycle-driven checkpoint feed the already-proven continuation projection. `buildAgentTaskContinuationDecisionLifecycleProjection(result)` turns real versioned tool steps into lifecycle `Observation`s, admits a minimal deterministic continuation support, reaches authoritative `closed`, emits a `DecisionCheckpoint`, projects it into `AgentRuntimeContextProjection` and omits consumed raw literals from the next continuation request. This is still a narrow continuation checkpoint, not semantic model-proposed support for arbitrary Agent decisions.
7. [x] Add minimum `RetentionLease` behavior only for the B1 decision. The lifecycle-continuation builder now derives leases while the continuation decision consumes support, records that all B1 leases release after authoritative `closed`, and keeps recoverability through checkpoint provenance/path/sourceVersion instead of raw literal replay. This remains metadata on the explicit B1 projection; it does not replace the general Working Memory or create a production `NavNeuronService`.
8. [x] Add request-effective measurement prerequisites before making economic claims. `measureAgentProviderRequestShape()` and `measureAgentEffectiveRequest()` now report provider-bound prompt chars, prompt-budget delta, message/tool counts, reasoning chars, assistant replay chars and duplicated reasoning/assistant replay chars without storing prompt text. Native and JSON drivers log these counters after final request construction, including JSON repair turns. Deterministic coverage proves that native multi-tool replay exposes duplicated reasoning in the actual provider-bound request. This measures the discrepancy; it does not yet change selection or make an economic claim.
9. [x] Run B1 A/B on the same workspace, provider, permissions and verifier. Arm A used raw continuation replay; Arm B used real decision lifecycle + checkpoint/projection; the smoke also kept legacy projection and economic-denied fallback as controls. Run `conversation-continuation-projection-2026-09-24T17-36-41-393Z` passed on DeepSeek and Z.AI/GLM in 8 live calls. The lifecycle branch preserved the final consequence, provenance, read-tool surface and one live provider call per branch, hid consumed raw literals, admitted the lifecycle checkpoint and reported retention release metadata (`activeLeaseCountBeforeClose=9`, `activeLeaseCountAfterClose=0`, `releasedLeaseCountOnClose=9`, `recoverableReferenceCount=8`). DeepSeek raw/projected/lifecycle input was `3118 / 1881 / 1867`, request chars `11760 / 8234 / 8139`, output `31 / 31 / 31` and elapsed `3.765s / 1.092s / 1.107s`. Z.AI/GLM raw/projected/lifecycle input was `2249 / 1752 / 1738`, output `926 / 630 / 697`, reasoning `789 / 500 / 457`, request chars `10081 / 8120 / 8025` and elapsed `20.178s / 14.767s / 15.643s`. Economic-denied branches fell back to raw replay as expected.

B1 passes only if:

- B produces an equivalent task result, not less work disguised as economy;
- verifier/requisite evidence parity is preserved;
- provenance is complete and current;
- fallback to raw replay is safe and auditable;
- literal/tool transcript/reasoning omission does not remove required evidence;
- request/replay reduction is measurable without unacceptable increases in calls, reasoning, output or latency;
- ordinary runtime safety authority remains unchanged.

Done when:

- one real Agent decision is born from a real tool observation;
- support and sufficiency are admitted deterministically;
- the decision reaches `closed`;
- a lifecycle checkpoint is emitted without retaining raw literal/tool transcript/reasoning;
- that checkpoint drives the next projection;
- A/B evidence shows whether the production-shaped lifecycle survives a real task.

## 7. Experimental Evaluation Program

Goal: turn Nav development into an evidence-driven experimental program. After B1, the project has enough mechanisms to stop adding architecture speculatively. The next phase measures complete task trajectories, finds the next real bottleneck and only then authorizes a targeted intervention.

Gate C1: **Fixed Task Benchmark And Cost-Per-Correct-Task Baseline**.

Scope rules:

- freeze new architecture by default: no new NavNeuron service, multi-hop graph, controller layer, procedural memory or broad projection enablement during C1;
- every future change must start from a recorded hypothesis tied to an observed failure/cost;
- compare against a baseline arm whenever possible, with the same model, workspace, permissions, verifier, task and provider profile;
- one variable changes per experimental gate unless a later compound run is explicitly testing interaction effects;
- a single live provider run is diagnostic only; repeated runs are required before claiming a provider/model behavior;
- economic interpretation uses cost per verified correct task, not input tokens alone;
- negative tests are first-class: stale support, material gaps, invalid provenance and shared consumers must block unsafe optimization.

C1 metric model:

- correctness: final task status, verifier result, required evidence/provenance, mutation equivalence and safety/fallback reason;
- provider cost: input, cached input/cache miss when available, output, reasoning, total tokens, request chars, response chars, live calls and latency;
- tool trajectory: reads, rereads, recoveries, searches, mutations, verification calls, failed calls and repeated actions;
- lifecycle trajectory: decisions opened, sufficient, committed and closed; calls after sufficiency; checkpoints projected; raw fallbacks and reasons; observations retained without active consumers; leases active/released; stale/revalidation events;
- context area: not only max prompt or final total, but evidence active across time, especially how many calls a literal/tool transcript remains projected after its decision no longer needs it.

Fixed task ladder:

1. local read-only continuation: confirm lifecycle projection does not change consequence or provenance;
2. local edit: one-file change with simple verifier;
3. contract + consumer: implementation/contract evidence must not be replaced by adjacent consumer-only evidence;
4. distant bug: symptom and cause live in separate areas of the repo;
5. multi-file change: three or four files with required mutation parity;
6. test-fail correction: initial edit fails verification and must correct once;
7. distractor/near-duplicate: similar legacy/test/adjacent files pressure pattern separation;
8. stale source/invalidation: checkpoint/sourceVersion becomes stale mid-run or between runs;
9. long multi-decision task: several decisions close at different times and should release attention independently;
10. subtask handoff: child receipt/checkpoint must transfer consequences without full child transcript replay.

Active execution order:

1. [x] Define the versioned benchmark manifest format. `src/test/agentBenchmarkManifestHarness.ts` now defines `agent-fixed-task-benchmark-v1`, task classes, provider profiles, workspace setup, autonomy, permissions, verifier expectations, success assertions, required provenance, allowed mutations, hypotheses and private evaluator fields. Validation rejects prompt/raw-response/secret-bearing fields, normalizes safe relative paths, requires known provider/hypothesis references and strips private evaluator data from public projection. `src/test/agentBenchmarkManifestHarness.test.ts` covers valid manifests, public/private separation, forbidden fields, unsafe paths, unknown profile references and read-only mutation rejection. `npm test` passed with 617 tests after this C1.1 slice.
2. [x] Define the run report schema for cost per verified correct task. `src/test/agentBenchmarkReportHarness.ts` now defines `agent-fixed-task-report-v1`, validates sanitized run reports against the manifest, records branch identity, correctness, provider cost, tool trajectory, lifecycle trajectory and context-area metrics, and computes per-run plus aggregate cost per verified correct task. It rejects prompt/messages/raw-response/secret-bearing fields without blocking legitimate token metrics. `src/test/agentBenchmarkReportHarness.test.ts` covers verified-correct scoring, mixed-outcome aggregation, no-correct-run handling, manifest-reference validation, lifecycle-count validation and artifact hygiene. `npm test` passed with 622 tests after this C1.2 slice.
3. [x] Add deterministic/no-provider harness coverage for the report schema and negative optimization cases. `src/test/agentBenchmarkNegativeOptimization.test.ts` now proves that stale checkpoints do not project or enter bounded commit, open material gaps block bounded commit, invalid provenance falls back to raw replay, shared retained observations remain active while another decision still consumes them, and changed sourceVersion marks a checkpoint `needs_revalidation` instead of projectable/current. `npm test` passed with 627 tests after this C1.3 slice.
4. [x] Build the first fixed task ladder fixtures. `scripts/test/fixtures/c1-fixed-task-benchmark/manifest.public.json` now versions the first five task classes: read-only continuation, local edit, contract/consumer, distractor/near-duplicate and stale/invalidation. `evaluator.private.json` keeps evaluator-only outcome patterns and material evidence separate from the public task manifest. Fixture workspaces include mutation-ready local edit, contract/consumer and near-duplicate cases plus a stale source pair. `src/test/agentBenchmarkFixtures.test.ts` validates public manifest shape, fixture coverage, public/private separation, evaluator alignment, resolvable provenance/mutation paths and differing stale source versions. `npm test` passed with 633 tests after this C1.4 slice.
5. [x] Establish baseline arms. `src/test/agentBenchmarkBaselineArmsHarness.ts` now defines `agent-fixed-task-baseline-arms-v1`, validates Arm A as the raw-replay control, Arm B as the narrow B1 lifecycle projection candidate, requires Arm A on every task, permits Arm B only on continuation-eligible task plans and rejects additional arms without a written manifest hypothesis. `scripts/test/fixtures/c1-fixed-task-benchmark/baseline-arms.public.json` freezes the first run matrix: 10 raw baseline cells across five tasks and two providers, plus two B1 projection cells only for `read-only-continuation-auth`. `src/test/agentBenchmarkBaselineArmsHarness.test.ts` covers fixture validation, Arm A/B eligibility, deterministic task-provider-arm cell expansion, missing baseline rejection, invalid B1 projection placement, custom-arm hypothesis enforcement and unknown task/provider/hypothesis references. `npm test` passed with 640 tests after this C1.5 slice.
6. [x] Run a diagnostic pilot on DeepSeek and Z.AI/GLM with strict call caps. `scripts/test/run-agent-fixed-task-diagnostic-pilot.mjs` now launches the real VS Code Extension Host/profile path, reads the frozen C1 public manifest plus baseline arms, executes the 12 deterministic cells with one provider call each, and writes sanitized hash/usage/latency artifacts under `artifacts/agent-fixed-task-diagnostic-pilot/`. The first attempt without the bounded fast request policy failed on GLM with an empty visible response after spending 3,484 `reasoning_content` characters, which confirmed the diagnostic value of the gate. The corrected run `c1-fixed-task-diagnostic-pilot-2026-09-24T19-58-57-656Z` passed 12/12 diagnostic cells in 12 calls with strict cap, total `4511` input tokens, `1292` output tokens, `19848` request chars, `5730` response chars and `27.744s` provider elapsed time. DeepSeek and Z.AI/GLM both used `latencyPreference: "fast"`; GLM reported zero reasoning tokens on four cells and 12 reasoning tokens on two cells. This is debugging data only, not repeated statistical evidence and not full real Agent mutation/verification equivalence.
7. [x] Repeat only the stable pilot cells enough times to measure provider variance. `test:agent:c1-repeat-pilot` runs the same frozen C1.6 matrix with `--repetitions=10`, `--max-provider-calls=120`, one host and sanitized aggregate artifacts. Run `c1-fixed-task-diagnostic-pilot-2026-09-24T20-11-31-567Z` passed **120/120** diagnostic cells with 0 failures. Totals were `45110` input tokens, `13292` output tokens, `198480` request chars, `59260` response chars, `312.154s` provider elapsed and `59244` known model tokens. The continuation-eligible projection cell stayed beneficial at the median on both providers: DeepSeek raw/projection input `363 -> 317`, output `105 -> 82.5`, elapsed `1.203s -> 1.060s`; GLM raw/projection input `367 -> 329`, output `122 -> 108.5`, elapsed `3.700s -> 2.560s`. GLM still showed outlier behavior in projection (`reasoningTokens max 231`, `elapsedMs max 6.714s`) despite median improvement, so the next step must analyze variance/outliers rather than adding architecture.
8. [x] Produce a bottleneck report. `docs/diagnostics/c1-fixed-task-bottleneck-report-2026-09-24.md` analyzes C1.6 and C1.7 without new provider calls or raw prompt/response storage. C1.8 names GLM/Z.AI completion-side variance as the next observed cost bottleneck: input/request shape stayed deterministic, the narrow continuation projection improved median input/output/latency on both providers, but GLM/Z.AI still produced output/reasoning/latency outliers, including `distractor-user-service-active` raw replay at `15.205s` and the projection cell at `6.714s` with `231` reasoning tokens. The report also records the attribution limitation: only `read-only-continuation-auth` currently has both raw and B1 projection arms, so broad production conclusions remain blocked.
9. [x] Define the next intervention only after the bottleneck report. C1.9 chooses to **expand benchmark coverage to complete tasks before changing runtime behavior**. The C1.8 outlier signal came from one-call diagnostic cells with pre-rendered evidence, so it cannot yet say whether GLM/Z.AI completion variance dominates the cost of a real read -> edit -> verify -> correct -> review trajectory. Controlling outliers now would risk optimizing a variable that does not move cost per verified correct task. The gate below is defined; its execution is C1.10.
10. [x] Run the C1.10 full-task baseline gate defined below and write its bottleneck report. Only after that report may a runtime intervention (completion-shape/outlier control or otherwise) be authorized. Harness: `test:agent:c1-full-task-pilot` (diagnostic) and `test:agent:c1-full-task-repeat` (5 repetitions), implemented in `runC1FullTaskPilot` (`src/core/dev/projectionSmokeAutoRun.ts`) with pure scoring in `src/core/dev/c1FullTaskScoring.ts`. The first diagnostic attempt (`c1-full-task-pilot-2026-10-19T18-14-41-687Z`) exposed three harness defects, not agent results: required `file_contains` assertions judged implementation text instead of behavior, timed-out cells lost their tool trajectory, and a 300s cell cap censored GLM runs that had already produced a correct edit. Fixes: behavior is judged by a required `command_passed` assertion on every full task (code-shape assertions stay recorded but non-required), tools are recorded by a wrapper that survives timeouts, and the cell cap is 600s. The clean diagnostic run `c1-full-task-pilot-2026-10-19T18-32-46-424Z` (98 calls, 6/6 cells, 0 infrastructure failures) verified **3/6** correct: both providers on `local-edit-cart-count`, and DeepSeek on `test-fail-correction-price` after the bounded correction path triggered and passed (13 of 22 calls in `correction`). Diagnostic signals, not yet claims: (a) DeepSeek ended `contract-consumer-mfa` without mutation and with a final question in both attempts, a premature-confirmation behavior rather than a cost problem; (b) GLM timed out on `contract-consumer-mfa` and `test-fail-correction-price`, with per-call median latency `10.8s-31.2s` against DeepSeek `1.4s-1.7s`; on `contract-consumer-mfa` GLM repeated nine consecutive executor calls of ~38s each with exactly `3048` reasoning tokens and ~`3150` output tokens: the same turn regenerated without progress (not output-budget truncation, since the profile allows `131072` tokens). Executor-phase completion, not input shape, carried `97%` of GLM provider time on both failing tasks. The 5-repetition run `c1-full-task-pilot-2026-10-19T20-03-23-610Z` completed 30/30 cells in 366 calls with 9/30 verified correct, and [the C1.10 bottleneck report](../diagnostics/c1-full-task-bottleneck-report-2026-10-19.md) closes the gate: the hypothesis holds for GLM/Z.AI (executor completion latency tail with equal input, plus provider network failures) and not for DeepSeek, whose losses are premature confirmation and scope discipline.
11. [x] Harness follow-up from the C1.10 report: record per-file line deltas (including assertion lines added/removed in test files) and the activity running when a cell ends or times out. Cells now report `fileDeltas` (from staged `git diff --numstat`, with assertion-line counts for test files) and `activityAtEnd`. The C1.10 report was also corrected: the configured GLM profile has `requestOptions: {}`, so agent turns ran with provider-default reasoning (the manifest label `glm-low` did not apply), and the repeated identical calls are not output-budget truncation.
12. [x] C1.11 — GLM reasoning-effort arm: same full-task matrix, GLM only, Arm A (configured profile, provider-default reasoning) interleaved per cell with Arm B (`reasoning_effort: "low"`), 5 repetitions, via `test:agent:c1-11-glm-reasoning`. One variable: request options. Interleaving keeps network and provider conditions equal across arms. Success: more verified correct cells within 600s and lower provider time per verified task, with no new scope violations. Probe findings that shaped the arm: `thinking: {type: "disabled"}` is rejected by Z.AI for `glm-5.3-flash` with `400 This model always engages in thinking and cannot be disabled; please use low, high, or max` on planner and reviewer calls (tool-bearing executor calls did not error), so disabling thinking is not a valid arm; a single `reasoning_effort: "low"` probe completed `local-edit-cart-count` verified correct in 76s with near-zero reasoning and working planner and reviewer. Separate reliability candidate for after C1.12: the runtime retries a `network` provider error only once after 250ms, which turned short Z.AI connectivity drops into 5 failed runs in C1.10. The full-task harness now records provider error messages (first 200 chars) per call. The first C1.11 attempt (`c1-full-task-pilot-2026-10-20T11-34-56-203Z`) was lost to a power outage after 16 of 30 cells because the report was only written at the end; the harness now writes `<runId>.partial.json` after every cell and accepts `--resume=<runId>` to skip completed cells of the same plan.
   Result (`c1-full-task-pilot-2026-10-20T13-10-09-523Z`, 30/30 cells, 597 calls): **refuted**. Arm A (default reasoning) verified 11/15, Arm B (`reasoning_effort: "low"`) 1/15; B cut reasoning by 95% and provider time per cell by about half, but provider time per verified task rose from 514s to 2,875s and tokens per verified task from 150k to 1.16M. B failed by skipping evidence (never reading the refund or cart tests) and by hitting the step limit on contract/consumer. Reasoning effort is rejected as a GLM cost lever. Arm A also showed C1.10 understated GLM correctness: with no network-failed runs it solved local edit and test-fail correction in 5/5. See [the C1.11 report](../diagnostics/c1-11-glm-reasoning-effort-report-2026-10-20.md).
13. [x] C1.12 — executor action discipline: a runtime guard against ending an explicit mutation goal with a question before any edit, and against mutating test files the goal did not mention. Measured on DeepSeek first. Runs after C1.11 so each gate changes one variable. Implementation: `src/core/agent/agentActionDiscipline.ts`, wired into `AgentRuntime` behind `enableActionDiscipline` (default on). (a) When the goal is an explicit change request, no mutation tool has been attempted and the final answer asks for permission, the runtime rejects that final once with corrective guidance. (b) A `workspace.planChanges` that edits test files when the goal does not ask for test changes returns `ERR_UNREQUESTED_TEST_MUTATION` without executing; resubmitting the same test paths is accepted so a genuinely wrong test can still be fixed. Tests named as a constraint ("keep the tests passing") count as a reason not to edit them. Both interventions are counted in run metrics (`prematureConfirmationNudges`, `unrequestedTestMutationBlocks`). Measurement: `test:agent:c1-12-action-discipline`, DeepSeek, Arm A with the guards off interleaved per cell with Arm B on, 5 repetitions.
   Result (`c1-full-task-pilot-2026-10-20T15-48-49-671Z`, 30/30 cells, 310 calls): the unrequested-test-edit guard works (blocked 5/5 test edits on contract/consumer, 0 test edits in Arm B against 2/5 in Arm A, no cost change); after the block every Arm B contract/consumer run passed the verifier and the independent test, failing only the `authTypes.mjs` scope rule. The premature-confirmation guard fired once and is too narrow: DeepSeek also stops without editing by explaining the fix instead of asking, so the Arm B gain on test-fail correction (3/5 vs 1/5) is variance, not the guard. See [the C1.12 report](../diagnostics/c1-12-action-discipline-report-2026-10-20.md).
13b. [x] C1.12b — broaden the premature-stop trigger to any final answer before a mutation attempt on an explicit change goal (one nudge, the model may state no change is needed); and benchmark revision 3 allowing `src/auth/authTypes.mjs` in `contract-consumer-mfa`. Implementation: `prematureStopTrigger` (`permission_request` | `before_mutation`, default `before_mutation`) is set by the conversation runner on user-goal runs and corrections only, so subtasks and exploration never get the nudge; guards judge intent from `userGoal` (the original request) instead of runtime-built continuation or correction goals; continuations carry `priorMutationAttempted`; a mutation attempt is any tool with `write`, `destructive` or `execute` risk, or `workspace.planChanges`. The first broadened version failed 12 existing runtime and runner tests for exactly these scope reasons before the fix. Measurement: `test:agent:c1-12b-premature-stop`, DeepSeek, Arm A `permission_request` interleaved with Arm B `before_mutation`, 5 repetitions, benchmark revision 3.
   Result (`c1-full-task-pilot-2026-10-20T16-37-04-004Z`, revision 3, 30/30 cells, 395 calls): DeepSeek verified **28/30** (Arm A permission trigger 13/15, Arm B before-mutation trigger 15/15). The stop-without-editing mode did not occur in this run, so the trigger difference is not credited with the gap; Arm A lost two test-fail cells to failed corrections. The broadened trigger nudged once with no false positives and no cost increase, and stays the default. Contract/consumer is now 10/10, from benchmark revision 3 plus the test-edit guard blocking the test edit in every cell. See [the C1.12b report](../diagnostics/c1-12b-premature-stop-report-2026-10-20.md).
14. [x] Provider network resilience: bounded retries with backoff for `network` provider errors (today one retry after 250ms), measured on GLM after C1.12. C1.10 lost 5 GLM runs to short connectivity drops and C1.11 showed GLM default reaches 5/5 on two tasks when the connection holds, so this is a correctness lever. Implementation (C1.13): `providerNetworkRetry` (`single` | `backoff`, default `backoff`) on agent runs; under `backoff`, `network` errors on model decisions get up to 4 retries at 1s, 2s, 4s and 8s, honoring a longer `Retry-After`; other error categories keep their previous policy. Measurement: real outages cannot be scheduled, so `test:agent:c1-13-network-retry` injects deterministic connectivity outages in the harness (every 5th executor or correction decision opens a 3s window in which decision calls fail fast with a `network` error, without reaching the provider) on DeepSeek, Arm A `single` interleaved with Arm B `backoff`, 5 repetitions. Injected failures are counted per cell.
   Result (`c1-full-task-pilot-2026-10-20T16-58-26-077Z`, injected 3s outages every 5th decision, 30/30 cells): `single` verified 0/15 with every run ended by a `network` error; `backoff` verified 13/15 with 0 network-ended runs over 52 injected failures, matching outage-free correctness on local edit and contract/consumer. The outage outlasts the old 250ms budget by design, so the finding is that backoff recovers fully at a cost of time only. New observation to confirm by recurrence: one run edited `package.json`, which can weaken verification without touching a test file. See [the C1.13 report](../diagnostics/c1-13-network-retry-report-2026-10-20.md).

15. [x] C1.14 — GLM confirmation on current defaults: Z.AI `glm-5.3-flash`, benchmark revision 3, action discipline on, `backoff` network retry, provider-default reasoning, 5 repetitions, single arm (`test:agent:c1-14-glm-baseline`). Questions: do runs still end on `network` errors on real traffic (C1.10: 5 of 15 under the old policy); what is GLM verified correctness and cost per verified task with every C1 change applied (C1.11 Arm A: 11/15 on revision 2); does the `contract-consumer-mfa` latency tail (C1.11 Arm A: 4/5 timeouts at 600s) persist.
   Result (`c1-full-task-pilot-2026-10-20T17-37-09-637Z`, 15/15 cells, 277 calls): GLM verified 9/15 (local edit 5/5, test-fail 4/5, contract/consumer 0/5). No real `network` error occurred, so backoff was not exercised on live traffic. Two contract/consumer runs exposed a guard interaction bug: the test-edit guard rejected a plan, GLM finished without editing, and the premature-stop guard stayed silent because the rejected `planChanges` counted as a mutation attempt; fixed so only non-error steps count, with a regression test. The other three contract/consumer runs timed out in the known reread/latency tail. See [the C1.14 report](../diagnostics/c1-14-glm-confirmation-report-2026-10-20.md).
15b. [x] C1.14b — rerun `contract-consumer-mfa` on GLM with the guard fix, 5 repetitions, 1800s cell cap (`test:agent:c1-14b-glm-contract`); report verified within 600s and within 1800s. Result (`c1-full-task-pilot-2026-10-20T19-20-51-596Z`): 0/5 within 600s and within 1800s; runs took 647-1129s with 29-71 file reads and 2-5 change sets each; no premature-stop nudge fired because accepted-but-unapplied change sets still count as mutation attempts; one run made the correct edit and then ended in a runtime failure. Time is not the constraint. See [the C1.14b report](../diagnostics/c1-14b-glm-contract-report-2026-10-20.md).
   Repository health check after C1.14b: [nav-health-check-2026-10-20](../diagnostics/nav-health-check-2026-10-20.md) (718 tests, gates green, coverage gaps in tools/context/NavBrain search, development harness in the production bundle, denied-approval regression found and fixed).
15c. [x] C1.15 — record a sanitized step trajectory per cell (tool, path, error code, runtime failure message; no content), rerun GLM contract/consumer with 2 repetitions, then design the fix. Implementation: each cell now reports `trajectory` (model decisions with chosen tool names or final-answer length; executed tools with path, planned operations, ok, error code and denial; runtime activity outcomes with their labels; times relative to the cell start) and `trajectorySummary` (reads per path, accepted/rejected plans, writes, final answers, longest repeated choice, runtime failure labels), plus the runtime failure message (300 chars). Run: `test:agent:c1-15-glm-trajectory`.
   Result (`c1-full-task-pilot-2026-10-21T11-04-37-936Z`): 1/2 verified. The verified run followed the intended path (test edit blocked, re-planned, applied, tested). The failed run accepted a correct plan, never applied it, reread the same three files 11-12 times each, re-submitted the same plan, lost the pending plan across the automatic continuation and finished without editing; no guard fired because the accepted plan counted as a mutation attempt and the loop detector only sees consecutive identical calls. The same run recovered from three real `network` failures under backoff, the first live confirmation of C1.13. See [the C1.15 report](../diagnostics/c1-15-glm-trajectory-report-2026-10-21.md).
15d. [ ] C1.16 — pending change-set discipline: (1) `hasAttemptedMutation` counts only accepted writes, never `workspace.planChanges`; (2) stalled change-set guidance (`enableStalledChangeSetGuidance`, default on) names pending operations on every turn once 3+ tool calls follow an accepted plan without a write. Measurement: `test:agent:c1-16-stalled-change-set`, GLM `contract-consumer-mfa`, guidance off vs on interleaved, 3 repetitions, 1800s cap; (1) is present in both arms.
16. [ ] Choose the next gate from C1.14 and the open candidates, each requiring recurrence or a measured cost before any change: (a) `package.json` edits as a verification-weakening path (seen once in C1.13); (b) the GLM latency tail on multi-file tasks, including the reread spiral seen in C1.10; (c) extending the task ladder to `distant_bug` and `multi_file_change` so later interventions are measured on harder tasks.

Gate C1.10: **Full-Task Raw Baseline**.

- Hypothesis `h-full-task-completion-variance`: on complete Agent tasks, GLM/Z.AI completion-side variance (output, reasoning and per-call latency) accounts for a material share of cost and latency per verified correct task, larger than input/request shape, and larger than on DeepSeek.
- Tasks: `local-edit-cart-count`, `contract-consumer-mfa` and the new `test-fail-correction-price` (benchmark revision 2). The new fixture under-specifies a negative-amount contract that only the package test script exposes, so a naive first edit can fail verification and exercise the bounded correction path. Whether correction actually triggers is recorded, not forced: a live model that reads the test script first may pass on the first attempt.
- Arm: Arm A raw replay only, through the real `AgentConversationRunner` (planner, executor, verifier, bounded correction and reviewer) with the standard read/write/git/diagnostics/tests tool surface, approvals auto-approved and counted. No projection flags, no new arm.
- Providers: DeepSeek `deepseek-v4-flash` and Z.AI `glm-5.3-flash`, same workspace reset, permissions and verifier per cell.
- Repetitions: one diagnostic round first (`test:agent:c1-full-task-pilot`), then `--repetitions=5` with a strict global provider-call cap. A single run is diagnostic only.
- Scoring per cell: verified correct requires runner `completed`, verifier `passed`, an independent `npm test` outside the agent passing, all required success assertions, required provenance actually read, and mutations inside `allowedMutations` within `maxFilesChanged`.
- Measurements: cost per verified correct task (known tokens, provider calls, provider time), per-call output/reasoning/latency distributions, and attribution of provider time and tokens to phase (`planner`, `executor`, `correction`, `reviewer`). Correction rate and failure reasons are reported per provider x task.
- Gate passes when the report exists for both providers on all three tasks with repeated runs, and it states which phase and which variable (input shape, output, reasoning or latency tail) dominate cost per verified correct task. It does not require any provider to score 100%.
- Out of scope: NavNeuron services, multi-hop graphs, controller layers, broad projection enablement, runtime request-option changes.

C1 passes only if:

- at least five fixed task classes are versioned and reproducible;
- every task has a baseline arm and success/provenance criteria;
- run artifacts can compute cost per verified correct task without prompt/secret/raw-response storage;
- deterministic negative tests prove when optimization must not apply;
- DeepSeek and Z.AI/GLM each have at least one repeated baseline/projection measurement on the same task class;
- the final report names one next bottleneck or explicitly says the data is insufficient.

Done when:

- the next implementation gate is selected because measured task trajectories exposed a concrete cost/quality problem;
- no new architecture is added merely because it is conceptually attractive.

## 8. Release Readiness

Goal: prepare the extension for installation and daily use.

Tasks:

- None open.

Completed:

- Review `package.json` commands/settings for release-facing names, descriptions and defaults.
- Remove scaffold `Hello World` command and replace the sample extension test with command-surface activation coverage.
- Confirm docs map is current and add release readiness documentation.
- Add `CHANGELOG.md` release notes for the Codex-like foundation.
- Add `README.md` onboarding for NVIDIA, Ollama and OpenAI-compatible/custom models.
- Add `.vscodeignore` so the VSIX contains only runtime bundle, metadata and resources.
- Package the extension with production build.
- Install the packaged VSIX into a fresh isolated VS Code profile.
- Confirm the current packaged extension installs as `nav.nav@0.1.2` with a bundle hash matching the checkout.
- Run the interactive fresh-profile smoke with local Ollama in the installed VSIX.
- Confirm `Nav: Open Chat`, a simple approved agent edit, receipt, ProjectMemory persistence and exact undo.
- Validate private provider onboarding for local Ollama and the configured DeepSeek OpenAI-compatible profile. Model tests are non-destructive and can target one profile; NVIDIA and other unavailable providers are out of scope for this machine.

Done when:

- A fresh user can install, configure one provider, run a simple agent task, inspect the run and undo it.

## 9. Shadow Tutor Recovery Plan — 2026-10-19

Status: implementation and deterministic/private-packaging gates complete; live/operator teaching-quality gate pending.

Observed failure: a complete movement-system request produced only a header and shallow, visibly cut-off guidance. Reproduction confirmed that both Markdown and JSON parsing retained only one file and guidance was silently cut to three items of 240 characters. This maintenance track does not close or replace C1.9.

Historical 0.1.7 execution order and acceptance (items 2 and 4 superseded by the 0.1.9 operator correction below):

1. [x] Preserve the complete study unit: accept necessary companion files, reject duplicate/unsafe paths and oversized or unfinished responses explicitly, and never silently discard code or explanations. Explicit requests for a single artifact still govern scope.
2. [x] Introduce essential/guided/deep teaching depth, selected from the request, with guided as default. Require objective, conceptual relationships, implementation walkthrough, integration/dependencies, expected validation results, pitfalls and coverage; exercises are optional. Comments explain decisions and first-use concepts without repeating a glossary at every line.
3. [x] Assess structural completeness and self-reported pending work before delivery. Permit at most one repair call; keep usable partial work with an explicit warning when repair cannot finish. Never label a generated draft compiled, executed, compatible or pedagogically proven by the structural checks.
4. [x] Present a full Markdown study guide beside named read-only code tabs, preserving ordinary copy/selection. A new run updates the current virtual documents and invalidates obsolete content. No workspace write/apply actions are introduced.
5. [x] Expand documentation retrieval beyond React-specific shortcuts: detect version-sensitive requests and explicit sources, fetch bounded search results before treating them as evidence, and retain existing web opt-in, approvals, cancellation and host restrictions. Documentation failure must remain visible.
6. [x] Validate parsing, multi-file delivery, long/multiline teaching text, incomplete output, bounded repair/cancellation, virtual documents and documentation retrieval. Add technology-diverse cases (C++ declaration/implementation, component, HTTP endpoint and SQL transaction) with separate structural checks and a manual teaching-quality rubric.
7. [x] Pass full deterministic tests, types, lint and production packaging; publish the result and remaining live/manual checks in the handoff. Build a fresh private VSIX for operator evaluation.

Implementation evidence (2026-10-19): full suite **661 passing**, including 21 new tests, using `npm test -- --code-version 1.139.0` and a final fresh compile/test run. Type checks, lint and production VSIX packaging passed. Private artifact: `artifacts/vsix/nav-0.1.7.vsix`. Model calls were mocked in the new tests; no new live provider teaching-quality result is claimed.

Manual gate: rerun RogueCharacter and the other reference tasks with the selected local/cloud profiles. Check behavioral completeness, technical accuracy, clarity, appropriate depth, grounded API/version statements, integration instructions and explanations beside the code. Exercises are outside the current default contract. Deterministic fixtures do not substitute for these model-response evaluations. No automatic new paid batch is part of this implementation.

### Operator feedback follow-up — 0.1.8

The operator reran RogueCharacter on 0.1.7. Both code companions and the separate guide were delivered, but the teaching-quality gate did not pass: the guide promised a camera and a missing-IMC warning absent from the code, and described inversion in both asset configuration and code. Engine/editor claims remain unverified, not accepted as Unreal 5.6 documentation evidence. The response was also labeled partial because all unchecked Coverage entries were treated as missing implementation, including editor assets/manual setup and explicitly unrequested animation; one correction failed without a useful category.

The follow-up distinguishes explicit `[behavior]`, `[setup]` and `[out_of_scope]` coverage items. Unchecked behavior and unknown untagged legacy items remain pending; tagged setup/extensions do not initiate a repair by themselves. Tags are declarations, not semantic proof. The prompt requires guide/code cross-checking and avoids invented settings, warnings, cameras and native guarantees. Repair progress is visible and failures distinguish provider categories, malformed output and omitted/renamed companions. Context fallback now exposes a sanitized failure category in activity/context diagnostics and propagates cancellation.

Local evidence: the Ollama server logged Gemma loading at 10:11:58 and an HTTP-200 chat completion at 10:12:01 (America/Sao_Paulo). Configured condenser/semantic-query keep-alive is zero, so a later empty `ollama ps` is expected and does not establish a load failure. A fresh synthetic Gemma condenser probe parsed successfully (321 input / 136 output tokens); a synthetic Nomic request returned one finite 768-dimensional vector. These checks do not reproduce or explain the original condenser fallback. Its exact historical exception and the original repair failure cause were not retained in the available logs and remain unknown. No user model settings were changed and no new cloud generation was made.

References: [Ollama residency semantics](https://docs.ollama.com/faq#how-do-i-keep-a-model-loaded-in-memory-or-make-it-unload-immediately). A new installed Shadow run is still required to judge technical and teaching quality after 0.1.8; the failed 0.1.7 output must not be reclassified as a quality pass.

Follow-up deterministic validation: **665 passing** on VS Code 1.139.0, with type checks and lint passing. Regression coverage includes tagged setup versus genuinely pending behavior, one-call delivery without auxiliary-work repair, progress phases, repair-failure explanations and condenser-failure diagnostic categories. The original historical condenser exception remains an open diagnostic, not a fixed or reproduced defect.

Private packaging passed for `artifacts/vsix/nav-0.1.8.vsix`; the packaged runtime bundle matches the production build. This is the operator-test artifact for the follow-up, not new Unreal compilation or model teaching-quality evidence.

### Inline teaching correction - 0.1.9

The operator clarified that the requested tutor experience is complete, commented code across any technology. The separate Markdown guide and exercise/coverage structure were an implementation detour, not the desired product format. The following contract supersedes those parts of 0.1.7/0.1.8:

- [x] Remove automatically synthesized guide documents; open only supplied, necessary artifacts. Keep explicitly requested Markdown artifacts supported.
- [x] Teach beside the relevant code using comments/docstrings: module/function purpose, types, inputs/outputs, decisions, connections, lifecycle and failures. Depth adjusts comment detail without creating more tutorial artifacts.
- [x] Keep only brief integration/configuration notes in chat, including scoped snippets. Preserve valid syntax for formats without comments, such as strict JSON.
- [x] Remove mandatory lesson sections and coverage worksheets from generation and structural assessment. Missing lesson prose must never cause a repair. Optional Pending reports genuinely missing requested code; manual setup remains a note.
- [x] Preserve companion files, safe paths, bounded repair, partial delivery, cancellation and existing documentation-retrieval controls.

Deterministic validation: **667 passing** using `npm test -- --code-version 1.139.0`, with type checks and lint passing. Regression cases cover no auxiliary guide, commented companions across technologies, explicit Markdown artifacts, fenced integration snippets in chat and bounded correction of missing code. A fresh installed run remains necessary to evaluate generated code and the depth/accuracy of its comments; fixture tests do not establish teaching quality. Private packaging passed for `artifacts/vsix/nav-0.1.9.vsix`, with the packaged runtime verified against the production bundle. C1.9 and the historical condenser exception remain open.

## Decisions

- The foundation roadmap remains closed. This document owns the next phase.
- Cloud failures such as `429` are product behavior to handle, not foundation blockers.
- UX work should expose existing runtime evidence instead of inventing a separate narrative.
- Provider failure handling starts with typed categories before adding retry or richer UI.

## Open Work

The active work is now Gate C1, Fixed Task Benchmark And Cost-Per-Correct-Task Baseline. C1.1 has defined the versioned manifest contract and deterministic validation harness; C1.2 has defined the run report schema and cost-per-verified-correct-task scoring; C1.3 has added deterministic negative optimization gates; C1.4 has added the first five fixed task fixtures with public/private evaluator separation; C1.5 has established raw/projection baseline arms and the deterministic pilot cell matrix; C1.6 has run the first live diagnostic pilot through the real Extension Host profile path; C1.7 has repeated the stable pilot matrix 10 times per cell with 120/120 diagnostic passes; C1.8 has produced the bottleneck report and named GLM/Z.AI completion-side variance plus benchmark coverage as the immediate constraints. C1.9 has chosen to expand to complete tasks before any runtime change; C1.10 has a full-task raw-baseline harness (benchmark revision 2, new `test-fail-correction-price` fixture) and a clean diagnostic run with 3/6 verified correct cells, and C1.10 is closed by the [full-task bottleneck report](../diagnostics/c1-full-task-bottleneck-report-2026-10-19.md): 9/30 verified correct over 5 repetitions, GLM/Z.AI bound by executor completion latency, DeepSeek by premature confirmation and scope discipline. Gate B1, Real Decision Lifecycle Projection, is closed for the narrow continuation path. The first real path is selected and wired default-off through lifecycle-driven continuation projection; the B1 retention slice, request-effective measurement prerequisites and live A/B evidence are in place. The full suite passed 640 tests after the C1.7 repeated pilot runner and passes 718 after C1.14, and the B1 live A/B smoke passed in run `conversation-continuation-projection-2026-09-24T17-36-41-393Z`.

The immediate active AgentRuntime smoke item is complete. The evaluator-free schema-v3 policy combines `allow | narrow | deny` with versioned provider economics derived from public telemetry. `navbrain-adaptive-evidence-v1` preserves sparse acquisition/raw replay as controls, rejects premature terminal answers over public material gaps and applies policy before literal delivery. DeepSeek and Z.AI adaptive batches both passed quality, provenance, freshness, safety and net-economics requirements. The Step 13 Z.AI pre-gate then removed the denied-recovery handshake by hiding recovery tools from sufficient checkpoint calls, passing 12/12 with 48 calls, -75.0% follow-up input and -34.1% acquisition-inclusive input. The accepted AgentRuntime boundary allows only prompt/context projection over confirmed evidence and explicitly excludes tool authority, ordinary read-tool hiding, full NavNeuron, multi-hop association and procedural memory. The default-off `contextProjection` implementation now has deterministic effective-request coverage for both Native and JSON drivers, and the live dev-host runtime/provider smoke passed on DeepSeek plus Z.AI/GLM through the real VS Code profile/Secret Storage path with sanitized hash/usage/latency artifacts. Production callers still do not enable the slice automatically. `BoundedDecisionTurn` now implements a default-off commit-only microtask for sufficient/fresh/gap-free checkpoints and removes investigative tools for that turn. Its deterministic gate and live quality/provenance smoke passed. The first wording regressed Z.AI versus normal projection; the compact v2 wording fixed the input-token regression; and the final fast-effort policy removed the Z.AI output/reasoning/latency tax in the smoke while improving DeepSeek as well. Step 15 is experimentally complete. Step 16 proves the admitted bounded commit path through `AgentRuntime.run()` itself with a fake tool hidden before the provider call and no tool execution. Step 17 adds the first real-task caller enablement: conversation continuations can explicitly project actual previous runtime evidence by path/sourceVersion while omitting raw literals and keeping ordinary tools available. Its measured dev-host continuation smoke passed on DeepSeek and Z.AI with one call per branch, raw-literal omission, checkpoint visibility, preserved read-tool surface and reduced input/latency; Z.AI also reduced output and reasoning in this fixture. Step 18 adds the deterministic admission/fallback policy and telemetry hook so continuation projection cannot be enabled by accident or by malformed checkpoint state; its real-conversation smoke passed. Step 19 adds provider-aware economic admission/fallback after epistemic admission, with `denied_economic` telemetry and an economic-denied smoke branch that falls back to raw replay while preserving the same safety/provenance rules. The current System-One-shaped control insight is documented as research guidance only: frequent bounded choices such as recovery admission, stop/verify/act routing and evidence retention may eventually use cheaper typed control, but the Step 14/15/16/17/18/19 gates measured prompt projection, bounded commit turns, provider effort policy, continuation caller enablement, admission control and provider-aware economic fallback first and did not add a new model dependency. The full suite now passes 640 tests after C1.7 repeated pilot runner. The private-deployment, child-budget, multi-graph resume, orchestration split and provider-onboarding items remain complete. NVIDIA and other unavailable providers are out of scope rather than blockers; no public release is implied or planned.
