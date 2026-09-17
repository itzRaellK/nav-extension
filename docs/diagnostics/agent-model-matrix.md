# Agent Model Matrix Diagnostic

Status: diagnostic
Updated: 2026-09-17

## Purpose

Record practical evidence about which configured models completed a short agent task. This is not a universal benchmark.

## DeepSeek V4 Flash: retomada 2026-09-17

### Escopo e configuracao

Objetivo: reproduzir timeouts e tarefas incompletas no fluxo real de chat, usando o codigo `b7b3873` e a chave ja salva no Nav. Esta rodada nao e uma comparacao publica de modelos.

Configuracao observada na captura fornecida pelo usuario:

- DeepSeek V4 Flash habilitado: `deepseek-v4-flash`, provider `deepseek`, endpoint `https://api.deepseek.com`, contexto 64000, saida 8192, chave armazenada.
- DeepSeek V4 Pro e Luna 5.6 desabilitados. Luna nao tem credito e nao deve ser usada nesta rodada, inclusive como planner/reviewer/fallback.
- Gemma 4 E2B tem papel de contexto; Nomic Embed Text tem papel de embedding. Esses modelos locais nao substituem o executor DeepSeek.
- O timeout nao aparece na captura. Ler o valor no editor do perfil e registra-lo antes do teste. Preservar esse valor na primeira rodada; nao aumentar todos os limites antes de reproduzir a falha.
- Conferir o modelo efetivo no recibo. Usar modo Agent e preferencia Cloud. Nao alterar chave, endpoint ou perfis globais para preparar a fixture.

### Preparar e abrir

Na raiz deste repositorio:

```powershell
node scripts/test/prepare-agent-diagnostic.mjs
npm run compile
```

O preparador imprime uma pasta nova em `artifacts/agent-diagnostics/<rodada>/workspace` e o arquivo `TASKS.md` com os prompts. Ele nao sobrescreve rodadas anteriores, instala pacotes nem chama provedores. Os arquivos gerados sao ignorados pelo Git.

Abra somente a pasta `workspace` como pasta de trabalho do Nav. Para carregar o build deste checkout no VS Code com seu perfil habitual:

```powershell
$navDiagnosticWorkspace = 'CAMINHO_WORKSPACE_IMPRESSO_PELO_PREPARADOR'
code --new-window --extensionDevelopmentPath="$PWD" "$navDiagnosticWorkspace"
```

Use a mesma instalacao e perfil do VS Code onde a chave DeepSeek esta salva. Um perfil de teste isolado pode nao enxergar esse Secret Storage. Se o perfil ou chave nao aparecer, volte ao perfil habitual; nao copie segredos para arquivos ou logs.

O E2E generico OpenAI-compatible exige endpoint e chave de ambiente. O novo runner `src/test/configuredAgent.live.ts` usa o perfil DeepSeek e Secret Storage da extensao atraves de comandos internos habilitados apenas em hosts de teste ou no modo E2E explicito. Ele nao exporta a chave. Ver [resultado e reproducao automatizada](deepseek-2026-09-17.md).

### Etapas e aceite independente

Os prompts completos estao no `TASKS.md` gerado. Nao envie todas as etapas juntas. A fixture usa Node e nao tem dependencias externas.

| Etapa | Pedido | Aceite |
| --- | --- | --- |
| smoke | Trocar `pending` por `ready` em um arquivo | Teste smoke passa; arquivo realmente mudou; conclusao coerente. |
| checkout | Implementar calculo, formatacao BRL e checkout em tres arquivos | `npm test` passa; testes/package.json preservados; recibo e resumo correspondem ao resultado. |
| followup | Na mesma conversa, adicionar cupom SAVE10 com arredondamento e frete corretos | `npm run test:followup` passa sem quebrar a etapa anterior. |
| undo | Desfazer somente a ultima rodada | Testes anteriores passam, testes de cupom falham e hashes dos fontes voltam ao snapshot da etapa checkout. |

A fixture configura autonomia Ask e verifier `test:smoke`. Antes do checkout, mudar o script do verifier para `test`; antes do follow-up, para `test:followup`. Responder as aprovacoes e registrar tempo de espera humano separado do tempo de execucao. Uma falha causada por verificacao global antes de completar dependencias deve ser registrada como problema de orquestracao, nao como timeout do modelo.

