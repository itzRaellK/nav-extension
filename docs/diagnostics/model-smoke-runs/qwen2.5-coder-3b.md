# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:06:07.583Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, qwen2.5-coder:3b, qwen2.5-coder:7b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen2.5-coder:3b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Code suggestions, explanations, and focused single-file programming help. |

## Details

### qwen2.5-coder:3b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Code suggestions, explanations, and focused single-file programming help.

2026-08-25 subtask retest: `npm run test:agent:e2e` with `NAV_AGENT_E2E_MODELS='qwen2.5-coder:7b,qwen2.5-coder:3b'` confirmed this model still should not be marked as `agent`. It failed the simple edit with `max_steps`, failed multi-file edit subtasks after trying unavailable `workspace.createFile`, and failed LAN creation subtasks with `max_steps`.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 3.1s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 7.2s | The model used the wrong tool sequence for the agent contract. |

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
Final response: {"name": "workspace.planChanges", "arguments": {"summary": "Edit .nav-agent-smoke/qwen2.5-coder-3b-1787573160348-10408/fixture.ts", "operations": [{"kind": "edit", "path": ".nav-agent-smoke/qwen2.5-coder-3b-1787573160348-10408/fixture.ts", "reason": "Replace 'before-agent' with 'after-agent'", "edits": [{"oldText": "export const agentProbe = \"before-agent\";\n", "newText": "export const agentProbe = \"after-agent\";\n"}]}]}}
{"name": "workspace.applyPatch", "arguments": {"changes": [{"path": ".
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
