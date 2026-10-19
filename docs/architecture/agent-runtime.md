# Agent Runtime

Status: active
Updated: 2026-09-24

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
- context-window-aware working memory and compact tool receipts
- change-set-driven tool schema paging
- sequential recovery for multiple textual tool calls in one local-model response
- partial change-set completion checks before accepting a final answer
- fresh read evidence preserved before prompt compaction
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

## Runtime Limits And Continuations

Code baseline: `b7b3873` (2026-08-27). These are implemented limits, not proof that a live model completes a task.

- Direct conversation runs receive 20, 24 or 28 steps per round for context windows up to 8K, up to 32K or above 32K respectively.
- `agentTaskController.ts` allows up to three additional rounds in the conversation runner and two additional rounds per child. It forwards compact previous state and merges results/undo through `mergeAgentRunResults`.
- Continuation applies to `max_steps` and selected recoverable runtime failures: ignored repeated-tool guidance and exhausted recovery, repeated-action or read budgets. It does not restart provider failures, denied actions or cancellation.
- OpenAI-compatible requests use the model profile's `timeoutMs`, defaulting to 60 seconds when absent. This is a per-request timeout, not a whole-task deadline. The adapter does not stream responses and disables SDK retries.
- The runtime retries a transient provider timeout once during model decisions. Planning, review and other provider stages must be identified separately when investigating a failure. A second provider timeout is not repaired by task continuation.
- There is no single end-to-end wall-clock deadline in `AgentConversationRunner`. Repeated model requests, retries, child tasks, correction and review can make a task much longer than the configured request timeout. Cancellation remains a required interactive diagnostic.
- Final verification includes a Vite index-location check. Child verification defers browser preview to final verification, avoiding premature preview of unfinished linked artifacts.

Live acceptance for timeout, completion, continuation and undo is tracked in [the model matrix](../diagnostics/agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17).

## Decision/Checkpoint Integration Boundary

Status: default-off experimental projection implemented; deterministic prompt-diff and live provider smokes passed; production use still default-off.

The NavBrain/DecisionState experiments proved a minimum evidence-lifetime slice, but that slice is not yet part of the production `AgentRuntime`. The first runtime integration must be a prompt/context boundary, not a new authority layer.

The current runtime source of truth remains:

- `AgentStep` ledger for model decisions and tool observations;
- `AgentRuntime` for loop control, tool validation, permissions, change-set enforcement, budgets and stopping;
- `AgentVerifier`/review for verification and post-edit assessment;
- provider drivers for native/tool-history protocol correctness;
- `AgentWorkingMemory` for current suffix selection and compact receipts.

The first allowed integration slice is deliberately narrow:

- build a compact checkpoint-style projection from already-confirmed evidence;
- preserve exact path/range/sourceVersion provenance when available;
- assess whether the compact checkpoint is fresh and sufficient for replay;
- omit raw literal evidence and obsolete tool transcript replay only when the checkpoint is sufficient;
- keep a recoverable reference to the original evidence instead of keeping it active in the prompt;
- pre-gate only checkpoint-specific reacquisition guidance when no public material gap remains.

The first slice must not:

- execute tools;
- approve tools;
- mutate workspace state;
- declare truth independently of confirmed observations;
- weaken change-set, SHA, approval, command, verification or undo rules;
- hide ordinary runtime read/discovery tools such as `workspace.readFile`, `workspace.readRange`, `workspace.searchText` or `navbrain.search`;
- introduce multi-hop association, structural graph expansion, procedural memory or a persistent NavNeuron database.

The integration seam is after the runtime has a stable `AgentStep[]` history and before `NativeAgentTurnDriver` or `JsonAgentTurnDriver` serializes the next provider request. The implemented default-off request contract is `AgentRunRequest.contextProjection.enabled`. No production caller enables it by default. If the experimental checkpoint projection is unavailable, stale, unsupported, incomplete, has public material gaps, over budget or disabled, the runtime falls back to the current `AgentWorkingMemory` suffix-plus-receipt behavior.

The first implementation accepts only a supplied sufficient/fresh checkpoint projection with complete path/sourceVersion provenance and explicit `consumedStepIndexes`. It injects a compact checkpoint summary into the prompt, omits only those consumed step indexes from active replay and reports working-memory telemetry for stored, replayed, receipted, consumed and projected evidence. The projection is worded as current confirmed evidence rather than a new task, and it explicitly tells the model not to reacquire or re-explain covered evidence solely for reassurance; when the checkpoint plus retained observations answer the remaining decision, the next response should be direct and concise. It does not derive truth, choose sources, execute recovery or filter the ordinary runtime tool list.