Depois de cada etapa, rode o validador a partir deste repositorio (fora do workspace do modelo):

```powershell
node scripts/test/prepare-agent-diagnostic.mjs verify "$navDiagnosticWorkspace" smoke
# Depois da etapa 2; este snapshot e necessario para conferir o undo:
node scripts/test/prepare-agent-diagnostic.mjs verify "$navDiagnosticWorkspace" checkout
# Depois da etapa 3:
node scripts/test/prepare-agent-diagnostic.mjs verify "$navDiagnosticWorkspace" followup
# Depois do comando Nav: Undo Last Agent Run:
node scripts/test/prepare-agent-diagnostic.mjs verify "$navDiagnosticWorkspace" undo
```

O validador confere hashes dos testes/package.json contra um baseline fora da pasta do agente, executa os testes com limite local de 30 s e grava `<etapa>.json` na pasta da rodada. Esse limite pertence aos testes Node, nao ao provedor. A fixture inicial falha intencionalmente; nao e defeito do preparador.

### Timeout, continuacao e cancelamento

- Registrar o timeout configurado, tempo ate a primeira ferramenta, duracao total, pausas de aprovacao, status final, categoria/HTTP quando houver, ultima ferramenta, continuacoes, verifier e resultado do validador.
- Timeout e por chamada ao provedor. O runtime repete uma decisao com timeout uma vez; outras etapas do pipeline podem ter comportamento distinto. Nao confundir duas chamadas lentas com um unico timeout ignorado.
- `max_steps` e certos limites recuperaveis podem gerar continuacao automatica. Anotar se ela ocorreu: concluir uma tarefa curta nao comprova esse caminho.
- Se a resposta disser que concluiu, mas o validador falhar, classificar como conclusao incorreta. Se so passar depois de enviar "continue", registrar recuperacao manual e preservar a falha original.
- Nao deixar a rodada sem supervisao: usar 10 minutos de execucao ativa por etapa como limite operacional inicial, descontando aprovacoes. Ao exceder, registrar ultimo estado e usar Stop; esse e um corte manual, nao um deadline implementado pelo produto.
- Se ocorrer timeout, repetir apenas a etapa afetada em uma fixture nova com timeout de 180 s, caso o original seja menor. Manter contexto, saida e prompt; nao tratar esse aumento como correcao definitiva. Se o timeout original ja for maior, investigar a etapa lenta antes de amplia-lo.
- Em uma rodada separada, pressionar Stop durante uma chamada ativa; observar que a atividade encerra e nao surgem novas escritas, e que um pedido posterior funciona. Cancelar antes da primeira decisao nao comprova cancelamento de rede.
- Inspecionar recibo e logs do Extension Host (`[Nav performance]` / `[Nav context]` quando presentes). Guardar somente evidencias necessarias, sem chaves ou headers de autorizacao.

### Resultado da retomada

Status: **runner real aprovado apos duas correcoes; tentativa original de 50 minutos permanece inconclusiva**. Ver [relatorio da execucao automatizada](deepseek-2026-09-17.md). A edicao simples da tentativa original foi encontrada no disco, mas isso nao comprova que aquela rodada encerrou. Os testes historicos `deepseek-v4-*:cloud` abaixo usavam Ollama Cloud e nao determinam o resultado do endpoint DeepSeek configurado agora.

Evidencia da primeira tentativa, inspecionada em 2026-09-17:

- Usuario informou que o ultimo estado visivel envolvia leitura de arquivos JSON/MJS. Nao ha recibo final capturado que identifique a ultima chamada ou sua duracao.
- Na fixture `2026-09-17T14-04-14-621Z-8668`, `src/status.js` foi alterado para `ready` as 11:21:28 (hora local). O validador independente passou o smoke em cerca de 100 ms; testes/package.json estavam preservados. Nao contar esse resultado como conclusao autonoma do fluxo do agente.
- Perfil habitual consultado sem ler chaves: DeepSeek Flash tem `timeoutMs: 180000`, contexto 64000 e saida 8192. Luna e DeepSeek Pro continuam indisponiveis. Esse valor e de configuracao atual, nao uma captura do request original.
- A instalacao normal e `nav.nav@0.1.0`, com bundle datado de 27/08. A janela preparada para o diagnostico registrou `Loading development extension at c:\\Dev\\Produção\\nav-extension` as 11:07:34; o bundle desse checkout foi compilado as 11:04:38. Portanto, nessa janela, a instalacao normal nao foi a origem do codigo executado.
- O Extension Host dessa janela encerrou as 11:52:24. Os logs disponiveis nao contiveram a trilha de atividades/provider necessaria para atribuir a demora a timeout, repeticao, verificacao ou aprovacao.
- `test:smoke` nao esta na allowlist padrao de scripts e pode exigir uma aprovacao adicional. Isso e uma hipotese a verificar, nao a causa confirmada: o usuario recorda leituras como ultimo estado.
- Proximo diagnostico deve capturar a trilha de atividades com duracoes durante a execucao, distinguir espera humana e inferencia, e aplicar o corte operacional de 10 minutos. Nao repetir uma espera de 50 minutos nem aumentar o timeout de 180 s sem evidencia.

Validacao da preparacao em 2026-09-17:

- `npm run compile`: tipos, lint e bundle aprovados.
- `npm run compile-tests` + `vscode-test`: **280 testes passando**, incluindo continuacoes, recuperacao de runtime e verificacao. A consulta de versoes nao teve acesso a rede; o runner usou o VS Code 1.135.0 ja instalado em `.vscode-test` e encerrou com codigo 0.
- Preparador/validador exercitados em uma fixture separada com implementacao de referencia: estado inicial falha, smoke/checkout/followup corretos passam, undo exige o snapshot exato e adulteracao de teste e rejeitada. Essa verificacao nao chamou DeepSeek e nao conta como resultado live.

| Etapa | Resultado live | Evidencia |
| --- | --- | --- |
| smoke | PASS no runner corrigido, 22,4 s | live-smoke.json; verificacao executada |
| checkout | PASS no runner corrigido, 32,2 s | live-checkout.json; 5 testes passam |
| followup | PASS no runner corrigido, 24,4 s | live-followup.json; 7 testes passam |
| undo | PASS; snapshot exato restaurado, suite anterior passa e cupom falha | undo.json da rodada de confirmacao; ver relatorio vinculado acima |
| cancelamento / continuacao automatica | Pendente | Atividade durante inferencia / continuacao; validacao posterior |

## Scenario (historical local benchmark)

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
| `shadow` | Read-only study/code-draft mode: generates one focused file with concise explanatory comments, but does not apply workspace changes. | Preferred route for Shadow Mode. Falls back to `coder` and then `chat` when no dedicated shadow model is configured. |
| `agent` | Full repository agent loop: plan, call tools, read/write files, verify, review and summarize. | Direct response capability for agent intent. |
| `review` | Code review, risk analysis and debugging pass. | Direct response capability for review intent. |
| `reasoning` | Strong planning, analysis and multi-step reasoning. | Used as a quality signal for orchestration/model ordering; not a standalone user workflow today. |
| `tool-use` | Model is expected to follow tool-call contracts reliably, either native tools or Nav's JSON tool protocol. | Can satisfy agent intent when `agent` is not present, and helps orchestration prefer tool-capable models. |
| `vision` | Model can reason over images/screenshots when that input path is available. | Metadata/reserved capability today; no dedicated vision workflow is routed yet. |
| `context` | Context condenser model. It rewrites conversation/repository evidence into compact continuity. | Selected by the context pipeline, not by normal chat/agent routing. |
| `embedding` | Embedding model for NavBrain semantic vectors. | Selected by NavBrain embedding profile logic, not by normal chat/agent routing. |

Current response routing handles `chat`, `coder`, `shadow`, `agent` and `review`. `context` and `embedding` are selected by their dedicated subsystems. `reasoning`, `tool-use` and `vision` should still be recorded because they affect model choice, future workflows and operator understanding.

## Result State Semantics

