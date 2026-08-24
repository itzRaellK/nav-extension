# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:18:19.581Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, phi4-mini-reasoning:3.8b, qwen2.5-coder:7b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `phi4-mini-reasoning:3.8b` | FAIL | Do not use in Nav until the local model can answer a minimal chat prompt reliably. | General local chat/coder experimentation; require more evidence before agent routing. |

## Details

### phi4-mini-reasoning:3.8b

Recommendation: Do not use in Nav until the local model can answer a minimal chat prompt reliably.

Strongest use: General local chat/coder experimentation; require more evidence before agent routing.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | FAIL | 35.6s | Answered, but did not follow the exact small-output instruction. |
| agent-edit | SKIP | - | Skipped because the chat health check failed. |

<details><summary>chat detail</summary>

```text
<think>
Okay, let's see. The user wants me to solve a problem, but they haven't provided it yet.
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
