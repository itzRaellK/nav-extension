# Performance And Quality Diagnostic

Status: diagnostic
Updated: 2026-09-19

## Purpose

Keep the performance and quality principles for Nav without duplicating the product roadmap.

## Principles

- Keep the critical path small.
- Skip retrieval and condensation when they add no value.
- Prefer provider capabilities over provider names.
- Separate cold start from warm execution.
- Measure runtime stages instead of guessing.
- Cache only when invalidation is explicit.
- Treat quality as reproducible scenarios, not vibes.

## Evaluation Protocol

Observed failures were reproduced, corrected and repeated until a bounded [formal reliability reference](#formal-reliability-reference) could be recorded. The [selective-context protocol](selective-context-experiment.md) now fixes tasks, repetitions, acceptance limits and stop rules. Provider-call and read telemetry required before the variants is implemented; the current priority is to version fixtures and implement A/B/C only in the experimental runner. No comparison has started.

Keep evaluation methods here and results in the existing diagnostic reports. For each investigation, record problem, evidence, cause, correction, regression coverage, rerun result and remaining limitations. Distinguish these validation layers:

| Layer | What it establishes | What it does not establish |
| --- | --- | --- |
| Deterministic regression tests | Covered runtime invariants and reproduced defects | Real model behavior or overall task success rate |
| Live diagnostic runner | Actual provider and tool execution in the recorded fixture | Chat UI, human approval waits or context pipelines omitted by that runner |
| External artifact checks | The specific output properties checked, including browser behavior and layout | That Nav's own verifier detects those properties |
| Interactive extension smoke | Behavior exercised through the installed extension | Reliability across untested tasks or models |

Before each live run, preserve the exact request, initial fixture, acceptance criteria, model/profile settings, role assignments, permissions and budgets. Record the source commit and dirty state; preserve a patch or source snapshot when running uncommitted code. Record model identity as reported by the provider and note when a fixed backend revision is unavailable. Keep secrets out of artifacts.

After each attempt, retain the run ID, outcome, duration and timing boundary, tool calls and failures, corrections, continuations and validation results. Record tokens and cost only when available, identifying estimates. Preserve failed attempts as well as successes. Model-declared completion, runner acceptance and independently verified task correctness are separate outcomes.

For comparisons, predefine tasks, repetitions and success criteria; hold the model/configuration and starting state constant and disclose differences. Include failed attempts in cost per correct task. Do not infer a speedup from runs whose plans or checks differ. Report missing measurements rather than substituting zero.

Raw artifacts under `artifacts/` are local and ignored by Git. A documented path identifies local evidence, not a public download. Record which reproduction steps are checked in and which helpers or source snapshots are unavailable. Before publishing a case with downloadable evidence, preserve a reviewed, secret-free evidence bundle and link it explicitly.

Current examples: [Aurora Coffee](deepseek-2026-09-17.md#estudo-de-caso-aurora-coffee) records reproduced failures, fixes and validation limits. The [three-run contract migration batch](deepseek-2026-09-17.md#tres-repeticoes-na-mesma-revisao-em-1809) predeclared its repetitions and acceptance criteria, checked source/build and fixture identity, and reported task acceptance separately from reviewer findings. It provides an initial repeated reference for one scenario, not general reliability, token/cost comparisons or a full interactive evaluation.

The [counter correction batch and follow-up](deepseek-2026-09-17.md#correcao-localizada-do-contador-em-1809) add a localized UI defect, browser checks and positive/negative controls for the evaluator. Three attempts passed functional acceptance while exposing an operation-classification defect; after its fix, a separate rerun passed acceptance but introduced redundant code flagged by review. Preserve both outcomes: functional checks do not establish minimal mutations or absence of quality defects, and external browser validation does not prove that the agent verified the rendered UI itself.

## Formal Reliability Reference

Established on **2026-09-19** as the entry gate for designing the selective-context experiment:

- the current checkout passes 380 deterministic tests, types, lint and build;
- the fixed-revision four-file contract batch completed 3/3 attempts with 6/6 tests and 9/9 external checks in each;
- the localized counter batch completed 3/3 functional attempts through two child runs, with 3/3 tests and 29/29 external browser checks in each;
- the isolated installed-VSIX smoke completed an approved Ollama edit, receipt inspection, ProjectMemory persistence and exact undo.

This reference accepts only predeclared attempts, unchanged fixture/configuration within a batch, no manual repair, preserved failures and independent acceptance evidence. It deliberately retains the counter batch's non-minimal mutations and review limitations.

It does **not** establish general reliability, context-policy efficiency, token or cost improvement, DeepSeek/Ollama equivalence or an A/B/C result. The historic live batches and current checkout are different revisions. The future experiment must therefore measure Variant A again beside B and C under one fixed revision and common tasks. The detailed boundary is recorded in the [architecture and evolution plan](../arquitetura-e-evolucao.md#referência-formal-de-confiabilidade).

## Target Flows

Short chat:

```text
message -> intent -> provider -> response
```

Repo question:

```text
message -> intent -> NavBrain or attachments -> optional condenser -> provider -> response
```

Agent task:

```text
goal -> context -> model decision -> tool -> observation -> validation -> final answer
```

## Provider Capabilities

The provider contract should expose behavior through normalized capabilities:

- streaming;
- native tools;
- structured output;
- usage metrics;
- warmup;
- cancellation.

The orchestrator can use the best available capability and keep fallbacks. The UI should not call Ollama, NVIDIA or any cloud service directly.

## Metrics

Each conversation or agent run should record:

- `runId`;
- status;
- total duration;
- routing time;
- retrieval time;
- attachment collection time;
- context time;
- inference or agent time;
- verification time when applicable;
- provider and model;
- workflow and mode;
- context strategy and reason;
- NavBrain usage;
- tool count;
- approval waits;
- command/test result summaries.

## Quality Matrix

Minimum scenarios:

- short greeting;
- general chat without repo context;
- question about a file or symbol;
- long conversation with corrected instruction;
- agent read-only run;
- agent edit with approval;
- agent create-file task;
- verification after edit;
- local cold and warm model paths;
- remote provider path;
- condenser failure fallback;
- native tool fallback to JSON protocol.

## Implemented

- Context skip policy for short turns.
- Background context rollup.
- Fingerprint cache for condensation.
- NavBrain gate for repo intent.
- Live indexing and stale-vector fallback.
- Runtime metrics and performance trace.
- AgentVerifier stage after edits.
- Transient activity/status UI outside the main chat history.

## Shadow Tutor Evaluation — 2026-10-19

The Shadow recovery work has deterministic transport/structure fixtures across C++ companions, a component, an HTTP-oriented example and SQL. These fixtures check preservation and delivery only. They are not live model responses, Unreal build evidence, pedagogical scores or a replacement for the following operator evaluation.

Fixed manual reference requests:

| Case | Request and expected scope | Important rejection |
| --- | --- | --- |
| C++/Unreal | Repeat the reported RogueCharacter request for Unreal 5.6: WASD, mouse, Shift, Space and Ctrl. Ask for guided/deep explanation. Expect declaration plus implementation, explicit view/Ctrl assumptions and required project/editor configuration or scoped integration snippets. | A header alone must not be advertised as a complete movement system. No version compatibility claim without version-matched evidence. |
| Component | Request only one typed reusable button component, with disabled behavior and an accessible label, no CSS framework or demo page. | Do not expand explicit single-file scope or merely name a state without implementing it. |
| HTTP API | Request an endpoint in the learner's chosen stack, with input validation, missing-resource behavior and examples of successful/failed requests. | Do not treat unexecuted examples as successful tests or teach unsafe hardcoded credentials. |
| Database | Request a two-account transfer transaction for an explicitly chosen database/version, explaining atomicity, rollback, concurrency and failure verification. | Do not claim multi-statement code is atomic without a transaction or imply a generic SQL dialect is version-verified. |

For each response, record model/profile, depth, request, number of calls (including repair), duration, delivered files, warnings, sources actually fetched and any output-budget limitation. Do not copy credentials, raw reasoning or private workspace content into committed reports. Choose enabled provider profiles explicitly before running a paid comparison. Keep original and revised prompts/output conditions comparable.

Score each dimension 0 (absent/wrong), 1 (partial) or 2 (satisfactory): behavioral completeness, technical correctness, conceptual explanation and connections, integration/validation usability, evidence/assumption honesty. Record concrete examples for each score rather than inferring quality from response length or comment count. Review the explanations in the code itself: responsibilities, input/output contracts, important types and parameters, rationale, connections and failure handling. Comment density is not a score. Necessary setup notes should stay concise in chat; unsolicited study guides, exercises and auxiliary Markdown artifacts violate the current delivery contract.

Hard failures: workspace writes, silently lost/truncated companion code or teaching text, false claims of executed verification, invented source citations, or presenting a known partial system as complete. An accurate partial delivery is distinguishable from a complete study and must list remaining work. A structural `study_draft` label is never a semantic pass.

Current boundary: deterministic checks and private packaging can close the implementation gate. The operator's new RogueCharacter run and a cross-technology live evaluation remain separate, pending evidence; no new success-rate or learning-quality claim follows from fixture tests.

## Open Diagnostic Work

- p50/p95 aggregation.
- TTFT after streaming support.
- Provider warmup policy.
- Continue measuring resource coordination for local models and embeddings; agent retrieval queries and the default context condenser now release Ollama residency before the executor needs VRAM.
- A live RTX 3050 6 GB run with `qwen2.5-coder:7b`, `num_ctx: 8192` and 2K output reserve allocated about 5.4 GB, placed 79% of the model on GPU, completed a focused edit in about 42 seconds and a three-file greenfield task in about 87 seconds. A broad three-file rewrite reached the 12-step limit; decompose that class of task by file instead of increasing context or step limits.
- Automated quality/performance matrix.
- Visual validation of the activity/status UI inside the Extension Development Host.
