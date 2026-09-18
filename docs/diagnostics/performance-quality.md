# Performance And Quality Diagnostic

Status: diagnostic
Updated: 2026-09-18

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

Current priority: reproduce an observed failure, identify the first deviation supported by evidence, add regression coverage, fix that cause and repeat the scenario. Selective-context experiments remain a [future proposal](../arquitetura-e-evolucao.md); one successful run is not a stable reliability baseline.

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

## Open Diagnostic Work

- p50/p95 aggregation.
- TTFT after streaming support.
- Provider warmup policy.
- Continue measuring resource coordination for local models and embeddings; agent retrieval queries and the default context condenser now release Ollama residency before the executor needs VRAM.
- A live RTX 3050 6 GB run with `qwen2.5-coder:7b`, `num_ctx: 8192` and 2K output reserve allocated about 5.4 GB, placed 79% of the model on GPU, completed a focused edit in about 42 seconds and a three-file greenfield task in about 87 seconds. A broad three-file rewrite reached the 12-step limit; decompose that class of task by file instead of increasing context or step limits.
- Automated quality/performance matrix.
- Visual validation of the activity/status UI inside the Extension Development Host.