Native provider compatibility remains non-negotiable. Any retained native tool turn must still replay the assistant tool call, tool result and required `reasoning_content`; checkpoint projection may remove a consumed turn from active prompt replay only when doing so avoids constructing an incomplete native tool-history sequence.

The first no-provider smoke compares the effective request shape with and without projection for both `NativeAgentTurnDriver` and `JsonAgentTurnDriver`. In the same two-step state, projection removes only the consumed raw literal evidence, inserts checkpoint summary/provenance, preserves retained evidence, keeps ordinary tools available and reduces serialized prompt characters. The JSON path also exposes projection telemetry in the request payload. This proves the seam changes provider-bound prompt assembly deterministically.

The bounded runtime/provider smoke is invoked by `npm run test:agent:projection-smoke -- --targets=provider:model`. The runner no longer depends on `--extensionTestsPath` or the Extension Host inspector. Instead, it builds the extension, creates an empty smoke workspace containing `.nav-projection-smoke.json`, launches a real Extension Development Host through the configured VS Code profile, and lets the development extension auto-run the bounded smoke from `projectionSmokeAutoRun.ts`. This preserves normal profile reuse and Secret Storage access for configured Nav model keys. The smoke sends only synthetic AuthResult/LoginForm evidence, compares raw and projected JSON-provider requests, requires visible provenance and usage, and writes only hashes plus usage/latency metrics under `artifacts/agent-runtime-projection-smoke/`. The runner supports the documented `zai` alias for the OpenAI-compatible GLM profile and allows an explicitly requested unavailable profile only inside this operator-approved smoke.

On 2026-09-23 the dev-host smoke passed on both configured cloud targets. DeepSeek `deepseek-v4-flash` used 2 calls and reduced provider input from 2,141 to 823 tokens (-61.6%) with request characters 8,333 -> 3,563 (-57.2%); output rose 65 -> 88 tokens and elapsed provider time fell 2,320 ms -> 1,038 ms. Z.AI/GLM via `zai:glm-5.3-flash` (mapped to provider `openai`) also used 2 calls and reduced provider input from 1,829 to 732 tokens (-60.0%) with the same request-character reduction; output rose 306 -> 454 tokens, reasoning rose 162 -> 346 tokens and elapsed provider time rose 11,756 ms -> 13,029 ms. This closes the live smoke gate for the default-off slice through the real VS Code profile path, but no production caller enables `contextProjection` automatically.

The next cognitive-cost gate, [`BoundedDecisionTurn`](bounded-decision-turn.md), now has a default-off implementation and live measurements. It keeps the same projection seam, admits only sufficient/fresh/gap-free checkpoints, removes investigative tools for that turn and frames the prompt as commitment rather than open-ended next-action selection. The first wording validated the hard boundary but regressed Z.AI versus normal projection. The compact v2 wording reduced the bounded request/input but still left Z.AI with higher output, reasoning and latency. The final fast-effort slice makes commit-only bounded turns request `latencyPreference: "fast"`; for GLM-5.3/5.3-Flash the OpenAI-compatible request policy maps that to `reasoning_effort: "low"` unless the profile already sets an explicit value. In the final smoke, raw/projection stayed balanced while boundedProjection used fast. DeepSeek boundedProjection improved versus projection (`822 -> 732` input, `152 -> 137` output, `1.734s -> 1.159s`). Z.AI boundedProjection improved versus projection across every measured cost dimension (`732 -> 644` input, `556 -> 71` output, `456 -> 0` reasoning, `13.766s -> 3.654s`). Quality/provenance passed on both targets. Production callers still do not enable `contextProjection` automatically.

The controlled real-`AgentRuntime` branch then extended the same Development Host smoke with `runtimeBoundedProjection`. Unlike the earlier provider-only branches, this one enters `AgentRuntime.run()`, registers a fake read tool, supplies a sufficient/fresh synthetic checkpoint and fails if any tool definition reaches the provider or any tool executes. The first attempt with an empty `consumedStepIndexes` array correctly failed admission and exposed tools, confirming the guard still requires explicit consumed evidence. With a declared consumed index, the branch passed on both providers in the real VS Code profile path. DeepSeek runtimeBoundedProjection used 314 input / 92 output tokens in 1.370s, versus normal projection at 822 / 107 in 1.202s. Z.AI/GLM used 312 input / 78 output / 0 reasoning tokens in 1.832s, versus normal projection at 732 / 458 / 344 in 4.241s. This proves the default-off commit-only boundary survives the runtime loop, but it remains a synthetic checkpoint smoke; no production caller constructs or enables projection automatically.

