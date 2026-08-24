# Agent Runtime

Status: active
Updated: 2026-08-23

## Purpose

Document the current agent runtime: how Nav investigates, edits, validates and explains changes in a workspace.

## Scope

This file owns runtime behavior and safety boundaries. The final delivery checklist lives in [`../product/roadmap-to-codex-like.md`](../product/roadmap-to-codex-like.md).

## Current State

Nav already has a real agent loop. It can read the workspace, create/edit/rename/delete files, run approved commands, inspect Git/diagnostics, verify a run and keep a working record of what happened.

Implemented runtime pieces:

- `AgentConversationRunner`
- `AgentRuntime`
- `AgentToolRegistry`
- `NativeAgentTurnDriver`
- `JsonAgentTurnDriver` fallback
- workspace read tools
- change set planning
- workspace write tools
- `terminal.run`
- `tests.run`
- `git.status`
- `git.diff`
- `diagnostics.get`
- `navbrain.search`
- `AgentVerifier`
- `AgentUndo`
- working set tracking
- read reuse by SHA
- command policy
- autonomy presets
- ProjectMemory integration
- activity feed events
- run metrics and performance trace

## Runtime Flow

```text
user task
  -> intent resolves to agent
  -> context package is prepared
  -> AgentConversationRunner owns the agent conversation flow
  -> structured plan is prepared when autonomy asks for it
  -> model receives available tools
  -> model chooses one tool or final answer
  -> runtime requires a declared change set before workspace mutations
  -> runtime validates and executes the tool
  -> observation returns to the model
  -> loop continues within limits
  -> verifier runs after edits
  -> bounded correction runs once when verification fails
  -> reviewer pass runs when changed work is not already failing verification
  -> final answer summarizes work and validation
```

## Tool Surface

Read and discovery:

- `workspace.listFiles`
- `workspace.searchText`
- `workspace.readFile`
- `workspace.readRange`
- `navbrain.search`

Write:

- `workspace.planChanges`
- `workspace.createFile`
- `workspace.applyPatch`
- `workspace.renameFile`
- `workspace.deleteFile`

Validation and repo state:

- `diagnostics.get`
- `git.status`
- `git.diff`
- `terminal.run`
- `tests.run`
- `browser.preview`

## Safety Rules

- The model never receives direct filesystem, shell or VS Code API access.
- Every tool is registered with a schema and risk level.
- Workspace mutations must be covered by a prior `workspace.planChanges` change set.
- Workspace writes stay inside the workspace.
- Writes create undo actions.
- Destructive actions require explicit approval.
- Terminal commands are governed by `nav.agent.commands.*`.
- Repeated identical calls are bounded.
- Repeated invalid tool inputs are bounded.
- Tool observations are size-limited and carry provenance.
- Cancellation uses the same `AbortSignal` through model calls, tool waits and approval waits.

## Autonomy

Supported presets:

- `Ask`: edits and risky actions require user approval.
- `Auto Edit`: safe edits can proceed within policy.
- `Plan Only`: the agent plans and inspects without writing.

These presets are policy inputs. They do not bypass workspace boundaries, destructive confirmations or command restrictions.

Settings Hub exposes default autonomy, terminal/package allowlists, unlisted command behavior and verifier policy. The same values are backed by `nav.agent.*` settings, so the visual controls and VS Code settings remain one source of truth.

## Planning

In `Ask` and `Plan Only`, Nav creates a structured `AgentPlan` before `AgentRuntime` starts. The plan is shown in the activity feed, preserved in the execution receipt and injected into runtime context as guidance for the model.

Planner failure does not block the task unless the request was canceled. Nav falls back to a conservative plan that tells the agent to inspect files, apply focused changes, run verifier checks and review the diff.

## Agent Role Strategy

Agent runs can use separate models for planning, execution and review without adding new model capability checkboxes.

The executor is selected from the normal `agent` route. Planner and reviewer models are selected internally from existing capabilities, preferring `review`, `reasoning`, `agent`, `coder` and then `chat`. If no better model is available, Nav falls back to the executor.

When runtime preference is `Any`, planner and reviewer stay in the same runtime kind as the selected executor. This avoids a hidden local/cloud mix. If the executor is local, the supervisory passes stay local unless the user explicitly chooses cloud routing.

This keeps model setup simple:

- fast local models can execute file/tool loops;
- stronger local or cloud models can plan and review;
- the model registry remains capability based, not tied to hardcoded roles or provider names.

## Change Sets

Before the first `workspace.createFile`, `workspace.applyPatch`, `workspace.renameFile` or `workspace.deleteFile`, the model must call `workspace.planChanges`.

A change set records:

