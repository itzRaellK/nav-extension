# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:10:52.091Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, qwen2.5-coder:7b, qwen3:4b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen3:4b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Coding/chat and planning; agent use depends heavily on model size and tool-call discipline. |

## Details

### qwen3:4b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Coding/chat and planning; agent use depends heavily on model size and tool-call discipline.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 72.3s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 120.0s | Agent edit exceeded the 120s practical run timeout. |

<details><summary>chat detail</summary>

```text
Hmm, the user just asked me to reply only with "OK". That's very straightforward. 

I notice they're
```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: canceled
Tools: (none)
Approvals: 0
Activities: 2
Final response: Agent run canceled.
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