Use these result states when a live model run fails, so model quality does not get mixed with provider/runtime compatibility:

| State | Meaning |
| --- | --- |
| `FAIL_AGENT` | Runtime and tools were usable, but the model failed the agent contract through wrong paths, repeated calls, missing evidence, bad sequencing or step limits. |
| `FAIL_RUNTIME` | The model did not enter the Nav tool loop because the provider/template/parser/driver could not produce a usable response shape. |
| `FAIL_INFRA` | External infrastructure prevented evaluation, such as 429s, endpoint access, missing subscription, missing local model or network-only setup failure. |

## Results

| Model | Runtime | Result | Notes |
| --- | --- | --- | --- |
| `hf.co/Hob-forge/smeagle-4b:Q4_K_M` | Ollama local | Passed focused / `FAIL_AGENT` subtasks | Downloaded and tested on 2026-08-25 after the transactional runtime changes. Passed simple edit in 25.5s with `readFile -> planChanges -> applyPatch`, compliance passed and efficiency 100. Failed multifile and landing subtasks with 0 completed after recovery budget exhaustion. Best candidate in this batch, but not subtask-approved. |
| `hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K` | Ollama local | `FAIL_AGENT` | Downloaded and tested on 2026-08-25 after the transactional runtime changes. Runtime compatibility worked, but the simple edit completed without mutation after `readFile -> readFile`; multifile and landing subtasks failed with recovery budget exhaustion. |
| `qwen3.5:4b` | Ollama local | Passed focused / partial landing / `FAIL_AGENT` subtasks | Downloaded and tested on 2026-08-25. Smoke leaked thinking before the requested exact output. Passed simple edit in 26.0s with `readFile -> planChanges -> applyPatch`. Failed multifile with 0/3 subtasks after `applyPatch` fell outside the declared change set. Landing semantically completed 4 bounded subtasks with verification passed, but the E2E failed because the model made extra/repeated `planChanges` and `createFile` calls beyond the canonical expected sequence. Configured as the preferred lightweight `shadow` tutor/coder, not as a strict subtask agent. |
| `ministral-3:3b` | Ollama local | Passed focused / `FAIL_AGENT` subtasks | Downloaded and tested on 2026-08-25. Passed simple edit in 18.6s with `readFile -> planChanges -> applyPatch`, then failed multifile subtasks with 0/3 completed after the 4-step limit and failed landing creation with 2/4 completed after trying unavailable `workspace.createFile`. Keep as focused-agent candidate only, not subtask-approved. |
| `ibm/granite4.1:3b` | Ollama local | Passed focused / `FAIL_AGENT` subtasks | Downloaded and tested on 2026-08-25. Passed simple edit in 14.9s with `readFile -> planChanges -> applyPatch`, then failed multifile subtasks with wrong root path (`index.html`) and landing creation with 2/4 subtasks completed. Keep as promising focused-agent candidate only, not subtask-approved. |
| `granite4:3b` | Ollama local | `FAIL_AGENT` | Downloaded and tested on 2026-08-25. Runtime/tool compatibility worked, but the model failed all 3 live E2E scenarios: repeated `workspace.applyPatch`, 0/3 multifile subtasks and 1/4 landing subtasks before step limit. |
| `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M` | Ollama local | `FAIL_RUNTIME` | Downloaded and tested on 2026-08-25, then retested after the AgentDecisionInterpreter dialect normalizer. The model failed all 3 live E2E scenarios before tool use because Ollama returned HTTP 500: `The model produced output that does not match the expected peg-native format`. The textual normalizer did not run because the provider failed before returning content. Treat as diagnostic only until Nav has an xLAM-compatible driver/template or a reliable non-native-tools fallback path for this error. |
| `qwen2.5-coder:3b` | Ollama local | `FAIL_AGENT` | Failed the simple edit and both subtask scenarios in the 2026-08-25 live E2E. Keep as `chat`/`coder`, not `agent`, unless future prompts/drivers improve it. |
| `qwen3:4b-instruct` | Ollama local | Partial / experimental | Passed simple edit E2E with `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` in 154.9s. Failed multifile E2E and the landing scenario did not finish in practical time before interruption. |
| `qwen2.5-coder:7b` | Ollama local | Passed focused / failed current subtask E2E | At 8K context on RTX 3050 6 GB, completed focused edits. The 2026-08-25 live subtask E2E passed the simple edit in 54.1s but failed multi-file edit and LAN creation subtasks. Keep as focused agent only until the subtask flow is tuned or another model replaces it. |
| `qwen3-coder:30b` | Ollama local | Passed | Completed real edit E2E and LAN CS2 landing page creation E2E. |
| `llama3.1:8b` | Ollama local | Failed | Repeated patch calls; runtime loop protection contained it. |
| `deepseek-r1:8b` | Ollama local | Failed | Timed out before useful tool use in the measured environment. |
| `gemma4:e2b` | Ollama local | Failed as agent | Good context condenser candidate, not an agent model. |
| `north-mini-code-1.0` | Ollama local | Failed | Timed out before first useful tool call. |
| `deepseek-v4-flash:cloud` | Ollama Cloud | `FAIL_INFRA` | Required subscription in the tested account. |
| `deepseek-v4-pro:cloud` | Ollama Cloud | `FAIL_INFRA` | Required subscription in the tested account. |
| `nvidia/nemotron-3-ultra-550b-a55b` | NVIDIA | Passed read-only | Used native `workspace.readFile` through the extension. |
| `minimaxai/minimax-m3` | NVIDIA | `FAIL_INFRA` | Credential worked, but endpoint returned `429 Too Many Requests` before tool use. |
| `nvidia/nemotron-3-super-120b-a12b` | NVIDIA | Passed write E2E | Completed `workspace.readFile -> workspace.applyPatch -> final` in 15.6s with one approval. |

