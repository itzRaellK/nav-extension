# Nav Documentation

Status: active
Updated: 2026-09-18

## Purpose

This folder is the project memory for Nav. It must explain the current system, record important decisions, preserve diagnostic evidence, and keep a closed plan for the Codex-like agent foundation.

## Current Handoff

Historical code baseline: `b7b3873` (2026-08-27), with subsequent local changes used in the September diagnostics. That commit alone does not reproduce the latest tested code. The foundation checklist is complete; repeatable multi-file reliability and the interactive release smoke remain open.

The current test target is the user's enabled DeepSeek V4 Flash profile. Luna is unavailable due to lack of credit and must not be used as a fallback in this diagnostic. Start with the [DeepSeek diagnostic protocol](diagnostics/agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17) and the updated [subtask handoff](diagnostics/subtask-orchestration-pendencias.md).

The [September 17-18 live report](diagnostics/deepseek-2026-09-17.md#estudo-de-caso-aurora-coffee) connects reproduced failures to fixes, regression tests and live results. The latest [reread investigation](diagnostics/deepseek-2026-09-17.md#releitura-e-memoria-limitada-em-1809) removed a reference to earlier read contents that could already have left the model's context. Captured provider requests confirm that a fresh reread now restores the evidence. The rerun completed in about 1m57s; external checks confirmed styled cards and correct singular/plural counter text. Repeated reads, context retention and broader interaction coverage remain open. The original 50-minute stall is still not conclusively attributed.

The next investigation follows observed failures. Selective context remains a proposed experiment, pending a repeatable reliability baseline; it is not an implemented capability or a measured cost improvement.

The [19-read audit](diagnostics/deepseek-2026-09-17.md#classificacao-das-19-leituras-da-rodada-16-17-13) is complete: 12 reads recovered or extended missing context, 5 were initial access or post-write checks, and 2 probed absent files. It did not establish a new runtime defect or justify another production change. Raw reread counts alone are not a waste metric.

The [four-file contract migration](diagnostics/deepseek-2026-09-17.md#mudanca-de-contrato-entre-quatro-arquivos-em-1809) exposed a separate command-scope comparison defect: quoted arguments were rejected before execution despite matching the plan. After structural comparison and 318 passing tests, the same task completed in 72 seconds with 6 public tests and 9 external checks passing.

The subsequent [completion investigation](diagnostics/deepseek-2026-09-17.md#conclusao-apos-revisao-de-plano-em-1809) found that revising the same plan discarded earlier mutation confirmations. The fix passed 325 tests; replay of the recorded decisions now finishes at the first valid completion. That live rerun produced correct code but failed on the verification budget and remains recorded as failed.

The [verify.command scope fix](diagnostics/deepseek-2026-09-17.md#escopo-de-verifycommand-no-terminal-em-1809) passed 330 tests. The same task then completed in 46.660 seconds, with one final decision, no budget exhaustion, 6 public tests and 9 external checks passing; limits stayed unchanged. The real terminal call exercised the corrected mixed plan, but context truncation hid the later success from the reviewer and caused a misleading warning.

The [reviewer evidence fix](diagnostics/deepseek-2026-09-17.md#evidencia-recente-no-contexto-do-revisor-em-1809) passed 333 tests. Within the same 22K character limit, it bounds large sections and prioritizes recent outcomes, including failures. Offline replay restores the previously omitted success; the live rerun completed in 44.273 seconds with verifier `passed`, review `clean`, and 6 public tests plus 9 external checks passing. Captured requests confirm the successful command and output reached the reviewer.

The subsequent [three-run repeatability batch](diagnostics/deepseek-2026-09-17.md#tres-repeticoes-na-mesma-revisao-em-1809) completed **3/3 verified tasks** on the unchanged revision and identical initial fixtures. Median duration was 40.471 seconds (range 40.372-71.134); one attempt needed automatic continuation. Every attempt passed 6 public tests and 9 external checks. Reviews were clean in 1/3 attempts and informational/advisory in the other two. This is a reference for one scenario, not a general reliability benchmark.

The [localized counter correction](diagnostics/deepseek-2026-09-17.md#correcao-localizada-do-contador-em-1809) expanded coverage with three predeclared attempts: **3/3 functional acceptances**, 3 existing tests and 29 external browser checks per attempt, median 34.100 seconds. The trace exposed a separate harness defect: deterministic fallback treated `nao crie arquivos` as a creation request. The [negation fix](diagnostics/deepseek-2026-09-17.md#negacao-na-inferencia-de-operacoes-em-1809) passed 339 tests, types, lint and build; an identical live rerun exercised fallback with `edit` operations and passed the same checks in 71.512 seconds. Review still reported a duplicated JavaScript assignment introduced by the child. Preserve that output as the next concrete quality/completion investigation; functional acceptance does not establish minimal edits or a clean delivery. Interactive smoke and direct browser verification by the agent remain unvalidated.

That investigation found an earlier [alternative-scope defect](diagnostics/deepseek-2026-09-17.md#arquivos-alternativos-nao-sao-mutacoes-obrigatorias-em-1809): fallback and coverage normalization converted `index.html e/ou src/app.js` into mandatory edits of both files. The fix preserves alternatives and passes **344 tests**, types, lint and build. The identical live scenario completed through the main runtime in 42.129 seconds with 3 tests and 29 browser checks passing. The model still chose an unnecessary JS mutation, introduced and then removed the duplicate without manual help; final JS differs only in formatting. Minimal edits, accurate attribution of self-introduced defects, and semantic pending issues at completion remain open. Review findings are still advisory; no general completion-quality fix is claimed.

The latest [structured child-issue fix](diagnostics/deepseek-2026-09-17.md#pendencias-estruturadas-na-conclusao-de-subtarefas-em-1809) passed **352 tests**, types, lint and build. Child completion now requires an explicit issue report and routes missing/nonempty reports through the existing bounded correction. Controlled replay rejected the historical prose-only completion and the real model removed the duplicate, but then failed recovery after a scope violation. A separate autonomous counter run also failed on step limits despite producing correct HTML. Both final fixtures passed 3 public tests and 29 external checks; both runtime failures remain recorded. Next: isolate why correction continuation expanded beyond the child's scope. General reliability and the separate main-runtime exhaustion remain open; advisory review findings are unchanged.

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
- [`architecture/context-pipeline.md`](architecture/context-pipeline.md): conversation context, condenser, NavBrain integration and continuity notes.
- [`architecture/subtask-orchestration.md`](architecture/subtask-orchestration.md): implemented task graph, bounded child contexts, receipts, recovery and remaining validation.

### Product

- [`product/vision.md`](product/vision.md): product direction and principles.
- [`product/roadmap-to-codex-like.md`](product/roadmap-to-codex-like.md): closed plan to finish the Codex-like foundation.
- [`product/post-foundation-attack-plan.md`](product/post-foundation-attack-plan.md): next execution plan after the foundation.
- [`product/release-readiness.md`](product/release-readiness.md): release validation, packaging and fresh-profile smoke checklist.
- [`product/decisions.md`](product/decisions.md): durable architecture/product decisions.

### Diagnostics

- [`diagnostics/deepseek-2026-09-17.md`](diagnostics/deepseek-2026-09-17.md): September 17-18 live results and the Aurora Coffee case study, including causes, fixes, regression coverage and limitations.
- [`diagnostics/agent-model-matrix.md`](diagnostics/agent-model-matrix.md): local/cloud model behavior in agent loops.
- [`diagnostics/subtask-orchestration-pendencias.md`](diagnostics/subtask-orchestration-pendencias.md): current handoff, remaining work and historical failures.
- [`diagnostics/llm-para-testar.md`](diagnostics/llm-para-testar.md): model candidates, research notes and recommended tutor/coder trials.
- [`diagnostics/context-pipeline.md`](diagnostics/context-pipeline.md): context pipeline latency and recommendations.
- [`diagnostics/performance-quality.md`](diagnostics/performance-quality.md): evaluation protocol, validation layers, performance metrics and observability plan.

### Archive

- [`archive/details.md`](archive/details.md): raw historical notes and conversations. Not a source of truth.
- [`archive/vsc-extension-quickstart.md`](archive/vsc-extension-quickstart.md): original VS Code extension scaffold notes.

## Source Of Truth

- Runtime architecture: `architecture/agent-runtime.md`
- Multi-file task orchestration: `architecture/subtask-orchestration.md`
- Overall extension architecture: `architecture/overview.md`
- Final agent foundation plan: `product/roadmap-to-codex-like.md`
- Post-foundation execution plan: `product/post-foundation-attack-plan.md`
- Release checklist: `product/release-readiness.md`
- Model benchmark evidence: `diagnostics/agent-model-matrix.md`
- Evaluation and reporting protocol: `diagnostics/performance-quality.md`
- Durable decisions: `product/decisions.md`
