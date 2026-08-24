# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:13:22.550Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, phi4-mini:3.8b, qwen2.5-coder:7b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `phi4-mini:3.8b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | General local chat/coder experimentation; require more evidence before agent routing. |

## Details

### phi4-mini:3.8b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: General local chat/coder experimentation; require more evidence before agent routing.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 33.8s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 14.8s | The model did not make a usable tool call. |

<details><summary>chat detail</summary>

```text
OK
```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: completed
Tools: (none)
Approvals: 0
Activities: 2
Final response: workspace.readFile({
  "path": ".nav-agent-smoke/phi4-mini-3.8b-1787573587734-17528/fixture.ts"
})
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