- summary of the intended software change;
- operations by intent: create, edit, rename, delete, command or verify;
- target paths or move pairs;
- reason for each operation;
- optional risk and verification notes.

This is intentionally generic. It is not a frontend, backend or mobile special case. The runtime checks that each workspace mutation matches the latest declared change set. If the model tries to write without a change set, or writes outside the declared operations, Nav returns an error observation and gives the model a chance to revise the plan. If invalid tool input repeats, the run is stopped instead of looping.

The latest change set is stored in the working set, run result, run history, context condenser evidence and ProjectMemory summary when useful.

## Verification

`AgentVerifier` runs after completed agent runs with changed files. The current chat flow can use:

- `git.diff`
- `diagnostics.get`
- `tests.run`
- `browser.preview`

The verifier result is shown in the activity feed and recorded in the performance trace. When verification fails, Nav sends the report back to the agent for one bounded correction attempt, verifies the merged result again and keeps a combined undo plan.

For frontend work, `browser.preview` opens a VS Code webview preview for changed HTML files and checks local linked assets. The verifier can run it automatically for changed `.html`/`.htm` files when enabled in Settings Hub.

## Review Pass

After a changed run passes or skips verification, Nav can run a bounded reviewer/debugger pass. This pass is read-only: it reviews the original goal, final response, changed files, verifier output and recent tool evidence, then returns structured findings.

Concrete findings are appended to the final answer and recorded in the inspectable run history. If verification is already failing, Nav skips this pass because the autocorrection loop owns recovery from verifier failures.

## Memory And Trace

Each run can record:

- files read and changed;
- latest declared change set;
- tool sequence;
- commands executed;
- approvals;
- diagnostics and Git signals;
- NavBrain queries;
- reused reads by SHA;
- verification status;
- review findings;
- metrics such as duration, tool calls, failures and loop prevention.

Completed run summaries are written to ProjectMemory when useful, so future tasks do not depend only on the current chat window.

The completed activity receipt also exposes an inspectable run snapshot with change set, tools, files, commands, repository signals, verifier report, metrics and undo availability.

## E2E Evidence

Validated local flows:

- `qwen3-coder:30b` completed a real edit flow with `workspace.readFile -> workspace.applyPatch -> final`.
- `qwen3-coder:30b` completed the LAN CS2 landing page creation flow with `workspace.createFile` for `index.html`, `styles.css` and `script.js`, followed by `AgentVerifier`.
- Deterministic runtime coverage now enforces `workspace.planChanges` before workspace mutation and blocks mutations outside the declared change set.

Historical model matrix and timings are in [`../diagnostics/agent-model-matrix.md`](../diagnostics/agent-model-matrix.md).

## External Architecture Reference

OpenClaude is a useful architecture reference for Nav because it keeps the model replaceable while the agent runtime owns the loop, tools, context and permissions. Treat it as a design study only; do not copy code because the project states that part of its origin is derived from Claude Code/Anthropic work.

Relevant reference links:

- Query engine: https://github.com/Gitlawb/openclaude/blob/main/src/QueryEngine.ts
- Tool interface: https://github.com/Gitlawb/openclaude/blob/main/src/Tool.ts
- Provider and project overview: https://github.com/Gitlawb/openclaude
- Ollama/OpenAI-compatible quick start: https://github.com/Gitlawb/openclaude/blob/main/docs/quick-start-windows.md
- Agent routing: https://github.com/Gitlawb/openclaude/blob/main/docs/agent-routing.md
- Repo map: https://github.com/Gitlawb/openclaude/blob/main/docs/repo-map.md
- Changelog/memory notes: https://github.com/Gitlawb/openclaude/blob/main/CHANGELOG.md
- Tool set: https://github.com/Gitlawb/openclaude/tree/main/src/tools

Lessons to preserve for Nav:

- The model is not the agent. The agent engine should receive model, tools, MCP clients, agent definitions, permissions, messages, budgets and turn limits as dependencies.
- The core loop stays stable: user goal -> model decision -> structured tool call or final answer -> tool validation and permission check -> observation -> model decision again.
- Tools need a common contract: name, input schema, execution method, input validation, permission check, risk/read-only/destructive metadata and concurrency hints where useful.
- Provider adapters should normalize OpenAI, Ollama, NVIDIA, RunPod/vLLM and OpenAI-compatible endpoints into one provider interface. Ollama and RunPod/vLLM should both be able to work through an OpenAI-compatible `/v1` path when available.
- MCP should enter through the same tool/resource boundary rather than being hardcoded into the agent engine.
- File, terminal, Git, diagnostics, browser and tests should remain separate tools. The model never touches APIs directly.
- Context should not mean sending the whole workspace. A repo map can summarize files, symbols and relationships before the model decides which concrete files to read.
- Subagents are a future extension point: main, explore, plan and review agents can share the same tool/runtime primitives while using bounded `maxSteps` and optional model routing.
- Long tasks need budgets, step limits and resumable summaries. If a subagent reaches its step limit, it should return what it learned instead of looping indefinitely.

