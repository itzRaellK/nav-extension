# Subtask Orchestration

Status: draft
Updated: 2026-08-24

## Purpose

Define how Nav should decompose broad repository work into bounded, dependency-aware subtasks that compact local models can execute reliably.

## Scope

This document owns orchestration above `AgentRuntime`: task graph construction, child context packets, receipts, dependency handling, budgets, recovery and aggregate verification. Tool execution, permissions and mutation safety remain owned by [`agent-runtime.md`](agent-runtime.md). Context source collection and condensation remain owned by [`context-pipeline.md`](context-pipeline.md).

## Core Principle

Nav owns the whole job. The model owns only the current decision.

A child model should not need the complete repository goal, every previous prompt or the full task queue. It receives one coherent task, the evidence required to perform it and only the downstream constraints that affect its work. The orchestrator keeps global progress, dependencies and remaining work outside the model context.

```text
global control state        exact repository evidence       compact continuity
--------------------        -------------------------       ------------------
task graph                  current file/range              upstream receipts
task statuses               current SHA                     decisions/contracts
dependencies                tool observations               verification summary
budgets                     diff and diagnostics            unresolved issues
```

These layers must not be collapsed into one growing transcript.

## System Position

```text
AgentConversationRunner
  -> SubtaskOrchestrator
       -> discovery and root change set
       -> AgentTaskGraph
       -> SubtaskContextBuilder
       -> AgentRuntime child run
       -> child verification
       -> SubtaskReceiptStore
       -> aggregate verification and review
  -> direct AgentRuntime for focused tasks
```

`AgentRuntime` remains the only component that asks a model for tool decisions and executes tools. `SubtaskOrchestrator` decides what unit of work should run, prepares its bounded context and coordinates results.

## Proposed Contracts

### AgentTaskGraph

```ts
interface AgentTaskGraph {
  rootRunId: string;
  rootGoal: string;
  rootGoalSummary: string;
  changeSet: AgentChangeSet;
  tasks: AgentSubtask[];
  globalVerification: string[];
  budget: OrchestrationBudget;
}
```

The graph is persisted as run state, not injected verbatim into every model turn.

### AgentSubtask

```ts
type AgentSubtaskStatus =
  | "pending"
  | "ready"
  | "running"
  | "completed"
  | "failed"
  | "blocked"
  | "stale";

interface AgentSubtask {
  id: string;
  title: string;
  operation: AgentChangeSetOperation;
  primaryPaths: string[];
  dependencyIds: string[];
  acceptanceCriteria: string[];
  allowedTools: string[];
  contextBudget: AgentPromptBudgetOptions;
  maxSteps: number;
  status: AgentSubtaskStatus;
}
```

One primary file is preferred, not mandatory. Tightly coupled operations may stay together when splitting them would create an invalid intermediate state or duplicate most of the same context.

### SubtaskContext

```ts
interface SubtaskContext {
  rootGoalSummary: string;
  currentTask: AgentSubtask;
  relevantConstraints: string[];
  downstreamContracts: string[];
  upstreamReceipts: SubtaskReceipt[];
  repositoryEvidence: ContextSource[];
  currentFiles: AgentWorkingSetFile[];
  expectedVerification: string[];
}
```

This is the only orchestration payload a child needs. The child does not receive unrelated pending tasks or raw transcripts from completed children.

### SubtaskReceipt

```ts
interface SubtaskReceipt {
  taskId: string;
  status: "completed" | "failed" | "blocked" | "stale";
  summary: string;
  changedFiles: AgentWorkingSetFile[];
  resultingSha256: Record<string, string>;
  exportedContracts: string[];
  verification: AgentVerificationReport;
  unresolvedIssues: string[];
  undoActions: AgentUndoAction[];
}
```

Receipts contain continuity, not source code. Exact implementation details must be read from the current workspace when needed.

## Context Packet

Each child context should contain:

