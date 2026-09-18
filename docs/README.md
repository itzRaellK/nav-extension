# Nav Documentation

Status: active
Updated: 2026-09-17

## Purpose

This folder is the project memory for Nav. It must explain the current system, record important decisions, preserve diagnostic evidence, and keep a closed plan for the Codex-like agent foundation.

## Current Handoff

Code baseline: `b7b3873` (2026-08-27). The foundation checklist is complete; multi-file reliability and the interactive release smoke remain open. Automatic task continuations are implemented, but the older local-model E2Es do not validate this latest code.

The current test target is the user's enabled DeepSeek V4 Flash profile. Luna is unavailable due to lack of credit and must not be used as a fallback in this diagnostic. Start with the [DeepSeek diagnostic protocol](diagnostics/agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17) and the updated [subtask handoff](diagnostics/subtask-orchestration-pendencias.md).

The [September 17 live report](diagnostics/deepseek-2026-09-17.md) records real DeepSeek results, two confirmed fixes and the Explorer attachment change for version 0.1.1. The original 50-minute stall is still not conclusively attributed.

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

## Map

- [`resumo-tecnico.md`](resumo-tecnico.md): concise technical overview in Portuguese covering features, NavBrain, context condensation and the agent execution cycle.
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

- [`diagnostics/agent-model-matrix.md`](diagnostics/agent-model-matrix.md): local/cloud model behavior in agent loops.
- [`diagnostics/subtask-orchestration-pendencias.md`](diagnostics/subtask-orchestration-pendencias.md): current handoff, remaining work and historical failures.
- [`diagnostics/llm-para-testar.md`](diagnostics/llm-para-testar.md): model candidates, research notes and recommended tutor/coder trials.
- [`diagnostics/context-pipeline.md`](diagnostics/context-pipeline.md): context pipeline latency and recommendations.
- [`diagnostics/performance-quality.md`](diagnostics/performance-quality.md): performance, quality and observability plan.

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
