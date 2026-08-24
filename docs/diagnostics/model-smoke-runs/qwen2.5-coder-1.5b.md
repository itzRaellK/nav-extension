# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:01:40.376Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, qwen2.5-coder:1.5b, qwen2.5-coder:7b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen2.5-coder:1.5b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Code suggestions, explanations, and focused single-file programming help. |

## Details

### qwen2.5-coder:1.5b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Code suggestions, explanations, and focused single-file programming help.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 2.7s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 6.6s | The model used the wrong tool sequence for the agent contract. |

<details><summary>chat detail</summary>

```text
OK
```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: completed
Tools: workspace.readFile, workspace.planChanges
Approvals: 0
Activities: 10
Final response: {"name": "workspace.applyPatch", "arguments": {"changes":[{"edits":[{"newText":"export const agentProbe = \"after-agent\";\n2: ","oldText":"export const agentProbe = \"before-agent\";\n2: ","replaceAll":false}],"expectedSha256":"3ef4e684d36c53545b07c0c3b8e0b96666c6a6ade57c21cb58633bda26b00e83","path":".nav-agent-smoke/qwen2.5-coder-1.5b-1787572893749-17268/fixture.ts"}],"risk":"low","summary":"Edit .nav-agent-smoke/qwen2.5-coder-1.5b-1787572893749-17268/fixture.ts","verification":["Edit .nav-age
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
