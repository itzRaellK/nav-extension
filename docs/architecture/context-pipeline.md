# Context Pipeline

Status: active
Updated: 2026-09-17

## Purpose

Document how Nav prepares continuity for chat and agent runs without turning every message into an expensive context rebuild.

## Scope

This file owns context sources, condensation rules, NavBrain's role and ProjectMemory continuity. Raw measurements belong in [`../diagnostics/context-pipeline.md`](../diagnostics/context-pipeline.md).

## Current State

The context pipeline is functional and provider-agnostic. It combines recent messages, optional condensed context, workspace attachments, NavBrain references, RepoMap evidence, agent observations and ProjectMemory.

The system avoids unnecessary work:

- short conversations stay literal;
- chat and shadow query NavBrain only for repo-related intent or explicit attachments;
- agent runs defer NavBrain retrieval to `navbrain.search` inside the tool loop;
- the condenser is skipped when there is no context value to compress;
- 8K agent runs keep small RepoMap/ProjectMemory evidence literal and invoke the condenser only when conversation history needs a rollup;
- background rollup can prepare context while the UI is idle;
- failures fall back to the simpler chat flow.

## Context Sources

```text
recent user/assistant messages
previous TranslatedContext
RepoMap
workspace attachments
NavBrain references
agent tool observations
ProjectMemory
editor/repo signals when available
```

The recent user messages and latest instructions remain literal. Condensed context is derived state, not a source of truth.

## Flow

```text
message
  -> intent and workflow
  -> collect literal recent messages
  -> build cheap RepoMap evidence for agent runs
  -> collect explicit attachments
  -> retrieve NavBrain references eagerly for chat/shadow or on demand for agent
  -> include ProjectMemory facts when useful
  -> skip or run ContextCondenser
  -> send prepared context to chat model or AgentRuntime
```

## ContextCondenser

The condenser uses a configured model with capability `context`. Its job is to translate history and evidence into a compact `TranslatedContext`; it must not answer the user or operate the repo.

The condenser can produce:

- current goal;
- user instructions;
- assistant commitments;
- constraints;
- confirmed facts;
- decisions;
- references;
- recent changes;
- open questions;
- suggested next step.

It is skipped when:

- there is no previous translated context;
- there are no repo references;
- the literal recent messages fit inside `recentMessageCount`.

When the conversation grows, a background rollup can run while idle. Rollups are fingerprinted and cached so identical inputs are not recomputed.

Repository evidence is labeled with stable provenance IDs such as `ctx.repoMap.v1`. Conversation messages sent to the condenser also carry stable `msg.N` provenance IDs. After condensation, Nav validates structured `references` against the repository source IDs that were actually supplied and drops unsupported source IDs before the condensed context reaches the next model.

## NavBrain

NavBrain is a local reference layer for the workspace. It finds files, chunks and related snippets; it does not decide truth by itself.

Current behavior:

- automatic index bootstrap for eligible workspaces;
- lexical search;
- embeddings through configured model profiles with capability `embedding`;
- Ollama embedding execution for the current implementation;
- semantic search when vectors are fresh;
- lexical fallback when embeddings are missing, stale or unavailable;
- live indexing for create/change/delete/rename events;
- vector invalidation when lexical content changes;
- scheduled vector rebuild after idle time;
- per-workspace storage outside the repository;
- manual cleanup of the current workspace NavBrain storage;
- in-memory cache with idle TTL.

NavBrain results should be treated as candidates. File reads and tool observations confirm facts before edits or final claims.

## Agent Working Memory

Agent context is a bounded working set rather than an append-only transcript. The budget is derived from the selected model's context window and output limit.

- initial RepoMap, ProjectMemory and recent conversation receive a bounded context slice;
- follow-up turns keep a smaller context slice so fresh tool evidence has room;
- recent observations remain available within the history budget;
- older tool steps become compact receipts containing tool name, input hints, paths, SHA values, status and error metadata;
- full content can be fetched again with `navbrain.search`, `workspace.readFile` or `workspace.readRange`;
- the tool surface is paged: discovery and planning tools appear first, then only tools required by the declared change set are added.

This lets an 8K model replace stale data with current evidence without losing the durable state needed to continue the run.

For planned file subtasks, the same rule extends across child runs: a completed child contributes a compact `SubtaskReceipt`, changed-path SHA values and verification evidence. Its full prompt and tool transcript are not copied into later children. A dependent child rereads current files when it needs exact content, while ProjectMemory remains reserved for durable repository facts rather than temporary orchestration state. The full packet and invalidation rules are in [`subtask-orchestration.md`](subtask-orchestration.md).

## Workspace Attachments

The composer can attach files or folders from the workspace. The Extension Host revalidates each URI, limits collected text/listings and sends the evidence into the context package.

Attachments are explicit repo intent and can trigger context collection even when the text message is short.

## ProjectMemory

ProjectMemory is durable workspace memory for facts that should survive the current chat window:

- architecture facts;
- decisions;
- conventions;
- completed agent run summaries;
- known constraints.

It should stay curated and factual. It is not a dump of the whole conversation.

## Decisions

- Context is a pipeline, not a single prompt string.
- Agent tool history is replaceable working memory, not permanent prompt history.
- NavBrain references are evidence, not final truth.
- Condensation is optional and must justify its cost.
- Recent instructions from the user override older summaries.
- Provider selection for context is role-based through capability `context`.
- Provider selection for NavBrain embeddings is role-based through capability `embedding`.
- Long-running agent work should preserve observations into ProjectMemory when useful.
- Multi-file orchestration should exchange bounded receipts and current file evidence, not concatenate child-agent histories.

## Open Work

- Continue moving any remaining source-specific context gathering out of `ChatViewProvider` as `ContextOrchestrator` grows.
- Extend provenance from source/message IDs to richer per-observation citation edges in persisted run history.
- Improve persisted conversation/history support.
- Add aggregate p50/p95 and TTFT diagnostics for context stages.
- Validate receipt compaction and SHA invalidation in the implemented file-subtask orchestrator during live continuation/resume tests.
