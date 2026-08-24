# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-24T11:33:05.293Z

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models: deepseek-ocr:3b, deepseek-ocr:latest, deepseek-r1:8b, deepseek-v4-flash:cloud, deepseek-v4-pro:cloud, gemma4:e2b, llama3.1:8b, nomic-embed-text:latest, north-mini-code-1.0:latest, qwen2.5-coder:7b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `deepseek-ocr:3b` | FAIL | Keep outside Nav agent routing; this is an OCR/document model, not a coding-agent candidate. | OCR and document/image text extraction, not Nav repository-agent work. |
| `deepseek-ocr:latest` | FAIL | Keep outside Nav agent routing; this is an OCR/document model, not a coding-agent candidate. | OCR and document/image text extraction, not Nav repository-agent work. |
| `deepseek-r1:8b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Reasoning-heavy answers when latency is acceptable; not reliable as a tool loop unless proven. |
| `deepseek-v4-flash:cloud` | FAIL | Unavailable through the current Ollama account. Do not route as a fallback unless the subscription/access issue is resolved. | Cloud-hosted coding/reasoning if the Ollama account has access. |
| `deepseek-v4-pro:cloud` | FAIL | Unavailable through the current Ollama account. Do not route as a fallback unless the subscription/access issue is resolved. | Cloud-hosted coding/reasoning if the Ollama account has access. |
| `gemma4:e2b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Compact chat or context-condensation experiments, depending on observed output quality. |
| `llama3.1:8b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | General chat, summarization, and lightweight reasoning. |
| `nomic-embed-text:latest` | PASS | Use as `embedding` only. Do not route chat or agent work to it. | Semantic embeddings for NavBrain and repository retrieval. |
| `north-mini-code-1.0:latest` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Code suggestions, explanations, and focused single-file programming help. |
| `qwen2.5-coder:7b` | PASS | Mark as `agent` and `tool-use` for this PC; keep live E2E evidence before trusting it for larger multifile work. | Small repository edits through Nav's agent loop. |

## Details

### deepseek-ocr:3b

Recommendation: Keep outside Nav agent routing; this is an OCR/document model, not a coding-agent candidate.

Strongest use: OCR and document/image text extraction, not Nav repository-agent work.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | FAIL | 15.4s | Answered, but did not follow the exact small-output instruction. |
| agent-edit | SKIP | - | Skipped because the chat health check failed. |

<details><summary>chat detail</summary>

```text
The following is a list of the most common errors that occur when using the <code class="code">$()</
```

</details>

### deepseek-ocr:latest

Recommendation: Keep outside Nav agent routing; this is an OCR/document model, not a coding-agent candidate.

Strongest use: OCR and document/image text extraction, not Nav repository-agent work.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | FAIL | 0.5s | Answered, but did not follow the exact small-output instruction. |
| agent-edit | SKIP | - | Skipped because the chat health check failed. |

<details><summary>chat detail</summary>

```text
The following is a list of the most common errors that can occur when using the <code class="code">$()
```

</details>

### deepseek-r1:8b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Reasoning-heavy answers when latency is acceptable; not reliable as a tool loop unless proven.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 43.8s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 120.0s | Agent edit exceeded the 120s practical run timeout. |

<details><summary>chat detail</summary>

```text
OK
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

### deepseek-v4-flash:cloud

Recommendation: Unavailable through the current Ollama account. Do not route as a fallback unless the subscription/access issue is resolved.

Strongest use: Cloud-hosted coding/reasoning if the Ollama account has access.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | FAIL | 0.3s | Chat request failed. |
| agent-edit | SKIP | - | Skipped because the chat health check failed. |

<details><summary>chat detail</summary>

```text
unknown: this model requires a subscription, upgrade for access: https://ollama.com/upgrade (ref: 7b2acb55-0363-46a0-999c-b9168da0b518)
status=403
```

</details>

### deepseek-v4-pro:cloud

Recommendation: Unavailable through the current Ollama account. Do not route as a fallback unless the subscription/access issue is resolved.

Strongest use: Cloud-hosted coding/reasoning if the Ollama account has access.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | FAIL | 0.2s | Chat request failed. |
| agent-edit | SKIP | - | Skipped because the chat health check failed. |

<details><summary>chat detail</summary>

```text
unknown: this model requires a subscription, upgrade for access: https://ollama.com/upgrade (ref: ef925c62-3e65-4d51-80b4-32595f17eac4)
status=403
```

</details>

### gemma4:e2b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Compact chat or context-condensation experiments, depending on observed output quality.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 13.3s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 10.5s | The run completed or advanced, but the expected file edit was not present. |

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
Final response: The requested edit has been attempted, but the operation failed during the `applyPatch` step with the error: "Before calling workspace.applyPatch, call workspace.planChanges with a change set that declares the intended create/edit/rename/delete operations, reasons, risk, and verification. Then retry workspace.applyPatch only for operations covered by that change set."

This indicates that the `planChanges` step was insufficient or the system requires a specific flow for applying patches. I will 
```

</details>

### llama3.1:8b

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: General chat, summarization, and lightweight reasoning.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 36.1s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 51.5s | The model used the wrong tool sequence for the agent contract. |

<details><summary>chat detail</summary>

```text
OK
```

</details>

<details><summary>agent-edit detail</summary>

```text
Runtime status: completed
Tools: workspace.readFile, workspace.readFile, workspace.planChanges
Approvals: 0
Activities: 14
Final response: {"name": "workspace.planChanges", "parameters": {"changes":[{"edit":{"isText":true,"newText":"export const agentProbe = \"after-agent\";","oldText":"export const agentProbe = \"before-agent\";"},"path":".nav-agent-smoke/llama3.1-8b-1787570830387-29392/fixture.ts"},"summary":"Edit fixture.ts to replace \"before-agent\" with \"after-agent\"."}}}
```

</details>

### nomic-embed-text:latest

Recommendation: Use as `embedding` only. Do not route chat or agent work to it.

Strongest use: Semantic embeddings for NavBrain and repository retrieval.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| embedding | PASS | 4.0s | Produced 1 embedding vector(s). |

### north-mini-code-1.0:latest

Recommendation: Keep for chat/coder/context experiments, but do not mark as `agent` on this PC.

Strongest use: Code suggestions, explanations, and focused single-file programming help.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 116.3s | Answered a minimal chat prompt. |
| agent-edit | FAIL | 120.3s | Agent edit exceeded the 120s practical run timeout. |

<details><summary>chat detail</summary>

```text
OK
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

### qwen2.5-coder:7b

Recommendation: Mark as `agent` and `tool-use` for this PC; keep live E2E evidence before trusting it for larger multifile work.

Strongest use: Small repository edits through Nav's agent loop.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| chat | PASS | 13.5s | Answered a minimal chat prompt. |
| agent-edit | PASS | 49.4s | Completed read -> plan -> patch with 0 approval(s). |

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
Final response: Final answer: The string "before-agent" has been successfully replaced with "after-agent" in the file .nav-agent-smoke/qwen2.5-coder-7b-1787571135900-29392/fixture.ts.
```

</details>

## How To Rerun

```powershell
$env:NAV_AGENT_SMOKE_MODELS='model-a,model-b' # optional; omit to test all installed Ollama models
$env:NAV_AGENT_SMOKE_TIMEOUT_MS='60000'
$env:NAV_AGENT_SMOKE_AGENT_RUN_TIMEOUT_MS='120000'
npm run test:agent:smoke
```