- a short root-goal summary;
- the current task and its acceptance criteria;
- the latest content or targeted ranges for primary files;
- only dependency snippets needed to preserve interfaces or conventions;
- current SHA values for every file that may be changed;
- upstream receipts with exported contracts and unresolved issues;
- relevant user constraints and repository conventions;
- allowed tools and expected verification.

It should exclude:

- raw child-agent transcripts;
- observations from unrelated files;
- the complete pending task queue;
- stale file content already superseded by a successful mutation;
- broad RepoMap or NavBrain output after target files are confirmed;
- ProjectMemory entries that do not affect the current task.

Condensation may summarize goals, decisions, contracts and outcomes. It must never replace exact text used for patches, current SHA values or authoritative tool observations.

## Current Task And Handoff

The child should know the current task completely and future work minimally.

It does not receive the next task prompt. It receives only downstream contracts that constrain the current output, such as stable selectors, exported function signatures, schema fields or filenames another task will consume. After the child finishes, Nav builds a receipt from confirmed results and selects the next ready task from the updated graph.

This avoids two failure modes:

- spending context on work the current child cannot perform;
- preparing a future task from assumptions that the current mutation may invalidate.

The handoff therefore follows this shape:

```text
orchestrator -> current task + exact evidence + downstream contract
child -> tool-confirmed change + exported contract + verification
orchestrator -> receipt + graph update + next ready task
```

## Context Priority And Eviction

When a child packet approaches its budget, retain information in this order:

1. current task, user constraints and acceptance criteria;
2. exact primary-file content or required ranges and current SHA values;
3. root change-set scope and allowed tools;
4. upstream exported contracts and unresolved issues;
5. dependency snippets needed for interfaces;
6. RepoMap, NavBrain and ProjectMemory hints.

Optional repository hints are evicted first. Exact patch evidence is never condensed into prose. If primary-file evidence still does not fit, Nav narrows it with symbol/range reads or decomposes the task again instead of silently truncating the mutation basis.

## Decomposition Policy

Use direct `AgentRuntime` when the task is focused and fits comfortably inside one loop.

Consider decomposition when any condition is true:

- the root change set has multiple primary files;
- independent create/edit/delete operations can be verified separately;
- prompt estimation approaches the working-memory budget;
- one broad patch fails and the remaining work can be isolated;
- several files need different tools or acceptance criteria;
- a model attempts to finalize after only part of the change set.

Do not split mechanically by file when:

- a rename and all required import updates must be atomic;
- generated artifacts must match one source operation;
- two small files share nearly all context and verification;
- an intermediate state would trigger destructive or misleading validation.

The graph builder should prefer the smallest coherent unit, not the smallest possible unit.

## Graph Construction

1. Gather cheap discovery evidence from RepoMap and NavBrain.
2. Read files needed to confirm likely targets and dependencies.
3. Produce or validate the root `AgentChangeSet`.
4. Derive candidate tasks from operations and file relationships.
5. Add dependency edges for imports, generated outputs, shared contracts and ordering constraints.
6. Group tightly coupled candidates.
7. Apply root child-count, step, time and context budgets.
8. Mark tasks with satisfied dependencies as `ready`.

A model may propose decomposition, but Nav validates paths, operations, cycles, budgets and tool permissions before accepting the graph.

## Execution Lifecycle

For each ready task:

1. Revalidate dependency receipts and current file SHA values.
2. Build a fresh `SubtaskContext` from current evidence.
3. Create a child `AgentRuntime` with bounded tools and steps.
4. Require child mutations to match both the root change set and child path ownership.
5. Run focused verification.
6. Allow one bounded correction when verification provides actionable evidence.
7. Emit a `SubtaskReceipt`.
8. Unlock dependents or block them when the prerequisite failed.

After all possible children finish:

1. Merge working sets and undo actions in reverse completion order.
2. Run repository-level diff, diagnostics and requested tests.
3. Run one aggregate review over receipts, final diff and verification evidence.
4. Produce the final response from confirmed results.

## State And Invalidation

The workspace remains the source of truth.

