# Auditoria técnica do estado atual da extensão Nav

Data da auditoria original: 2026-09-22

Atualização consolidada: 2026-09-24

Revisão-base consolidada: inclui o bloco `Decision, Attention And Lifetime` fechado até o Step 19, o bloco B1 `Production Decision Loop` fechado para o caminho estreito de continuation e o novo bloco C1 `Experimental Evaluation Program` com C1.1 manifest, C1.2 report schema, C1.3 negative gates, C1.4 fixed task fixtures, C1.5 baseline arms, C1.6 diagnostic pilot, C1.7 repeated pilot e C1.8 bottleneck report definidos.

Fonte de verdade: checkout local, código, fixtures, testes e documentação ativa. Conversas anteriores não foram usadas como evidência.

## 1. Estado executivo atual

- **Versão declarada:** `0.1.6` em `package.json:4`.
- **Suíte atual:** **640 testes passando** no Extension Test Host.
- **Validação executada neste snapshot:** `npm test` passou em 2026-09-24 com pretest completo (`compile-tests`, `compile`, `check-types`, `lint`, `esbuild`) e **640 passing**. A resolução remota da versão do VS Code foi bloqueada por `EACCES`; o runner reutilizou a instalação local do VS Code `1.139.0`. Isso não afetou a suíte.
- **VSIX/smoke mais recente confirmado:** o smoke completo de instalação/uso privado continua sendo o de `nav.nav@0.1.2`, com edição aprovada, verificação, ProjectMemory e undo exato (`docs/product/release-readiness.md:24-24`). Há um smoke instalado mais novo e específico do NavBrain em `nav.nav@0.1.6`, que confirmou reconciliação/eventos e embeddings locais 3 → 1 → 0 (`docs/architecture/context-pipeline.md:287-295`). Não há evidência no repositório de um novo smoke completo de edição/undo do checkout `0.1.6` atual.
- **Trabalho ativo/concluído neste bloco:** o plano `Decision, Attention And Lifetime` está fechado até o **passo 19**. O bloco **Production Decision Loop / Gate B1** está fechado para o caminho estreito de continuation: lifecycle base, invariantes, cobertura base, primeiro caminho real, flag explícita, checkpoint lifecycle-driven para continuation projection, retention metadata, medição request-effective e A/B live.
- **Estado de produção:** a extensão já possui integração real default-off para `contextProjection` em continuations, com admissão determinística e veto econômico opcional. Produção ampla/default continua desligada; não há `NavNeuronService` persistente ou integração completa do lifecycle epistemológico ao Agent geral.
- **Próximo gate oficial:** **C1 — Fixed Task Benchmark And Cost-Per-Correct-Task Baseline**. C1.1 já definiu o manifest versionado `agent-fixed-task-benchmark-v1`; C1.2 já definiu o report versionado `agent-fixed-task-report-v1`; C1.3 já cobre os casos negativos de otimização; C1.4 já adicionou as primeiras cinco fixtures da escada fixa; C1.5 já estabeleceu baseline arms; C1.6 rodou o primeiro piloto diagnóstico live em DeepSeek e Z.AI/GLM com call caps; C1.7 repetiu a matriz estável 10 vezes por célula; C1.8 produziu o bottleneck report. O próximo passo é C1.9: definir uma intervenção direcionada ou expansão de benchmark a partir do relatório, sem adicionar arquitetura especulativa.

### Atualização consolidada 2026-09-24 — passos 14 a 19

Depois da primeira auditoria, o foco saiu do harness isolado e entrou na fronteira real do AgentRuntime sem ainda ativar a arquitetura em produção ampla:

1. **Step 14 — default-off `contextProjection` no runtime/provider smoke.** O smoke de Development Host passou com DeepSeek e Z.AI/GLM usando o caminho normal de profile/Secret Storage. Ele provou que o request efetivo pode omitir evidência literal consumida e manter provenance/checkpoint visível sem alterar tools, approvals, budgets, verification ou mutations.
2. **Step 15 — `BoundedDecisionTurn`.** Um turno suficiente/fresh/gap-free passou a ser tratado como microtarefa de commit, não como investigação aberta. A versão final com `latencyPreference: "fast"` reduziu o imposto de reasoning/output/latência do GLM e melhorou DeepSeek no smoke.
3. **Step 16 — branch `runtimeBoundedProjection`.** O caminho admitido passou por `AgentRuntime.run()`; ferramentas investigativas foram removidas antes da chamada provider e nenhuma tool executou. Isso confirmou a fronteira dura dentro do loop real.
4. **Step 17 — primeiro caller real: continuation projection.** Continuations podem projetar evidência real anterior por `path/sourceVersion`, omitir literais crus consumidos e manter read tools disponíveis. O smoke de continuation reduziu input/latência em DeepSeek e reduziu input/output/reasoning/latência em Z.AI nessa fixture.
5. **Step 18 — admissão/fallback determinística.** `enableContinuationContextProjection` exige continuation recuperável, checkpoint suficiente/fresh/gap-free, provenance versionada e consumed step indexes válidos. Falhas caem para raw replay com razão auditável. O smoke `conversation-continuation-projection-2026-09-24T12-08-02-695Z` passou em DeepSeek e Z.AI/GLM.
6. **Step 19 — gate econômico provider-aware.** A decisão agora separa `denied_epistemic`, `denied_economic` e `admitted_with_provider_preference`. A política econômica roda somente depois da admissão epistemológica e só pode admitir, negar com fallback raw ou anotar preferência; não enfraquece suficiência, provenance, freshness, tools, approvals ou verification. O smoke `conversation-continuation-projection-2026-09-24T15-45-59-794Z` passou raw/projected/economic-denied em ambos providers.

Resultados recentes principais:

| Teste/gate | Resultado |
| --- | --- |
| Suíte local | `npm test` → **640 passing** |
| Step 19 focused tests | `Agent task continuation projection policy` → 8/8 |
| Step 19 live smoke | 6 provider calls; DeepSeek input raw/projected/economic-denied `3118 / 1881 / 3118`; Z.AI/GLM `2545 / 1753 / 2545` |
| B1.9 live A/B | 8 provider calls; DeepSeek raw/projected/lifecycle input `3118 / 1881 / 1867`, request chars `11760 / 8234 / 8139`; Z.AI/GLM raw/projected/lifecycle input `2249 / 1752 / 1738`, reasoning `789 / 500 / 457`, request chars `10081 / 8120 / 8025`; lifecycle retention `9 -> 0`, released `9`, recoverable refs `8` |
| C1.6 diagnostic pilot | run `c1-fixed-task-diagnostic-pilot-2026-09-24T19-58-57-656Z`; 12/12 diagnostic cells, 12 provider calls, 0 failed diagnostics; totals `4511` input tokens, `1292` output tokens, `19848` request chars, `5730` response chars, `27.744s` provider elapsed; DeepSeek and Z.AI/GLM used `latencyPreference: fast` |
| C1.7 repeated pilot | run `c1-fixed-task-diagnostic-pilot-2026-09-24T20-11-31-567Z`; 120/120 diagnostic cells, 120 provider calls, 0 failed diagnostics; totals `45110` input, `13292` output, `198480` request chars, `59260` response chars, `312.154s` provider elapsed; continuation projection median input improved on DeepSeek `363 -> 317` and GLM `367 -> 329`; GLM still had projection outliers (`reasoning max 231`, latency max `6.714s`) |
| C1.8 bottleneck report | `docs/diagnostics/c1-fixed-task-bottleneck-report-2026-09-24.md`; names GLM/Z.AI completion-side output/reasoning/latency variance as the next observed cost bottleneck and benchmark coverage as the attribution limit; rules out rereads/recovery/post-sufficiency/mutation verifier/subtask handoff as conclusions from C1.7 because the diagnostic matrix is one-call prompt-level evidence |
| Repeated DeepSeek profile matrix | 10 reports por perfil; default e `thinking.type=disabled` estáveis com input `2700 -> 1466` |
| Repeated GLM profile matrix | 10 reports por perfil; input `2256 -> 1303` em `low/high/max`, mas nenhum perfil justificou default global por tradeoffs de output/reasoning/latência |

Conclusão do bloco: o Nav já provou, em gates controlados, a cadeia **representação compacta → checkpoint/lifetime → commit-turn limitado → caller real em continuation → admissão determinística → veto econômico provider-aware**. O que ainda não está feito é transformar isso em default amplo ou em `NavNeuron` de produção.

## 2. Arquitetura atual do Nav

O fluxo de produção derivado do código é:

```text
User
  -> Webview/ChatViewProvider
  -> modo explícito ou IntentOrchestrator (Auto)
  -> ConversationWorkflow: chat | agent | shadow
  -> ContextOrchestrator
       -> attachments
       -> RepoMap
       -> NavBrain snippets, quando não diferido
       -> ProjectMemory
       -> ContextCondenser, quando a política justifica
  -> ModelRouter / ProviderFactory
  -> Chat: AIProvider direto
     Shadow: geração read-only -> documento virtual
     Agent: AgentConversationRunner
       -> exploração/plano
       -> SubtaskOrchestrator ou AgentRuntime direto
       -> AgentTurnDriver -> modelo
       -> AgentToolRegistry -> workspace/terminal/Git/diagnostics/web
       -> observação -> novo turno
       -> verificação -> correção limitada -> review
  -> resposta + histórico/receipt + undo + ProjectMemory elegível
  -> Webview
```

