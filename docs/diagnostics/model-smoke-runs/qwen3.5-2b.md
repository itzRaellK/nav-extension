# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:15:49.579Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, qwen2.5-coder:7b, qwen3.5:2b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen3.5:2b` | PASS | Mark as `agent` and `tool-use` for this PC; keep live E2E evidence before trusting it for larger multifile work. | Small repository edits through Nav's agent loop. |

## Details

### qwen3.5:2b

Recommendation: Mark as `agent` and `tool-use` for this PC; keep live E2E evidence before trusting it for larger multifile work.

Strongest use: Small repository edits through Nav's agent loop.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 10.1s | Answered a minimal chat prompt. |
| agent-edit | PASS | 28.6s | Completed read -> plan -> patch with 0 approval(s). |

<details><summary>chat detail</summary>

```text
OK
```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: completed
Tools: workspace.readFile, workspace.planChanges, workspace.applyPatch
Approvals: 0
Activities: 15
Final response: The edit has been confirmed successfully. The file `.nav-agent-smoke/qwen3.5-2b-1787573720931-23616/fixture.ts` has been updated, replacing `"before-agent"` with `"after-agent"`.
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