- A receipt is valid only while the files and dependency contracts it references remain current.
- A SHA mismatch marks the affected task or dependent receipt `stale`.
- Stale tasks rebuild context and reread exact files before retrying.
- A new root change set invalidates tasks no longer covered by its operations.
- Failed or canceled child prompts are not promoted into ProjectMemory.
- Only the final aggregate run may contribute durable repository facts to ProjectMemory.

## Budgets

Initial values should be conservative and configurable after measurement:

- context window: inherit the executor profile, with 8192 as the local target;
- output reserve: inherit the profile, currently 2048 for Qwen 7B;
- child steps: start near 4-6 decisions for a focused file task;
- child correction: at most one verifier-driven retry;
- child count: cap the root graph to prevent accidental task explosion;
- root budget: bound total decisions, elapsed time and provider retries across children;
- receipt size: store concise contracts and evidence references, not generated source.

Reaching a child budget should produce a failed or resumable receipt. It must not silently increase context or continue indefinitely.

## Failure And Resume

Failure is local whenever dependencies allow it.

- Independent ready tasks may continue after an unrelated child fails.
- Dependent tasks become `blocked` with the failed prerequisite ID.
- Applied child changes retain undo actions even when later work fails.
- The aggregate result lists completed, failed, blocked and stale tasks.
- Resume starts from receipts and current workspace state, then revalidates SHA values.
- The orchestrator retries only when new evidence or a corrected plan changes the next action.

## Permissions And Safety

- The root change set remains mandatory.
- Each child receives a narrowed mutation scope derived from the root plan.
- Tool registry and approval policy remain authoritative.
- A child cannot expand its own path ownership; it must request root replanning.
- User approval should show concrete file operations, even when grouped under one root plan.
- Undo composition must remain deterministic before parallel execution is considered.

## UI Model

The existing activity feed should show one root plan with expandable child tasks:

```text
Update LAN page
  [done] Update index.html
  [done] Update styles.css
  [running] Update script.js
  [pending] Run aggregate verification
```

The UI should expose status, primary files, elapsed time, verification and failure reason. Raw prompts and full receipts remain diagnostic data, not primary interface content.

## Metrics

Record at root and child level:

- task count by status;
- decomposition reason;
- prompt characters and estimated tokens;
- steps, retries and duration;
- files read and changed;
- receipt size versus discarded transcript size;
- cache/read reuse;
- verification and correction outcome;
- blocked dependency count;
- model/provider and CPU/GPU diagnostic snapshot when available.

The key comparison is direct-loop versus decomposed execution for the same fixture: success rate, total latency, prompt volume, correction count and verification quality.

## Example

For a request to update `index.html`, `styles.css` and `script.js`:

```text
task.html
  goal: update structure and stable selectors
  output contract: .fade-in sections and five named player inputs

task.css depends on task.html
  goal: style the confirmed selectors
  input receipt: selectors exported by task.html

task.js depends on task.html
  goal: reveal .fade-in sections with IntersectionObserver
  input receipt: selector contract from task.html

task.verify depends on task.css and task.js
  goal: run diff, diagnostics and fixture tests
```

The CSS and JavaScript children reread their target files and receive the HTML selector contract. They do not receive the complete HTML-generation transcript.

## Acceptance Criteria

The first implementation is complete when:

- focused tasks still use the direct runtime path;
- broad tasks produce a validated acyclic task graph;
- child mutation scope is enforced independently of model output;
- receipts replace child transcripts between tasks;
- stale SHA values invalidate dependent work safely;
- aggregate verification and undo cover all completed children;
- cancellation and partial failure produce an inspectable resumable result;
- the 8K Qwen 7B three-file rewrite E2E completes without raising the 12-step root budget;
- deterministic tests cover graph validation, dependency blocking, receipt invalidation, aggregation and resume.

## Open Work

1. Add the contracts without changing runtime behavior.
2. Implement deterministic graph construction from a root change set.
3. Add sequential child execution and path ownership enforcement.
4. Add receipt construction, compaction and SHA invalidation.
5. Add child verification, aggregate undo and final verification.
6. Add activity UI and resumable history.
7. Enable the live 7B acceptance E2E and compare it with the direct loop.