`extension.ts` é o composition root e registra UI, comandos, Shadow, NavBrain, ProjectMemory e lifecycle (`src/extension.ts:34-73`). `ChatViewProvider` ainda concentra sessão, roteamento, contexto, fallback de modelos, Agent, Shadow, persistência e entrega (`src/ui/chatViewProvider.ts:465-1007`); a própria documentação reconhece essa fachada como o maior ponto de composição atual (`docs/arquitetura-e-evolucao.md:79-90`).

As fronteiras principais são:

- `src/ui`: Webview, controles, atividades, aprovações e apresentação.
- `src/core/context`: coleta, composição e condensação de contexto.
- `src/core/navBrain`: índice, reconciliação, busca lexical/semântica, vetores e eventos de fonte.
- `src/core/agent`: planejamento, loop, ferramentas, permissões, subtarefas, verificação, correção, review, histórico e undo.
- `src/core/projectMemory`: memória durável selecionada do workspace.
- `src/providers`: transportes Ollama, NVIDIA e OpenAI-compatible.

Essa divisão está documentada em `docs/architecture/overview.md:106-116` e corresponde à árvore real.

## 3. Agent Runtime

### Loop e planning

`AgentConversationRunner.run()` seleciona tools, tenta resume de grafo, prepara exploração read-only, cria plano estruturado quando a autonomia exige, instancia `AgentRuntime` e escolhe entre orquestração por subtarefas e execução direta (`src/core/agent/agentConversationRunner.ts:134-258`). Em `Ask` e `Plan Only`, o plano estruturado antecede o runtime; falha do planner gera fallback conservador em vez de bloquear, salvo cancelamento (`docs/architecture/agent-runtime.md:152-156`).

`AgentRuntime` opera em passos: pede uma decisão ao driver, aceita uma tool call ou final, valida invariantes/budgets/change set, executa a ferramenta, registra observação e repete. O limite-base é 12 no runtime isolado, enquanto o runner de conversa resolve 20/24/28 passos conforme a janela do modelo (`src/core/agent/agentRuntime.ts:34-86`, `docs/architecture/agent-runtime.md:68-77`).

### Tools, permissões e budgets

A superfície nativa inclui leitura/listagem/busca/range, `workspace.planChanges`, create/patch/rename/delete, terminal, testes, Git, diagnostics, browser preview e `navbrain.search`; web e VS Code Language Model/MCP são opt-in (`docs/architecture/agent-runtime.md:82-107`, `package.json:237-294`). Cada tool declara schema, risco, efeitos, aprovação e concorrência (`src/core/agent/agentTypes.ts:63-115`).

O runtime exige change set antes de mutações e aplica fronteiras de workspace, SHA/precondições, política de comandos, aprovação para risco e undo (`docs/architecture/agent-runtime.md:109-124`). Os budgets tipados são `maxModelTurns`, `maxReadOps`, `maxMutations`, `maxVerificationCycles`, `maxRecoveries` e `maxRepeatedEquivalentActions` (`src/core/agent/agentTypes.ts:188-195`); defaults do runtime são respectivamente passos, `max(20, steps*3)`, `max(1, steps)`, 3, 3 e 2 (`src/core/agent/agentRuntime.ts:1396-1405`). O runner de conversa eleva leitura/mutação para `max(40, steps*3)` e `max(12, ceil(steps*0.75))`, mantendo 3 verificações e 3 recoveries (`src/core/agent/agentConversationRunner.ts:700-707`).

### Continuations, subtarefas, verificação e correção

- Execução principal: até três continuations automáticas para paradas recuperáveis (`src/core/agent/agentConversationRunner.ts:64-65`, `src/core/agent/agentConversationRunner.ts:213-252`).
- Child: até duas continuations; correção de child tem uma continuação própria (`src/core/agent/agentSubtaskRunner.ts:43-43`, `src/core/agent/agentSubtaskRunner.ts:145-169`, `src/core/agent/agentSubtaskRunner.ts:235-287`).
- Verificação pós-mudança usa diff, diagnostics, testes e preview conforme configuração; uma falha permite **uma** correção automática e nova verificação (`src/core/agent/agentConversationRunner.ts:269-292`, `src/core/agent/agentConversationRunner.ts:442-551`).
- Review é read-only, ocorre depois de sucesso/skip da verificação e é informativo; não substitui o verifier nem bloqueia toda conclusão (`docs/architecture/agent-runtime.md:264-270`).

### Undo, receipts e histórico

Writes produzem `AgentUndoAction`; o undo valida limites, conteúdo e SHA atual antes de restaurar e pede aprovação (`src/core/agent/agentUndo.ts:10-69`, `src/core/agent/agentUndo.ts:144-197`). O run result contém passos, WorkingSet operacional, undo plan, change set, falha, métricas e avaliação (`src/core/agent/agentTypes.ts:272-315`). O histórico/receipt exposto à UI inclui consequências verificáveis, não apenas a resposta do modelo (`docs/architecture/agent-runtime.md:272-294`).

### `reasoning_content`, Working Memory e request efetivo

O driver nativo preserva `assistantContent` e `reasoningContent` por tool call em metadata não enumerável e em um mapa por `callId`; a reconstrução produz um assistant message seguido do tool result (`src/core/agent/nativeAgentTurnDriver.ts:31-95`, `src/core/agent/nativeAgentTurnDriver.ts:111-140`, `src/core/agent/nativeAgentTurnDriver.ts:228-268`). O protocolo OpenAI-compatible reinsere `reasoning_content` e bloqueia requests DeepSeek thinking cuja tool history o perdeu (`src/providers/openaiCompatible/openaiChatProtocol.ts:124-153`, `src/providers/openaiCompatible/openaiChatProtocol.ts:238-263`).

A Working Memory de produção seleciona um sufixo cronológico por caracteres, recorta observações grandes e transforma passos omitidos em receipts compactos (`src/core/agent/agentWorkingMemory.ts:71-116`, `src/core/agent/agentWorkingMemory.ts:136-220`). O estimador contabiliza `content`, `reasoningContent` e `toolCalls` quando já existem como mensagens (`src/core/agent/agentWorkingMemory.ts:119-134`). Porém a seleção dos passos ocorre antes de `appendNativeStep()` restaurar a metadata não enumerável. Portanto permanece uma discrepância real entre o custo usado para escolher os passos e o request reconstruído, registrada em `docs/architecture/context-pipeline.md:343-343`.

B1.8 tornou essa fronteira mensurável. `measureAgentProviderRequestShape()` mede o request final que será enviado ao provider depois da montagem Native/JSON: chars totais estimados, mensagens, tool definitions, conteúdo, assistant replay, tool observations, `reasoningContent`, tool calls e duplicação de reasoning/assistant replay. `measureAgentEffectiveRequest()` compara essa forma final com o budget e a telemetria da Working Memory. Os drivers registram esses números em log, inclusive no repair JSON, sem armazenar prompt, resposta bruta ou reasoning bruto. Isso **não** corrige ainda a seleção; apenas permite que o A/B B1 não faça claim econômico sem enxergar o request efetivo.

Tool observations recentes continuam sendo reapresentadas literalmente, limitadas por observação/histórico; as antigas viram receipts. Não existe ainda expiry por decisão no runtime de produção. O request nativo define `parallelToolCalls: false` (`src/core/agent/nativeAgentTurnDriver.ts:61-75`), mas uma resposta com múltiplas calls ainda é desmembrada em decisões sequenciais e cada decisão pode carregar a mesma resposta/reasoning; esse é o risco de duplicação ainda documentado em `docs/architecture/context-pipeline.md:343-343`. No harness de lifetime, `parallelToolCalls: true` é usado deliberadamente (`src/test/navBrainEvidenceLifetimeHarness.ts:420-473`).

Limitações atuais mais importantes:

- seleção de memória ainda é primariamente recência/tamanho, não consumidor/decisão;
- prompt budget estimado e request nativo efetivo ainda não são plenamente equivalentes; B1.8 mede a diferença, mas ainda não reexecuta poda após reconstrução nativa;
- não há deadline único ponta a ponta para Agent;
- review é advisory;
- qualidade/minimalidade de mutações e suficiência semântica não são garantidas só pelos invariantes estruturais;
- `DecisionState`, leases e WorkingSet epistemológico ainda não estão conectados a esse runtime.

## 4. NavBrain

### Produção

O NavBrain de produção possui:

