# Nav Documentation

Status: active
Updated: 2026-10-19

## Purpose

This folder is the project memory for Nav. It must explain the current system, record important decisions, preserve diagnostic evidence, and keep a closed plan for the Codex-like agent foundation.

## Current Handoff

Latest UI follow-up: **0.1.14** removes the ellipsis menu and puts NavBrain maintenance actions directly in the input footer. Mode, model, runtime and permissions share one popup and one trigger renderer. This supersedes 0.1.13's duplicated access through the options menu. Conversation/activity presentation is retained. See the [shared composer follow-up](product/ui-experiments.md#follow-up--shared-composer-private-version-0114).

Validation: **683 passing** on VS Code 1.139.0, with types/lint passed. Local renderer evidence covers 59 anchors, seven widths in light/dark, direct NavBrain actions and keyboard/live-refresh behavior. Installed visual acceptance remains open.

Private package: `artifacts/vsix/nav-0.1.14.vsix`; production packaging passed and its runtime matches the build, including the shared popup and removal of the ellipsis control.

Previous UI follow-up: **0.1.13** adds runtime and permission shortcuts beside the mode/model controls, retaining access through `…`. Both entry points share selection state; inline popups open at their own buttons. Narrow sidebars use icons with current-value tooltips; wider layouts show short labels. See the [footer shortcut follow-up](product/ui-experiments.md#follow-up--footer-shortcuts-private-version-0113).

Validation: **683 passing**, types/lint and production packaging passed. Local renderer checks cover nineteen anchors, synchronized selection, keyboard/outside dismissal and non-overlapping controls at four sidebar widths. Private artifact: `artifacts/vsix/nav-0.1.13.vsix`; its runtime matches the production build. Installed visual acceptance remains open.

Current UI experiment: **0.1.12**, focused on consistent composer shapes and explicit selectors. The operator preferred the collapsed activity in the conversation; that presentation is retained. See the [input follow-up](product/ui-experiments.md#follow-up--consistent-input-private-version-0112). Footer controls share dimensions/corners, mode/model open consistent menus, and runtime/permissions use choice lists with back navigation inside the options panel.

Validation: **681 passing**, types/lint passed, and local renderer checks cover choice behavior, keyboard/back navigation, control-shape consistency and non-overlap at four sidebar widths. Installed input acceptance remains open.

Latest operator package: `artifacts/vsix/nav-0.1.12.vsix`; production packaging passed and the packaged runtime matches the build.

The UI branch follow-up is **0.1.11**: model/options popovers now anchor to their own triggers and remain within the webview on resizing or composer growth. Regression validation passed **678 tests**; local renderer checks assert anchor proximity as well as viewport bounds. See the [popover follow-up](product/ui-experiments.md#follow-up--popover-anchors-private-version-0111).

Private follow-up package: `artifacts/vsix/nav-0.1.11.vsix`; type checks, lint and production packaging passed, and its runtime matches the production bundle.

The `ui/minimal-chat` branch carries [UI experiment 01](product/ui-experiments.md), private version 0.1.10. It simplifies the chat/composer and moves activity into the conversation with on-demand details; approvals remain visible and pending verification/review is indicated in the collapsed outcome. It follows VS Code light/dark themes. Validation: **672 passing**, types and lint passed; local renderer checks covered 280/320/420/720px. The stable main baseline is `9bd6bb0` / 0.1.9. Installed visual acceptance and the broader Settings Hub redesign remain open.

Private operator artifact: `artifacts/vsix/nav-0.1.10.vsix`; production packaging passed and the packaged runtime matches the build. The local renderer checks also verified Escape closes the options menu and an empty chat hides correctly when Settings opens. No live model request was needed for this UI validation.

The current Shadow contract (0.1.9) teaches directly in commented code across technologies. It opens only necessary artifacts; brief integration notes stay in chat. Automatically synthesized study guides, mandatory lesson sections, coverage worksheets and default exercises have been removed after the operator clarified the intended experience. See the [inline teaching correction](product/post-foundation-attack-plan.md#inline-teaching-correction---019), [runtime contract](architecture/agent-runtime.md#shadow-mode) and [manual evaluation](diagnostics/performance-quality.md#shadow-tutor-evaluation--2026-10-19).

Current deterministic validation: **667 passing** on VS Code 1.139.0, with types and lint passing. Private VSIX packaging passed: `artifacts/vsix/nav-0.1.9.vsix`; its runtime bundle matches the production build. The older 0.1.7 guide design and 0.1.8 coverage tags are historical, superseded contracts. Their 661/665-test results remain recorded in the attack plan. New live model teaching quality and installed-package behavior still require operator evidence.

The context-fallback diagnostics from 0.1.8 remain. Synthetic local Gemma/Nomic probes passed; the original historical condenser exception remains unreproduced. This maintenance track does not close C1.9 or change the experimental runtime research handoff below.

Historical code baseline: `b7b3873` (2026-08-27), with subsequent local changes used in the September diagnostics. That commit alone does not reproduce the latest tested code. The foundation checklist and private installed-VSIX smoke are complete. Broader reliability across task shapes remains ongoing; no public release is planned.

The current C1 experimental targets are the user's enabled DeepSeek V4 Flash and Z.AI/GLM profiles. Luna is unavailable due to lack of credit and must not be used as a fallback in this diagnostic. Historical DeepSeek-specific investigations still start with the [DeepSeek diagnostic protocol](diagnostics/agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17) and the updated [subtask handoff](diagnostics/subtask-orchestration-pendencias.md).

Per-model child budgets are now configurable in the Settings Hub and `nav.models`. Blank fields preserve adaptive sizing; configured child context and output remain bounded by the selected executor profile.

Resume selection now considers all incomplete persisted graphs. Explicit run IDs and artifact/goal matches can select an older graph; generic ambiguous requests list safe choices without calling the provider, running tools or expanding the original change set. Graph building, graph validation, child verification and receipt materialization now live in dedicated modules, while `agentSubtasks.ts` retains contracts and graph state/scheduling. The current suite passes 640 tests after the C1.7 repeated pilot runner, and prior typecheck/lint/build gates were green. Model connection tests preserve profiles and API keys, classify results and can target one model card. Ollama passed a real list/chat health check, and the operator confirmed the individual DeepSeek V4 Flash check in the updated UI. See the [private provider onboarding check](diagnostics/provider-onboarding-2026-09-19.md). NVIDIA is out of scope on this machine, and no public release is planned.

The [September 17-18 live report](diagnostics/deepseek-2026-09-17.md#estudo-de-caso-aurora-coffee) connects reproduced failures to fixes, regression tests and live results. The latest [reread investigation](diagnostics/deepseek-2026-09-17.md#releitura-e-memoria-limitada-em-1809) removed a reference to earlier read contents that could already have left the model's context. Captured provider requests confirm that a fresh reread now restores the evidence. The rerun completed in about 1m57s; external checks confirmed styled cards and correct singular/plural counter text. Repeated reads, context retention and broader interaction coverage remain open. The original 50-minute stall is still not conclusively attributed.

The selective-context work has a bounded reliability reference, a [frozen A/B/C protocol](diagnostics/selective-context-experiment.md) and a dedicated [metrics catalog](diagnostics/selective-context-metrics.md). The v3 batch is complete but inconclusive: A 6/9, B 5/9 and C 6/9, with A failing the SC-2 reference gate. Its autopsy found that B's focused packet represented only about 3.1% of accumulated request characters; native reasoning replay, multi-tool turn duplication and retention lifetime dominated the growth and exposed a mismatch between working-memory estimation and the effective prompt. The next A/B/C spend is blocked on the versioned SC-2 reliability recalibration. Budget/replay correction, component-level telemetry and decision-scoped evidence lifetime belong to a separately calibrated v4.

The [19-read audit](diagnostics/deepseek-2026-09-17.md#classificacao-das-19-leituras-da-rodada-16-17-13) is complete: 12 reads recovered or extended missing context, 5 were initial access or post-write checks, and 2 probed absent files. It did not establish a new runtime defect or justify another production change. Raw reread counts alone are not a waste metric.

The [four-file contract migration](diagnostics/deepseek-2026-09-17.md#mudanca-de-contrato-entre-quatro-arquivos-em-1809) exposed a separate command-scope comparison defect: quoted arguments were rejected before execution despite matching the plan. After structural comparison and 318 passing tests, the same task completed in 72 seconds with 6 public tests and 9 external checks passing.

The subsequent [completion investigation](diagnostics/deepseek-2026-09-17.md#conclusao-apos-revisao-de-plano-em-1809) found that revising the same plan discarded earlier mutation confirmations. The fix passed 325 tests; replay of the recorded decisions now finishes at the first valid completion. That live rerun produced correct code but failed on the verification budget and remains recorded as failed.

The [verify.command scope fix](diagnostics/deepseek-2026-09-17.md#escopo-de-verifycommand-no-terminal-em-1809) passed 330 tests. The same task then completed in 46.660 seconds, with one final decision, no budget exhaustion, 6 public tests and 9 external checks passing; limits stayed unchanged. The real terminal call exercised the corrected mixed plan, but context truncation hid the later success from the reviewer and caused a misleading warning.

The [reviewer evidence fix](diagnostics/deepseek-2026-09-17.md#evidencia-recente-no-contexto-do-revisor-em-1809) passed 333 tests. Within the same 22K character limit, it bounds large sections and prioritizes recent outcomes, including failures. Offline replay restores the previously omitted success; the live rerun completed in 44.273 seconds with verifier `passed`, review `clean`, and 6 public tests plus 9 external checks passing. Captured requests confirm the successful command and output reached the reviewer.

The subsequent [three-run repeatability batch](diagnostics/deepseek-2026-09-17.md#tres-repeticoes-na-mesma-revisao-em-1809) completed **3/3 verified tasks** on the unchanged revision and identical initial fixtures. Median duration was 40.471 seconds (range 40.372-71.134); one attempt needed automatic continuation. Every attempt passed 6 public tests and 9 external checks. Reviews were clean in 1/3 attempts and informational/advisory in the other two. This is a reference for one scenario, not a general reliability benchmark.

The [localized counter correction](diagnostics/deepseek-2026-09-17.md#correcao-localizada-do-contador-em-1809) expanded coverage with three predeclared attempts: **3/3 functional acceptances**, 3 existing tests and 29 external browser checks per attempt, median 34.100 seconds. The trace exposed a separate harness defect: deterministic fallback treated `nao crie arquivos` as a creation request. The [negation fix](diagnostics/deepseek-2026-09-17.md#negacao-na-inferencia-de-operacoes-em-1809) passed 339 tests, types, lint and build; an identical live rerun exercised fallback with `edit` operations and passed the same checks in 71.512 seconds. Review still reported a duplicated JavaScript assignment introduced by the child. Preserve that output as the next concrete quality/completion investigation; functional acceptance does not establish minimal edits or a clean delivery. Interactive smoke and direct browser verification by the agent remain unvalidated.

That investigation found an earlier [alternative-scope defect](diagnostics/deepseek-2026-09-17.md#arquivos-alternativos-nao-sao-mutacoes-obrigatorias-em-1809): fallback and coverage normalization converted `index.html e/ou src/app.js` into mandatory edits of both files. The fix preserves alternatives and passes **344 tests**, types, lint and build. The identical live scenario completed through the main runtime in 42.129 seconds with 3 tests and 29 browser checks passing. The model still chose an unnecessary JS mutation, introduced and then removed the duplicate without manual help; final JS differs only in formatting. Minimal edits, accurate attribution of self-introduced defects, and semantic pending issues at completion remain open. Review findings are still advisory; no general completion-quality fix is claimed.

The [structured child-issue fix](diagnostics/deepseek-2026-09-17.md#pendencias-estruturadas-na-conclusao-de-subtarefas-em-1809) now includes deterministic and live coverage of the correction-continuation failure. A dedicated correction-continuation goal preserves the correction objective, declared issue and explicit `writeSet`, tells the model to abandon rejected out-of-scope work and allows a resolved correction to report completion. The live replay exposed and then closed a separate DeepSeek transport defect: `reasoning_content` was dropped between native tool rounds, including batched tool calls. The final isolated replay completed in **8.302 seconds**, with three real provider calls, `unresolvedIssues: []`, one contained scope violation, one expected recovery-budget stop and no change to `index.html`. The full **353-test** suite, types and lint pass; budgets and scope enforcement are unchanged. The separate main-runtime exhaustion remains open and must not be attributed to this fix.

The [private installed-VSIX smoke](diagnostics/installed-vsix-smoke-2026-09-19.md) is complete on the home PC without relying on its older normal-profile installation. The freshly packaged `nav.nav@0.1.2` bundle was installed into isolated extension/user-data directories, configured interactively with local Ollama, completed a simple approved edit with independent test and ProjectMemory evidence, and restored the exact original SHA through `Nav: Undo Last Agent Run`. The receipt was inspected interactively but not captured visually. This closes the private deployment gate only; it does not imply public release.

The distinct [main-runtime continuation](diagnostics/deepseek-2026-09-17.md#checkpoint-de-conclusao-na-continuacao-do-runtime-principal-em-1909) is also closed for its focused failure path. Merged rounds now retain the accepted change set and receive pending-operation plus completion evidence. A deterministic regression crosses two continuations; the live fixture crossed the real 28-step cloud boundary and completed in 6.400 seconds with two DeepSeek calls, only `index.html` changed and the protected companion unchanged. The focused change originally passed **354 tests**, types and lint. This is focused evidence, not a general reliability claim.

The separate NavBrain foundation now implements [bootstrap reconciliation](architecture/context-pipeline.md#navbrain--bootstrap-reconciliation-contract), [incremental vector reuse](architecture/context-pipeline.md#incremental-vector-reuse--2026-09-20) and [versioned post-reconciliation source events](architecture/context-pipeline.md#versioned-source-change-events--2026-09-20), following the [scoped implementation sequence](arquitetura-e-evolucao.md#maturidade-e-próximo-incremento-do-navbrain). The installed `nav.nav@0.1.6` smoke sent embedding inputs 3 → 1 → 0 and emitted source events baseline(3 added) → update(1) → no-op(0), without paid/cloud calls. The locator representation gate subsequently passed with 72.7% median character reduction at identical ranking. The isolated `navbrain-evidence-v1` batches are complete on Z.AI and DeepSeek: both arms passed 12/12 on each target with provenance and read discipline intact, but locators increased paired median cumulative input by 83.4% on Z.AI and 70.8% on DeepSeek. Evidence Lifetime/Replay v2 progressed from reference-only checkpoints at 10/12 to per-source support summaries at 11/12. Decision-scoped checkpoint schema 3 passed DeepSeek 12/12, reducing median follow-up input 44.7% and acquisition-inclusive input 20.9%. After Z.AI exposed evaluator, path, output and terminal-turn limits, runtime revision 5 passed its complete matrix 12/12 in both branches with complete provenance and token coverage: follow-up input fell 55.2% and acquisition-inclusive input 28.5%. One bounded recovery remained correct but individually cost more, reinforcing an adaptive rather than universal read policy. The separate forced-gap protocol now also passes 3/3 on both models with exact single recovery and complete provenance. The frozen sparse matrix subsequently passed 12/12 per branch on both providers: DeepSeek acquired a median 20.0% of 15 candidates and reduced follow-up/acquisition-inclusive input 59.7%/25.4%; Z.AI acquired 13.3% and reduced them 65.8%/29.8%. The adaptive evidence policy then passed live gates on both providers, and the Step 13 Z.AI pre-gated batch passed 12/12 in 48 calls with the recovery tool disabled on all sufficient checkpoint calls, -75.0% follow-up input and -34.1% acquisition-inclusive input. The default-off AgentRuntime projection smoke and the bounded fast commit-turn smoke both pass through the real Extension Host profile path. The full 640-test suite passes after C1.7 repeated pilot runner, and production callers still do not enable the experimental projection path by default.

The active post-foundation plan now makes the open decision the experimental unit of attention and lifetime. Its deterministic core and forced-gap live protocol pass on Z.AI and DeepSeek with exact recovery, current linked support, complete provenance, semantic verification, closure and unchanged workspaces. Experimental `RetentionLease`, decision-oriented WorkingSet, measured PromptProjection, lifecycle-driven DecisionCheckpoint, run-scoped ActivationSession and minimum Executive Controller are implemented. The controller produces immutable, auditable `recover | verify | act | ask_user | answer_with_uncertainty | stop` advice from structured state, budgets, risk and current authorized evidence without executing, mutating or granting authority.

The frozen dense × sparse matrix is complete on both providers. It separates model selectivity among 15 locators from raw-replay/checkpoint retention and keeps the 73.1% locator character reduction distinct from measured provider-token savings. The [adaptive evidence policy](architecture/adaptive-evidence-policy.md) schema v3 now combines evaluator-free `allow | narrow | deny` with versioned provider economics. Material recovery is cost-gated; required evidence cannot be economically suppressed, and unavailable cache/reasoning stays unavailable. Its controlled Z.AI replay remains `narrow | deny | deny`; the live adaptive batches passed on both providers, and Step 13 proved the denied-recovery handshake can be removed by hiding recovery tools from already-sufficient checkpoint calls.

The first AgentRuntime integration slice is implemented behind the default-off `contextProjection` flag. Its no-provider Native/JSON prompt-diff smoke proves the effective request omits only consumed evidence while preserving checkpoint provenance and retained evidence, and its bounded dev-host runtime/provider smoke now passes on DeepSeek and Z.AI/GLM through real VS Code profile/Secret Storage access with synthetic evidence and sanitized hash/usage/latency artifacts. DeepSeek reduced live provider input 2,141 -> 823 tokens; Z.AI/GLM reduced it 1,829 -> 732 tokens while still showing higher compact-checkpoint output/reasoning/latency.

[BoundedDecisionTurn](architecture/bounded-decision-turn.md) now implements a default-off commit-only microtask and hard tool boundary for sufficient/fresh/gap-free checkpoints. Its first live wording failed the Z.AI economics; compact v2 fixed the bounded input regression; and the final fast-effort policy made boundedProjection cheaper than normal projection on both providers. For Z.AI/GLM, boundedProjection fast reduced projection input/output/reasoning/latency from `732/556/456/13.766s` to `644/71/0/3.654s`; DeepSeek improved from `822/152/1.734s` to `732/137/1.159s`. The controlled `runtimeBoundedProjection` branch now also passes through `AgentRuntime.run()` itself: DeepSeek used `314` input / `92` output tokens, and Z.AI/GLM used `312` input / `78` output / `0` reasoning tokens, with investigative tools hidden before the provider call. The first real-task caller is now implemented behind `enableContinuationContextProjection`: conversation continuations can explicitly project previous runtime evidence by path/sourceVersion, omit raw literals from continuation replay, and keep ordinary tools available. Its lower-level live continuation smoke passed on DeepSeek and Z.AI through the normal VS Code profile path: DeepSeek reduced continuation input `2700 -> 1466` and latency `2.015s -> 1.064s`; Z.AI reduced input/output/reasoning/latency from `2256/531/330/15.261s` to `1303/238/83/9.660s`. The real `AgentConversationRunner` policy gate now also passes: run `conversation-continuation-projection-2026-09-24T12-08-02-695Z` admitted projection only in the projected branches, hid consumed raw literals, preserved the read tool surface and reduced DeepSeek input `3118 -> 1881` plus Z.AI/GLM input `2545 -> 1752`. A repeated continuation profile matrix then produced 10 successful reports per profile: DeepSeek remained stable across default/disabled/enabled thinking, while GLM reduced input in `low/high/max` but did not clear a broad reasoning-effort default change because output/reasoning/latency tradeoffs remained profile-dependent. Step 19 adds a provider-aware economic gate after epistemic admission: projection decisions now distinguish `denied_epistemic`, `denied_economic` and `admitted_with_provider_preference`, and the real-conversation smoke passed raw/projected/economic-denied branches on both providers.

Production callers still do not enable `contextProjection` broadly by default. A narrow admission/fallback policy now guards continuation projection: only recoverable continuations with sufficient/fresh, versioned checkpoint provenance and valid consumed step indexes are eligible; malformed or unavailable projections fall back to raw replay with an auditable reason. Step 19 adds provider-aware economic admission/fallback without weakening universal sufficiency, provenance, freshness, tool, approval or verification requirements. The normative contracts are in [epistemic memory](architecture/epistemic-memory.md#decision-scoped-state), the ordered gates are in the [post-foundation attack plan](product/post-foundation-attack-plan.md#5-decision-attention-and-lifetime), and the experiment record is in [discovery evaluation](diagnostics/navbrain-discovery-evaluation.md).

Gate B1, Real Decision Lifecycle Projection, is closed for the narrow continuation path. The default-off lifecycle base in `src/core/agent/agentDecisionLifecycle.ts` lets real tool observations become versioned observations, explicit support satisfy deterministic sufficiency, closed decisions emit lifecycle checkpoints, and those checkpoints project into the existing runtime projection shape. Run `conversation-continuation-projection-2026-09-24T17-36-41-393Z` compared raw replay, legacy projection, lifecycle projection and economic-denied fallback on DeepSeek plus Z.AI/GLM; lifecycle projection preserved the final consequence/provenance, hid consumed raw literals, emitted retention release metadata and reduced input tokens on both providers. This is still not broad production enablement or a production NavNeuron service.

The active plan is now [Experimental Evaluation Program](product/post-foundation-attack-plan.md#7-experimental-evaluation-program). Gate C1, Fixed Task Benchmark And Cost-Per-Correct-Task Baseline, freezes new speculative architecture and turns the next phase into a measured program: versioned task ladder, baseline arms, explicit hypotheses, repeated provider runs where needed, negative tests for unsafe optimization and cost per verified correct task as the organizing metric. C1.1 is complete with `agent-fixed-task-benchmark-v1`; C1.2 is complete with `agent-fixed-task-report-v1`; C1.3 is complete with deterministic negative optimization gates; C1.4 is complete with the first five fixed task fixtures and private evaluator alignment; C1.5 is complete with raw/projection baseline arms and 12 deterministic pilot cells; C1.6 is complete with the first live diagnostic pilot; C1.7 is complete with run `c1-fixed-task-diagnostic-pilot-2026-09-24T20-11-31-567Z`, which passed 120/120 diagnostic cells in 120 capped calls; C1.8 is complete with the [fixed-task bottleneck report](diagnostics/c1-fixed-task-bottleneck-report-2026-09-24.md). The report names GLM/Z.AI completion-side output/reasoning/latency variance as the next observed cost bottleneck and benchmark coverage as the main attribution limitation. C1.9 chose to expand to complete tasks before changing runtime behavior, and C1.10 is complete with the [full-task bottleneck report](diagnostics/c1-full-task-bottleneck-report-2026-10-19.md): 9/30 verified correct over 5 repetitions, GLM/Z.AI bound by executor completion latency with equal input, DeepSeek by premature confirmation and scope discipline. C1.11 is complete with the [GLM reasoning-effort report](diagnostics/c1-11-glm-reasoning-effort-report-2026-10-20.md): `reasoning_effort: "low"` dropped verified correctness from 11/15 to 1/15, so reasoning effort is rejected as a GLM cost lever. C1.12 is complete with the [action discipline report](diagnostics/c1-12-action-discipline-report-2026-10-20.md): the unrequested-test-edit guard stopped DeepSeek test edits with no cost change, while the premature-confirmation guard proved too narrow. C1.12b is complete with the [premature-stop report](diagnostics/c1-12b-premature-stop-report-2026-10-20.md): with the guards on and benchmark revision 3, DeepSeek verified 28/30 full tasks. C1.13 is complete with the [network retry report](diagnostics/c1-13-network-retry-report-2026-10-20.md): under injected connectivity outages the new backoff policy verified 13/15 full tasks against 0/15 for the old single quick retry. C1.14 confirmed GLM at 9/15 with every change applied and C1.14b showed contract/consumer unsolved even at 30 minutes; C1.15 captured step trajectories and showed GLM rereading files without applying an accepted plan; C1.17 traced that to an 8,192-token default context window for cloud models without `contextWindow` and fixed it: on the corrected window GLM verified 6/9 contract/consumer runs against 0/5 before ([C1.17 report](diagnostics/c1-17-context-window-report-2026-10-21.md)). C1.18 stopped failing runs whose edit was applied but whose verification checks ran out; with every change applied GLM verified 11/12 full tasks ([C1.18 report](diagnostics/c1-18-verification-budget-report-2026-10-21.md)). C1.19 found that GLM writes proposed changes as diffs in its answers and steers them back to the edit tool; GLM verified 18/18 cells in that run ([C1.19 report](diagnostics/c1-19-text-patch-report-2026-10-21.md)). C1.20 found and fixed a patch bug that expanded `$`-sequences such as `$&`, `$$` and `` $` `` in replacement text and silently corrupted edits; DeepSeek then verified 6/6 on the task it used to fail ([C1.20 report](diagnostics/c1-20-patch-dollar-bug-report-2026-10-21.md)). C1.21, the final baseline with every fix applied, verified 30/30 on both providers and closed C1 on the three current tasks; GLM latency remains the gap ([C1.21 report](diagnostics/c1-21-final-baseline-report-2026-10-22.md)). C2 added a distant-bug and a multi-file task with hidden evaluator tests (benchmark revision 4) and verified 19/20; no run took the symptom fix, and the misses were DeepSeek scope overreach ([C2 report](diagnostics/c2-harder-task-ladder-report-2026-10-22.md)). The [repository health check of 2026-10-20](diagnostics/nav-health-check-2026-10-20.md) records build gates, contracts, coverage by domain, structural findings and follow-ups. The [status report of 2026-10-22](diagnostics/nav-status-report-2026-10-22.md) (in Portuguese) consolidates tests and their progression, project-only coverage, the whole C1 trajectory, context-window behavior and the C1 exit rule.

## Documentation Standard

Every active document should follow this shape:

```text
# Title

Status: active | draft | diagnostic | archived
Updated: YYYY-MM-DD

## Purpose
What this document is for.

## Scope
What belongs here and what does not.

## Current State
What is true in the codebase today.

## Decisions
Important choices and why they were made.

## Open Work
Concrete pending items, if any.
```

Rules:

- Keep one source of truth per subject.
- Do not create a new MD when an existing document owns the subject.
- Put experiments, benchmarks and investigations in `diagnostics/`.
- Put loose conversations, pasted notes and historical context in `archive/`.
- Promote archived notes into active docs only after they become a decision or roadmap item.
- Prefer checklists with clear completion criteria over open-ended brainstorming.
- Keep decision records in [`product/decisions.md`](product/decisions.md), with context, alternatives, consequences and evidence; separate ADR files are unnecessary for the current scope.
- Label implementation, verified results and proposals separately. State validation boundaries and link evidence; test counts and a single live success are not a general reliability benchmark.
- Use the [evaluation protocol](diagnostics/performance-quality.md#evaluation-protocol) for new measurements. Local ignored artifacts are not publicly available evidence.

## Map

- [`arquitetura-e-evolucao.md`](arquitetura-e-evolucao.md): consolidated overview in Portuguese of the current implementation and proposed evolution, including selective subtask context and its controlled evaluation plan. Experimental results belong in the existing diagnostics docs.
- [`repository-organization.md`](repository-organization.md): repository layout rules, root-file policy and cleanup candidates.

### Architecture

- [`architecture/overview.md`](architecture/overview.md): extension structure and high-level architecture.
- [`architecture/agent-runtime.md`](architecture/agent-runtime.md): agent runtime, bounded working memory, tools, permissions, verifier and bounded continuations.
- [`architecture/context-pipeline.md`](architecture/context-pipeline.md): conversation context, condenser, NavBrain bootstrap reconciliation contract and its implementation/validation boundaries.
- [`architecture/epistemic-memory.md`](architecture/epistemic-memory.md): official functional cognitive architecture and conceptual contract for NavBrain/NavNeuron, salience, executive control, EpistemicGraph, WorkingSet, PromptProjection, provenance, validity and evidence lifetime. Decision/checkpoint/controller harnesses and default-off runtime projection slices exist; production NavNeuron and broad cognitive-control policy are not implemented.
- [`architecture/adaptive-evidence-policy.md`](architecture/adaptive-evidence-policy.md): step-12 contract for representation choice and conservative recovery control, including evaluator separation, provider-aware economics and the live acceptance gate.
- [`architecture/bounded-decision-turn.md`](architecture/bounded-decision-turn.md): completed default-off commit-only microtask gate for reducing compact-checkpoint reasoning/output/latency, including fast-effort policy, runtime-bound branch and continuation/economic follow-up gates.
- [`architecture/subtask-orchestration.md`](architecture/subtask-orchestration.md): implemented task graph, bounded child contexts, receipts, recovery and remaining validation.

### Product

- [`product/vision.md`](product/vision.md): product direction and principles.
- [`product/roadmap-to-codex-like.md`](product/roadmap-to-codex-like.md): closed plan to finish the Codex-like foundation.
- [`product/post-foundation-attack-plan.md`](product/post-foundation-attack-plan.md): active execution plan after the foundation, currently centered on decision-scoped attention, evidence lifetime and their experimental gates.
- [`product/release-readiness.md`](product/release-readiness.md): release validation, packaging and fresh-profile smoke checklist.
- [`product/decisions.md`](product/decisions.md): durable architecture/product decisions.

### Diagnostics

- [`diagnostics/deepseek-2026-09-17.md`](diagnostics/deepseek-2026-09-17.md): September 17-18 live results and the Aurora Coffee case study, including causes, fixes, regression coverage and limitations.
- [`diagnostics/installed-vsix-smoke-2026-09-19.md`](diagnostics/installed-vsix-smoke-2026-09-19.md): isolated private installation, local-provider edit, ProjectMemory, exact undo and NavBrain bootstrap reopening/idempotence evidence.
- [`diagnostics/navbrain-discovery-evaluation.md`](diagnostics/navbrain-discovery-evaluation.md): isolated evaluation order and gates for locator representation, structural relations and progressive activation.
- [`diagnostics/agent-model-matrix.md`](diagnostics/agent-model-matrix.md): local/cloud model behavior in agent loops.
- [`diagnostics/subtask-orchestration-pendencias.md`](diagnostics/subtask-orchestration-pendencias.md): current handoff, remaining work and historical failures.
- [`diagnostics/llm-para-testar.md`](diagnostics/llm-para-testar.md): model candidates, research notes and recommended tutor/coder trials.
- [`diagnostics/context-pipeline.md`](diagnostics/context-pipeline.md): context pipeline latency and recommendations.
- [`diagnostics/performance-quality.md`](diagnostics/performance-quality.md): evaluation protocol, validation layers, performance metrics and observability plan.
- [`diagnostics/selective-context-metrics.md`](diagnostics/selective-context-metrics.md): metric catalog, formulas, availability and aggregation for the A/B/C experiment.
- [`diagnostics/selective-context-experiment.md`](diagnostics/selective-context-experiment.md): frozen A/B/C tasks, repetitions, isolation, acceptance gates, stop rules and decision policy.

### Archive

- [`archive/details.md`](archive/details.md): raw historical notes and conversations. Not a source of truth.
- [`archive/vsc-extension-quickstart.md`](archive/vsc-extension-quickstart.md): original VS Code extension scaffold notes.

## Source Of Truth

- Runtime architecture: `architecture/agent-runtime.md`
- NavBrain bootstrap reconciliation contract: `architecture/context-pipeline.md#navbrain--bootstrap-reconciliation-contract`
- Epistemic memory direction: `architecture/epistemic-memory.md`
- Multi-file task orchestration: `architecture/subtask-orchestration.md`
- Overall extension architecture: `architecture/overview.md`
- Final agent foundation plan: `product/roadmap-to-codex-like.md`
- Post-foundation execution plan: `product/post-foundation-attack-plan.md`
- Release checklist: `product/release-readiness.md`
- Model benchmark evidence: `diagnostics/agent-model-matrix.md`
- Evaluation and reporting protocol: `diagnostics/performance-quality.md`
- Durable decisions: `product/decisions.md`