## 2026-08-25 Shadow Tutor Manual Notes

These are qualitative Shadow Mode checks, not agent E2E approvals.

| Model | Prompt | Result | Notes |
| --- | --- | --- | --- |
| `ministral-3:3b` | React/Next/TS reusable button in Shadow Mode | Weak | Initially interpreted "shadow" as browser Shadow DOM and later produced over-explanatory or incorrect draft details. Not a good Shadow Tutor fit. |
| `granite-code:3b` | React/Next/TS reusable button in Shadow Mode | Failed | Generated a test for a missing Button component in one run, then failed the agent-edit smoke with only `workspace.readFile`. Do not mark as `agent` or preferred Shadow Tutor. |
| `qwen3:4b-instruct` | React/Next/TS reusable button in Shadow Mode | Mixed | Understood Shadow delivery and single-file output, but repeatedly produced invalid React/Tailwind/CSS combinations for a flexible Button API. Still useful for simpler drafts, but not reliable for component API design without stricter prompt constraints. |
| `qwen3:4b-instruct` | Supabase/PostgreSQL partial uniqueness migration | Good | Produced the correct partial unique index shape with `WHERE username IS NOT NULL`; missing `IF NOT EXISTS` and explicit `public.` schema in the first draft. |

Implementation note: Shadow Mode now opens a stable virtual draft URI and limits generated output to one file, so manual Shadow checks should focus on code quality rather than tab churn or multi-file sprawl.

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
| `qwen3.5:4b` | `ollama` | `http://localhost:11434` | `chat`, `coder`, `shadow`, `reasoning` | Preferred local Shadow Mode tutor/coder. Passed simple edit and semantically completed landing, but is not approved for strict subtasks. |
| `ibm/granite4.1:3b` | `ollama` | `http://localhost:11434` | `chat`, `coder` | Experimental focused-agent candidate. Passed simple edit, but is not approved for subtasks. |
| `ministral-3:3b` | `ollama` | `http://localhost:11434` | `chat`, `coder` | Experimental focused-agent candidate. Passed simple edit, but is not approved for subtasks. |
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
- Function-calling tuned GGUFs may still be incompatible with Ollama's native tool parser. `xLAM-2-3B-fc-r` is a good example: the model is function-calling specialized, but the current Ollama/native-tools route fails at provider format validation before Nav can evaluate task quality.
- An 8K context keeps more of the 7B model on a 6 GB GPU, but context control does not replace task decomposition for broad rewrites.
- Compact receipts, targeted rereads and one-primary-file subtasks are the preferred path for multi-file local-agent quality.
- The runtime correctly rejected repeated or false progress.
- Cloud models need account/access validation before being treated as fallback.

