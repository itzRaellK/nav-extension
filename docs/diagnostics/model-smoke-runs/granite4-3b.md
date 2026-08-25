# Granite 4 3B Live E2E Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Record the first Nav live E2E run for `granite4:3b` through Ollama.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Model: `granite4:3b`
- Local size: 2.1 GB
- Context window: 8192
- Max output tokens: 2048
- E2E timeout: 240000ms

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `granite4:3b` | FAIL_AGENT | Do not mark as `agent` for this PC without further prompt/runtime tuning. | General chat/instruction experiments, not Nav subtasks. |

## Details

The model downloaded successfully with:

```powershell
ollama pull granite4:3b
```

Manual smoke:

```powershell
"Reply only with: GRANITE4 OK" | ollama run granite4:3b
```

The smoke completed in 21.5s and returned:

```text
GRANITE4 OK
```

Live E2E command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='granite4:3b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 0 passing, 3 failing.

| Scenario | Status | Summary |
| --- | --- | --- |
| simple edit | FAIL | Runtime/tool calling worked, but the model repeated `workspace.applyPatch` after `workspace.readFile -> workspace.planChanges -> workspace.applyPatch`. |
| multi-file edit subtasks | FAIL | 0/3 subtasks completed; stopped after repeating the same tool call more than 2 times. |
| LAN creation subtasks | FAIL | 1/4 subtasks completed; stopped after reaching the 8-step child limit. |

## Interpretation

This is a real agent-behavior failure, not a provider/runtime failure. Granite 4 3B can enter the Ollama native-tools path, but it does not currently maintain the Nav write/subtask contract.
