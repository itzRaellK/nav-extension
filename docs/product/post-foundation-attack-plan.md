# Post-Foundation Attack Plan

Status: active
Updated: 2026-09-19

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

## Attack Order

1. Editing quality: validate timeout handling, completion and continuation with DeepSeek V4 Flash.
2. Release readiness.
3. Hardening maintenance.
4. Agent UX follow-ups.
5. Memory and context follow-ups.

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

- None open.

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

## 5. Release Readiness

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

## Decisions

- The foundation roadmap remains closed. This document owns the next phase.
- Cloud failures such as `429` are product behavior to handle, not foundation blockers.
- UX work should expose existing runtime evidence instead of inventing a separate narrative.
- Provider failure handling starts with typed categories before adding retry or richer UI.

## Open Work

The private-deployment gate, configurable child-budget item, multi-graph resume selection, orchestration responsibility split and private Ollama/DeepSeek onboarding check are complete. All tracks in this attack plan now have no open implementation task. NVIDIA and other unavailable providers are out of scope rather than blockers; no public release is implied or planned.
