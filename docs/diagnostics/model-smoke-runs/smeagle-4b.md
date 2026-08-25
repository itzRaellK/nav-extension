# Smeagle 4B Live E2E Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Record the first Nav live E2E run for `hf.co/Hob-forge/smeagle-4b:Q4_K_M` through Ollama after the transactional runtime changes.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Model: `hf.co/Hob-forge/smeagle-4b:Q4_K_M`
- Local size: 2.8 GB
- Context window: 8192
- Max output tokens: 2048
- E2E timeout: 240000ms

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `hf.co/Hob-forge/smeagle-4b:Q4_K_M` | PASS focused / FAIL_AGENT subtasks | Keep as the strongest lightweight candidate from this batch, but do not mark as subtask-approved yet. | Focused single-file edits through Nav's native Ollama tool path. |

## Details

The model downloaded successfully with:

```powershell
ollama pull hf.co/Hob-forge/smeagle-4b:Q4_K_M
```

Live E2E command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='hf.co/Hob-forge/smeagle-4b:Q4_K_M'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 1 passing, 2 failing.

| Scenario | Status | Summary |
| --- | --- | --- |
| simple edit | PASS | Completed in 25.5s with `workspace.readFile -> workspace.planChanges -> workspace.applyPatch`, 1 approval, compliance passed and efficiency 100. |
| multi-file edit subtasks | FAIL | 0/3 subtasks completed; failed with `ERR_BUDGET_EXCEEDED` after recovery attempts reached limit 2. |
| LAN creation subtasks | FAIL | 0/4 subtasks completed; failed with `ERR_BUDGET_EXCEEDED` after recovery attempts reached limit 2. |

## Interpretation

This is not a runtime incompatibility. Smeagle entered the native Ollama tool path and completed a focused transactional edit cleanly. The failure is agent behavior under the stricter subtask runtime: it consumed recovery attempts before completing any subtask.

Retest ideas:

- increase only `maxRecoveries` for subtask E2E to measure whether it can recover without breaking compliance;
- capture the exact first recovery trigger in each subtask to see if tool error messages are still under-specified;
- compare directly against `qwen3.5:4b` under the same transactional runtime.
