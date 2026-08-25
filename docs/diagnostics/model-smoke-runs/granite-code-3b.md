# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-25T18:10:51.020Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, granite-code:3b, nomic-embed-text:latest

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `granite-code:3b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Code suggestions, explanations, and focused single-file programming help. |

## Details

### granite-code:3b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Code suggestions, explanations, and focused single-file programming help.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 10.7s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 9.8s | The model used the wrong tool sequence for the agent contract. |

<details><summary>chat detail</summary>

```text
OK

```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: completed
Tools: workspace.readFile
Approvals: 0
Activities: 6
Final response: The next action for this agent state is to call workspace.readFile with the path .nav-agent-smoke/granite-code-3b-1787681441175-9692/fixture.ts to read the file content.
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
