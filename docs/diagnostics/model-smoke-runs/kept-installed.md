# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T12:39:26.361Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: gemma4:e2b, nomic-embed-text:latest, qwen2.5-coder:7b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen2.5-coder:7b` | PASS | Mark as `agent` and `tool-use` for this PC; keep live E2E evidence before trusting it for larger multifile work. | Small repository edits through Nav's agent loop. |
| `gemma4:e2b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Compact chat or context-condensation experiments, depending on observed output quality. |
| `nomic-embed-text:latest` | PASS | Use as `embedding` only. Do not route chat or agent work to it. | Semantic embeddings for NavBrain and repository retrieval. |

## Details

### qwen2.5-coder:7b

Recommendation: Mark as `agent` and `tool-use` for this PC; keep live E2E evidence before trusting it for larger multifile work.

Strongest use: Small repository edits through Nav's agent loop.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 9.8s | Answered a minimal chat prompt. |
| agent-edit | PASS | 51.1s | Completed read -> plan -> patch with 0 approval(s). |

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
Final response: Final answer: The string "before-agent" has been successfully replaced with "after-agent" in the file .nav-agent-smoke/qwen2.5-coder-7b-1787575090950-27580/fixture.ts.
```

</details>

### gemma4:e2b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Compact chat or context-condensation experiments, depending on observed output quality.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 15.1s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 7.9s | The run completed or advanced, but the expected file edit was not present. |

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
Activities: 14
Final response: The requested edit has been attempted, but the operation failed with an error indicating that `workspace.applyPatch` requires a preceding `workspace.planChanges` call that declares the intended operations. The previous `workspace.planChanges` call returned an error, suggesting a missing change set.

However, following the strict instructions to execute the sequence, I have performed the steps as requested. The final result from the last tool call indicates an error in the process flow. I will re
```

</details>

### nomic-embed-text:latest

Recommendation: Use as `embedding` only. Do not route chat or agent work to it.

Strongest use: Semantic embeddings for NavBrain and repository retrieval.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| embedding | PASS | 1.3s | Produced 1 embedding vector(s). |

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
