# Product Vision

Status: active
Updated: 2026-09-19

## Purpose

Define what Nav is trying to become.

## Scope

This document records product direction and principles. Implementation details belong in `architecture/`. Benchmarks belong in `diagnostics/`.

## Vision

Nav is not a model. Nav is the agent.

Models are configurable resources used by the agent runtime. The same extension should work with local Ollama models, remote/free endpoints, and paid providers when configured.

The goal is a VS Code extension that can help develop real applications by:

- understanding the user's intent;
- retrieving repository context;
- reading and editing files through controlled tools;
- running diagnostics, terminal commands and tests;
- reviewing diffs;
- preserving project memory;
- explaining what changed and what was validated.

## Current State

Nav already has the core shape of this vision: provider abstraction, intent orchestration, workspace tools, validation hooks, undo, working set and ProjectMemory are implemented. The remaining work is about closing the loop and making the experience inspectable, not inventing a new product direction.

## Principles

- Provider-agnostic by default.
- Workspace files are the source of truth.
- The model never receives raw filesystem or shell access.
- Tool calls must be observable, cancelable and bounded.
- Writes must be reversible.
- Validation must become part of the agent loop, not an optional afterthought.
- Context should be activated for the current decision, not dumped wholesale into every prompt.
- Remembering means preserving trustworthy relationships and recoverable references; it does not require keeping the full retrieval path in working memory.
- Documentation must support execution, not become a dumping ground.

The accepted conceptual contract for these memory principles is [`../architecture/epistemic-memory.md`](../architecture/epistemic-memory.md). It is product direction, not a claim that NavNeuron or an epistemic graph is already implemented.

## Non-Goals

- Nav is not a wrapper around a single model.
- Nav is not limited to HTML, CSS or JavaScript.
- Nav should not grow by endless ad hoc increments without a closed foundation plan.

## Open Work

The closed foundation checklist is [`roadmap-to-codex-like.md`](roadmap-to-codex-like.md).