The first real-task caller enablement is continuation-scoped and default-off. `runAgentTaskWithContinuations` now accepts an optional projection builder for the next continuation request. `AgentConversationRunner` wires this only when `enableContinuationContextProjection` is explicitly true. The helper `buildAgentTaskContinuationContextProjection(result)` derives a compact checkpoint from the previous real `AgentRunResult`, but only for successful tool observations that carry explicit `path` and `sha256`/`sourceVersion` metadata. The continuation context marks consumed recent steps as `covered by continuation checkpoint`, while the checkpoint support summaries retain path/version provenance without copying raw observation text. This is not a bounded commit turn, so ordinary runtime tools remain available. The deterministic gate proves raw literals are omitted from the effective continuation request and the read tool surface is preserved.

The measured continuation smoke is invoked by `npm run test:agent:continuation-projection-smoke -- --targets=provider:model`. It uses the same `.nav-projection-smoke.json` Development Host auto-run path, but with `mode: "continuation-projection"`, and writes sanitized report artifacts under `artifacts/agent-continuation-projection-smoke/`. The runner supports `--reasoning-effort=low|high|max` for GLM-style profiles and `--thinking-type=disabled|enabled` for DeepSeek-style request options so reasoning-policy calibration can be run without fragile inline JSON quoting on Windows. On 2026-09-24 the smoke passed on DeepSeek and Z.AI/GLM through the real VS Code profile/Secret Storage path. Both branches made exactly one provider call and executed no tool. DeepSeek raw/projected continuation used request chars `8,849 -> 5,282`, input `2,700 -> 1,466`, output `29 -> 29`, elapsed `2.015s -> 1.064s`, with cache-miss input `2,700 -> 826`. Z.AI/GLM used request chars `8,849 -> 5,280`, input `2,256 -> 1,303`, output `531 -> 238`, reasoning `330 -> 83` and elapsed `15.261s -> 9.660s`. The raw request exposed the synthetic raw literal marker; the projected request omitted it, exposed checkpoint projection and preserved the `workspace.readFile` tool definition. Production callers still do not enable continuation projection automatically.

Continuation projection now has a narrow admission policy inside `runAgentTaskWithContinuations`. A caller must explicitly set `enableContinuationContextProjection`; a recoverable continuation must exist; the builder must return an enabled checkpoint projection; the checkpoint must be sufficient, fresh, gap-free, backed by non-empty path/sourceVersion provenance and point to real consumed step indexes from the previous result. Any missing builder, empty projection, builder exception, stale/insufficient/gap-bearing checkpoint, missing provenance or invalid consumed step produces a raw-replay fallback instead of failing the task. The optional `onContinuationProjectionDecision` hook reports `disabled | admitted | denied | error`, reason, projected paths, reference count, consumed-step count and builder error text without provider prompts. The policy is wired through main and correction continuations and does not change tools, approvals, budgets, verification or mutation authority. The deterministic suite covers admitted projection, disabled default, unversioned-evidence fallback and invalid checkpoint rejection.

The real-conversation continuation gate is invoked by `npm run test:agent:conversation-continuation-projection-smoke -- --targets=provider:model`. It still uses the Development Host profile/Secret Storage path, but drives `AgentConversationRunner` instead of calling `AgentRuntime` directly. The fixture scripts the initial read-only decisions only to force a recoverable `max_steps` stop; the continuation decision itself is delegated to the real provider. On 2026-09-24 run `conversation-continuation-projection-2026-09-24T12-08-02-695Z` passed on DeepSeek and Z.AI/GLM. DeepSeek raw/projected continuation used one live provider call per branch, admitted projection only in the projected branch, reduced request chars/input/latency from `11,760/3,118/1.745s` to `8,234/1,881/1.030s`, and preserved output at `31` tokens. Z.AI/GLM reduced request chars/input from `11,329/2,545` to `8,120/1,752`; output/reasoning rose from `512/397` to `598/441`, while latency was essentially flat at `12.927s -> 12.856s`. The projected branches hid the raw consumed literals, exposed checkpoint projection, preserved the read tool surface, and recorded `admitted` with 8 projected references.

