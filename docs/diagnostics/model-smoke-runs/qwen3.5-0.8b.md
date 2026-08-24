# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:03:09.063Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, qwen2.5-coder:7b, qwen3.5:0.8b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen3.5:0.8b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Coding/chat and planning; agent use depends heavily on model size and tool-call discipline. |

## Details

### qwen3.5:0.8b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Coding/chat and planning; agent use depends heavily on model size and tool-call discipline.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 18.6s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 16.7s | Loop protection stopped repeated identical tool calls. |

<details><summary>chat detail</summary>

```text
OK
```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: failed
Tools: workspace.readFile, workspace.planChanges, workspace.applyPatch, workspace.applyPatch
Approvals: 0
Activities: 18
Final response: Agent stopped after repeating the same tool call more than 2 times.
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