## 2026-08-25 Subtask E2E Retest

Command:

```powershell
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='qwen2.5-coder:7b,qwen2.5-coder:3b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 1 passing, 5 failing.

| Model | Simple edit | Multi-file edit subtasks | LAN creation subtasks | Recommendation |
| --- | --- | --- | --- | --- |
| `qwen2.5-coder:7b` | PASS, 54.1s, exact `readFile -> planChanges -> applyPatch` | FAIL, 0/3 completed, child hit 8-step limit | FAIL, 2/4 completed, repeated same tool call more than 2 times | Usable for focused edits only; not approved for current subtask E2E. |
| `qwen2.5-coder:3b` | FAIL, max_steps after wrong/repeated sequence | FAIL, 0/3 completed, tried unavailable `workspace.createFile` during edit-only subtask | FAIL, 0/4 completed, hit 8-step limit | Do not mark as `agent` or `tool-use`; keep as lightweight chat/coder only. |

The VS Code test host could not reach the internet to resolve versions, but it used the already installed `.vscode-test` host and completed the live Ollama run.

## 2026-08-25 xLAM Native Tool E2E

Command:

```powershell
ollama pull hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 0 passing, 3 failing.

| Model | Simple edit | Multi-file edit subtasks | LAN creation subtasks | Recommendation |
| --- | --- | --- | --- | --- |
| `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M` | FAIL, provider 500 before tools | FAIL, 0/3 completed, provider 500 before tools | FAIL, 0/4 completed, provider 500 before tools | Do not mark as `agent` or `tool-use` in the current Ollama native-tools runtime. Retest only with an xLAM-compatible prompt/template/driver or a fallback that treats this Ollama format error as non-native. |

Smoke note: a plain `ollama run` prompt asking for `XLAM OK` produced a function-call shaped response instead of plain text (`name: "XLAM OK"`). That reinforces that the model is heavily biased toward function-call syntax, but not currently aligned with Ollama's `peg-native` parser for this route.

## 2026-08-25 Granite 4 / 4.1 3B E2E

Commands:

```powershell
ollama pull granite4:3b
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='granite4:3b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e

ollama pull ibm/granite4.1:3b
$env:NAV_AGENT_E2E_MODELS='ibm/granite4.1:3b'
npm run test:agent:e2e
```

Result:

| Model | Simple edit | Multi-file edit subtasks | LAN creation subtasks | Recommendation |
| --- | --- | --- | --- | --- |
| `granite4:3b` | FAIL, repeated `workspace.applyPatch` after `readFile -> planChanges -> applyPatch` | FAIL, 0/3 completed, repeated same tool call more than 2 times | FAIL, 1/4 completed, child hit 8-step limit | `FAIL_AGENT`; runtime-compatible but not reliable enough for the current agent/subtask contract. |
| `ibm/granite4.1:3b` | PASS, 14.9s, `readFile -> planChanges -> applyPatch`, 1 approval | FAIL, 0/3 completed, tried `index.html` at repository root and hit 3 consecutive tool errors | FAIL, 2/4 completed, verification rejected missing `script.js` create evidence | Better than Granite 4.0 and worth keeping as focused-agent candidate, but not subtask-approved. |

## 2026-08-25 Ministral 3 3B E2E

Commands:

