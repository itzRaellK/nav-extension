# Codex-Like Foundation Checklist

Status: active
Updated: 2026-08-23

## Purpose

Define the closed checklist for the first consolidated Codex-like foundation of Nav.

## Scope

This is not an infinite backlog. New ideas go to `archive/` or a relevant architecture note first. This checklist only contains work required to call the first foundation complete.

## Completion Rule

The foundation is complete when every required item below is `done` and E2E proves a representative create/edit/verify flow with at least one local coding model.

## Done

| Area | Completion Evidence |
| --- | --- |
| Intent orchestration | Intent is model-classified before routing; `ModelRouter` no longer owns regex intent detection. |
| Workflow routing | `Auto`, `Chat` and `Agent` modes are separate from model selection. |
| Provider abstraction | NVIDIA, Ollama and OpenAI-compatible endpoints share `AIProvider`. |
| Native tools | Providers can expose formal tools; JSON protocol remains fallback. |
| Runtime loop | `AgentRuntime` controls tool decisions, observations, cancellation and step limits. |
| Workspace read | Agent can list, search and read workspace files/ranges. |
| Workspace write | Agent can create, patch, rename and delete files inside policy. |
| ChangeSet protocol | Workspace mutations require a declared `workspace.planChanges` change set and are blocked when outside the declared operations. |
| Terminal and tests | `terminal.run` and `tests.run` exist with timeout and command policy. |
| Git and diagnostics | Agent can inspect `git.status`, `git.diff` and VS Code diagnostics. |
| Permissions | Write, destructive and command actions are governed by approvals and policy. |
| Autonomy presets | `Ask`, `Auto Edit` and `Plan Only` exist. |
| Working set | Runs record files, commands, diagnostics, Git usage and NavBrain queries. |
| Undo | Last agent run can be reverted from an undo plan. |
| Read reuse | File reads can be reused by SHA when unchanged. |
| ProjectMemory | Durable workspace memory records facts and completed agent run summaries. |
| Context condensation | Agent observations and memory can feed the condenser with provenance. |
| NavBrain embedding role | NavBrain embeddings are selected through configured model profiles with capability `embedding`, not a hardcoded model name. |
| Metrics | Runs record durations, tool calls, failures, approvals and verification status. |
| Autocorrection loop | Failed verifier reports are sent back to the agent for one bounded correction attempt. |
| Inspectable run history | Completed agent runs expose change set, tools, files, commands, repo signals, verifier report, metrics and undo availability in the activity receipt. |
| Settings Hub agent controls | Default autonomy, command allowlists and verifier policy are configurable visually in Settings Hub. |
| Preview/browser check | Agent runs have a `browser.preview` tool and automatic verifier preview for changed HTML files. |
| Structured planner | `Ask` and `Plan Only` agent runs generate a visible structured plan before runtime execution, and the plan is injected into agent context. |
| Reviewer/debugger pass | Changed agent runs get a bounded post-verification review when verification is not failing; concrete findings are added to the response and run history. |
| Agent role strategy | Agent runs can use separate planner, executor and reviewer models selected from existing capabilities without adding new model role checkboxes. |
| Conversation/context extraction | Agent planning, runtime execution, verification, correction, review, response formatting and run history moved into `AgentConversationRunner`; `ChatViewProvider` now adapts UI callbacks and VS Code tool hosts. |
| Cloud write E2E | `nvidia/nemotron-3-super-120b-a12b` completed a real cloud write flow with `workspace.readFile -> workspace.applyPatch -> final`. |
| Local edit E2E | `qwen3-coder:30b` completed a real edit flow. |
| Local create E2E | `qwen3-coder:30b` created the LAN CS2 landing page files and passed verifier checks. |
| Documentation consolidation | Docs now follow `docs/README.md` and active docs are condensed. |

## Required To Finish

| Priority | Item | Completion Criteria |
| ---: | --- | --- |
| - | None | First consolidated Codex-like foundation checklist is complete. |

## Recommended Order

- None.

## Acceptance E2E

The closing E2E should prove:

- create files;
- edit existing files;
- run verifier;
- recover once from a verifier failure;
- show run history;
- preserve undo;
- produce final response with validation summary.

## Not Part Of This Foundation

- Multi-agent swarms.
- External vector database.
- Marketplace/provider-specific optimization.
- Full autonomous background coding without user-visible control.
- Long-term release/version planning.
