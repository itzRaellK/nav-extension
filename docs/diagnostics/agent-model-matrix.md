# Agent Model Matrix Diagnostic

Status: diagnostic
Updated: 2026-08-24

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

## Capability Semantics

Capabilities describe which jobs Nav may assign to a model. They are not model-name checks.

| Capability | Meaning in Nav | Routing behavior |
| --- | --- | --- |
| `chat` | General assistant responses. | Direct response capability for chat intent and fallback when no specialized response model matches. |
| `coder` | Code generation, debugging and implementation guidance. | Direct response capability for coder intent. |
| `agent` | Full repository agent loop: plan, call tools, read/write files, verify, review and summarize. | Direct response capability for agent intent. |
| `review` | Code review, risk analysis and debugging pass. | Direct response capability for review intent. |
| `reasoning` | Strong planning, analysis and multi-step reasoning. | Used as a quality signal for orchestration/model ordering; not a standalone user workflow today. |
| `tool-use` | Model is expected to follow tool-call contracts reliably, either native tools or Nav's JSON tool protocol. | Can satisfy agent intent when `agent` is not present, and helps orchestration prefer tool-capable models. |
| `vision` | Model can reason over images/screenshots when that input path is available. | Metadata/reserved capability today; no dedicated vision workflow is routed yet. |
| `context` | Context condenser model. It rewrites conversation/repository evidence into compact continuity. | Selected by the context pipeline, not by normal chat/agent routing. |
| `embedding` | Embedding model for NavBrain semantic vectors. | Selected by NavBrain embedding profile logic, not by normal chat/agent routing. |

Current response routing handles `chat`, `coder`, `agent` and `review`. `context` and `embedding` are selected by their dedicated subsystems. `reasoning`, `tool-use` and `vision` should still be recorded because they affect model choice, future workflows and operator understanding.

## Results

| Model | Runtime | Result | Notes |
| --- | --- | --- | --- |
| `qwen2.5-coder:3b` | Ollama local | Failed agent E2E | Failed the simple edit and multifile scenarios by returning JSON tool calls as final text or stopping after repeated planning. Keep as `chat`/`coder`, not `agent`, unless future prompts/drivers improve it. |
| `qwen3:4b-instruct` | Ollama local | Partial / experimental | Passed simple edit E2E with `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` in 154.9s. Failed multifile E2E and the landing scenario did not finish in practical time before interruption. |
| `qwen2.5-coder:7b` | Ollama local | Passed focused / limited broad | At 8K context on RTX 3050 6 GB, completed focused edit in about 42s and recovered from partial creation to create three files in about 87s. A broad three-file rewrite reached the 12-step limit. |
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

## Operational Model Lineup

This is the current intended model lineup by environment. It combines measured evidence with operator choice and should be verified with live E2E before being treated as final for a machine.

### Home PC

| Model | Provider | Endpoint | Capabilities | Role |
| --- | --- | --- | --- | --- |
| `gemma4:e2b` | `ollama` | `http://localhost:11434` | `context` | Context condenser. |
| `qwen3.6:27b` | `ollama` | `http://localhost:11434` | `chat`, `reasoning`, `vision` | General assistant, chat and vision-oriented reasoning. |
| `qwen3-coder:30b` | `ollama` | `http://localhost:11434` | `coder`, `agent`, `review`, `reasoning`, `tool-use` | Code, repository agent and review. |
| `nomic-embed-text` | `ollama` | `http://localhost:11434` | `embedding` | NavBrain semantic embeddings. |

### Work PC

| Model | Provider | Endpoint | Capabilities | Role |
| --- | --- | --- | --- | --- |
| `gemma4:e2b` | `ollama` | `http://localhost:11434` | `context` | Context condenser. |
| `qwen2.5-coder:3b` | `ollama` | `http://localhost:11434` | `chat`, `coder` | Low-budget code suggestions; not reliable enough for agent tool loops in current E2E. |
| `qwen2.5-coder:7b` | `ollama` | `http://localhost:11434` | `chat`, `coder`, `agent`, `review`, `reasoning`, `tool-use` | Primary focused coding agent at 8K context; broad tasks should be decomposed by file. |
| `qwen3:4b-instruct` | `ollama` | `http://localhost:11434` | `chat`, `agent`, `review`, `reasoning`, `tool-use`, `context` | Experimental lightweight agent/planner. Use for small edits with tight timeouts, not larger multifile tasks yet. |
| `nomic-embed-text` | `ollama` | `http://localhost:11434` | `embedding` | NavBrain semantic embeddings. |

### NVIDIA Cloud

| Model | Provider | Capabilities | Role |
| --- | --- | --- | --- |
| `poolside/laguna-xs-2.1` | `nvidia` | `coder`, `agent`, `reasoning`, `tool-use` | Coding agent. |
| `nvidia/nemotron-3-ultra-550b-a55b` | `nvidia` | `chat`, `agent`, `review`, `reasoning`, `tool-use` | Heavy reasoning, review and agent fallback. |
| `minimaxai/minimax-m3` | `nvidia` | `chat`, `reasoning`, `vision` | Vision, multimodal and general assistant work. |

Important: `gemma4:e2b` should not be marked as `chat`, `coder`, `agent`, `review`, `reasoning` or `tool-use` unless a future diagnostic proves it can complete those jobs. Its current job is context condensation. `nomic-embed-text` is used on both PCs for NavBrain embeddings.

Example `nav.models` shape:

```json
[
  {
    "id": "qwen3.6:27b",
    "label": "Qwen 3.6 27B",
    "provider": "ollama",
    "endpoint": "http://localhost:11434",
    "capabilities": ["chat", "reasoning", "vision"],
    "maxTokens": 8192,
    "timeoutMs": 180000
  },
  {
    "id": "qwen3-coder:30b",
    "label": "Qwen 3 Coder 30B",
    "provider": "ollama",
    "endpoint": "http://localhost:11434",
    "capabilities": ["coder", "agent", "review", "reasoning", "tool-use"],
    "maxTokens": 8192,
    "timeoutMs": 180000
  },
  {
    "id": "gemma4:e2b",
    "label": "Gemma 4 E2B Context",
    "provider": "ollama",
    "endpoint": "http://localhost:11434",
    "capabilities": ["context"],
    "maxTokens": 512,
    "timeoutMs": 180000,
    "requestOptions": {
      "temperature": 0.2,
      "think": false,
      "keep_alive": "10m"
    }
  },
  {
    "id": "nomic-embed-text",
    "label": "Nomic Embed Text",
    "provider": "ollama",
    "endpoint": "http://localhost:11434",
    "capabilities": ["embedding"],
    "timeoutMs": 180000
  }
]
```

## Findings

- Capability labels are necessary but not sufficient; the runtime must observe actual tool use.
- Local coding models can work when the prompt, tool schemas and loop boundaries are strict.
- Native tool calling improved reliability and latency compared with text-only JSON protocol.
- An 8K context keeps more of the 7B model on a 6 GB GPU, but context control does not replace task decomposition for broad rewrites.
- Compact receipts, targeted rereads and one-primary-file subtasks are the preferred path for multi-file local-agent quality.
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
