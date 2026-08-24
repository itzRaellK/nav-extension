# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:00:45.054Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: deepseek-coder:1.3b, gemma4:e2b, nomic-embed-text:latest, qwen2.5-coder:7b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `deepseek-coder:1.3b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Code suggestions, explanations, and focused single-file programming help. |

## Details

### deepseek-coder:1.3b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Code suggestions, explanations, and focused single-file programming help.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 8.5s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 15.6s | The model did not make a usable tool call. |

<details><summary>chat detail</summary>

```text
OK

```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: failed
Tools: (none)
Approvals: 0
Activities: 2
Failure: {"source":"runtime","message":"Agent response contains invalid JSON."}
Final response: Agent response contains invalid JSON.
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
