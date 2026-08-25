# Ministral 3 3B Live E2E Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Record the first Nav live E2E run for `ministral-3:3b` through Ollama.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Model: `ministral-3:3b`
- Local size: 3.0 GB
- Context window: 8192
- Max output tokens: 2048
- E2E timeout: 240000ms

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `ministral-3:3b` | PASS focused / FAIL_AGENT subtasks | Keep as focused-agent candidate only; do not mark as subtask-approved. | Small edits through Nav's agent loop. |

## Details

The model downloaded successfully with:

```powershell
ollama pull ministral-3:3b
```

Manual smoke:

```powershell
"Reply only with: MINISTRAL3 OK" | ollama run ministral-3:3b
```

The smoke returned:

```text
MINISTRAL3 OK
```

Live E2E command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='ministral-3:3b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 1 passing, 2 failing.

| Scenario | Status | Summary |
| --- | --- | --- |
| simple edit | PASS | Completed in 18.6s with `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` and 1 approval. |
| multi-file edit subtasks | FAIL | 0/3 subtasks completed; stopped after reaching the 4-step limit. |
| LAN creation subtasks | FAIL | 2/4 subtasks completed; stopped after trying unavailable `workspace.createFile`. |

## Interpretation

This is a real agent-behavior failure, not a provider/runtime failure. Ministral 3 3B can enter the Ollama native-tools path and complete a focused write, but it does not currently maintain the Nav subtask/tool contract across broader multi-file tasks.