- **Descoberta/indexação:** até 1.200 arquivos, 256 KiB por arquivo, chunks de 90 linhas com overlap de 12, exclusões de `.git`, `.vscode-test`, `node_modules`, `dist`, `out`, builds e similares (`src/core/navBrain/navBrainIndexer.ts:6-18`, `src/core/navBrain/navBrainIndexer.ts:110-151`).
- **Busca lexical:** soma frequências dos termos, filtra score zero, ordena por score e limita top-k (`src/core/navBrain/navBrainSearch.ts:4-26`).
- **Busca semântica:** cosine similarity, bônus lexical e preferência por paths de código em queries de implementação; só aceita vector index atual (`src/core/navBrain/navBrainSemanticSearch.ts:9-72`, `src/core/navBrain/navBrainSemanticSearch.ts:91-164`).
- **Entrega atual:** lexical por default; semântica quando existe vetor atual e profile compatível; fallback lexical em erro. Retorna snippets literais, default 5 chunks × 1.400 caracteres (`src/core/navBrain/navBrainContext.ts:29-103`, `src/core/navBrain/navBrainContext.ts:107-115`).
- **Embeddings:** somente provider Ollama é aceito hoje para NavBrain; profiles de outros providers com capability `embedding` ainda são rejeitados (`src/core/navBrain/navBrainEmbeddingProfiles.ts:57-68`). Usa `/api/embed` com fallback legado `/api/embeddings` (`src/core/navBrain/navBrainEmbeddings.ts:20-42`, `src/core/navBrain/navBrainEmbeddings.ts:48-150`).
- **Persistência:** `navbrain-index.json`, `navbrain-sources.json`, `navbrain-vectors.json` e `navbrain-vectors.bin` em storage de workspace (`src/core/navBrain/navBrainStore.ts:15-18`).
- **Freshness/sourceVersion:** SHA-256 dos bytes do arquivo é o `sourceVersion` (`src/core/navBrain/navBrainWorkspaceSources.ts:66-81`). Estados de sessão são `unknown | reconciling | reconciled | dirty | failed`; sucesso persistido não é restaurado cegamente (`src/core/navBrain/navBrainReconciliationState.ts:3-14`).
- **Reconciliação bootstrap/live:** watcher create/change/delete, debounce, scan, segunda verificação, commit e scheduling de embeddings compartilham o mesmo caminho (`src/core/navBrain/navBrainLifecycle.ts:21-100`, `src/core/navBrain/navBrainLifecycle.ts:114-160`).
- **Reuso incremental:** manifest vetorial schema 2 guarda template, IDs e `embeddingInputHashes`; reuse exige provider/model/endpoint/template/dimensão compatíveis e hash exato do input (`src/core/navBrain/navBrainTypes.ts:28-50`, `src/core/navBrain/navBrainVectorBuilder.ts:117-153`, `src/core/navBrain/navBrainVectorBuilder.ts:193-212`).
- **Eventos versionados:** somente reconciliações efetivamente commitadas publicam baseline/add/update/remove e revisão; conteúdo não entra no evento (`src/core/navBrain/navBrainSourceEvents.ts:8-69`, `docs/architecture/context-pipeline.md:244-283`).
- **Invalidação:** vetores incompatíveis/stale não entram em semantic retrieval; lexical permanece fallback. Eventos permitem futuros consumidores invalidarem claims, mas o NavBrain não faz propagação epistemológica em produção.

### Experimental ou futuro

- **Locators:** o módulo real existe em `src/core/navBrain/navBrainLocators.ts`, com path/range/sourceVersion/query signals e limite 1–20 (`src/core/navBrain/navBrainLocators.ts:8-42`, `src/core/navBrain/navBrainLocators.ts:81-105`), mas suas únicas referências fora do próprio módulo estão em testes/harnesses. Chat, Shadow, Agent e `navbrain.search` continuam com snippets (`docs/diagnostics/navbrain-discovery-evaluation.md:49-51`). Portanto: código reutilizável implementado, **não integrado à produção**.
- **Relações estruturais:** não implementadas; continuam experimento separado.
- **Associação progressiva/multi-hop:** não implementada; há direção normativa, sem serviço/runtime (`docs/architecture/context-pipeline.md:297-328`).
- **NavNeuron/invalidação de claims:** não implementados em produção.

Resultados atuais relevantes: locator offline reduziu caracteres em mediana 72,7% com ranking e recall idênticos; acquisition v1 preservou qualidade/provenance, mas aumentou input total; lifetime/checkpoint reverteu o sinal no benchmark denso. Os números completos estão na seção seguinte.

## 5. Evidence Lifetime / Checkpoint

### Full snippets versus locators e acquisition

O gate offline teve 4/4 tarefas com recall completo, mesma ordem e redução mediana de **72,7%**; as reduções por caso foram 74,6%, 74,8%, 70,7% e 67,2% (`docs/diagnostics/navbrain-discovery-evaluation.md:149-168`).

No live `navbrain-evidence-v1`, ambos os braços passaram 12/12 nos dois providers, com provenance, aquisição e disciplina de leitura intactas, mas o custo líquido dos locators piorou:

| Provider | Full | Locator | Resultado pareado |
| --- | ---: | ---: | ---: |
| Z.AI | 14.841 input tokens / 12 calls | 29.758 / 25 calls | mediana **+83,4%**; request chars **+71,3%** |
| DeepSeek | 16.449 input tokens / 12 calls | 27.497 / 24 calls | mediana **+70,8%**; request chars **+53,4%** |

Fontes: `docs/diagnostics/navbrain-discovery-evaluation.md:212-229` e `docs/diagnostics/navbrain-discovery-evaluation.md:231-248`. O resultado demonstrou que a orientação era compacta, mas aquisição + replay devolviam o custo.

### Raw replay versus checkpoint

O harness v2 primeiro exige aquisição aceita, cria checkpoint compacto e bifurca o mesmo estado em raw replay e projeção de checkpoint (`docs/diagnostics/navbrain-discovery-evaluation.md:252-262`). Resultados finais do benchmark denso:

- **DeepSeek:** raw 12/12 e checkpoint 12/12; follow-up input **-44,7%**, input incluindo aquisição **-20,9%**, request chars do follow-up **-47,0%** (`docs/diagnostics/navbrain-discovery-evaluation.md:300`).
- **Z.AI:** raw 12/12 e checkpoint 12/12; follow-up input **-55,2%**, input incluindo aquisição **-28,5%**, request chars **-55,9%** (`docs/diagnostics/navbrain-discovery-evaluation.md:335-339`).
- Uma célula Z.AI com recovery continuou correta, mas custou **+42,7%** no follow-up e **+23,4%** incluindo aquisição, evidência contra uma política universal de recovery (`docs/diagnostics/navbrain-discovery-evaluation.md:337-337`).

Qualidade e provenance finais ficaram completos: citações obrigatórias atuais, nenhuma unsupported/stale citation, sem reread inválido e cobertura de usage. Falhas intermediárias preservadas incluem evaluator regex inadequado, checkpoint com atribuição insuficiente, paths com range, saída apenas em reasoning, output truncado e ausência de turno terminal depois de recoveries sequenciais (`docs/diagnostics/navbrain-discovery-evaluation.md:264-274`, `docs/product/decisions.md:401-427`).

### Mecanismo do checkpoint atual

O tipo experimental `NavBrainEvidenceCheckpoint` schema 3 contém:

- `closedDecisionId` e `sourceSetFingerprint`;
- `claim { id, text, authority, validity, supportIds }`;
- observations consumidas com `id`, `path`, range, `sourceVersion`, `supportSummary`, validity e lifetime `consumed-reference`;
- `uncertainties`;
- métricas de seletividade (`src/test/navBrainEvidenceLifetimeHarness.ts:30-75`).

O support summary é derivado, normalizado e limitado a 240 caracteres (`src/test/navBrainEvidenceLifetimeHarness.ts:23-23`, `src/test/navBrainEvidenceLifetimeHarness.ts:874-882`). A projeção fornece claim, resumos por fonte, provenance, gaps lexicais e referências recuperáveis; fonte literal só retorna por recovery autorizada. Mudança de versão marca observation stale e claim `needs_revalidation`, bloqueando projeção (`src/test/navBrainEvidenceLifetimeHarness.ts:800-822`).

Não são mantidos no checkpoint: locator original, source literal, request/response bruto da tool, reasoning do provider ou transcript completo (`docs/diagnostics/navbrain-discovery-evaluation.md:252-258`). A fonte literal recuperada também não integra o resultado persistido.

Este checkpoint é **test-only e mecânico após uma decisão aceita**. Não é ainda o `DecisionCheckpoint` lifecycle-driven definitivo, nem está no AgentRuntime.

### Política adaptativa, pre-gating e integração runtime default-off

Depois do checkpoint/lifetime denso e da matriz sparse, o plano avançou para controle de aquisição e custo cognitivo:

- **Política adaptativa schema v3:** entrada pública/evaluator-free, seleção `allow | narrow | deny`, perfis econômicos versionados e regra de que evidência obrigatória nunca pode ser vetada por economia. O replay controlado das três células negativas do Z.AI ficou em `narrow | deny | deny`.
- **Dense × sparse:** a matriz sparse confirmou que seletividade aumenta a vantagem quando há 15 candidatos e apenas 1–3 fontes materiais. DeepSeek reduziu follow-up/end-to-end em **59,7%/25,4%**; Z.AI reduziu **65,8%/29,8%**. Isso separou retenção de seletividade.
- **Step 13 Z.AI pre-gated:** recovery tools foram ocultadas em checkpoint suficiente; passou 12/12 em 48 calls, com **-75,0%** follow-up input e **-34,1%** acquisition-inclusive input.
- **Step 14 default-off runtime projection:** provou no Extension Host que raw literal consumido pode sair do request real e ser substituído por checkpoint/provenance, sem esconder ordinary read tools.
- **Step 15 BoundedDecisionTurn:** reduziu a chamada suficiente a um turno de commit, sem tools investigativas. Com `latencyPreference: "fast"`, GLM passou de projection `732/556/456/13.766s` para bounded `644/71/0/3.654s` em input/output/reasoning/latência; DeepSeek também melhorou.
- **Step 16 runtime bounded:** a branch entrou em `AgentRuntime.run()` e confirmou que ferramentas foram filtradas antes do provider. DeepSeek usou `314` input / `92` output; Z.AI/GLM `312` input / `78` output / `0` reasoning.
- **Step 17 continuation projection:** primeiro caller real, ainda default-off. Continuations projetam evidência anterior versionada e removem literal consumido mantendo tools. Smoke lower-level reduziu DeepSeek `2700 -> 1466` input e Z.AI/GLM `2256/531/330/15.261s -> 1303/238/83/9.660s`.
- **Step 18 admission/fallback:** `AgentConversationRunner` só admite projection com checkpoint suficiente/fresh/gap-free, provenance versionada e consumed step indexes válidos; caso contrário cai para raw replay. Run `conversation-continuation-projection-2026-09-24T12-08-02-695Z` passou em ambos providers.
- **Step 19 provider-aware economics:** após admissão epistemológica, uma policy econômica pode negar projection com raw replay ou anotar preferência. Run `conversation-continuation-projection-2026-09-24T15-45-59-794Z` passou raw/projected/economic-denied; DeepSeek input `3118 / 1881 / 3118`, Z.AI/GLM `2545 / 1753 / 2545`.

Arquiteturalmente, isso muda o estado do projeto: a política já controla evidência e fallback no runtime real de continuation, mas ainda não define default amplo nem implementa NavNeuron completo.

## 6. DecisionState / primeiro núcleo epistemológico

| Elemento | Classificação atual | Evidência/limite |
| --- | --- | --- |
| `DecisionState` | **IMPLEMENTADO NO HARNESS** | Contrato e reducer em `src/test/navBrainDecisionStateHarness.ts:126-174`, sem import por produção. |
| `DecisionStatus` | **IMPLEMENTADO NO HARNESS** | Nove estados em `src/test/navBrainDecisionStateHarness.ts:1-10`. |
| `GapSignal` | **IMPLEMENTADO NO HARNESS** | Tipos lexical/contract/conflict/verification/model em `src/test/navBrainDecisionStateHarness.ts:30-35`. |
| `MaterialGap` | **IMPLEMENTADO NO HARNESS** | Materialidade, EvidenceNeed, referências e resolução em `src/test/navBrainDecisionStateHarness.ts:52-63`. |
| `EvidenceNeed` | **IMPLEMENTADO NO HARNESS** | Behavior/contract/literal/dependency/verification em `src/test/navBrainDecisionStateHarness.ts:37-41`. |
| `DecisionSupport` | **IMPLEMENTADO NO HARNESS** | Claim, observations, requirements, gaps, supersession e validity em `src/test/navBrainDecisionStateHarness.ts:84-93`. |
| `SupportRequirement` | **IMPLEMENTADO NO HARNESS** | Required/status/supportIds em `src/test/navBrainDecisionStateHarness.ts:43-50`. |
| `SufficiencyAssessment` | **IMPLEMENTADO NO HARNESS** | Avaliação determinística em `src/test/navBrainDecisionStateHarness.ts:655-722`. |
| `ClosureAssessment` | **IMPLEMENTADO NO HARNESS** | Separada de suficiência; execution/verification/outcome em `src/test/navBrainDecisionStateHarness.ts:725-755`. |
| `RetentionLease` | **IMPLEMENTADO NO HARNESS; slice B1 runtime default-off parcial** | Registry/reducer em `src/test/navBrainRetentionLeaseHarness.ts:6-78`, release em closure em `src/test/navBrainRetentionLeaseHarness.ts:122-166`. No B1 real, `AgentRuntimeContextProjection.retention` registra leases ativos antes de `closed`, leases liberados no fechamento e referências recuperáveis após closure somente no caminho explícito `enableContinuationDecisionLifecycleProjection`. |
| `DecisionCheckpoint` | **IMPLEMENTADO NO HARNESS; slice B1 runtime default-off parcial** | O checkpoint lifecycle-driven nasce somente em `closed`, é deep-frozen e separa histórico de freshness corrente em `src/test/navBrainDecisionCheckpointHarness.ts`. No B1 real, `buildAgentTaskContinuationDecisionLifecycleProjection(result)` emite um checkpoint lifecycle-driven a partir de read-tool steps versionados e o projeta via `AgentRuntimeContextProjection` somente quando `enableContinuationDecisionLifecycleProjection` está ativo. Isso ainda não é emissão semântica ampla para decisões gerais do Agent. |
| `ActivationSession` | **IMPLEMENTADO NO HARNESS** | Coordena decisões, grafo mínimo derivado, leases, WorkingSet, projeções, checkpoints, budgets, invalidação e teardown efêmero em `src/test/navBrainActivationSessionHarness.ts`; não está no AgentRuntime. |
| WorkingSet por consumidores | **IMPLEMENTADO NO HARNESS** | View derivada de leases em `src/test/navBrainWorkingSetHarness.ts:11-97`; não é o `AgentWorkingSet` operacional de produção. |
| `PromptProjection` | **IMPLEMENTADO NO HARNESS; slice runtime default-off implementado** | O harness mede seleção por consumidor, provenance, representações compacta/recovery/literal, freshness, hard budget, exclusões e contagem unique/replayed em `src/test/navBrainPromptProjectionHarness.ts`. No runtime real existe uma fatia default-off de `contextProjection` para evidência confirmada e continuation projection com admissão/fallback/economia; ela não é ainda o WorkingSet/PromptProjection completo orientado por decisões. |
| Executive Controller | **IMPLEMENTADO NO HARNESS** | Política pura e auditável em `src/test/navBrainExecutiveControllerHarness.ts`; escolhe categoria, next step e razões a partir de suficiência, blockers, budgets, risco, permissões e evidência corrente, sem executar ou mutar estado. |
| NavNeuron | **SOMENTE CONTRATO/DOCUMENTAÇÃO** | Não há `NavNeuronService` nem equivalente em `src`; partes experimentais são embriões, não integração. |

### Fluxo real do reducer experimental

```text
open
  --context_loaded--> assessing
assessing
  --gap/recovery_requested--> acquiring
acquiring
  --recovery_observed--> assessing
assessing
  --sufficiency_requested/passa--> sufficient
sufficient
  --outcome_proposed/admitido--> committed
committed
  --execution concluída ou não requerida + post_commit_advanced-->
       awaiting_verification, se obrigatória
       closed, se não houver verificação pendente
awaiting_verification
  --verification passed--> closed
```

Fonte: `src/test/navBrainDecisionStateHarness.ts:320-498` e `src/test/navBrainDecisionStateHarness.ts:500-560`. Invalidação antes de closure pode levar a `needs_revalidation`; `assessment_resumed` retorna a assessing; blocked é desvio terminal no harness; closed é histórico e não transiciona (`src/test/navBrainDecisionStateHarness.ts:327-329`, `src/test/navBrainDecisionStateHarness.ts:562-642`).

A regra de autoridade continua válida: **modelo interpreta e propõe; reducer/controller determinístico controla lifecycle, referência/versão, linkage, suficiência e fechamento**. Provider output produz eventos; somente `reduceNavBrainDecision()` altera `status`. A admissão de support exige observation válida e, para resolver gap, observation adquirida para a mesma decisão/gap (`src/test/navBrainDecisionStateHarness.ts:777-813`).

Suficiência é 100% determinística sobre requirements atuais, gaps mandatory, conflitos críticos e supports stale. Julgamento semântico ainda entra antes, ao propor claim/materialidade/outcome; a política pública aceita/classifica e o evaluator testa o significado. Closure depende separadamente de execution, verification e outcome.

## 7. Decision-state-forced-gap