The repeated continuation profile matrix is invoked by `npm run test:agent:continuation-profile-matrix`. It reruns the same continuation projection smoke across provider effort profiles before changing any provider default. The accepted calibration produced 10 successful reports per profile. DeepSeek stayed stable across default and `thinking.type=disabled`: raw/projected input median `2700 -> 1466` (-45.7%), unchanged output and lower median latency. `thinking.type=enabled` also reduced input (`2725 -> 1491`) and reported a small median reasoning reduction, but with higher variance. GLM reduced input in every `reasoning_effort` mode (`2256 -> 1303`, -42.2%), but no mode justified a broad default change: `low` kept reasoning at zero but increased median output and latency, `high` reduced median output/reasoning but still increased median latency, and `max` had the worst latency/outlier profile.

Step 19 adds provider-aware economic admission/fallback after the deterministic epistemic gate. `runAgentTaskWithContinuations` still checks recoverability, sufficiency, freshness, material gaps, path/sourceVersion provenance and consumed step indexes first. Only after those pass can an optional `continuationProjectionEconomicPolicy` admit projection, deny it with raw-replay fallback or record a provider effort preference. Telemetry now distinguishes `denied_epistemic`, `denied_economic` and `admitted_with_provider_preference`. Run `conversation-continuation-projection-2026-09-24T15-45-59-794Z` passed raw/projected/economic-denied branches on both providers in 6 live calls. DeepSeek raw/projected/economic-denied input was `3118 / 1881 / 3118`; Z.AI/GLM was `2545 / 1753 / 2545`. The economic-denied branches rendered raw replay, exposed no checkpoint projection, preserved ordinary tools and did not add provider calls.

B1, Production Decision Loop, has a default-off lifecycle base in `agentDecisionLifecycle.ts` and one explicit continuation wiring path. The module lets a real `AgentStep` become a versioned observation, requires explicit support admission before sufficiency, emits checkpoints only from `closed` decisions and can project those checkpoints into the existing `AgentRuntimeContextProjection` shape. `AgentConversationRunner` can opt into the lifecycle-driven continuation builder with `enableContinuationDecisionLifecycleProjection`; without that flag it records `flag_disabled` and keeps raw replay. The B1 projection also carries optional retention metadata: active leases before closure, leases released at closure and recoverable reference count after closure. This is still a narrow continuation checkpoint with minimal deterministic support, not broad production enablement, a Working Memory replacement or semantic model-proposed support for arbitrary Agent decisions.

B1 request-effective measurement is now present but non-mutating. `measureAgentProviderRequestShape()` counts the final provider-bound request after Native/JSON assembly, including tool definitions, message chars, `reasoningContent`, assistant tool-call replay, tool observations and duplicated reasoning/assistant replay chars. `measureAgentEffectiveRequest()` compares that final shape against the selected prompt budget and Working Memory telemetry. The drivers log these counters after request construction, including JSON repair turns, without storing prompt text. This closes the measurement prerequisite for B1 A/B, but it does not yet correct budget selection or remove duplicated replay.

B1's live A/B gate passed for the narrow continuation path in run `conversation-continuation-projection-2026-09-24T17-36-41-393Z`. The smoke compared raw replay, legacy checkpoint projection, lifecycle-driven checkpoint projection and economic-denied fallback on DeepSeek plus Z.AI/GLM through the real Development Host profile/Secret Storage path. The lifecycle branch used `enableContinuationDecisionLifecycleProjection`, admitted a closed lifecycle checkpoint, omitted consumed raw literals, preserved the read-tool surface, kept one live provider call per branch and emitted retention metadata proving 9 active leases before close, 0 after close, 9 released on close and 8 recoverable references. DeepSeek lifecycle reduced input `3118 -> 1867` and request chars `11760 -> 8139`; Z.AI/GLM reduced input `2249 -> 1738`, reasoning `789 -> 457` and request chars `10081 -> 8025`. This closes B1 for this continuation slice only; broad Agent lifecycle integration remains default-off and future-scoped.