Potential Nav shape:

```text
Nav
  -> AgentEngine
      -> AgentLoop
      -> ToolExecutor
      -> PermissionManager
      -> ContextManager
      -> ModelRouter
  -> Providers
      -> Ollama
      -> OpenAICompatible
      -> NVIDIA
      -> RunPod/vLLM
  -> Tools
      -> read/search/edit/write
      -> terminal/tests/git/diagnostics/browser
      -> MCP
  -> Context
      -> RepoMap
      -> Session
      -> Compact
      -> ProjectMemory
      -> NavBrain
  -> Agents
      -> Main
      -> Explore
      -> Plan
      -> Review
```

Implementation priority if this reference becomes roadmap work:

1. Keep hardening `AgentLoop`.
2. Strengthen the tool interface and permission metadata.
3. Improve context with a repo map before adding more subagents.
4. Keep model routing capability-based, not provider-specific.
5. Add subagents only after the single-agent loop is fast, recoverable and observable.

Practical extraction for the current Nav project:

- Preserve the current foundation: `AgentConversationRunner` owns planning, runtime execution, verification, correction, review, response formatting and run history; `AgentRuntime` owns model decisions, tool execution, step limits, cancellation, loop prevention, change set enforcement, working set collection and retryable provider decision failures.
- Treat the next runtime jump as stronger internal contracts, not more autonomy. The model should keep choosing the next action, while the runtime validates, executes, records and explains it.
- Agent decisions now pass through a single interpreter. Native tool calls, JSON decisions, OpenAI-style `{name, arguments}` envelopes, textual tool-call fallbacks and final text responses are normalized before they reach execution.
- Tool input normalization is schema-aware. If a local model emits an array for a tool whose schema has exactly one top-level array property, Nav wraps it into that property; escaped HTML/XML angle brackets in model-emitted JSON are repaired; top-level required fields and unsupported fields are validated before execution.
- Empty provider responses are categorized as `empty_response`, retried by the runtime, and can fall back from native-tool mode into JSON decision mode instead of surfacing as an ambiguous model failure.
- Greenfield creation recovery is observation-driven. When repeated discovery tools find no matching files, the runtime adds guidance telling the model to stop searching for nonexistent files, declare a change set and create the requested artifacts.
- Chat activity events are terminal-guarded. After a run is marked completed, failed or canceled, late backend updates are ignored by the provider and the webview, preventing stale "working" state from resurfacing.
- `AgentToolDescriptor` now carries Tool Contract v2 metadata: effects, change set requirements, approval policy, idempotency, timeout, concurrency and observation kind. `AgentToolRegistry.list()` exposes this metadata to the turn driver.
- `ContextOrchestrator` now gathers workspace attachments, NavBrain references, ProjectMemory and RepoMap evidence as separately labeled context sources with stable provenance IDs.
- RepoMap now provides a cheap map of scripts, likely entrypoints, module import/export signals and important source/test/config/docs files before agent execution, reducing random file discovery for larger tasks.
- Change set enforcement now covers declared command and verification operations. When `workspace.planChanges` declares concrete `command` or `verify` commands, `terminal.run` and `tests.run` must match before execution.
- MCP now has an adapter path through `AgentToolRegistry`, so MCP tools can become regular agent tools with schemas, risk metadata, approval handling, bounded observations and provenance instead of entering the runtime through a special path.
- VS Code Language Model tools can also be exposed through the same registry when `nav.agent.enableVscodeLmTools` is enabled. The adapter filters likely external/MCP tools, infers conservative risk from tags, asks before non-read calls and invokes them through `vscode.lm.invokeTool`.
- The first subagent is a bounded read-only explorer. It is opt-in for real chat agent runs, uses a filtered read-only registry, returns findings as context and cannot mutate files or run commands.
- Tool observations and steps now carry stable provenance IDs that can flow into context condensation and run history. Context source IDs are validated after condensation, so unsupported model-returned source references are dropped before reaching the next agent turn.

Remaining extraction order:

1. Wire first-party MCP server definition/provider management if Nav needs to publish its own MCP servers, not only consume VS Code LM/MCP tools.
2. Extend condenser provenance from source-level validation to richer per-observation citations when run history starts storing citation edges.
3. Add richer RepoMap relationship extraction only where it measurably improves agent runs.

## Open Work

Runtime work that still belongs to the foundation:

- None.

The authoritative checklist is [`../product/roadmap-to-codex-like.md`](../product/roadmap-to-codex-like.md).
