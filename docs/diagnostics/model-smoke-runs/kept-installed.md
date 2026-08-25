# Agent Ability Smoke Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Classify installed Ollama models on this machine for Nav chat, embedding and agent-loop suitability.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Request timeout: 60000ms
- Agent run timeout: 120000ms
- Installed models observed after Qwen 3.5 pull: gemma4:e2b, nomic-embed-text:latest, qwen3.5:4b

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `qwen3.5:4b` | PASS focused / partial landing / FAIL_AGENT subtasks | Keep as the best lightweight landing candidate so far; do not mark as strict subtask-approved. | Small edits and diagnostic landing experiments through Nav's agent loop. |
| `ministral-3:3b` | PASS focused / FAIL subtask | Keep as focused-agent candidate only; do not mark as subtask-approved. | Small edits through Nav's agent loop. |
| `ibm/granite4.1:3b` | PASS focused / FAIL subtask | Keep as focused-agent candidate only; do not mark as subtask-approved. | Small edits through Nav's agent loop. |
| `granite4:3b` | FAIL agent | Do not mark as `agent` for this PC without further prompt/runtime tuning. | General chat/instruction experiments, not Nav subtasks. |
| `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M` | FAIL native tool format | Do not mark as `agent` or `tool-use` through the current Ollama native-tools route. | Diagnostic candidate for a future xLAM-compatible function-calling driver/template. |
| `qwen2.5-coder:7b` | PASS focused / FAIL subtask | Keep as focused `agent` baseline, but do not treat as approved for current subtask E2E. | Small repository edits through Nav's agent loop. |
| `gemma4:e2b` | FAIL | Keep for chat/coder/context experiments, but do not mark as `agent` on this PC. | Compact chat or context-condensation experiments, depending on observed output quality. |
| `nomic-embed-text:latest` | PASS | Use as `embedding` only. Do not route chat or agent work to it. | Semantic embeddings for NavBrain and repository retrieval. |

## Details

### qwen3.5:4b

Recommendation: Keep as the best lightweight landing candidate so far; do not mark as strict subtask-approved.

Strongest use: Small edits and diagnostic landing experiments through Nav's agent loop.

2026-08-25 live E2E: `npm run test:agent:e2e` with `NAV_AGENT_E2E_MODELS='qwen3.5:4b'` passed the simple edit, failed multifile, and semantically completed landing with verification passed but failed the strict expected tool sequence assertion.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| manual chat smoke | PARTIAL | ~48s | Ended with `QWEN35 OK`, but first emitted a visible "Thinking Process" section. |
| simple live edit | PASS | 26.0s | Completed `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` with 1 approval. |
| multi-file subtask E2E | FAIL | n/a | 0/3 subtasks completed; stopped after 3 consecutive tool errors because `workspace.applyPatch` was outside the declared change set. |
| landing creation subtask E2E | PARTIAL | 347.8s | Runtime completed 4 bounded subtasks and verification passed, but the test failed because extra/repeated `workspace.planChanges` and `workspace.createFile` calls broke the expected sequence. |

### ministral-3:3b

Recommendation: Keep as focused-agent candidate only; do not mark as subtask-approved.

Strongest use: Small edits through Nav's agent loop.

2026-08-25 live E2E: `npm run test:agent:e2e` with `NAV_AGENT_E2E_MODELS='ministral-3:3b'` passed the simple edit and failed both subtask scenarios.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| manual chat smoke | PASS | ~60s | Returned `MINISTRAL3 OK`. |
| simple live edit | PASS | 18.6s | Completed `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` with 1 approval. |
| multi-file subtask E2E | FAIL | n/a | 0/3 subtasks completed; stopped after reaching the 4-step limit. |
| landing creation subtask E2E | FAIL | n/a | 2/4 subtasks completed; tried unavailable `workspace.createFile`. |

### ibm/granite4.1:3b

Recommendation: Keep as focused-agent candidate only; do not mark as subtask-approved.

Strongest use: Small edits through Nav's agent loop.

2026-08-25 live E2E: `npm run test:agent:e2e` with `NAV_AGENT_E2E_MODELS='ibm/granite4.1:3b'` passed the simple edit and failed both subtask scenarios.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| manual chat smoke | PASS | 19.7s | Returned `GRANITE41 OK`. |
| simple live edit | PASS | 14.9s | Completed `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` with 1 approval. |
| multi-file subtask E2E | FAIL | n/a | 0/3 subtasks completed; tried `index.html` at repository root and hit 3 consecutive tool errors. |
| landing creation subtask E2E | FAIL | n/a | 2/4 subtasks completed; verification rejected missing `script.js` creation evidence. |

### granite4:3b

Recommendation: Do not mark as `agent` for this PC without further prompt/runtime tuning.

Strongest use: General chat/instruction experiments, not Nav subtasks.

2026-08-25 live E2E: `npm run test:agent:e2e` with `NAV_AGENT_E2E_MODELS='granite4:3b'` failed all 3 scenarios after entering the Nav tool runtime.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| manual chat smoke | PASS | 21.5s | Returned `GRANITE4 OK`. |
| simple live edit | FAIL | 18.7s | Called `workspace.readFile`, `workspace.planChanges`, then repeated `workspace.applyPatch` until loop protection stopped it. |
| multi-file subtask E2E | FAIL | n/a | 0/3 subtasks completed; repeated the same tool call more than 2 times. |
| landing creation subtask E2E | FAIL | n/a | 1/4 subtasks completed; child hit the 8-step limit. |

### hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M

Recommendation: Do not mark as `agent` or `tool-use` through the current Ollama native-tools route.

Strongest use: Diagnostic candidate for a future xLAM-compatible function-calling driver/template.

2026-08-25 live E2E: `npm run test:agent:e2e` with `NAV_AGENT_E2E_MODELS='hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M'` failed all 3 scenarios before any Nav tool call. Ollama returned HTTP 500 with `The model produced output that does not match the expected peg-native format`.

| Scenario | Status | Time | Summary |
| --- | --- | ---: | --- |
| manual chat smoke | PARTIAL | 6.9s | The model answered in function-call shaped syntax rather than plain text. |
| simple live edit | FAIL | 5.7s | Provider failed before tool use with Ollama `peg-native` format error. |
| multi-file subtask E2E | FAIL | n/a | 0/3 subtasks completed; provider failed before tool use. |
| landing creation subtask E2E | FAIL | n/a | 0/4 subtasks completed; provider failed before tool use. |

<details><summary>live E2E detail</summary>

```text
Runtime status: failed
Tools: (none)
Failure: llama-server chat error: map[code:500 message:The model produced output that does not match the expected peg-native format type:server_error]
Result: 0 passing, 3 failing
```

</details>

### qwen2.5-coder:7b

Recommendation: Mark as focused `agent` and `tool-use` for this PC, but do not trust it for the current subtask E2E yet.

Strongest use: Small repository edits through Nav's agent loop.

2026-08-25 subtask retest: `npm run test:agent:e2e` with `NAV_AGENT_E2E_MODELS='qwen2.5-coder:7b,qwen2.5-coder:3b'` passed the simple 7B edit in 54.1s, but `qwen2.5-coder:7b` failed multi-file edit subtasks with 0/3 completed and failed LAN creation subtasks with 2/4 completed after repeating the same tool call. Keep it as focused-agent baseline, not subtask-approved.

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