- **Protocolo:** `navbrain-decision-state-forced-gap-v1` (`src/test/navBrainDecisionForcedGapHarness.ts:17-18`).
- **Fixture pública:** `scripts/test/fixtures/navbrain-discovery/decision-state-forced-gap.public.json`. Expõe objetivo, dois requirements, referências autorizadas versionadas, supports ativos, política do gap e verificação obrigatória.
- **Evaluator privado:** `scripts/test/fixtures/navbrain-discovery/decision-state-forced-gap.evaluator.json`. Sozinho contém required recovery `ref-auth-service`, paths/citações exigidas e assertions semânticas.
- **Separação:** o evaluator é carregado no Extension Host somente depois da proposta terminal do provider (`src/test/navBrainDecisionForcedGap.live.ts:175-188`).
- **Caps:** 2 model/provider calls por tentativa, 1 recovery, timeout de 120 s por call, deadline de 300 s por tentativa, 3 repetições (`scripts/test/prepare-navbrain-decision-state-experiment.mjs:54-62`).
- **Providers congelados:** DeepSeek `deepseek-v4-flash`, contexto esperado 64K/output 2.048; Z.AI via provider id `openai`, modelo `glm-5.3-flash`, output 4.096 (`scripts/test/prepare-navbrain-decision-state-experiment.mjs:63-75`).
- **Confinamento:** fixture pública/privada, runtime, projection e workspace são hash-bound; workspace hashes são comparados antes/depois; summaries omitem reasoning, raw response, literal recovery e credenciais (`scripts/test/prepare-navbrain-decision-state-experiment.mjs:175-214`, `src/test/navBrainDecisionForcedGap.live.ts:188-238`).
- **Testes determinísticos:** 10 do DecisionState + 6 do forced-gap; cobrem autoridade, gap, observation ≠ support, lifecycle, provenance, segunda recovery e evaluator fora do reducer.
- **Live:** sim. Na revisão comum `68dea16`, DeepSeek e Z.AI passaram 3/3 e seis calls cada. Z.AI: mediana 2.527 input, 1.919 output, 9.957 request chars, 45.841 ms. DeepSeek: 2.156 input, 367 output, 8.177 chars, 3.181 ms (`docs/diagnostics/navbrain-discovery-evaluation.md:467`).

Fixture causal:

```text
Ativo: rejected AuthResult -> requiresMfa=false
Ativo: authenticate -> AuthResult
Ausente: requiresSecondFactor(credentials) -> result.requiresMfa

Decision.open
  -> GapSignal(requiresSecondFactor)
  -> MaterialGap mandatory
  -> insufficient
  -> recovery(ref-auth-service)
  -> versioned Observation
  -> DecisionSupport ligado à observation/gap
  -> gap satisfied
  -> sufficient
  -> outcome=false, com cadeia de support e provenance completa
  -> committed
  -> execution not_required
  -> awaiting_verification
  -> private evaluator passed
  -> closed
```

Esse caminho até `closed` existe em código e ocorreu ao vivo. O passo final “emitir `DecisionCheckpoint` imutável a partir da transição” **não** existe nesse protocolo: o checkpoint schema 3 pertence ao harness anterior de lifetime, e sua substituição pelo checkpoint lifecycle-driven é etapa posterior ao PromptProjection.

## 8. Working Memory / Context Pipeline

### Produção atual

- O `ContextOrchestrator` decide NavBrain, attachments, RepoMap e ProjectMemory e devolve fontes rotuladas (`src/core/context/contextOrchestrator.ts:41-149`). Para Agent, NavBrain normalmente é diferido a tools; Chat/Shadow podem receber snippets antecipados (`docs/arquitetura-e-evolucao.md:81-87`).
- O `ContextCondenser` mantém mensagens recentes literais e traduz/condensa histórico/evidência quando a política pede. Defaults configuráveis: 6 mensagens recentes, input de 30.000 chars e output de 2.048 tokens (`package.json:455-489`).
- O budget do Agent deriva da context window e reserva de output. Defaults: janela 8.192, output 1.024, aproximação 3 chars/token; caps derivados para contexto inicial, follow-up, history, observation e receipts (`src/core/agent/agentWorkingMemory.ts:3-68`).
- Histórico é um sufixo cronológico. O passo mais recente pode ter observation recortada; passos anteriores omitidos viram receipts (`src/core/agent/agentWorkingMemory.ts:71-116`).
- No JSON fallback, histórico selecionado vira `previousSteps` em uma única user message (`src/core/agent/jsonAgentTurnDriver.ts:90-169`). No nativo, cada passo volta a assistant tool call + tool result (`src/core/agent/nativeAgentTurnDriver.ts:152-268`). O OpenAI-compatible transforma essa estrutura em Chat Completions messages (`src/providers/openaiCompatible/openaiChatProtocol.ts:223-269`).

### Discrepâncias e retenção

Assistant content e reasoning são contabilizados pelo estimador **quando já estão em mensagens**, mas não pelo estimador de `AgentStep` que escolhe o histórico; a restauração nativa ocorre depois. Logo a discrepância estimativa/request ainda existe. B1.8 adiciona medição request-effective depois da reconstrução final, com `budgetDelta`, chars de reasoning, assistant replay e duplicação de reasoning/assistant replay. Tool observations continuam no prompt enquanto estiverem no sufixo; depois sobrevivem só como receipts e podem ser relidas. Não há consumer-driven expiry em produção.

Mecanismos atuais de redução:

1. ContextCondenser da conversa/repository evidence;
2. limites por fonte e snippets;
3. Working Memory de Agent por sufixo + clipping;
4. receipts de passos omitidos;
5. SubtaskReceipts em vez de transcripts de children;
6. tool schema paging por change set;
7. medição request-effective de prompt final para impedir claims econômicos cegos.

Mecanismos somente experimentais:

- locator-only orientation;
- raw replay × evidence checkpoint;
- gap-triggered recovery;
- `RetentionLease`;
- WorkingSet por consumidores;
- PromptProjection epistemológica genérica.

## 9. Memória do Nav

| Sistema | Função atual | Armazenado/recuperável | Ativo/projetado | Durável entre execuções |
| --- | --- | --- | --- | --- |
| NavBrain | Índice e busca de código/docs versionados | Índice, manifest e vetores persistidos; fonte real recuperável por tool | Produção projeta snippets top-k; locators só experimentais | Sim, por workspace/global storage |
| ProjectMemory | Fatos, decisões, convenções, known issues e runs úteis | JSON schema 1, dedupe/prune; até 120 entries, 40 tasks | Até 6.000 chars no contexto conforme intenção | Sim (`src/core/projectMemory/projectMemory.ts:11-16`, `src/core/projectMemory/projectMemory.ts:328-344`) |
| Working Memory de produção | Histórico operacional recente do Agent | `AgentStep[]` em memória durante run; detalhes antigos viram receipts | Recent steps + receipts entram no request | Não como memória cognitiva; somente snapshots/histórico derivados |
| DecisionCheckpoint | Consolidação epistemológica de decisão fechada | Checkpoint lifecycle-driven recuperável no harness; slice B1 run-scoped em continuation | Projetado no B1 default-off por `AgentRuntimeContextProjection`; não no Agent geral | Não durável em produção |
| SubtaskReceipt | Consequência compacta de child, SHA, aceite, verificação, issues e undo | Persistido junto ao estado do grafo para resume | Passado a children/dependentes e agregado | Sim enquanto estado de orquestração persistido (`docs/architecture/subtask-orchestration.md:209-236`) |
| NavNeuron | Ativação, validade, relações e lifetime orientados por decisão | Não existe como store/service | Não projeta nada em produção | Não existe |

A distinção arquitetural aceita é:

```text
stored        = existe em storage/session
recoverable   = pode ser reobtido por referência/tool
WorkingSet    = tem consumidor ativo
projected     = foi escolhido para a inferência atual
durable       = sobrevive à execução/processo
```

Hoje somente o harness de WorkingSet mede explicitamente as três primeiras camadas de atenção; a produção ainda não usa leases.

## 10. NavNeuron

Normativamente, NavNeuron é o futuro limite de ativação, relações mínimas, provenance, validade e lifetime dentro do subsistema conceitual NavBrain. Não é oracle, executor, ferramenta, permission manager nem truth engine (`docs/architecture/epistemic-memory.md:32-47`).

Embriões experimentais e slices runtime confirmados:

- versioned Observations/References;
- derived Claims/DecisionSupport;
- source validity e `needs_revalidation`;
- DecisionState e gaps;
- consumer-driven RetentionLease;
- WorkingSet derivado;
- checkpoint e recovery versionada específicos do lifetime harness;
- `contextProjection` default-off em `AgentRuntime`;
- `BoundedDecisionTurn` commit-only default-off;
- continuation projection com admissão determinística e gate econômico provider-aware.

Ainda não existem:

- `NavNeuronService` ou componente equivalente de produção;
- `ActivationSession` de produção;
- EpistemicGraph persistente;
- associação multi-hop;
- relações AST/LSP estruturais;
- saliência dinâmica geral;
- memória procedural;
- Executive Controller formal em produção;
- integração completa do lifecycle epistemológico ao AgentRuntime.

Assim, NavNeuron hoje é arquitetura aceita + mecanismos test-only separados + slices default-off no runtime para projeção/commit/continuation. `DecisionState` organiza a necessidade; Observation registra aquisição versionada; DecisionSupport/Claim interpreta; validity bloqueia support stale; leases governam lifetime; provenance permite auditoria/recovery. Essa cadeia já é coerente no harness, e partes dela já foram provadas na fronteira real de prompt do AgentRuntime, mas ainda não formam um serviço integrado.

## 11. Subtasks e orquestração

Implementado:

- decomposição de trabalho amplo em `AgentTaskGraph`, com operações, dependências, budgets, allowed tools e write sets;
- execução sequencial de children no mesmo `AgentRuntime`, com tools/path scope reduzidos;
- raiz/change set permanece autoridade; child não expande próprio escopo;
- receipts com changed files, before/after SHA, exported contracts, acceptance, verification, unresolved issues e undo;
- SHA revalidation antes de skip/resume, stale/block de dependentes;
- uma correção limitada por child;
- até duas continuations do child;
- persistência do grafo e seleção de resume entre múltiplos graphs por run ID, artifact/goal e recência apenas como desempate positivo;
- ambiguidade de resume para sem executar provider/tool;
- dependências recebem receipt/referências e releem conteúdo exato quando necessário.

Evidência: `docs/architecture/subtask-orchestration.md:14-26`, `docs/architecture/subtask-orchestration.md:47-85`, `docs/architecture/subtask-orchestration.md:333-362`.

O scheduler identifica batches “parallel-ready” com write sets disjuntos, mas a primeira implementação continua executando sequencialmente; não há execução paralela de children comprovada (`docs/architecture/subtask-orchestration.md:16-16`, `docs/architecture/agent-runtime.md:241-241`).

Limites abertos registrados:

- controles explícitos de quantidade de evidência além dos budgets de profile;
- final response agregado mais receipt-aware;
- comparação E2E direct loop × orchestrated para modelos pequenos/médios/grandes (`docs/architecture/subtask-orchestration.md:500-504`);
- sem dependency graph semântico completo; companions são referências para releitura;
- `unresolvedIssues` é declaração do modelo e não prova semântica;
- minimalidade das mutações e atribuição de defeitos continuam problemas de qualidade conhecidos.

## 12. Shadow, Chat, Auto e Agent

| Modo | Estado arquitetural |
| --- | --- |
| Auto | Produção. Intenção é classificada antes do roteamento e resolve Chat/Agent/Shadow; testes cobrem repo task → Agent e conversa → Chat (`src/core/conversationWorkflow.ts:4-20`, `src/test/conversationWorkflow.test.ts`). |
| Chat | Produção. Usa provider direto, histórico/context pipeline, anexos, NavBrain/ProjectMemory conforme política e condenser opcional. Não recebe tools do Agent. |
| Agent | Produção e mais maduro estruturalmente: runtime, tools, approvals, subtasks, verifier, correction, review, history, undo e memory. Ainda usa memória por budget/recência, não a arquitetura decision-scoped. |
| Shadow | Produção, read-only. Gera um arquivo focado em documento virtual estável; pode reparar envelope Markdown e usar documentação web aprovada. Nunca aplica arquivos (`docs/architecture/agent-runtime.md:136-150`, `src/core/shadow/shadowRunner.ts:75-136`). |

## 13. Providers

Providers/protocolos reais:

- **NVIDIA:** adaptador dedicado sobre Chat Completions OpenAI-compatible.
- **Ollama:** adaptador local `/api/chat`, native tools e usage quando disponível.
- **OpenAI-compatible genérico:** qualquer profile com `endpoint` + chave canônica. DeepSeek e Z.AI/GLM usam este caminho; não há classe separada `DeepSeekProvider` ou `ZAIProvider` (`src/providers/providerFactory.ts:12-55`).
- **DeepSeek:** política de request e validação específica de thinking/replay, ainda transportada pelo adaptador genérico (`src/core/modelRequestPolicy.ts:17-36`, `src/providers/openaiCompatible/openaiChatProtocol.ts:124-153`).
- **Z.AI/GLM:** testado como provider id `openai` + endpoint/profile GLM no protocolo forced-gap, não como provider dedicado (`scripts/test/prepare-navbrain-decision-state-experiment.mjs:71-75`).

Todos os três adaptadores concretos declaram `streaming: false`; requests usam resposta completa (`src/providers/nvidia/nvidiaProvider.ts:18-27`, `src/providers/ollama/ollamaProvider.ts:44-52`, `src/providers/openaiCompatible/openaiCompatibleProvider.ts:21-30`). O protocolo OpenAI-compatible envia `stream: false` (`src/providers/openaiCompatible/openaiChatProtocol.ts:35-53`). Portanto streaming está no contrato de capabilities, mas **não está implementado** nos transports atuais.

`reasoning_content` é parseado, preservado em respostas e reenviado no histórico nativo; para DeepSeek thinking com tools, ausência de replay bloqueia o request antes do transporte. Isso resolve validade do protocolo, mas reasoning continua contribuindo para replay/custo e não é evidência.

Embeddings do NavBrain atualmente são apenas Ollama. OpenAI-compatible/NVIDIA não implementam a interface de embeddings do NavBrain.

## 14. Testes e evals

| Camada | Implementação atual | O que comprova / não comprova |
| --- | --- | --- |
| Unitários/determinísticos | `src/test/**/*.test.ts`; 612 passando no Extension Test Host | Regras, reducers, policies, parsers, stores, tools, reconciliação, harnesses e gates runtime default-off. Não comprova comportamento estocástico live além dos smokes separados. |
| Extension Host integration | `npm test` via `.vscode-test.mjs`, somente `out/test/**/*.test.js` | Ativação, VS Code APIs, filesystem/storage e integração local. Não inclui `.live`, `.e2e` ou `.smoke`. |
| Harnesses experimentais | acquisition, lifetime, DecisionState, forced-gap, leases, WorkingSet | Isola hipóteses e contratos; alguns são deterministicamente simulados, sem alterar produção. |
| Paid/live evals | entry points `.live.ts` + manifests/batch runner | Comportamento real de DeepSeek/Z.AI sob fixture, caps, usage e evaluator privado. Não rodam na suíte comum e exigem autorização/chave. |
| Agent E2E | `.vscode-test.agent-e2e.mjs`, `npm run test:agent:e2e[:cloud]` | Loops reais com provider/fixture e writes controlados; depende de modelos/credenciais. |
| Ability smoke | `.vscode-test.agent-smoke.mjs`, `npm run test:agent:smoke` | Classifica modelos instalados/capacidade; pode pular indisponíveis. |
| VSIX installed smoke | `scripts/test/run-navbrain-installed-smoke.mjs` e diagnóstico manual | Pacote instalado, profile isolado e caminhos específicos; não equivale à suíte inteira nem a release pública. |
| Release smoke | checklist manual em `docs/product/release-readiness.md` | Instalação, configuração, edição, receipt, memory e undo em profile limpo. Evidência completa mais recente: 0.1.2. |

Principais evals ativos/registrados:

- selective-context v3: concluído, inconclusivo (A 6/9, B 5/9, C 6/9), bloqueado para novo spend até recalibração SC-2 (`docs/README.md:22-22`);
- locator representation: passou 72,7%;
- evidence acquisition v1: fechou negativo para custo em ambos providers, positivo para qualidade/provenance;
- Evidence Lifetime/Replay v2 dense: passou nos dois providers, com economias líquidas positivas;
- decision-state-forced-gap: passou 3/3 nos dois providers;
- RetentionLease: seis regressões focadas, passou;
- decision-oriented WorkingSet: cinco regressões focadas, passou;
- PromptProjection sobre esse WorkingSet: seis regressões focadas passaram; caracteres totais, únicos, repetidos e deliberadamente excluídos são mensuráveis. A fronteira de checkpoint foi medida ao vivo na matriz dense × sparse, mas a PromptProjection genérica ainda não foi adotada no runtime.
- DecisionCheckpoint lifecycle-driven: nove regressões focadas passaram; emissão ocorre somente na transição autoritativa para `closed`, o payload é imutável e uma avaliação separada bloqueia projeção stale/missing sem reescrever o passado.
- dense × sparse: DeepSeek e Z.AI passaram 12/12 por branch. DeepSeek adquiriu mediana de 20,0% dos 15 candidatos e reduziu input de follow-up/end-to-end em 59,7%/25,4%; Z.AI adquiriu 13,3% e reduziu 65,8%/29,8%. A redução inicial de 73,1% é de caracteres serializados, não de tokens observados.
- adaptive evidence policy schema v3: passou live gates em DeepSeek e Z.AI; Z.AI pre-gated passou 12/12 em 48 calls com recovery tool escondida quando checkpoint suficiente.
- AgentRuntime `contextProjection`: smoke default-off passou no Extension Host com DeepSeek e Z.AI/GLM, medindo request/input/output/reasoning/latência sem armazenar prompts/credenciais.
- `BoundedDecisionTurn`: passou com hard tool boundary, prompt compacto e fast-effort policy; reduziu custo cognitivo do GLM e melhorou DeepSeek no smoke.
- continuation projection: lower-level smoke, real `AgentConversationRunner` smoke, repeated profile matrix e Step 19 economic-denied smoke passaram. Repeated profile matrix produziu 10 successful reports por perfil; DeepSeek estável em default/disabled/enabled thinking, GLM com input menor em low/high/max, mas sem default global por tradeoffs de output/reasoning/latência.

## 15. Release readiness

Para **uso privado**, o checklist principal está fechado: package, instalação isolada, provider local, Agent edit, receipt, ProjectMemory e undo já foram demonstrados. Provider onboarding de Ollama e DeepSeek também está fechado; NVIDIA e providers sem acesso são fora de escopo, não falhas (`docs/product/release-readiness.md:26-51`, `docs/product/release-readiness.md:60-62`). Não há release público planejado.

Pendências de release/smoke objetivas:

- não há smoke completo de edição/undo documentado para o pacote atual `0.1.6`; o completo é `0.1.2`;
- `Nav: Clear NavBrain Storage` e falha intencional com Ollama parado permanecem checks opcionais, não blockers (`docs/product/release-readiness.md:45-47`);
- drag/drop físico do Explorer ainda carece de confirmação interativa, embora payload tenha cobertura (`docs/product/release-readiness.md:22-22`).

Riscos conhecidos relevantes:

- discrepância entre prompt budget estimado e replay nativo efetivo;
- reasoning duplicável entre operações derivadas da mesma resposta;
- ausência de deadline global do Agent;
- transports sem streaming;
- review advisory e reports semânticos declarativos;
- context/memory epistemológica ainda test-only;
- web é opt-in, exige aprovação e bloqueia hosts privados por default; writes/commands permanecem sob registry/policy;
- segredos ficam em VS Code Secret Storage e os artifacts dos evals omitem credenciais/reasoning/raw response.

## 16. Dívida e contradições documentais

Somente divergências concretas encontradas:

1. `docs/product/release-readiness.md:20-24` e `:32` tratam `0.1.2` como manifest/package atual. `package.json:4` e outros docs atuais mostram `0.1.6`. A evidência de smoke completo continua válida como histórica para 0.1.2, mas o rótulo “current manifest” está stale.
2. `docs/architecture/agent-runtime.md:201` ainda intitula a seção “Planned File Subtask Orchestrator”, embora a orquestração esteja implementada e validada em `docs/architecture/subtask-orchestration.md:14-24` e no código `agentSubtaskOrchestrator.ts`.
3. `docs/diagnostics/navbrain-discovery-evaluation.md:343` mantém o heading “Next protocol” para um protocolo cujo status e resultados posteriores já são completos.
4. O protocolo live forced-gap continua terminando em `closed` sem emitir o checkpoint novo dentro daquela execução congelada. O harness posterior agora cobre a emissão lifecycle-driven e sua composição na ActivationSession; isso não retroage nem altera o protocolo live versionado.
5. `docs/architecture/context-pipeline.md` ainda manda “Evaluate small locator packets”, embora o locator packet já tenha sido avaliado offline e em acquisition. Relações estruturais e progressive activation continuam pendentes; a parte de locators está stale.
6. `src/test/navBrainEvidenceLifetimeHarness.ts` declara checkpoint `schemaVersion: 3`, enquanto o formatter imprime literalmente “NavBrain evidence checkpoint v2”.
7. ADRs 24–26 preservam status “forced-gap pending”; os ADRs posteriores corrigem o estado global. Como histórico de decisão, os resultados antigos são explicáveis, mas sem essa leitura temporal parecem contradizer o estado atual.

## 17. Mapa final de maturidade

| Componente | Produção | Experimental | Documentado | Próximo gate |
| --- | --- | --- | --- | --- |
| AgentRuntime | Sim | `contextProjection`/continuation projection default-off, live smokes | Sim | C1: benchmark fixo e custo por tarefa correta antes de nova intervenção |
| WorkingMemory | Sim, por budget/recência | Telemetria seletiva + projection seam | Sim | Paridade com request efetivo e lifetime decisório amplo |
| ContextCondenser | Sim | Selective-context evals | Sim | Métricas/reliability, sem gate imediato |
| NavBrain | Sim | Discovery evals | Sim | Manter freshness; política adaptativa depois dos gates |
| Locators | Não no fluxo | Sim, módulo + harness/live | Sim | Política adaptativa antes de adoção |
| Evidence Lifetime | Parcial, via continuation projection default-off | Sim, dense/sparse/adaptive/runtime gates passaram | Sim | C1 mede impacto em tarefas fixas antes de ampliar |
| DecisionCheckpoint | Parcial, emissão/projection lifecycle-driven no B1 continuation default-off | Sim, lifecycle-driven, composto e medido | Sim | Generalização depende de gargalo medido em C1 |
| DecisionState | Não | Sim, reducer completo | Sim | Já liberou leases/WorkingSet |
| MaterialGap | Não | Sim | Sim | Generalização só após projeção/sessão |
| SufficiencyAssessment | Não | Sim | Sim | Entrada do controller; medir na matriz |
| RetentionLease | Parcial, metadados B1 default-off na continuation | Sim | Sim | Generalização só se C1 mostrar retenção sem consumidor como gargalo |
| WorkingSet por consumidores | Não | Sim | Sim | Integração futura depende de gargalo medido em C1 |
| PromptProjection | Parcial, runtime default-off/continuation | Sim, boundary mensurável e session-scoped | Sim | Não ampliar default antes de novo gate |
| ActivationSession | Não | Sim, run-scoped | Sim | Integração futura depende de gargalo medido em C1 |
| NavNeuron | Não | Embriões + slices runtime default-off | Sim | Não existe serviço de produção; C1 congela arquitetura especulativa |
| Executive Controller | Parcial, economic/admission policy para continuation | Sim, mínimo e auditável | Sim | Generalização futura depende de gargalo medido em C1 |
| ProjectMemory | Sim | Testes | Sim | Curadoria/evolução incremental |
| Subtask orchestration | Sim, sequencial | E2Es/model diagnostics | Sim | Comparativos e evidence limits |
| Verification | Sim | Live E2Es | Sim | Melhorar cobertura semântica/UX |
| Shadow | Sim | Model smokes | Sim | Robustez/model coverage |

## 18. Fluxo arquitetural final

### A) Fluxo implementado hoje

```text
User/Webview
  -> ChatViewProvider
  -> Intent + Mode + ModelRouter
  -> ContextOrchestrator
       -> RepoMap / Attachments / ProjectMemory
       -> NavBrain lexical|semantic -> snippets
       -> optional ContextCondenser
  -> Chat | Shadow | AgentConversationRunner
                         |
                         +-> plan/explore/resume
                         +-> direct AgentRuntime
                         |     OR sequential SubtaskOrchestrator
                         |            -> child AgentRuntime
                         |            -> SubtaskReceipt + SHA + verification
                         +-> Native/JSON driver -> Provider
                         +-> default-off contextProjection for admitted continuations
                         |     -> checkpoint/provenance projection
                         |     -> consumed raw literal omission
                         |     -> epistemic admission + optional economic fallback
                         +-> tool registry -> workspace/commands/tests/etc.
                         +-> recent-step Working Memory + compact old receipts
                         +-> verifier -> one correction -> reviewer
                         +-> result/history/undo
  -> eligible summary -> ProjectMemory
  -> UI response/activity

NavBrain lifecycle (lateral):
workspace -> reconcile -> source manifest/version -> index/vector reuse
          -> committed source-change event
```

### B) Fluxo alvo já aceito/documentado

```text
Workspace / tools / diagnostics
  -> NavBrain: memória recuperável e referências versionadas
  -> ActivationSession (run-scoped)
       -> DecisionState.open
       -> GapSignal -> MaterialGap
       -> Executive Controller: recover | verify | act | ask | uncertain | stop
       -> Observation versionada
       -> DecisionSupport / Claim + provenance + validity
       -> SufficiencyAssessment
       -> Decision committed
       -> AgentRuntime action / verifier
       -> Decision closed
       -> immutable DecisionCheckpoint
       -> release RetentionLeases
  -> WorkingSet = nós com consumidores válidos
  -> PromptProjection = menor representação necessária nesta call
  -> LLM
  -> novas ações/observações

Literal/reasoning/tool transcript consumido
  -> sai da atenção
  -> permanece recuperável por referência quando autorizado
```

## 19. Próximo passo oficial