The active post-B1 runtime plan is C1, Fixed Task Benchmark And Cost-Per-Correct-Task Baseline. C1 does not broaden `contextProjection` or add a production NavNeuron service; it measures fixed task trajectories, provider/request cost, lifecycle state, tool usage, verification and negative optimization cases before authorizing another runtime intervention.

Minimum deterministic gate before production enablement:

- sufficient checkpoint omits prior raw literal evidence from the effective request;
- stale or unsupported checkpoint is rejected and does not replace history;
- a public material gap still keeps evidence active and permits fresh read/search tools under the existing tool policy;
- retained native tool turns still carry `reasoning_content`;
- ordinary runtime tools remain available when projection is enabled;
- runtime budgets, change-set enforcement, verification and approvals remain authoritative;
- telemetry reports stored, active and projected evidence separately from provider-request size.
- request-effective telemetry reports provider-bound prompt chars, budget delta and duplicated reasoning/assistant replay chars without storing prompt text.
- bounded prompt-diff coverage compares raw replay against projection for Native and JSON requests without calling a provider.
- bounded provider smoke reports raw versus projection usage, output/reasoning when available, latency and provenance without storing prompts or credentials.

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
- Repeated identical calls are bounded. Repeated confirmed workspace mutations are first returned as idempotent `ERR_ALREADY_APPLIED` observations so the model can recover and verify instead of mutating again; repeated non-productive calls still stop the run.
- Missing-file read failures suppress repeated reads until a later confirmed create, edit or rename destination establishes that path. Plans and failed writes do not invalidate the missing-path evidence; successful file contents containing error phrases do not create it. See the [counter diagnostic and live reread](../diagnostics/deepseek-2026-09-17.md#contador-e-releitura-apos-criacao-em-1809).
- Repeated invalid tool inputs are bounded.
- Runtime budgets are split by model turns, read operations, mutations, verification cycles, recoveries and repeated equivalent actions.
- Recoverable runtime/tool errors carry typed metadata codes such as `ERR_UNKNOWN_TOOL`, `ERR_TOOL_INPUT_INVALID`, `ERR_CHANGESET_REQUIRED`, `ERR_PATH_NOT_DECLARED`, `ERR_CHANGESET_MISMATCH`, `ERR_STALE_SHA`, `ERR_BUDGET_EXCEEDED` and `ERR_ALREADY_APPLIED`.
- Tool observations are size-limited and carry provenance.
- Cancellation uses the same `AbortSignal` through model calls, tool waits and approval waits.

## Autonomy

Supported presets:

- `Ask`: edits and risky actions require user approval.
- `Auto Edit`: safe edits can proceed within policy.
- `Plan Only`: the agent plans and inspects without writing.

These presets are policy inputs. They do not bypass workspace boundaries, destructive confirmations or command restrictions.

## Shadow Mode

Shadow Mode is a read-only draft workflow, not browser Shadow DOM. It uses the same model routing and context preparation as other response modes, but it never receives workspace write tools and never claims that files were applied to the workspace.

The current tutor contract (private version 0.1.9, superseding the separate-guide design in 0.1.7/0.1.8) teaches through comments in the actual artifacts:

- up to eight necessary artifacts; explicit single-file requests still govern scope;
- explanations beside modules, types, functions and important statements: purpose, inputs/outputs, decisions, connections, lifecycle and failures, using valid language comment/docstring syntax;
- essential/guided/deep selects comment detail, with guided as default; no mandatory conceptual sections, exercises, coverage worksheet or automatically generated Markdown guide;
- short integration/configuration notes in chat, retaining scoped snippets when existing dependency files cannot be read; formats without comments remain valid and receive necessary chat notes;
- named `nav-shadow://draft/current/<index>-<basename>` virtual documents for supplied artifacts only. Reruns update matching documents and invalidate obsolete content; requested Markdown artifacts remain supported;
- unsafe/duplicate paths, unfinished fences, more than eight files, code over 120,000 characters per file or 360,000 combined, and notes over 80,000 characters are rejected explicitly rather than clipped.

The local assessment checks optional self-reported missing code (`Pending`) and a conservative C++ declaration-only case. Manual external setup belongs in Guidance and does not itself trigger correction. Missing tutorial prose never triggers correction. `study_draft` means these limited structural checks passed; it does not verify semantic completeness, APIs, compilation, execution or comment quality. Explicit header-only requests remain legitimate. Chat discloses that Shadow did not compile or execute the drafts.

Correction progress and safe failure explanations distinguish provider errors, malformed delivery and omitted/renamed companions. Context-condenser fallback also carries a sanitized category. The earlier guide/coverage-tag contract is historical and no longer used.

Malformed or structurally partial responses receive at most one correction with the same provider and original scope. A usable original draft is kept and labeled partial if correction fails or drops an existing artifact. A still-partial correction is delivered as partial without further retries. Cancellation propagates. Markdown uses file fences with `file=relative/path.ext`; legacy JSON drafts remain readable.

Version-sensitive requests and explicit source URLs can trigger documentation retrieval when web access is enabled and approved. Known source targets and bounded discovery support more technologies; search candidates are fetched before their details count as page evidence. Requested and documented versions must remain distinct. Failed/disabled sources are surfaced, and existing web host restrictions and approvals still apply. See the [Shadow plan](../product/post-foundation-attack-plan.md#9-shadow-tutor-recovery-plan--2026-10-19) and [evaluation rubric](../diagnostics/performance-quality.md#shadow-tutor-evaluation--2026-10-19).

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

- optional id used as a capability token;
- summary of the intended software change;
- operations by intent: create, edit, rename, delete, command or verify;
- target paths or move pairs;
- reason for each operation;
- optional risk and verification notes.

This is intentionally generic. It is not a frontend, backend or mobile special case. The runtime checks that each workspace mutation matches the latest declared change set. If the model tries to write without a change set, or writes outside the declared operations, Nav returns a typed error observation and gives the model a chance to revise the plan. If invalid tool input repeats, the run is stopped instead of looping.

The latest change set is stored in the working set, run result, run history, context condenser evidence and ProjectMemory summary when useful.

When available, mutation tools may pass `changeSetId` back to the runtime. Nav validates it against the latest accepted change set. Existing models can omit the field, but a stale or mismatched value is rejected as `ERR_CHANGESET_MISMATCH`.

Existing write tools remain separate because they have different safety prompts and undo shapes, but they all emit common transactional `operations` metadata so higher layers can reason about create, edit, rename and delete uniformly.

When a model returns multiple textual JSON tool calls in one response, the native driver extracts balanced JSON objects and queues the resulting decisions one at a time. Runtime validation, permissions and change-set checks still run before every queued action. If an observation fails, remaining queued decisions are discarded so the model can react to the error.

Final answers are also checked against confirmed tool metadata. If a model applies only part of a workspace change set and tries to finish, the runtime returns the exact pending file operations as corrective context and continues within the existing step budget. A plan with no successful mutation keeps the existing fail-fast behavior.

The runtime contract is invariant-based, not sequence-based: `read -> plan -> patch -> verify` is guidance, while the enforced properties are valid scope, declared change set coverage, current SHA/preconditions, confirmed mutation evidence, verifier evidence and no illegal writes.

Every run also receives an `evaluation` object. `evaluation.compliance` is hard-pass/hard-fail for invariant violations. `evaluation.efficiency` scores redundant tool calls, recovery cycles, tool volume and model turns separately, so a correct but clumsy local model is not confused with an unsafe one.

## Planned File Subtask Orchestrator

The next structural layer is a bounded `SubtaskOrchestrator` for tasks that span several files or independent operations. Its purpose is to make compact local models reliable by reducing each inference to one coherent unit of work, not to create an unrestricted agent swarm.

The detailed contracts, context packet, lifecycle, budgets, invalidation and resume rules are specified in [`subtask-orchestration.md`](subtask-orchestration.md).

```text
user goal
  -> discovery: RepoMap + NavBrain + targeted reads
  -> root change set
  -> SubtaskOrchestrator builds AgentTaskGraph
       -> task A: primary file + required references
       -> task B: primary file + receipt from A
       -> task C: primary file + receipts from A/B
  -> each task runs through AgentRuntime with bounded tools and steps
  -> verify each completed task
  -> aggregate receipts, diff and verification
  -> final repository-level review and response
```

Proposed contracts:

- `AgentTaskGraph`: root goal, ordered tasks, dependencies and global verification intent;
- `AgentSubtask`: stable ID, primary path, operation, acceptance criteria, dependency IDs, context budget, step budget and allowed tools;
- `SubtaskReceipt`: status, changed paths, resulting SHA values, concise outcome, verification evidence, unresolved issues and undo actions;
- `SubtaskRunResult`: child runtime result plus its receipt and retry/correction state.

Execution rules:

- keep the current single runtime loop for focused one-file tasks;
- decompose when the change set spans multiple primary files, prompt size approaches budget or a broad patch repeatedly fails;
- give each child one primary file whenever possible, plus only the dependency snippets it needs;
- pass receipts and current SHA values between children instead of complete child transcripts;
- restrict child tools and workspace mutations to its declared operation;
- verify a child before unlocking dependent tasks;
- preserve one root approval/change set while still showing each concrete mutation to the existing permission policy;
- stop dependent tasks after a failed prerequisite and return a resumable aggregate result;
- merge undo actions in reverse completion order;
- cap retries, child steps and total orchestration work independently.

The first version should remain sequential. Parallel child execution is only safe after path ownership, dependency ordering, approvals and undo merging are proven deterministic.

Acceptance scenario:

- an 8K `qwen2.5-coder:7b` run updates an existing `index.html`, `styles.css` and `script.js` fixture;
- each file is handled as a bounded child task with no full-history replay;
- tests, diagnostics and diff verification pass;
- the aggregate response names every changed file;
- the run does not increase model context beyond 8192 or exceed the root work budget.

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

The review user context stays within 22,000 characters, including truncation markers. Goal, response, changed-file list and verifier sections have explicit caps; remaining space holds recent tool evidence, newest first. Inputs and observations are bounded individually. Recorded error/exit/timeout outcomes precede long text, and long observations retain their beginning and end so command echoes do not displace all output. Older entries that do not fit are explicitly omitted. This policy preserves recent failures as well as successes; absent metadata does not imply a successful exit, and missing evidence is not proof that execution never happened. It remains a partial view, not the full execution trace.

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
- read paths and SHA values, including repeated reads;
- verification status;
- review findings;
- metrics such as duration, tool calls, failures and loop prevention.

Completed run summaries are written to ProjectMemory when useful, so future tasks do not depend only on the current chat window.

For constrained local models, the runtime does not resend every observation forever. It keeps recent evidence, compacts older steps into receipts and lets the model page repository content back in through NavBrain and range reads. Models configured at 8K also skip the separate pre-explorer pass; discovery happens in the main loop where its observations can immediately drive the next action.

Fresh `workspace.readFile` and `workspace.readRange` results retain their contents even when the SHA matches a previous read. The runtime no longer replaces that content with a pointer to an older step: prompt compaction may already have removed the referenced evidence. The existing prompt limits and loop guards still apply. The historical `reusedReadObservations` metric remains compatible with saved runs, but no longer counts these reads as reused; a lower value does not mean fewer tool calls. See the [memory/retrieval diagnostic](../diagnostics/deepseek-2026-09-17.md#releitura-e-memoria-limitada-em-1809).

The completed activity receipt also exposes an inspectable run snapshot with change set, tools, files, commands, repository signals, verifier report, metrics and undo availability.

## E2E Evidence

Validated local flows:

- `qwen3-coder:30b` completed a real edit flow with `workspace.readFile -> workspace.applyPatch -> final`.
- `qwen3-coder:30b` completed the LAN CS2 landing page creation flow with `workspace.createFile` for `index.html`, `styles.css` and `script.js`, followed by `AgentVerifier`.
- `qwen2.5-coder:7b` at 8K context completed a focused read/plan/patch flow in about 42 seconds and recovered from partial creation to produce three landing-page files in about 87 seconds on an RTX 3050 6 GB.
- The same 7B model reached the 12-step limit on a broad three-file rewrite. This is the acceptance case for file-subtask orchestration, not a reason to increase context or loosen runtime limits.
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
- Concrete terminal commands are compared as executable and ordered arguments using the same literal parser as subtask completion evidence. Quoting may delimit an argument; its case, internal spaces and boundaries remain significant. Declaring only an executable does not permit extra arguments. Terminal approval policy is evaluated separately.
- Both `command` and `verify.command` declarations participate in the scope check for `terminal.run` and `tests.run`. A verification-only plan with concrete commands still restricts execution; a mixed plan does not hide its verification commands from the terminal.
- Workspace completion evidence survives consecutive revisions of the same identified change set while the operation remains declared with the same kind and path (or rename endpoints). New plan IDs reset that evidence; removed operations lose their confirmation, and failed writes never confirm completion. This is structural mutation evidence within one runtime run, not proof of functional acceptance or cross-run recovery.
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
