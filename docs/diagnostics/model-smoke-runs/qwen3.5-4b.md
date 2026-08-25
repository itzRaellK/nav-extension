# Qwen 3.5 4B Live E2E Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Record the first Nav live E2E run for `qwen3.5:4b` through Ollama.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Model: `qwen3.5:4b`
- Local size: 3.4 GB
- Context window: 8192
- Max output tokens: 2048
- E2E timeout: 240000ms

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen3.5:4b` | PASS focused / partial landing / FAIL_AGENT subtasks | Keep as the best lightweight landing candidate so far; do not mark as strict subtask-approved. | Small edits and diagnostic landing experiments through Nav's agent loop. |

## Details

The model downloaded successfully with:

```powershell
ollama pull qwen3.5:4b
```

Manual smoke:

```powershell
"Reply only with: QWEN35 OK" | ollama run qwen3.5:4b
```

The smoke ended with:

```text
QWEN35 OK
```

But it first emitted a visible "Thinking Process" section, so exact-output chat compliance is only partial unless a future route suppresses thinking.

Live E2E command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='qwen3.5:4b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 1 passing, 2 failing.

| Scenario | Status | Summary |
| --- | --- | --- |
| simple edit | PASS | Completed in 26.0s with `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` and 1 approval. |
| multi-file edit subtasks | FAIL | 0/3 subtasks completed; stopped after 3 consecutive tool errors because `workspace.applyPatch` was outside the declared change set for `index.html`. |
| LAN creation subtasks | PARTIAL | Runtime completed 4 bounded subtasks and verification passed in 347.8s, but the test failed because the tool call sequence had extra/repeated `workspace.planChanges` and `workspace.createFile` calls. |

## Interpretation

This is not a provider/runtime failure. Qwen 3.5 4B can enter Ollama native tools and complete focused edits. It came closest among the lightweight local models on landing creation, but it still does not satisfy Nav's strict subtask/tool discipline because it can drift from the declared change set and repeat tools beyond the expected sequence.
