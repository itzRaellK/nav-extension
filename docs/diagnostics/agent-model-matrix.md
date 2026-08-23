# Agent Model Matrix Diagnostic

Status: diagnostic
Updated: 2026-08-22

## Purpose

Record practical evidence about which configured models completed a short agent task. This is not a universal benchmark.

## Scenario

Each model received the same workspace task:

```text
read fixture
  -> observe SHA-256
  -> propose workspace.applyPatch
  -> receive approval
  -> write file
  -> final response
```

The original test used production `OllamaProvider`, `JsonAgentTurnDriver`, `AgentRuntime` and real tools. Later retests used native tool calling.

## Results

| Model | Runtime | Result | Notes |
| --- | --- | --- | --- |
| `qwen2.5-coder:7b` | Ollama local | Passed | Completed read, SHA check, approval, patch and final response. |
| `qwen3-coder:30b` | Ollama local | Passed | Completed real edit E2E and LAN CS2 landing page creation E2E. |
| `llama3.1:8b` | Ollama local | Failed | Repeated patch calls; runtime loop protection contained it. |
| `deepseek-r1:8b` | Ollama local | Failed | Timed out before useful tool use in the measured environment. |
| `gemma4:e2b` | Ollama local | Failed as agent | Good context condenser candidate, not an agent model. |
| `north-mini-code-1.0` | Ollama local | Failed | Timed out before first useful tool call. |
| `deepseek-v4-flash:cloud` | Ollama Cloud | Unavailable | Required subscription in the tested account. |
| `deepseek-v4-pro:cloud` | Ollama Cloud | Unavailable | Required subscription in the tested account. |
| `nvidia/nemotron-3-ultra-550b-a55b` | NVIDIA | Passed read-only | Used native `workspace.readFile` through the extension. |
| `minimaxai/minimax-m3` | NVIDIA | Failed | Credential worked, but endpoint returned `429 Too Many Requests` before tool use. |
| `nvidia/nemotron-3-super-120b-a12b` | NVIDIA | Passed write E2E | Completed `workspace.readFile -> workspace.applyPatch -> final` in 15.6s with one approval. |

## Findings

- Capability labels are necessary but not sufficient; the runtime must observe actual tool use.
- Local coding models can work when the prompt, tool schemas and loop boundaries are strict.
- Native tool calling improved reliability and latency compared with text-only JSON protocol.
- The runtime correctly rejected repeated or false progress.
- Cloud models need account/access validation before being treated as fallback.

## Reproduction

`NAV_AGENT_E2E_*` is the environment variable namespace for live agent E2E runs.

Local live E2E with the default Ollama provider:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODEL='qwen3-coder:30b'
npm run test:agent:e2e
```

Explicit model matrix:

```powershell
$env:NAV_AGENT_E2E_MODELS='qwen2.5-coder:7b,llama3.1:8b'; npm run test:agent:e2e
```

NVIDIA cloud write-capable run:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='nvidia'
$env:NAV_AGENT_E2E_MODEL='nvidia/nemotron-3-super-120b-a12b'
npm run test:agent:e2e:cloud
```

When this command runs inside an extension test host that can see the extension's `provider.nvidia.apiKey` secret, the E2E delegates provider calls back through the extension and does not need the key in an environment variable. The legacy `nvidia.apiKey` secret is still read as a fallback. If the test host cannot see either SecretStorage entry, set `$env:NAV_AGENT_E2E_NVIDIA_API_KEY='<key>'` or `$env:NVIDIA_API_KEY='<key>'`.

NVIDIA cloud run through the extension's saved secret only:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='nvidia'
$env:NAV_AGENT_E2E_MODEL='nvidia/nemotron-3-super-120b-a12b'
Remove-Item Env:NAV_AGENT_E2E_NVIDIA_API_KEY -ErrorAction SilentlyContinue
Remove-Item Env:NVIDIA_API_KEY -ErrorAction SilentlyContinue
npm run test:agent:e2e:cloud
```

OpenAI-compatible cloud write-capable run:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='openai-compatible'
$env:NAV_AGENT_E2E_ENDPOINT='https://example.com/v1'
$env:NAV_AGENT_E2E_API_KEY='<key>'
$env:NAV_AGENT_E2E_MODEL='model-id'
npm run test:agent:e2e:cloud
```

Expected skip/failure behavior:

- Missing Ollama model: skip with installed model list.
- Missing cloud key or endpoint: skip with the missing setup hint.
- Provider `429`: fail with the provider rate-limit message and structured failure metadata; do not continue into secondary artifact reads.
- Early model/provider failure: cleanup ignores already-missing temporary directories and preserves the original failure.

Failures from one model should not hide results from the remaining matrix cases.
