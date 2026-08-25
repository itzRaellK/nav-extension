# Granite 4.1 3B Live E2E Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Record the first Nav live E2E run for `ibm/granite4.1:3b` through Ollama.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Model: `ibm/granite4.1:3b`
- Local size: 2.1 GB
- Context window: 8192
- Max output tokens: 2048
- E2E timeout: 240000ms

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `ibm/granite4.1:3b` | PASS focused / FAIL_AGENT subtasks | Keep as focused-agent candidate only; do not mark as subtask-approved. | Small edits through Nav's agent loop. |

## Details

The model downloaded successfully with:

```powershell
ollama pull ibm/granite4.1:3b
```

Manual smoke:

```powershell
"Reply only with: GRANITE41 OK" | ollama run ibm/granite4.1:3b
```

The smoke completed in 19.7s and returned:

```text
GRANITE41 OK
```

Live E2E command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='ibm/granite4.1:3b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 1 passing, 2 failing.

| Scenario | Status | Summary |
| --- | --- | --- |
| simple edit | PASS | Completed in 14.9s with `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` and 1 approval. |
| multi-file edit subtasks | FAIL | 0/3 subtasks completed; tried `index.html` at the repository root and stopped after 3 consecutive tool errors. |
| LAN creation subtasks | FAIL | 2/4 subtasks completed; verification rejected missing creation evidence for `script.js`. |

## Interpretation

Granite 4.1 3B is materially better than Granite 4 3B in the current Nav runtime. It is compatible with Ollama native tools and can complete a focused write. It is still not disciplined enough for the current subtask E2E because it loses scoped paths and can report incomplete write evidence.
