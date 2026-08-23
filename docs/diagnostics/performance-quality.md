# Performance And Quality Diagnostic

Status: diagnostic
Updated: 2026-08-22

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
- Resource coordination for local models and embeddings.
- Automated quality/performance matrix.
- Visual validation of the activity/status UI inside the Extension Development Host.