```powershell
ollama pull ministral-3:3b
"Reply only with: MINISTRAL3 OK" | ollama run ministral-3:3b
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='ministral-3:3b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 1 passing, 2 failing.

| Model | Simple edit | Multi-file edit subtasks | LAN creation subtasks | Recommendation |
| --- | --- | --- | --- | --- |
| `ministral-3:3b` | PASS, 18.6s, exact `readFile -> planChanges -> applyPatch`, 1 approval | FAIL, 0/3 completed, stopped after the 4-step limit | FAIL, 2/4 completed, tried unavailable `workspace.createFile` | Runtime-compatible and usable for focused edits, but not reliable enough for the current subtask contract. |

Interpretation: this is a real `FAIL_AGENT` for subtasks, not `FAIL_RUNTIME`. The model enters the Ollama native-tools path and completes a simple write, but it still does not consistently obey the Nav subtask/tool contract.

## 2026-08-25 Qwen 3.5 4B E2E

Commands:

```powershell
ollama pull qwen3.5:4b
"Reply only with: QWEN35 OK" | ollama run qwen3.5:4b
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='qwen3.5:4b'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
```

Result: 1 passing, 2 failing.

| Model | Simple edit | Multi-file edit subtasks | LAN creation subtasks | Recommendation |
| --- | --- | --- | --- | --- |
| `qwen3.5:4b` | PASS, 26.0s, `readFile -> planChanges -> applyPatch`, 1 approval | FAIL, 0/3 completed, stopped after 3 consecutive tool errors because `applyPatch` was outside the declared change set | FAIL at strict assertion, but runtime completed 4 bounded subtasks and verification passed in 347.8s; extra/repeated `planChanges` and `createFile` calls broke the expected sequence | Best lightweight result so far for landing behavior, but still not approved for strict subtask routing. |

Smoke note: a plain `ollama run` prompt asking for `QWEN35 OK` eventually returned the requested string, but first emitted a visible "Thinking Process" section. Treat exact-output chat compliance as partial unless `think: false` or a better template suppresses it.

Interpretation: this is not a runtime incompatibility. Qwen 3.5 4B can enter native tools and complete focused edits. It also came closest on landing creation, but still lacks deterministic tool discipline for the current Nav E2E.

## 2026-08-25 Post-Transactional Runtime Batch

Commands:

```powershell
ollama pull hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M
$env:NAV_AGENT_E2E_PROVIDER='ollama'
$env:NAV_AGENT_E2E_MODELS='hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M'
$env:NAV_AGENT_E2E_CONTEXT_WINDOW='8192'
$env:NAV_AGENT_E2E_MAX_TOKENS='2048'
$env:NAV_AGENT_E2E_TIMEOUT_MS='240000'
npm run test:agent:e2e
ollama rm hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M

ollama pull hf.co/Hob-forge/smeagle-4b:Q4_K_M
$env:NAV_AGENT_E2E_MODELS='hf.co/Hob-forge/smeagle-4b:Q4_K_M'
npm run test:agent:e2e
ollama rm hf.co/Hob-forge/smeagle-4b:Q4_K_M

ollama pull hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K
$env:NAV_AGENT_E2E_MODELS='hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K'
npm run test:agent:e2e
ollama rm hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K
```

Result:

| Model | Simple edit | Multi-file edit subtasks | LAN creation subtasks | Classification |
| --- | --- | --- | --- | --- |
| `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M` | FAIL, provider 500 before tools | FAIL, provider 500 before tools | FAIL, provider 500 before tools | `FAIL_RUNTIME` |
| `hf.co/Hob-forge/smeagle-4b:Q4_K_M` | PASS, 25.5s, exact `readFile -> planChanges -> applyPatch`, compliance passed, efficiency 100 | FAIL, 0/3 completed, recovery budget exhausted at limit 2 | FAIL, 0/4 completed, recovery budget exhausted at limit 2 | Focused PASS / `FAIL_AGENT` subtasks |
| `hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K` | FAIL, reported completed after `readFile -> readFile` without mutation; efficiency 92 due 1 redundant call | FAIL, 0/3 completed, recovery budget exhausted at limit 1 | FAIL, 0/4 completed, recovery budget exhausted at limit 1 | `FAIL_AGENT` |

Interpretation:

- xLAM still needs provider/adapter work. The runtime-side textual dialect normalizer did not get a chance to run because Ollama native tools rejected the model output first.
- Smeagle is the strongest model in this batch. It proves native tool compatibility and clean focused mutation, but the subtask contract still triggers recoveries until the runtime budget stops it.
- RefinedToolCallV5 did not show the expected Hermes/tool discipline through the current Ollama native-tools route. It may need a non-native Hermes envelope path to be evaluated fairly, but it is not approved in the current runtime.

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