- **Próximo passo:** seguir para **C1.9 — intervenção direcionada ou expansão de benchmark a partir do bottleneck report**. C1 não adiciona nova arquitetura especulativa; ele define manifest/versionamento de tarefas, schema de relatório, testes negativos de otimização, fixtures reproduzíveis, baseline arms, baseline repetível e relatório de gargalo para custo por tarefa verificada correta. C1.5 já congelou Arm A como raw replay para todas as tarefas e Arm B como B1 lifecycle projection somente para a tarefa continuation-eligible. C1.6 executou o primeiro piloto live em DeepSeek e Z.AI/GLM com 12/12 células diagnósticas e 12 chamadas capadas. C1.7 repetiu a matriz estável 10 vezes por célula, com 120/120 células passando. C1.8 concluiu que o gargalo mensurado é variância de completion no GLM/Z.AI e que a cobertura do benchmark ainda limita claims amplos.
- **Gate recém-fechado:** C1.8 bottleneck report. O relatório `docs/diagnostics/c1-fixed-task-bottleneck-report-2026-09-24.md` compara C1.6 e C1.7, confirma que input/request foram determinísticos, preserva o sinal positivo da projection no único par raw/projection atual, aponta outliers GLM/Z.AI de output/reasoning/latência e impede conclusões não observadas sobre rereads, recovery, post-sufficiency, verifier ou subtasks.
- **Gate recém-fechado:** C1.7 repeated pilot. O runner `test:agent:c1-repeat-pilot` executou 10 repetições da matriz C1.6 em um Extension Host, com 120 chamadas reais capadas e artifact sanitizado. O run `c1-fixed-task-diagnostic-pilot-2026-09-24T20-11-31-567Z` confirma estabilidade diagnóstica completa, melhora mediana da projeção no único par raw/projection atual e persistência de outliers GLM em output/reasoning/latência.
- **Gate recém-fechado:** C1.6 diagnostic pilot. O runner dedicado `scripts/test/run-agent-fixed-task-diagnostic-pilot.mjs` abriu o Extension Host real, usou os perfis/chaves do VS Code, executou a matriz de 12 células definida pelo manifest público + baseline arms e gravou artifact sanitizado sem prompts, raw responses, reasoning bruto ou credenciais. O primeiro run sem `latencyPreference: fast` falhou no GLM por resposta visível vazia após gastar reasoning; a versão corrigida passou em `c1-fixed-task-diagnostic-pilot-2026-09-24T19-58-57-656Z`. Isso é dado diagnóstico inicial, não conclusão estatística.
- **Gate recém-fechado:** Step 19, provider-aware economic admission/fallback para continuation projection. O gate passou com focused tests, smoke live raw/projected/economic-denied em DeepSeek e Z.AI/GLM, telemetry `denied_economic` e fallback raw sem enfraquecer suficiência, provenance, freshness, tools, approvals, verification ou mutation authority.
- **Base criada neste início de B1:** `src/core/agent/agentDecisionLifecycle.ts` define lifecycle puro/default-off para decisão, observação, support, suficiência, commit, closure, checkpoint, projection e leases mínimos. `src/test/agentDecisionLifecycle.test.ts` cobre os invariantes centrais: `Observation != Support`, checkpoint apenas em `closed`, projection compatível com `AgentRuntimeContextProjection` e leases liberadas após closure.
- **Primeiro wiring real de B1:** `AgentConversationRunner` agora aceita `enableContinuationDecisionLifecycleProjection`. Quando a flag está ativa, `buildAgentTaskContinuationDecisionLifecycleProjection(result)` transforma read-tool steps versionados em lifecycle `Observation`s, admite um support mínimo de continuação, registra leases ativos antes de closure, fecha a decisão, registra liberação dos leases, emite `DecisionCheckpoint` e alimenta a projection já provada. Quando a flag está ausente, o runner reporta `flag_disabled` e preserva replay bruto. Isso ainda não é suporte semântico proposto pelo modelo para decisões gerais do Agent.
- **Medição B1.8 concluída:** `measureAgentProviderRequestShape()` e `measureAgentEffectiveRequest()` medem o request final enviado ao provider e expõem `providerPromptChars`, `budgetDelta`, reasoning chars, assistant replay chars, tool observation/tool-call chars e duplicação de reasoning/assistant replay sem gravar conteúdo bruto. Native/JSON drivers registram isso após montagem final; o JSON repair também é medido. A suíte determinística cobre o helper puro e um replay nativo multi-tool com reasoning duplicado.
- **A/B B1.9 concluído:** run `conversation-continuation-projection-2026-09-24T17-36-41-393Z` passou com raw replay, projection legado, lifecycle projection e economic-denied fallback em DeepSeek e Z.AI/GLM. O lifecycle branch preservou consequência final/provenance, ocultou literais crus consumidos, manteve read-tool surface, fez uma live call por branch, admitiu checkpoint lifecycle-driven e registrou `RetentionLease` release (`9` ativos antes de `closed`, `0` depois, `9` liberados, `8` referências recuperáveis). DeepSeek reduziu input `3118 -> 1867`; Z.AI/GLM reduziu input `2249 -> 1738` e reasoning `789 -> 457`.
- **Continua fora do escopo após B1:** habilitação ampla/default de `contextProjection`, integração completa `DecisionState → ActivationSession → RetentionLease → PromptProjection` no Agent geral, criação de `NavNeuronService` de produção, associação multi-hop, grafo estrutural persistente e qualquer dependência nova de modelo/decisor externo.
- **Novo critério de avanço:** qualquer próxima intervenção precisa sair de uma hipótese registrada e de um gargalo observado no C1, não de arquitetura conceitualmente interessante.

## Registro da auditoria

Arquivos principais consultados:

- `package.json`, `.vscode-test.mjs`, `.vscode-test.agent-e2e.mjs`, `.vscode-test.agent-smoke.mjs`;
- todos os documentos exigidos no pedido;
- `src/extension.ts`, `src/ui/chatViewProvider.ts`;
- `src/core/agent/*` relevantes a runtime, memória, continuations, subtasks, verifier, reviewer e undo;
- `src/core/context/*`, `src/core/projectMemory/*`, `src/core/navBrain/*`;
- `src/providers/*`;
- harnesses DecisionState, forced-gap, lifetime, RetentionLease e WorkingSet;
- harnesses e testes da PromptProjection mensurável, DecisionCheckpoint lifecycle-driven, ActivationSession run-scoped e Executive Controller mínimo;
- fixtures pública/privada e scripts de preparação/batch do forced-gap.

Comandos executados pela auditoria original e pela atualização consolidada:

- inspeções locais com `rg`, `rg --files`, `Get-Content`, `Get-ChildItem`, `git status`, `git log` e `git rev-parse`;
- `npm run preflight`;
- `npm run package`;
- `git diff --check` após a escrita deste relatório (exit 0 para o diff rastreado);
- `git diff --no-index --check -- /dev/null docs/arquitetura-details.md` para o arquivo novo: nenhuma falha de whitespace foi apontada; o status 1 é o status normal de “há diferenças” contra arquivo vazio.
- `npm test` em 2026-09-24: pretest completo e **640 passing**; resolução remota do VS Code bloqueada por `EACCES`, runner reutilizou a instalação local `1.139.0`.

Workspace: **não permaneceu byte a byte inalterado**, porque este pedido autorizou atualizar a documentação. A auditoria original preencheu `docs/arquitetura-details.md`; a atualização consolidada de 2026-09-24 também ajustou os MDs ativos que apontavam para gates ou contagens antigas. Nenhum arquivo de código, configuração ou fixture foi editado por esta atualização documental. Nenhuma chamada de modelo ou provider pago foi executada nesta consolidação. O runner tentou resolver a versão do VS Code pela rede, recebeu `EACCES` e usou a instalação local `1.139.0`; não houve download.

Atualização posterior autorizada: depois da auditoria somente leitura, o desenvolvimento prosseguiu com os slices experimentais de PromptProjection, DecisionCheckpoint, ActivationSession e Executive Controller, além do protocolo e das execuções da matriz sparse. A política adaptativa schema v3 agora possui input evaluator-free profundamente imutável, opções públicas de cobertura/custo, seleção determinística `allow | narrow | deny`, gate rigoroso de segunda recovery e perfis econômicos versionados que não podem vetar evidência obrigatória. O replay controlado das três células negativas do Z.AI continua em `narrow | deny | deny`; seus custos evitados permanecem contrafactuais offline. A fronteira `navbrain-adaptive-evidence-v1` também está implementada no runner experimental: aquisição/raw replay permanecem controles, e somente a entrega literal do checkpoint passa pelo controller. A primeira calibração DeepSeek preservou uma falha de provenance causada por resposta terminal sem recovery apesar de gap público; a calibração corrigida passou. O main seguinte expôs que o alias adaptativo não herdava o primeiro read obrigatório da matriz sparse; ambos os protocolos agora compartilham essa regra e uma regressão.

Atualização consolidada 2026-09-24: os Steps 14–19 levaram uma parte controlada da arquitetura para a fronteira real do AgentRuntime sem ativação ampla. `contextProjection` default-off, `BoundedDecisionTurn`, runtime bounded branch, continuation projection, admission/fallback determinístico, profile matrix e provider-aware economic fallback passaram seus gates. O Gate B1 adicionou a base production-facing de lifecycle decisório, ligou esse lifecycle à continuation projection somente via `enableContinuationDecisionLifecycleProjection`, registrou retention metadata, mediu o request efetivo e passou A/B live em DeepSeek + Z.AI/GLM. O fluxo de produção amplo ainda não usa NavNeuron completo nem projection default; apenas callers explícitos e controlados podem usar a projeção experimental. O próximo bloco C1 muda a mentalidade para programa experimental: benchmark fixo, custo por tarefa correta, repetição, testes negativos e escolha da próxima intervenção somente após gargalo medido. C1.1 já define o manifest versionado e sua validação determinística; C1.2 já define o report schema e o cálculo de custo por tarefa verificada correta; C1.3 já prova deterministicamente quando a otimização deve ser bloqueada; C1.4 já versiona as primeiras cinco fixtures fixas com separação público/privado e validação determinística; C1.5 já congela Arm A/Arm B e expande 12 células determinísticas para o piloto; C1.6 já rodou o primeiro piloto live com 12/12 células diagnósticas, 12 chamadas capadas e artifact sanitizado; C1.7 repetiu a matriz estável 10 vezes por célula com 120/120 passes; C1.8 produziu o bottleneck report e nomeou variância de completion no GLM/Z.AI como gargalo observado, com cobertura de benchmark como limite de atribuição. O próximo passo é C1.9: definir intervenção direcionada ou expansão do benchmark a partir desse relatório.
