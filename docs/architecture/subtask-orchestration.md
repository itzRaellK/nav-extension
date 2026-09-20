# Subtask Orchestration

Status: active
Updated: 2026-09-19

## Purpose

Define how Nav decomposes broad repository work into bounded, dependency-aware subtasks so every model, small or large, receives focused work with explicit contracts.

## Scope

This document owns orchestration above `AgentRuntime`: task graph construction, child context packets, receipts, dependency handling, budgets, recovery and aggregate verification. Tool execution, permissions and mutation safety remain owned by [`agent-runtime.md`](agent-runtime.md). Context source collection and condensation remain owned by [`context-pipeline.md`](context-pipeline.md).

## Current Implementation And Validation

The sequential orchestrator, state persistence, receipts, SHA checks and scoped child execution are implemented. Broader policy/design sections below describe intended contracts; they are not evidence of passing live E2Es or implemented parallel execution.

Child completion now requires a structured final decision with `unresolvedIssues: string[]`. An empty list declares no known in-scope defect; missing reports and nonempty lists fail assessment even when writes and diagnostics pass. The existing single bounded correction receives these issues and must supply a valid final report, alongside operation and verification evidence. A failed receipt retains issues, exports no contracts and stops downstream execution. After correction, assessment is recomputed so a resolved report can clear the synthetic failure without ignoring tool verification failures. This requirement belongs to child orchestration; general runtime finals remain compatible with prose. Advisory global review findings remain separate. The [structured-issue diagnostic](../diagnostics/deepseek-2026-09-17.md#pendencias-estruturadas-na-conclusao-de-subtarefas-em-1809) records deterministic coverage and the limits of live recovery; the report is a model declaration, not proof of semantic correctness.

Creation children can use `workspace.readFile` and `workspace.readRange` to inspect existing companion artifacts before writing their own target. Context packets list paths from completed receipts when the child has file-read tools, and instruct it to confirm current identifiers/interfaces through those reads. This is a reference handoff, not a complete semantic contract or inferred dependency graph. Mutation scope remains limited to the child's declared operations. Aggregating a later read preserves the earlier file mutation and refreshes its SHA so final verification still includes that file. The [September 18 diagnostic](../diagnostics/deepseek-2026-09-17.md#integracao-htmlcss-em-1809) records the reproduced gap, tests and live evidence.

Children receive 8 steps per round up to a 32K context window and 10 above 32K by default, with up to two automatic continuations after recoverable runtime limits. The selected executor profile can override child context, output, steps and artifacts per task through `agentSubtaskBudget`; omitted fields preserve the adaptive defaults. Context and output overrides are capped by the executor's own limits, and all fields retain hard safety ceilings. A declared single-artifact plan avoids unnecessary decomposition. Browser preview is deferred to final verification.

Resume now considers every persisted incomplete graph rather than only the latest saved state. An explicit root run ID wins; otherwise selection uses exact artifact paths and meaningful goal terms, with recency only breaking a positive semantic tie. A sole incomplete graph remains directly resumable. When several candidates have no defensible match, Nav lists their run IDs and summaries and performs no child work until the user identifies one. The selected graph retains its original change set; the resume wording selects state but does not expand mutation scope.

The 2026-08-25 model failures predate these changes. The current acceptance target is DeepSeek V4 Flash through the user's configured endpoint, with Luna unavailable. See [the test protocol](../diagnostics/agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17).

## Core Principle

Nav owns the whole job. The model owns only the current focused decision.

A child model should not need the complete repository goal, every previous prompt or the full task queue. It receives one coherent task, the evidence required to perform it and only the downstream constraints that affect its work. The orchestrator keeps global progress, dependencies and remaining work outside the model context.

This is core Agent Mode architecture, not a fallback for weak models. Small models benefit because they can execute a task that fits fully in memory. Larger models benefit because they stay focused, spend less context on unrelated history, produce more inspectable runs and still operate under the same safety, verification and undo contracts.

```text
global control state        exact repository evidence       compact continuity
--------------------        -------------------------       ------------------
task graph                  current file/range              upstream receipts
task statuses               current SHA                     decisions/contracts
dependencies                tool observations               verification summary
budgets                     diff and diagnostics            unresolved issues
```

These layers must not be collapsed into one growing transcript.

## Transactional Runtime Task List

The subtask architecture should be implemented as a transactional runtime for agents:

```text
LLM decides intent.
Runtime decides what is allowed.
Workspace executes.
Verifier decides whether the task is done.
```

Progress checklist:

- [x] Represent subtasks as real runtime objects with objective, operation scope, dependencies, allowed tools, acceptance criteria and budgets.
- [x] Scope child tools and mutation paths from the root change set instead of relying only on prompt instructions.
- [x] Require a root `workspace.planChanges` before mutation and reject writes outside the declared operations.
- [x] Require confirmed mutation evidence before a mutation subtask can complete.
- [x] Require focused verification evidence for `verify` subtasks.
- [x] Store compact receipts with changed files, before/after SHA metadata, acceptance criteria and unresolved issues.
- [x] Revalidate receipt SHA values before resume/skip.
- [x] Select among multiple incomplete graphs by run ID, artifact/goal relevance and bounded recency tie-breaking.
- [x] Return typed recoverable tool errors for unknown tools, invalid inputs, missing change sets, undeclared paths and already-applied duplicate mutations.
- [x] Treat repeated confirmed workspace mutations as idempotent observations before declaring a loop failure.
- [x] Update the landing live E2E to check safety/correctness invariants instead of an exact tool-call choreography.
- [x] Split budgets by kind of cost: model turns, reads, mutations, verification cycles, recovery attempts and repeated equivalent actions.
- [x] Promote `ChangeSet` into an explicit capability ID passed to mutation tools. The field is optional for backward compatibility, but validated when present.
- [x] Fold create/update/delete into a single transactional metadata contract. Existing write tools remain separate primitives, but all emit common `operations` metadata.
- [x] Add a provider-level tool-call normalizer for dialects such as Ollama native tools, Hermes `<tool_call>` and XML/function-call variants.
- [x] Split E2E reporting into hard compliance failures and softer efficiency/quality scores.
- [x] Add runtime dependency gating for parallel-ready subtasks with disjoint write sets.

The design rule is: flexible strategy, rigid invariants. Extra reads, revised plans or one duplicate confirmed mutation can be tolerated. Scope violations, stale SHA writes, missing change-set coverage and unverified completion remain hard failures.

Implementation notes:

- `AgentRuntimeBudget` separates `maxModelTurns`, `maxReadOps`, `maxMutations`, `maxVerificationCycles`, `maxRecoveries` and `maxRepeatedEquivalentActions`.
- `AgentRunEvaluation` reports hard `compliance` separately from `efficiency.score`, redundant calls and recovery cycles.
- `workspace.planChanges` returns `changeSetId`; write tools accept `changeSetId` and all confirmed mutations emit common operation metadata.
- `AgentSubtask.writeSet` and `getRunnableSubtaskBatches` identify ready tasks that can run together when their write sets do not overlap.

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

Focused tasks may still use direct `AgentRuntime`, but broad work should flow through orchestration. The difference between a small local model and a large/cloud model is not whether orchestration exists; it is the size of each task packet, step budget, evidence budget and grouping policy.

## Proposed Contracts

### AgentTaskGraph

```ts
interface AgentTaskGraph {
  rootRunId: string;
  rootGoal: string;
  rootGoalSummary: string;
  changeSet: AgentChangeSet;
  operations: PlannedOperation[];
  tasks: AgentSubtask[];
  globalVerification: string[];
  budget: OrchestrationBudget;
}
```

The graph is persisted as run state, not injected verbatim into every model turn.

### ArtifactRef

```ts
interface ArtifactRef {
  path: string;
  kind?: string;
  role?: string;
}
```

`path` is authoritative. `kind` and `role` are open semantic labels, not enums. Nav must not maintain a giant list of languages or frameworks. Runtime operations stay closed because Nav executes them; repository semantics stay open because the repository can contain anything.

Examples:

- `kind: "react-component"`, `role: "authentication-ui"`
- `kind: "database-migration"`, `role: "profile-schema"`
- `kind: "shader-source"`, `role: "water-refraction"`

The rule is: closed types for runtime capabilities, open labels for repository meaning.

`workspace.planChanges` may provide these labels through an optional operation-level `artifact` object:

```ts
{
  kind: "edit",
  path: "src/components/Login.tsx",
  artifact: {
    kind: "react-component",
    role: "authentication-ui"
  },
  reason: "Update the login screen"
}
```

The labels help task grouping and child context. They do not authorize execution; only the closed operation kind and path ownership do that.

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
  goal: string;
  operationIds: string[];
  primaryArtifacts: ArtifactRef[];
  dependencyIds: string[];
  requiredContracts: string[];
  exportedContracts: string[];
  acceptanceCriteria: string[];
  allowedTools: string[];
  contextBudget: AgentPromptBudgetOptions;
  maxSteps: number;
  status: AgentSubtaskStatus;
}
```

One primary artifact is preferred, not mandatory. Tightly coupled operations may stay together when splitting them would create an invalid intermediate state, duplicate most of the same context or hide one coherent responsibility across several files.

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
  fileShas: Record<string, {
    before?: string;
    after?: string;
    from?: string;
    to?: string;
  }>;
  resultingSha256: Record<string, string>;
  exportedContracts: string[];
  acceptance: Array<{
    criterion: string;
    status: "passed" | "failed";
    evidence?: string;
  }>;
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

File boundaries are evidence for task boundaries, not task boundaries by themselves. A single task can contain `Login.tsx`, `login.css` and `login.test.tsx` when they form one responsibility. The same extension can also appear in several tasks when files serve different responsibilities.

## Graph Construction

1. Gather cheap discovery evidence from RepoMap and NavBrain.
2. Read files needed to confirm likely targets and dependencies.
3. Produce or validate the root `AgentChangeSet`.
4. Convert operations into candidate `PlannedOperation` values.
5. Attach open semantic artifact hints (`kind`, `role`) when useful.
6. Derive candidate tasks from responsibility, operation kind, path ownership and file relationships.
7. Add dependency edges for repeated path ownership, imports, generated outputs, shared contracts, commands and verification.
8. Group tightly coupled candidates when they share one acceptance boundary.
9. Apply model-adaptive child-count, step, time and context budgets.
10. Mark tasks with satisfied dependencies as `ready`.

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

Initial values are conservative and can be overridden per executor profile:

- child context window: inherit the executor profile unless `agentSubtaskBudget.contextWindow` is lower;
- child output reserve: inherit the profile unless `agentSubtaskBudget.maxOutputTokens` is lower;
- child decisions: adaptive 8/10 unless `agentSubtaskBudget.maxSteps` is configured, with a hard ceiling of 64;
- artifacts per task: adaptive 1/2/4 unless `agentSubtaskBudget.maxArtifactsPerTask` is configured, with a hard ceiling of 12;
- small models: one primary artifact when practical, short dependency snippets, 4-6 child decisions;
- medium models: small coherent groups, more dependency evidence, 6-8 child decisions;
- large/cloud models: larger coherent groups when useful, more repository evidence, 8-12 child decisions;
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
- Resume never treats a generic continuation phrase as authority to choose among unrelated incomplete graphs.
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

Implemented in the first structure:

1. Root `workspace.planChanges` extraction before broad execution.
2. Generic `AgentTaskGraph`, `ArtifactRef`, `AgentSubtask` and `AgentSubtaskReceipt` contracts.
3. Closed runtime operations with open artifact `kind` and `role` labels.
4. Graph construction from root change sets, path ownership, repeated-path dependencies and semantic role hints.
5. Coherent role grouping with an adaptive artifacts-per-task ceiling.
6. Sequential child execution through existing `AgentRuntime`.
7. Scoped child tools and mutation path enforcement.
8. Model-adaptive child context and step budgets.
9. Receipt handoff with changed files, SHA metadata, exported contracts, unresolved issues and undo actions.
10. In-memory orchestration state shape for graph, active task, receipts and status.
11. Focused child verification and one bounded child correction attempt.
12. Child completion requires confirmed evidence for the expected operation; `planChanges` alone cannot complete a mutation subtask.
13. SHA revalidation for dependency receipts and already-completed receipts before resume/skip.
14. Persistent orchestration state store for resumable partial runs.
15. Activity/history UI exposure for subtask status, receipts, verification and unresolved issues.
16. Basic child progress activity events.
17. Multi-file create operations use the same bounded graph path as edits.
18. Explicit multi-file goals can produce a deterministic change set when root planning omits or weakens executable operations. Operation inference uses affirmative clause prefixes and ignores verbs after a negation in that clause; `do not create or delete` must not supply creation/deletion intent. A later affirmative sentence can still request edits. This conservative heuristic is not a general language parser; structured model plans and existing mutation permissions remain separate. See the [counter diagnostic](../diagnostics/deepseek-2026-09-17.md#negacao-na-inferencia-de-operacoes-em-1809).
    Alternative file lists joined by `and/or` or `e/ou` in the same clause do not produce a deterministic all-files plan or cause coverage normalization to add omitted mutations. Without a concrete multi-file plan, execution returns to the main runtime; explicit plans requiring multiple edits still decompose. This removes automatic obligations, not model discretion or ordinary write approvals. [Regression and live evidence](../diagnostics/deepseek-2026-09-17.md#arquivos-alternativos-nao-sao-mutacoes-obrigatorias-em-1809).
19. Tool shape cards and input normalization reinforce valid tool contracts for small local models before a child fails.
20. Receipts include explicit file SHA before/after metadata and structured acceptance criteria results.
21. `verify` operations execute as bounded subtasks and require verification-tool evidence.
22. Resume selection considers all incomplete persisted graphs, supports explicit run IDs and semantic artifact/goal matching, and stops safely on ambiguity.
23. Graph construction, graph validation, child/result freshness verification and receipt materialization have dedicated modules. `agentSubtasks.ts` remains the contract plus graph state/scheduling boundary and keeps compatibility reexports for existing callers.

Validation and tuning after implementation:

1. Add evidence-limit controls beyond the implemented per-profile child context, output, step and artifact-grouping settings.
2. Add aggregate receipt-aware final response details beyond the existing aggregate verification/review path.
3. Enable comparative E2Es after implementation: direct loop versus orchestrated loop for small, medium and large models.
