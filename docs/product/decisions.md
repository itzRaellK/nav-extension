# Decisions

Status: active
Updated: 2026-08-24

## Purpose

Record durable project decisions in one place.

## Scope

Use this file for decisions that should survive context compaction and future refactors. Keep detailed implementation notes in the relevant architecture document.

## Current State

These decisions are active and should guide implementation unless a future decision explicitly replaces them.

## Decisions

### Nav/Nav Is The Agent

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

## Open Work

- Promote only durable decisions here.
- Keep exploratory notes in `../archive/` until they become policy.
