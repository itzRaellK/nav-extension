# RefinedToolCallV5 3B Live E2E Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Record the first Nav live E2E run for `hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K` through Ollama after the transactional runtime changes.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Model: `hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K`
- Local size: 2.5 GB
- Context window: 8192
- Max output tokens: 2048
- E2E timeout: 240000ms

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K` | FAIL_AGENT | Do not mark as `agent` or `tool-use` in the current Ollama native-tools route. | Diagnostic candidate for a Hermes/non-native tool envelope path. |

## Details

The model downloaded successfully with:

```powershell
ollama pull hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K
```

Live E2E command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 0 passing, 3 failing.

| Scenario | Status | Summary |
| --- | --- | --- |
| simple edit | FAIL | Runtime reported `completed`, but only `workspace.readFile -> workspace.readFile` ran; no `planChanges`, no `applyPatch`, no mutation. Efficiency was 92 with 1 redundant call. |
| multi-file edit subtasks | FAIL | 0/3 subtasks completed; failed with `ERR_BUDGET_EXCEEDED` after recovery attempts reached limit 1. |
| LAN creation subtasks | FAIL | 0/4 subtasks completed; failed with `ERR_BUDGET_EXCEEDED` after recovery attempts reached limit 1. |

## Interpretation

The current Ollama native-tools route can talk to the model, so this is not `FAIL_RUNTIME`. The model did not perform the required transactional mutation and then failed the subtask scenarios through recovery budget exhaustion.

Because this model is advertised around Hermes-style tool envelopes, a fair future diagnostic may need a non-native route that lets Nav receive and normalize raw `<tool_call>` output. In the current native path, it is not an approved agent model.
