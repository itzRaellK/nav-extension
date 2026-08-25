# xLAM-2-3B-fc-r Live E2E Diagnostic

Status: diagnostic
Updated: 2026-08-25

## Purpose

Record the first Nav live E2E run for Salesforce `xLAM-2-3B-fc-r` through Ollama.

## Environment

- Provider: Ollama
- Endpoint: http://localhost:11434
- Model: `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M`
- Local size: 1.9 GB
- Context window: 8192
- Max output tokens: 2048
- E2E timeout: 240000ms

## Summary

| Model | Result | Recommendation | Strongest Use |
| --- | --- | --- | --- |
| `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M` | FAIL native tool format | Do not mark as `agent` or `tool-use` in the current Ollama native-tools route. | Diagnostic candidate for a future xLAM-compatible function-calling driver/template. |

## Details

The model downloaded successfully with:

```powershell
ollama pull hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M
```

Manual smoke:

```powershell
"Reply only with: XLAM OK" | ollama run hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M
```

The smoke completed in 6.9s, but the model emitted a function-call shaped answer instead of plain text:

```text
{"name": "XLAM OK", "arguments": {}}
```

Live E2E command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 0 passing, 3 failing.

| Scenario | Status | Summary |
| --- | --- | --- |
| simple edit | FAIL | Provider failed before tool use. |
| multi-file edit subtasks | FAIL | 0/3 subtasks completed; provider failed before tool use. |
| LAN creation subtasks | FAIL | 0/4 subtasks completed; provider failed before tool use. |

Failure:

```text
llama-server chat error: map[code:500 message:The model produced output that does not match the expected peg-native format type:server_error]
```

Retest after the transactional runtime and `AgentDecisionInterpreter` XML/Hermes normalization produced the same result: 0 passing, 3 failing. The failure still occurs inside Ollama native tool parsing before Nav receives assistant content, so the textual normalizer cannot inspect or repair this output.

## Interpretation

This does not prove the model lacks agent skill. It proves the current Nav + Ollama native-tools path cannot evaluate it yet. The failure happens before Nav receives any usable tool call, so it is a provider/tool-format compatibility failure.

Retest only after one of these exists:

- an xLAM-compatible Modelfile/template for Ollama native tools;
- a provider option that marks this profile as non-native-tools and routes it through `JsonAgentTurnDriver`;
- fallback logic that treats this Ollama `peg-native` parser error as native-tool incompatibility.
