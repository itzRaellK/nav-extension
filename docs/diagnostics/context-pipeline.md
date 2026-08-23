# Context Pipeline Diagnostic

Status: diagnostic
Updated: 2026-08-23

## Purpose

Record the local measurements that shaped the current context pipeline. These numbers are evidence from one environment, not universal model rankings.

## Environment

- GPU: NVIDIA GeForce RTX 3050, 6 GB VRAM.
- Runtime: Ollama.
- Embedding model under test: `nomic-embed-text`, now represented as an Ollama model profile with capability `embedding`.
- Initial condenser under test: `qwen2.5-coder:7b`.
- Comparative prompt: about 200 input tokens, JSON output, `think: false`, no streaming, 512 output tokens.

## Measurements

| Model or stage | Cold | Warm | Structural result |
| --- | ---: | ---: | --- |
| `nomic-embed-text` | 8.82 s | 73-106 ms | 768d vector |
| `gemma4:e2b` | 16.37 s | 1.61-1.76 s | 3/3 valid JSON outputs |
| `qwen2.5-coder:7b` | 32.53 s | 23.8-29.1 s | 2/2 valid JSON outputs |
| `llama3.1:8b` | 77.63 s | 49.86 s | not fully evaluated |
| `deepseek-r1:8b` | inconclusive | inconclusive | interrupted after about 3 min |

## Conclusions

- `gemma4:e2b` is the recommended local preset for capability `context` in this environment.
- `nomic-embed-text` is the measured local preset for capability `embedding` in this environment.
- `qwen2.5-coder:7b` is too expensive as a routine condenser on this hardware.
- NavBrain retrieval should not run for casual messages.
- Condensation should not run while recent literal history is enough.
- Lexical fallback is necessary when semantic embeddings are stale or unavailable.
- Cold and warm timings must be tracked separately.

## Changes Implemented From This Diagnostic

- Deterministic NavBrain gate for repo intent.
- Automatic NavBrain bootstrap.
- Live indexing with debounce.
- Immediate vector invalidation after lexical changes.
- Lexical fallback while embeddings are missing or stale.
- Scheduled vector rebuild after idle time.
- In-memory per-workspace cache with idle TTL.
- Explicit workspace attachments as context evidence.
- Context condenser skip policy for short/simple turns.
- Background rollup with cancellation and fingerprint cache.
- Stage metrics for routing, retrieval, attachments, context and inference/agent.

## Remaining Diagnostic Work

- Aggregate p50/p95 metrics.
- Time-to-first-token once streaming exists.
- Hardware comparison across CPU-only, small GPU and larger GPU setups.
- Fidelity checks for condensed references and source IDs.

Related plan: [`performance-quality.md`](performance-quality.md).
