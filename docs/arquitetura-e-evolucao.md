# Nav — arquitetura e evolução

Status: active
Updated: 2026-09-20

## Objetivo e escopo

Visão consolidada do Nav: implementação atual, direção de evolução e critérios para validar as próximas mudanças. Cobre funcionalidades, NavBrain, memória e ciclo do agente; a seção de evolução distingue propostas de capacidades implementadas.

Complementa os documentos de [arquitetura](architecture/overview.md), que detalham cada componente. A proposta de contexto seletivo fica centralizada aqui enquanto estiver em avaliação; seu [protocolo](diagnostics/selective-context-experiment.md) congela o experimento e o [catálogo de métricas](diagnostics/selective-context-metrics.md) define coleta, fórmulas, disponibilidade e agregação. Resultados gerais continuam registrados no [diagnóstico de desempenho e qualidade](diagnostics/performance-quality.md).

## Visão geral

Extensão de VS Code em TypeScript, com interface em Webview e execução no Extension Host. Integra Ollama, NVIDIA e endpoints compatíveis com OpenAI. Os perfis em `nav.models` definem capacidades, limites e provedor; chaves ficam no Secret Storage do VS Code.

O Nav controla contexto, ferramentas, permissões e validação. Os modelos participam por papéis, como executor, planejador, revisor, condensador (`context`) e embeddings (`embedding`).

| Modo | Comportamento |
| --- | --- |
| Auto | Detecta a intenção e seleciona o fluxo. |
| Chat | Conversa com contexto do projeto quando relevante. |
| Agent | Investiga, modifica e valida o workspace por ferramentas. |
| Shadow | Gera um rascunho de código para estudo, sem aplicar arquivos. |

Inclui anexos de arquivos/pastas, gerenciamento de modelos, histórico e atividades, ferramentas de arquivos, terminal, testes, Git, diagnósticos, preview e pesquisa web opcional. Oferece desfazer a última execução quando existe um plano de undo.

## Arquitetura da implementação atual

Esta seção descreve o checkout executável em `nav.nav@0.1.6`. “Atual” significa implementado e coberto pelo código; ideias aceitas, mas ainda não entregues, aparecem somente nas seções de evolução.

### Mapa de camadas e dependências

```text
VS Code
├── comandos, configuração, Secret Storage e filesystem
└── Webview
      ↓ mensagens tipadas
extension.ts — composition root e API pública v1
      ↓
ChatViewProvider — fachada da aplicação por conversa
      ├── intenção + modo → workflow
      ├── ContextOrchestrator → anexos / RepoMap / NavBrain / ProjectMemory
      ├── ModelRouter → perfil e papéis
      └── execução
          ├── Chat → AIProvider
          ├── Shadow → contexto web opcional → documento virtual read-only
          └── AgentConversationRunner
                ├── exploração / plano / subtarefas
                ├── AgentRuntime → AgentToolRegistry → ferramentas
                └── verificação → correção limitada → revisão

Persistência lateral
├── VS Code Settings: perfis e políticas
├── Secret Storage: credenciais
└── globalStorage: NavBrain/ProjectMemory por workspace + estado global de subtarefas
```

| Camada | Responsabilidade atual | Não deve assumir |
| --- | --- | --- |
| `src/extension.ts` | Compor serviços, registrar comandos/lifecycle e publicar a API da extensão. | Decidir intenção, executar ferramentas ou armazenar regra de domínio. |
| `src/ui/` | Renderizar Webview/Settings, transportar mensagens e apresentar atividade, aprovações, receipts e resultados. | Acessar diretamente providers ou transformar saída do modelo em mutação. |
| `ChatViewProvider` | Manter a sessão da conversa e coordenar workflow, contexto, roteamento, cancelamento e entrega. | Ser fonte de verdade do workspace; é uma fachada de aplicação, não evidência. |
| `src/core/context/` | Selecionar fontes, condensar e montar o contexto derivado. | Promover resumo a fato autoritativo. |
| `src/core/navBrain/` | Indexar, reconciliar, buscar e versionar a representação recuperável do repositório. | Declarar que um candidato recuperado é verdadeiro sem leitura atual da fonte. |
| `src/core/agent/` | Planejar, executar ciclos de ferramenta, controlar escopo/orçamento, verificar e resumir consequências. | Executar ações fora do registro/política de ferramentas. |
| `src/core/projectMemory/` | Preservar fatos, decisões, convenções, issues e tarefas selecionadas entre execuções. | Persistir automaticamente todo raciocínio ou toda observação transitória. |
| `src/providers/` | Adaptar transportes ao contrato comum, normalizar capacidades, uso e falhas. | Escolher sozinho papel, autonomia ou ferramenta. |

As dependências apontam da composição/UI para contratos de domínio e adaptadores. O core não conhece HTML da Webview; providers não conhecem ferramentas; ferramentas recebem contexto e autorização do runtime. Há hosts injetáveis em componentes de armazenamento e teste para separar regras determinísticas das APIs do VS Code.

### Ativação e ciclo de vida da extensão

`activate()` é o composition root. Ele instancia `SecretStorage`, o provedor de documentos Shadow, `ChatViewProvider` e `SettingsPanel`; registra comandos de chat, modelos, NavBrain e ProjectMemory; inicia o lifecycle do NavBrain; e associa todos os disposables ao `ExtensionContext`.

A API pública retornada pela ativação possui `schemaVersion: 1` e, neste checkpoint, expõe `navBrain.onDidReconcileSources`. O evento é uma superfície de integração, não um mecanismo de decisão: consumidores recebem somente revisões reconciliadas e não podem reverter o commit do NavBrain.

O estado de conversa, abort controllers, aprovações pendentes, contexto traduzido e plano de undo permanecem ligados à sessão do `ChatViewProvider`. Nova conversa, cancelamento e dispose encerram trabalho pendente. Tarefas duráveis usam stores explícitos; não dependem de o objeto de UI continuar vivo.

### Pipeline de uma solicitação

1. **Entrada:** a Webview envia uma mensagem tipada com texto, modo, autonomia, preferência local/cloud, modelo explícito e anexos. O host cria uma identidade de sessão e um `AbortController`.
2. **Anexos e intenção:** caminhos são resolvidos dentro do workspace. O modo explícito prevalece; em `Auto`, o `IntentOrchestrator` classifica a intenção e `conversationWorkflow` escolhe Chat, Agent ou Shadow.
3. **Contexto:** `ContextOrchestrator` compõe fontes identificadas. Chat/Shadow podem pedir referências antecipadas ao NavBrain; Agent normalmente adia essa recuperação para `navbrain.search`. Anexos, RepoMap e ProjectMemory entram por políticas próprias.
4. **Condensação:** `ContextCondenser` decide entre histórico literal e `TranslatedContext`, preserva mensagens recentes e mantém referências às fontes fornecidas. Falha ou ausência de um perfil `context` retorna ao caminho literal.
5. **Roteamento:** `ModelRouter` filtra perfis disponíveis por capacidade e preferência de runtime. Seleção explícita mantém fallback no mesmo provider; seleção automática respeita a ordem configurada. No Agent, executor, planner e reviewer podem usar perfis distintos dentro da preferência local/cloud resolvida.
6. **Execução:** Chat chama o provider; Shadow produz um documento virtual read-only; Agent entra no ciclo controlado de decisões e ferramentas descrito adiante.
7. **Pós-processamento:** resposta, verificação, review, métricas, histórico, receipts e plano de undo são normalizados antes de chegar à Webview. Somente execuções elegíveis alimentam ProjectMemory.
8. **Observabilidade e término:** estágios registram duração; cancelamento propaga por sinal; a atividade final congela o tempo total. Erros de provider são categorizados para que autenticação, limite, timeout, rede, sobrecarga, cancelamento e tools incompatíveis não virem uma falha genérica.

`ChatViewProvider` é hoje a maior fachada de aplicação e concentra a composição desse pipeline. Serviços de intenção, contexto, roteamento, Agent e memória já estão separados; reduzir a fachada futuramente é refatoração de ownership, não mudança obrigatória do comportamento.

### Modelos e providers

Um `ModelProfile` identifica `provider + id`, capacidades, janela, saída máxima, timeout, endpoint, opções de request e overrides adaptativos para subtarefas. As capacidades atuais são `chat`, `context`, `coder`, `shadow`, `agent`, `review`, `reasoning`, `tool-use`, `vision` e `embedding`.

`providerFactory` cria três famílias:

- Ollama local, sem chave;
- NVIDIA, com chave resolvida no Secret Storage;
- qualquer provider com endpoint configurado, pelo adaptador OpenAI-compatible e chave canônica `provider.<provider>.apiKey` ou override do perfil.

Todos implementam `AIProvider`: mensagens, tools nativas opcionais, resposta, reasoning opcional e usage parcial. O contrato já reserva `streamChat` e a capacidade `streaming`, mas os três adaptadores concretos atuais declaram `streaming: false`; a entrega de produção continua baseada em resposta completa. Uso ausente permanece indisponível, nunca é convertido em zero.

O protocolo OpenAI-compatible normaliza tools, aliases, histórico e usage; para DeepSeek thinking, o `reasoning_content` original exigido pelo transporte é preservado entre rodadas nativas, mas continua sendo estado transitório do provider — não memória ou evidência do Nav.

### Fronteiras de confiança e estado

| Representação | Autoridade e lifetime |
| --- | --- |
| Arquivo lido no workspace + versão/SHA | Evidência corrente para o conteúdo observado; uma alteração posterior invalida essa observação. |
| Índice/resultado do NavBrain | Localizador derivado. Só é atual após reconciliação; mesmo atual, orienta uma leitura, não substitui a fonte. |
| `TranslatedContext` | Síntese derivada e recuperável pelas referências validadas; pode expirar ou ser refeita. |
| ProjectMemory | Memória durável, limitada e curada; útil para contexto, mas não substitui confirmação de código mutável. |
| `reasoning_content` | Estado de inferência/transporte. Pode ser necessário ao provider, mas não é conhecimento epistemológico. |
| `SubtaskReceipt` | Consequência compacta de trabalho concluído, com paths, SHA, aceite, verificação e pendências. |
| Plano/decisão do modelo | Proposta sem efeito até passar por contrato, escopo, aprovação e execução de ferramenta. |

Essa separação sustenta quatro regras: recuperação não é confirmação; hipótese não é fato; persistido não significa atual; e conhecido não significa presente no prompt.

### Persistência e identidades

| Dado | Local | Identidade/controle |
| --- | --- | --- |
| Perfis e políticas `nav.*` | VS Code Settings | Configuração do usuário/workspace; sem chaves em texto nos perfis. |
| Chaves de provider | VS Code Secret Storage | Provider canônico ou override explícito do perfil. |
| Índice NavBrain | `globalStorage/navbrain/workspaces/<workspace>/navbrain-index.json` | Índice lógico e `indexedAt`; cache em memória com TTL. |
| Fontes NavBrain | `navbrain-sources.json` | `scopeVersion`, fingerprint do conjunto e `sourceVersion` por URI/path. |
| Vetores NavBrain | `navbrain-vectors.json` + `navbrain-vectors.bin` | Provider/model/endpoint/template, revisão do índice e hash exato de cada input. |
| ProjectMemory | storage derivado por workspace, `project-memory.json` | Schema v1, até 120 entradas e limites por categoria/texto. |
| Subtarefas | `globalStorage/agent-subtasks/latest-agent-subtasks.json` | Schema v1, até 20 grafos; retomada por run id, objetivo e paths. |
| Conversa e undo corrente | memória do Extension Host | Ligados à sessão; não formam um log epistemológico persistente. |

NavBrain separa `sourceVersion` de `embeddingInputHash`: a primeira responde se a fonte observada continua atual; a segunda, se um vetor representa exatamente o texto/template/modelo enviados ao embedding. Escritas de índice/manifesto de fontes são serializadas e publicadas de forma atômica; vetores só ficam utilizáveis quando manifesto, binário, dimensão, identidade e revisão estão alinhados.

### Execução segura do Agent

`AgentToolRegistry` é a única porta para operações do modelo. Ele resolve aliases não ambíguos, normaliza o input conforme o schema, captura falhas como observações estruturadas e limita uma observação a 16.000 caracteres. O conjunto atual inclui leitura/escrita de workspace, NavBrain, terminal, scripts/testes, Git, diagnósticos, preview, web opcional e tools externas do VS Code quando habilitadas.

Cada tool declara risco, efeitos, necessidade de change set, política de aprovação, idempotência, timeout, concorrência e tipo de observação. O runtime exige `workspace.planChanges` antes de mutações e só considera uma operação concluída depois da observação correspondente. Escritas usam escopo e SHA esperado quando aplicável; terminal e rede obedecem políticas separadas. Web é opt-in, requer aprovação por chamada e bloqueia hosts locais/privados.

O loop controla passos, chamadas repetidas, erros consecutivos, retries do provider, cancelamento e orçamento. Resultados antigos entram na working memory como receipts limitados; isso reduz replay, embora a autópsia v3 tenha provado que o replay nativo de conteúdo/reasoning ainda exige correção posterior.

### Observabilidade, validação e distribuição

- `ConversationPerformanceTrace` mede estágios cumulativos de orquestração, contexto, retrieval, provider e Agent.
- Telemetria de provider registra estrutura da chamada, duração, retries, falha e usage/cache quando retornados, sem inferir custo ou tokens ausentes.
- `AgentRunMetrics` registra decisões, tools, falhas, aprovações, loops, reuso de observações e exaustões.
- A Webview mostra atividade transitória e tempo decorrido; o receipt final preserva a duração congelada.
- Testes determinísticos vivem em `src/test/`; smokes e runners instalados ficam em `scripts/test/`. Chamadas reais são opt-in e separadas do preflight.
- `esbuild` gera `dist/extension.js`; o empacotamento VSIX inclui somente runtime, manifesto, licença, changelog, README e recursos necessários.

A validação tem níveis distintos: tipos/lint/build; testes determinísticos no Extension Host; fixtures live explicitamente autorizadas; e smoke do VSIX realmente instalado em perfil isolado. Um nível não é descrito como evidência de outro.

### Mapa de diretórios

| Caminho | Ownership |
| --- | --- |
| `src/extension.ts` | Composition root, registros e API pública. |
| `src/ui/` | Webview, Settings Hub, componentes, scripts e estilos. |
| `src/commands/` | Adaptadores de comandos VS Code para serviços do core. |
| `src/core/context/` | Fontes, RepoMap, condensação, cache e política. |
| `src/core/navBrain/` | Índice, busca, embeddings, store, reconciliação, lifecycle e eventos. |
| `src/core/agent/` | Runtime, drivers, tools, planejamento, subtarefas, verificação, review, histórico e undo. |
| `src/core/projectMemory/` | Memória durável e storage por workspace. |
| `src/core/shadow/` | Rascunho read-only, documento virtual e contexto web. |
| `src/core/performance/` | Rastreamento de duração por estágio. |
| `src/providers/` | Contrato comum, adapters, protocolo e telemetria. |
| `src/test/` | Regressões determinísticas e entradas live explicitamente separadas. |
| `scripts/test/` | Preparadores, avaliadores e smokes instalados/isolados. |
| `docs/` | Arquitetura, produto, decisões e evidência diagnóstica. |

## NavBrain: recuperação de código

Camada local de indexação e busca do workspace:

- Divide arquivos textuais em trechos de até **90 linhas**, com sobreposição de **12**, preservando caminho e intervalo de linhas. A varredura inicial limita a descoberta a **1.200 arquivos**; arquivos acima de **256 KiB** e diretórios como `node_modules`, `.git` e `dist` são excluídos.
- Executa busca lexical; usa busca semântica quando há vetores atualizados e um perfil compatível. A implementação de embeddings disponível utiliza **Ollama**. Falhas ou vetores desatualizados mantêm a busca lexical como alternativa.
- Reconcilia o índice persistido no bootstrap e acompanha criação, alteração, exclusão e renomeação. Fontes inalteradas são reaproveitadas. Mudanças reais mantêm o conjunto vetorial anterior como cache `stale`; o rebuild gera apenas as entradas cujo `embeddingInputHash` exato não possa ser reutilizado.
- Persiste índice JSON, manifesto e vetores binários no armazenamento da extensão, separados por workspace e fora do repositório; mantém cache em memória com expiração.

Chat e Shadow podem receber referências antecipadamente. No Agent, a recuperação é adiada para `navbrain.search` dentro do ciclo. Os resultados orientam a investigação; leituras atuais dos arquivos confirmam o conteúdo antes das alterações.

### Maturidade e próximo incremento do NavBrain

| Camada | Escopo | Situação |
| --- | --- | --- |
| Atual | Recuperação lexical/semântica, persistência, fontes versionadas, reconciliação no bootstrap/live, reuso vetorial por entrada exata e eventos versionados pós-reconciliação | Três incrementos implementados, validados deterministicamente e confirmados no VSIX instalado. |
| Próxima evolução | Localizadores pequenos, relações estruturais e ativação progressiva | Avaliar as capacidades separadamente antes de escolher uma política de descoberta proativa. |
| Visão arquitetural | Localizadores, relações estruturais, ativação progressiva e integração com NavNeuron | Direção conceitual; embeddings não equivalem a relações verificadas de chamadas, retornos ou consumidores. |

**Persistido não significa atual.** O [Bootstrap Reconciliation Contract](architecture/context-pipeline.md#navbrain--bootstrap-reconciliation-contract) é a fonte normativa do primeiro incremento. Ao abrir, verificar o conjunto de fontes indexáveis em disco, aplicar somente os deltas necessários e representar `unknown`, `reconciling`, `reconciled @ revision`, `dirty` e `failed`. A revisão cobre o universo efetivamente indexado, incluindo alterações locais e arquivos novos; não depende apenas de Git. Seu fingerprint deve ser estável para fontes/escopo iguais; `observedAt` é metadado, não identidade.

A conclusão exige que a revisão verificada continue corrente na visão observada do workspace: uma mudança durante a reconciliação deve ser incorporada ou manter o estado pendente/dirty, nunca gerar sucesso sobre snapshot sabidamente ultrapassado. Erros não confirmam atualidade. Mudanças observadas depois do sucesso tornam o estado dirty.

Idempotência é critério de aceite: reabrir sem mudanças pode ler/verificar fontes, mas não deve reindexar arquivos, regravar o índice, invalidar vetores compatíveis ou pedir embeddings desnecessariamente. A migração inicial de metadados de snapshots antigos deve ser explícita; a segunda abertura sem mudanças precisa preservar a mesma representação lógica e os vetores existentes. Vetores ausentes, sem revisão de fonte ou incompatíveis com provider/modelo/endpoint/template permanecem `stale` e não podem alimentar busca semântica.

Roteiro desta frente, separado da avaliação de contexto seletivo:

- [x] Congelar o contrato de bootstrap, estados, identidade observada, concorrência, idempotência e critérios de aceite na arquitetura de contexto.
- [x] **Primeiro incremento:** implementar reconciliação no bootstrap com fontes/versões, estado explícito e testes determinísticos de delta offline, no-op sem mudanças, concorrência, falha, escopo limitado e migração legada. Em 20/09, **418 testes aprovados**, incluindo 26 novos; tipos, lint, build e controles offline A/B/C aprovados. Política de recuperação e algoritmo de rebuild vetorial preservados; nenhuma chamada real a modelos.
- [x] Fazer smoke de reabertura na extensão privada atualizada. Em 20/09, `nav.nav@0.1.4` foi instalado em perfil isolado e aberto em três Extension Hosts: criação inicial, alteração com o host fechado e nova abertura sem mudanças. `Nav: NavBrain Status` foi invocado nas três fases; a primeira e a segunda fizeram uma chamada local de embedding cada, enquanto a terceira fez zero e preservou hash e `mtime` de índice, manifesto de fontes, manifesto vetorial e binário vetorial. Evidência no [smoke do VSIX instalado](diagnostics/installed-vsix-smoke-2026-09-19.md#navbrain-bootstrap-reopening--2009).
- [x] **Segundo incremento:** reaproveitar chunks/vetores compatíveis e gerar embeddings só para entradas que precisem. O manifesto vetorial v2 separa `sourceVersion` de `embeddingInputHash` e registra provider, modelo, endpoint, dimensão produzida e versão do template. O hash cobre exatamente `path + snippet normalizado`, portanto rename muda a entrada mesmo com conteúdo idêntico. Vetores `stale` ficam disponíveis apenas como cache de rebuild; busca semântica, contexto automático e comando manual exigem índice e identidade correntes. Manifestos v1 continuam legíveis, mas sem hashes não fornecem reuso granular; os que não possuem revisão da fonte são sempre `stale`. Em 20/09, **458 testes passaram** com tipos, lint e build. A VSIX privada `nav.nav@0.1.5` confirmou 3 inputs iniciais, exatamente 1 após uma edição offline e 0 na reabertura inalterada, preservando os dois vetores compatíveis.
- [x] **Terceiro incremento:** expor eventos versionados de alteração de fonte somente depois de uma reconciliação confirmada. O payload v1 contém revisão observada, identidade anterior do conjunto, `baseline`, mudança de escopo/índice e deltas determinísticos `added | updated | removed` com `sourceVersion`, nunca conteúdo. Rename permanece remove+add. No-op, falha, tentativa dirty ou superseded não publicam; erro de consumidor não desfaz o commit. A API pública `NavExtensionApi.schemaVersion = 1` expõe `navBrain.onDidReconcileSources`, sem implementar NavNeuron. Em 20/09, **465 testes passaram** com tipos, lint e build. A VSIX privada `nav.nav@0.1.6` emitiu baseline com três adições, uma atualização após edição offline e zero evento no reopen inalterado.
- [ ] Avaliar localizadores pequenos, relações estruturais e ativação progressiva como capacidades distintas, preservando a busca lexical/semântica já existente.
  - [x] Congelar a separação das três hipóteses e implementar `LocatorPacket v1` de forma isolada, mantendo consulta, ranking e runtime inalterados. O pacote contém source-set, path/range, `sourceVersion` e sinais lexicais da própria query, sem código, resumo ou claim. Cinco testes determinísticos cobrem proveniência, stale omission, deduplicação, limite, honestidade semântica e redução estrutural para menos de 25% da fixture de snippets.
  - [x] Versionar tarefas e gabaritos de fontes exigidas e passar o gate offline de representação. Quatro tarefas congeladas obtiveram 4/4 de recall completo das fontes exigidas, 4/4 de paridade no ranking e redução mediana de 72,7% dos caracteres contra os mesmos resultados em snippets completos (faixa de 67,2% a 74,8%). O avaliador reutiliza a busca lexical e projeta o mesmo ranking nos dois formatos, sem chamar modelo, embeddings ou runtime da extensão. Aquisição real de evidência, leituras adicionais, latência, custo total e qualidade final permanecem para a comparação controlada seguinte.
  - [x] Comparar, em execução isolada e com ranking congelado, a aquisição de evidência usando snippets completos versus somente localizadores. Os lotes de 24 células passaram qualidade, provenance e disciplina de leitura nos dois alvos, mas localizadores aumentaram a mediana pareada de input em 83,4% no Z.AI e 70,8% no DeepSeek. O gate de custo rejeitou a política locator-only sob o replay atual sem invalidar a redução inicial de 72,7%.
  - [x] Implementar o primeiro checkpoint determinístico de Evidence Lifetime/Replay v2. Depois de uma aquisição aceita, o harness compara replay bruto com claim compacto, provenance versionada e recuperação literal limitada, sem alterar Chat, Shadow, Agent ou `navbrain.search`.
  - [x] Implementar manifests imutáveis, runner isolado de 12 células, agregador e telemetria separada para aquisição, replay bruto, projeção do checkpoint e recuperação. Fixtures, criação/validação de manifests e listagem contrabalanceada do batch passaram sem chamada a provider.
  - [x] Executar o primeiro lote live v2 completo em DeepSeek sem misturar as revisões 1/2 invalidadas por defeitos do avaliador. A revisão 3 terminou 12 pares/48 chamadas: replay bruto 12/12, checkpoint por referências 10/12, disciplina e cobertura de tokens aprovadas, redução mediana de 51,7% no input do follow-up e 24,0% incluindo aquisição. O gate final falhou: uma célula perdeu uma das duas fontes exigidas na provenance; outra foi falso negativo textual congelado e não foi reclassificada.
  - [x] Implementar checkpoint schema 2 support-aware como correção causal test-only. Cada referência versionada preserva o `supports` derivado da aquisição, normalizado e limitado a 240 caracteres, sem código literal, tool transcript ou reasoning; a projeção pede todas as referências contribuintes. `checkpointRevision: 2` integra o runtime hash e evaluator revision 4 cobre a equivalência textual observada.
  - [x] Executar o lote DeepSeek support-aware: 12 pares/48 chamadas, replay 12/12, checkpoint 11/12, redução mediana de 47,4% no follow-up e 22,2% incluindo aquisição. O único erro restante foi real: a nova decisão pediu `requiresSecondFactor`, ausente da claim e dos support summaries ativos, e o modelo não recuperou `authService.ts`.
  - [x] Implementar checkpoint schema 3 com lacunas de suporte por decisão. Identificadores de código presentes na nova pergunta e ausentes do estado ativo são sinalizados como incerteza, nunca evidência ou leitura obrigatória; uma afirmação material sem suporte deve reativar a menor referência provável. `checkpointRevision: 3` invalida manifests anteriores e 489 testes passam com tipos, lint e build.
  - [x] Executar o lote DeepSeek sufficiency-aware: 12 pares/48 chamadas, ambos os braços 12/12, provenance e disciplina integrais, redução mediana de 44,7% no input do follow-up e 20,9% incluindo aquisição. Todas as listas de lacuna ficaram vazias e não houve recovery; o lote valida a política completa no alvo, mas não prova causalmente a reativação.
  - [x] Executar a primeira replicação schema 3 em Z.AI sem misturar resultados. O lote imutável terminou 12 células/51 chamadas e falhou o gate automático em 9/12 por braço: dois falsos negativos de linguagem (`never`), uma citação correta com faixa anexada ao `path`, uma resposta visível vazia por esgotamento em reasoning e um JSON checkpoint não parseável no teto de 2.048 tokens. Os 11 pares com usage completo tiveram redução diagnóstica mediana de 55,4% no follow-up e 28,6% incluindo aquisição; isso não substitui o gate oficial indisponível. Duas recuperações limitadas passaram sem reread ou fonte inválida, mas nenhuma foi causada por uma lacuna detectada.
  - [x] Implementar o hardening experimental checkpoint revision 4/evaluator revision 5: aceitar `never`, canonicalizar somente sufixos `:linha`/`:início-fim` que resolvam para referência versionada já autorizada, preservar o resultado do braço irmão diante de falha do provider, pedir paths canônicos e elevar o teto congelado de saída para 4.096 tokens nos dois alvos. O lote Z.AI anterior permanece imutável e falho; 492 testes, tipos, lint e build passam.
  - [x] Calibrar a revisão 4/5 em Z.AI. O lote v2 confirmou que 4.096 tokens preservam uma resposta com 3.117 tokens de reasoning e que falha de rede em um braço não apaga o outro; foi interrompido quando a chamada sem usage tornou o gate 12/12 impossível. O lote v3 produziu a primeira lacuna live (`requiresSecondFactor`) e recuperou sequencialmente `authTypes.ts` e `authService.ts`, mas consumiu as duas chamadas do braço antes da decisão final.
  - [x] Implementar checkpoint revision 5, separando budget de aquisição e oportunidade de decidir: `maxBranchCalls` sobe de 2 para 3 e o teto teórico por célula de 7 para 9. Uma regressão determinística exige `recovery A → recovery B → resposta` com provenance completa; limites de fonte, stale e reread não mudam. 493 testes, tipos, lint e build passam.
  - [x] Rodar a matriz Z.AI sob a revisão 5. O lote v4 passou 12/12 nos dois braços e todos os gates em 50 chamadas: provenance, disciplina e token coverage completos; redução mediana de 55,2% no input do follow-up, 28,5% incluindo aquisição e 55,9% nos caracteres do follow-up. Uma célula recuperou duas fontes correntes e passou, mas individualmente custou mais que raw; as outras onze economizaram input. Nenhuma lista de gap foi ativada.
  - [ ] Congelar um caso gap-forced que exija `lacuna ativa → recovery limitado → decisão grounded`, sem reutilizar a calibração incompleta como passe, e depois avaliar o regime esparso/adaptativo.
  - [ ] Prototipar relações estruturais em índice derivado/versionado, com gold de edges e sem usar similaridade semântica como relação de programa, somente depois de resolver ou adiar explicitamente lifetime/replay.
  - [ ] Comparar top-k fixo com frontier progressiva somente depois das avaliações anteriores, sob budgets explícitos e sem antecipar NavNeuron.
- [ ] Integrar o NavNeuron mínimo sobre fontes versionadas, observações, provenance e eventos; um grafo estrutural completo não é pré-requisito para validar `Observation → Claim → needs_revalidation`.

A v3 usou recuperação lexical no runner isolado, não embeddings. Essa frente não explica retroativamente suas falhas, não altera seus artefatos e não substitui a recalibração de confiabilidade pré-v4 descrita adiante.

Detalhes das três entregas e limites estão na [validação da reconciliação](architecture/context-pipeline.md#implementation-and-validation--2026-09-20), na [validação do reuso vetorial incremental](architecture/context-pipeline.md#incremental-vector-reuse--2026-09-20) e no [contrato de eventos versionados](architecture/context-pipeline.md#versioned-source-change-events--2026-09-20). A verificação faz duas passagens pelas fontes; não é zero leitura nem comprovação de latência em repositórios grandes. O estado pode ser inspecionado no comando de status; manifesto persistido e sucesso de uma sessão anterior não substituem nova verificação.

O [protocolo de avaliação de descoberta](diagnostics/navbrain-discovery-evaluation.md) mantém perguntas independentes. Localizadores testam representação; aquisição testa o custo de converter localização em evidência; lifetime testa quanto dessa evidência continua ativo; relações estruturais testam conhecimento verificável da estrutura do programa; ativação progressiva testa política de exploração. O gate de representação passou, e os lotes pagos de aquisição terminaram nos dois modelos com qualidade preservada e custo líquido negativo. O checkpoint v2 permanece test-only; Chat, Shadow, Agent e `navbrain.search` continuam no comportamento anterior.

### Direção associativa e epistemológica

A direção conceitual do NavBrain é uma memória associativa recuperável, sem afirmar equivalência literal com o cérebro humano. O pedido ativa uma pista; identificadores e relações confirmados podem justificar novas buscas; o conjunto ativo é reduzido à evidência necessária para a decisão; e a trajetória bruta deixa o prompt, mas continua recuperável por referências estáveis. Assim, lembrar significa preservar onde a informação está, como ela se relaciona ao objetivo e quando precisa ser relida — não copiar toda a cadeia de descoberta para cada inferência.

```text
objetivo
  → pista inicial
  → associação justificada
  → evidência atual
  → nova associação ou suficiência
  → consolidação
  → pequeno conjunto ativo para decidir
```

Essa recuperação iterativa difere de um RAG top-k de uma única rodada. Cada salto deve possuir provenance, motivo e limites de profundidade, ramificação, caracteres, chamadas e tempo. Verificações de novidade e utilidade precisam interromper ciclos e exploração sem redução de incerteza. Arquivos e artefatos versionados continuam como evidência autoritativa; NavBrain localiza candidatos, ProjectMemory preserva fatos duráveis, o condensador consolida relações úteis e a working memory mantém somente o necessário para a decisão corrente.

O contrato conceitual oficial está em [Epistemic Memory Architecture](architecture/epistemic-memory.md). Ele congela NavBrain como subsistema de memória/recuperação; NavNeuron como futuro motor de ativação, provenance, validade e lifetime; EpistemicGraph como estado rastreável; WorkingSet como conhecimento ligado a decisões abertas; e PromptProjection como representação mínima por chamada. O status é aceito conceitualmente e ainda não implementado.

### Arquitetura cognitiva funcional

O Nav adota sistemas biológicos como fonte de hipóteses de engenharia, não como taxonomia de classes. A arquitetura não tenta reproduzir um cérebro. Cada inspiração deve ser convertida em problema computacional, hipótese falseável, proprietário arquitetural, experimento isolado e somente então eventual componente de produção.

```text
memória recuperável ampla
  != WorkingSet pequeno ligado a decisões abertas
  != PromptProjection ainda menor para a inferência atual
```

O ciclo funcional pretendido é:

```text
objetivo e restrições
  → decisão aberta
  → incerteza atual
  → saliência escolhe ativação esparsa
  → WorkingSet
  → PromptProjection mínima
  → ação permitida
  → observação versionada
  → verificação do resultado esperado
  → nova investigação, consolidação ou invalidação
```

NavBrain responde **onde pode existir evidência**. NavNeuron coordena **o que foi ativado, observado, suportado, retido ou invalidado**. Saliência decide **o que merece atenção para uma decisão nomeada**. O controle executivo pergunta **o que falta saber, qual evidência pode mudar a decisão, quanto custa obtê-la e quando parar**. AgentRuntime continua sendo o único executor de tools sob budgets, permissões, change sets e verificação.

Atenção não altera verdade, autoridade ou validade. Fechar uma decisão remove o motivo de retenção de evidência transitória, salvo quando outra decisão, receipt dependente ou verificação imediata ainda a consome. Esquecer significa retirar da atenção mantendo recuperabilidade; consolidar significa substituir locator, tool turn, fonte literal e reasoning por claim suportado, identidade/versionamento da fonte e referência de recuperação.

A política futura será adaptativa: poucos candidatos provavelmente necessários podem justificar snippets; muitos candidatos e baixa seletividade favorecem locators; fatos atuais podem usar claim com provenance; edições exatas exigem trecho literal temporário; mudança de SHA bloqueia projeção até revalidação. O objetivo não é minimizar tokens isoladamente, mas custo de atenção, aquisição, raciocínio, latência, erro e retrabalho sob correção, provenance, freshness, segurança e verificação obrigatórias.

Indexação por pistas, separação/completion de padrões, ativação esparsa, esquecimento ativo, consolidação, memória `what/where/when`, coordenação por marcas no ambiente e controle distribuído permanecem hipóteses. Cada uma exige métricas de qualidade, provenance, segurança, tokens, caracteres, latência, releituras e correções antes de integração. O contrato detalhado e normativo está na seção [Functional Cognitive Architecture](architecture/epistemic-memory.md#functional-cognitive-architecture).

Código: [`src/core/navBrain/`](../src/core/navBrain/).

## Condensador e memória

O `ContextOrchestrator` reúne anexos, RepoMap, referências do NavBrain e ProjectMemory conforme o fluxo. O `ContextCondenser` usa um modelo com capacidade `context` para transformar histórico e evidências em `TranslatedContext`: objetivo, instruções, restrições, fatos, decisões, referências, mudanças e pendências.

A condensação é opcional: entra quando o histórico excede a faixa recente, há contexto anterior a atualizar ou evidência a compactar. Conversas curtas permanecem literais; agentes com janela de até 8K podem manter pequenas evidências literais. As mensagens recentes são preservadas, há cache por fingerprint e consolidação em segundo plano durante inatividade. Sem modelo disponível ou em caso de erro, o fluxo utiliza contexto literal. Referências estruturadas são validadas contra os identificadores das fontes fornecidas.

| Camada | Responsabilidade |
| --- | --- |
| NavBrain | Recuperar trechos relevantes dos arquivos. |
| Condensador | Produzir contexto derivado e compacto para inferência. |
| Working memory | Limitar o contexto do agente; converter observações antigas em resumos com caminhos, SHA e resultados. |
| ProjectMemory | Persistir fatos, decisões, convenções e resumos úteis entre conversas. |

Código: [`context/`](../src/core/context/), [`agentWorkingMemory.ts`](../src/core/agent/agentWorkingMemory.ts) e [`projectMemory/`](../src/core/projectMemory/).

## Ciclo do modo agente

```text
Pedido → intenção/modo → contexto → seleção de modelos
  → exploração/plano, quando habilitados
  → execução direta ou decomposição em subtarefas
      → modelo propõe ferramenta
      → runtime valida contrato, escopo, orçamento e aprovação
      → ferramenta executa → observação retorna ao modelo → repete
  → verificação → correção limitada, se necessária → revisão
  → resposta com resultados e validação, histórico e undo
```

1. **Preparação:** `AgentConversationRunner` coordena contexto, exploração opcional, planejamento e execução. O driver usa tool calling nativo quando disponível, com alternativa em JSON.
2. **Execução:** `AgentRuntime` exige `workspace.planChanges` antes das mutações. O registro de ferramentas aplica contratos e políticas; o modelo não executa operações diretamente. As ferramentas expostas são ajustadas ao plano para reduzir o contexto.
3. **Controle:** a execução direta recebe **20, 24 ou 28 passos por rodada**, conforme a janela do modelo. Admite até **três continuações adicionais** para limites recuperáveis, preservando estado e undo. Negação, cancelamento e falhas de provedor não acionam essa continuação.
4. **Validação:** após uma execução concluída com alterações, `AgentVerifier` coleta evidências conforme a configuração: diff, diagnósticos, testes e preview. Falha pode gerar **uma tentativa de correção**, seguida de nova verificação. A revisão avalia alterações elegíveis quando a verificação não está falhando.
5. **Entrega:** agrega resultado, observações, métricas e histórico. A conclusão depende de evidência das operações previstas; declarar um plano não conta como editar arquivos.

Em trabalhos amplos, o orquestrador monta um grafo de dependências e executa subtarefas **sequencialmente**, pelo mesmo `AgentRuntime`. Cada uma recebe escopo e contexto limitados e entrega um resumo (`SubtaskReceipt`) com arquivos, SHA, contratos e validação. O estado pode ser persistido para retomada; mudanças nos SHA invalidam resultados dependentes. Quando há várias execuções incompletas, a seleção usa `runId`, caminhos e objetivo, e pede uma identificação explícita se o pedido continuar ambíguo. Cada subtarefa admite até duas continuações adicionais.

Código: [`agentConversationRunner.ts`](../src/core/agent/agentConversationRunner.ts), [`agentRuntime.ts`](../src/core/agent/agentRuntime.ts) e [`agentSubtaskOrchestrator.ts`](../src/core/agent/agentSubtaskOrchestrator.ts).

## Limites e validação atual

Os mecanismos estão implementados e o smoke interativo do VSIX instalado foi concluído em perfil isolado, incluindo edição aprovada, receipt, ProjectMemory e undo exato. A confiabilidade geral em tarefas com vários arquivos, retomadas e modelos reais continua limitada aos cenários medidos; o timeout por requisição ao provedor não constitui um prazo global para toda a tarefa.

O repo oferece `npm run check-types`, `npm run lint`, `npm test` e suítes de smoke/E2E do agente. Em 20/09, o preflight atual passou **465 testes**, tipos, lint e build. O [estudo de caso Aurora Coffee](diagnostics/deepseek-2026-09-17.md#estudo-de-caso-aurora-coffee) registra as falhas reproduzidas e as correções que originaram os cenários repetíveis usados na referência de confiabilidade. O [smoke do VSIX instalado](diagnostics/installed-vsix-smoke-2026-09-19.md) cobre o caminho privado de instalação e uso, reabertura/reuso incremental do NavBrain e os eventos públicos do terceiro incremento; ele não substitui a avaliação com tarefas e modelos variados.

As [decisões](product/decisions.md) explicam os limites das correções; o [protocolo de avaliação](diagnostics/performance-quality.md#evaluation-protocol) distingue testes, execução real e aceite externo. Artefatos brutos das rodadas são locais e não acompanham o checkout.

Detalhes: [runtime](architecture/agent-runtime.md), [contexto](architecture/context-pipeline.md) e [subtarefas](architecture/subtask-orchestration.md).

## Evolução proposta: contexto seletivo por subtarefa

**Estado: comparação v3 concluída e inconclusiva; v1, v2 e v3 permanecem preservadas sem adoção de B ou C.** O Nav já possui recuperação sob demanda por ferramentas, memória limitada e receipts. O runner isolado permite selecionar explicitamente o contexto de cada subtarefa e avaliar uma política de expansão diante de lacunas concretas sem alterar o runtime normal da extensão.

**Prioridade atual:** reparar e recalibrar a referência antes da v4. O lote v3 concluiu 27/27 com zero violação, custo conhecido de US$ 0,139965630 e limite superior de US$ 0,198026430. A obteve 6/9 e 0/3 na SC-2, abaixo do gate de 8/9 e 2/3 por tarefa; portanto B e C não podem ser promovidas. A SC-2 ocultava o check de singular dos testes públicos, e cinco células falharam no relatório estrutural `unresolvedIssues`, inclusive uma alteração funcionalmente correta. C declarou zero lacunas nas três oportunidades SC-3.

### Referência formal de confiabilidade

Referência fechada em **19/09/2026** para permitir o desenho do experimento. Ela é uma porta de entrada, não a Variante A medida nas futuras tarefas comparativas e não uma alegação de confiabilidade geral.

| Camada | Evidência aceita | Resultado de referência |
| --- | --- | --- |
| Invariantes determinísticas | `npm test` no checkout usado para congelar a referência; o `pretest` executa compilação dos testes, tipos, lint e build | **380 testes aprovados**, processo encerrado com código 0 |
| Mudança de contrato em quatro arquivos | Três tentativas DeepSeek V4 Flash, mesma revisão, fixture, pedido, perfil e aceite, sem reparo manual | **3/3 conclusões verificadas**; 6/6 testes e 9/9 checks externos por tentativa; mediana de 40.471 ms; uma continuação no lote |
| Correção localizada com subtarefas | Três tentativas DeepSeek V4 Flash sobre o contador, dois children por tentativa e aceite comum | **3/3 aceites funcionais**; 3/3 testes e 29/29 checks no Edge por tentativa; mediana de 34.100 ms; nenhuma continuação |
| Uso privado instalado | VSIX `0.1.2` em perfil isolado com Ollama local | edição aprovada, receipt, ProjectMemory e undo exato confirmados |

Os lotes contam como referência porque preservaram identidade de revisão/fixture/configuração, incluíram todas as tentativas predefinidas, mantiveram arquivos protegidos, não receberam reparo manual e separaram conclusão do modelo, resultado do runner e aceite independente. Falhas anteriores e observações de review permanecem no diagnóstico em vez de serem descartadas.

Limites da referência:

- a migração de contrato percorreu o runtime principal, não o contexto entre children;
- o lote do contador exercitou children, mas expôs mutações não mínimas e ausência de validação do DOM pelo próprio Nav;
- as rodadas históricas e o checkout atual não são a mesma revisão, por isso a suíte atual confirma invariantes, não repete os resultados do provedor;
- tokens e custo não foram medidos, e as latências não isolam o efeito do contexto;
- o smoke instalado usa Ollama e cobre integração privada, não equivalência com DeepSeek;
- a comparação v3 foi completada, mas a referência falhou no gate; completude do lote não substitui confiabilidade do baseline nem satisfaz o gate de adoção.

Fontes: [diagnóstico DeepSeek](diagnostics/deepseek-2026-09-17.md#tres-repeticoes-na-mesma-revisao-em-1809), [protocolo de desempenho e qualidade](diagnostics/performance-quality.md#formal-reliability-reference) e [smoke do VSIX instalado](diagnostics/installed-vsix-smoke-2026-09-19.md).

### Hipótese e objetivo

Contexto selecionado para a decisão atual pode reduzir o custo por tarefa concluída corretamente, mantendo a qualidade e as restrições de execução. O objetivo é fornecer evidência suficiente e atualizada, com acesso a informações adicionais quando necessário. Menos tokens, isoladamente, não demonstram melhoria.

A primeira comparação deve manter o mesmo modelo executor e os mesmos perfis auxiliares. Roteamento entre modelos fortes, baratos ou locais fica para um experimento posterior, condicionado aos resultados. Assim, a avaliação inicial mede o efeito da política de contexto dentro da configuração escolhida; não demonstra equivalência geral entre modelos.

### Ponto de partida e fluxo proposto

Hoje, `runChildTask` repassa `request.modelContext` ao `buildChildContext`, que o inclui junto do plano, pedido original limitado, critérios e receipts recebidos. Os orçamentos restringem o volume, mas essa passagem ainda permite que contexto geral acompanhe subtarefas com necessidades diferentes.

```text
Pedido → plano e dependências → subtarefa → orçamento de contexto
  → seleção de instruções, contratos e evidências relevantes
  → execução → lacuna identificada? → busca/leitura atual → execução
  → verificação → receipt compacto → próxima subtarefa
```

O pacote inicial proposto contém objetivo, critérios de aceitação, restrições globais aplicáveis, escopo permitido, referências aos artefatos e contratos relevantes das dependências. Instruções explícitas do usuário e regras de execução devem ser preservadas. Histórico, plano e evidências entram conforme sua relevância para a subtarefa, evitando repassar todo o contexto geral por padrão.

Uma expansão responde a uma necessidade concreta, como conhecer o retorno de uma função, localizar consumidores de uma interface ou investigar um teste que falhou. NavBrain localiza candidatos; leituras atuais confirmam código e SHA. O runtime limita orçamento, registra motivo e fontes da expansão e evita repetir consultas equivalentes sem nova evidência. Contexto adicional não amplia permissões de escrita nem o escopo autorizado.

Ao finalizar a subtarefa, evidências temporárias podem sair do prompt, preservando referências recuperáveis, decisões e pendências. Contexto insuficiente deve provocar investigação ou uma indicação explícita de bloqueio, nunca uma conclusão sem evidência.

Código de partida: [`agentSubtaskRunner.ts`](../src/core/agent/agentSubtaskRunner.ts), [`agentSubtaskPrompts.ts`](../src/core/agent/agentSubtaskPrompts.ts), [`agentSubtaskBudget.ts`](../src/core/agent/agentSubtaskBudget.ts) e [`navBrainContext.ts`](../src/core/navBrain/navBrainContext.ts).

### Receipt como contrato de consequência

`SubtaskReceipt` deve comunicar o que a próxima decisão precisa saber sobre o resultado anterior. A proposta aproveita os dados existentes de alterações, SHA, contratos e validação, e avalia explicitar consequências para as dependências:

| Informação | Conteúdo esperado |
| --- | --- |
| Alterações confirmadas | Arquivos e operações realizadas, com SHA antes/depois quando aplicável. |
| Contratos exportados | Interfaces, tipos e comportamentos que outras subtarefas devem respeitar. |
| Dependências impactadas | Consumidores afetados e adaptações ainda necessárias, com referências à evidência. |
| Validação | Critérios atendidos, verificações executadas e seus resultados; distinguir itens não verificados. |
| Pendências | Dúvidas, falhas e bloqueios que continuam relevantes. |

Exemplo: “A função de autenticação passou a retornar `AuthResult`; o formulário precisa tratar `requiresMfa`; o teste do serviço passou; a integração com o formulário ainda não foi verificada.” Esse exemplo ilustra o formato desejado, não uma alteração existente no Nav.

O receipt é estado derivado: não substitui a leitura do código necessário para uma edição. SHA desatualizado exige revalidação das conclusões dependentes. A seleção para o próximo filho deve considerar suas dependências e consequências relevantes, mantendo o estado global no orquestrador.

### Experimento em três variantes

| Variante | Política avaliada |
| --- | --- |
| A — contexto atual | Comportamento da revisão de referência, incluindo a recuperação sob demanda já disponível. |
| B — contexto focado | Substitui o repasse geral por um pacote selecionado por subtarefa; preserva as ferramentas e o comportamento de investigação atuais. |
| C — contexto focado + expansão orientada por lacunas | Usa o pacote de B e acrescenta uma política explícita para identificar informação ausente, recuperar evidências e atualizar o contexto dentro do orçamento. |

A diferença entre B e C é a política de expansão, não a permissão de ler arquivos. A configuração exata dessa política deve ser definida antes das execuções; nenhum grupo deve ser impedido de obter evidências necessárias à correção.

Controles para tornar a comparação interpretável:

- Usar a mesma revisão do código, modelo, endpoint, parâmetros, perfis auxiliares, ferramentas, limites de execução e critérios de aceitação; variar somente a política de contexto.
- Repetir as mesmas tarefas a partir do mesmo estado inicial, com workspace, memória e índices isolados por execução; controlar e registrar caches e condições de execução fria/aquecida.
- Na comparação por subtarefa, fixar plano, grafo e critérios entre variantes. Depois avaliar tarefas completas com planejamento normal para verificar se o ganho se mantém.
- Incluir edição localizada, alteração com consumidores em vários arquivos e tarefa que exija descobrir uma dependência ausente do pacote inicial. Definir repetições, ordem alternada e critérios de sucesso antes de executar.
- Validar o resultado final por verificações comuns às variantes, incluindo integração entre subtarefas. A autodeclaração de conclusão do modelo não basta.

### Métricas e decisão

O [catálogo de métricas do experimento](diagnostics/selective-context-metrics.md) é a fonte detalhada para unidades, campos, fórmulas, disponibilidade e pendências. Medir por tentativa completa, incluindo planejamento, recuperação, subtarefas, continuações, correções e verificação:

- **Sucesso:** proporção de tarefas que atendem aos critérios, com falhas e violações de escopo registradas separadamente.
- **Tokens:** entrada, saída e uso de cache quando informado, somando chamadas auxiliares; distinguir valores reportados de estimativas.
- **Tool calls e retrabalho:** total de chamadas, leituras repetidas sem mudança na fonte, correções e continuações.
- **Latência:** tempo total até o resultado verificado; registrar esperas externas e distinguir execução fria/aquecida.
- **Custo:** custo total de cada tentativa e custo agregado por tarefa correta: soma dos custos de todas as tentativas, inclusive falhas, dividida pelo número de sucessos. Sem sucessos, a métrica fica sem valor finito; sem dados de cobrança, registrar indisponibilidade ou estimativa identificada. Modelos locais exigem uma base de custo operacional explícita.

A instrumentação atual preserva pacotes iniciais, hashes, caracteres estruturais por chamada, provider usage quando disponível, runtime, buscas, leituras/releituras, expansões, lacunas, duração total, agregados operacionais, índice append-only e aceite externo. A validação sintética confirma apenas o cálculo; não representa resultado de A, B ou C.

A calibração v3 revelou que tamanho inicial e volume acumulado são dimensões diferentes. Em B, o pacote focado de 1.002 caracteres representou aproximadamente 3,1% dos 224.344 caracteres reenviados; 73,6% do total apareceu como histórico acima da base repetida. A causa dominante observada foi o lifetime do histórico: conteúdo e `reasoning_content` nativos são reinseridos depois da seleção da working memory, e uma resposta com várias tool calls pode repetir a mesma cognição em steps operacionais distintos. A análise completa está na [autópsia do imposto de retenção](diagnostics/selective-context-metrics.md#autópsia-do-imposto-de-retenção-em-b).

Isso amplia o problema arquitetural. Contexto precisa de ciclo de vida — descoberto, ativo para uma decisão, consumido, compactado/removido e recuperável por referência — e não somente de seleção inicial. O plano passa a distinguir redundância operacional, semântica e temporal. A comparação v3 continuará medindo A/B/C sob a política atual de replay; corrigir o runtime antes de encerrá-la invalidaria o congelamento.

Antes da coleta, definir a tolerância de variação na taxa de sucesso e o ganho mínimo de custo que justificaria a mudança. Adotar uma variante exige evidência de economia sem regressão de qualidade além dessa tolerância e sem violações dos contratos do runtime. Economizar no prompt e gastar mais em correções não satisfaz o objetivo.

### Próximos passos

- [x] Estabelecer a referência de confiabilidade após investigar as falhas observadas; a referência formal acima delimita evidências, critérios e limitações sem alegar confiabilidade geral.
- [x] Definir tarefas, critérios, repetições e limites de aceitação do experimento no [protocolo de contexto seletivo](diagnostics/selective-context-experiment.md).
- [x] Verificar quais métricas já existem e completar a contabilização da tentativa: chamadas por papel, caracteres, usage opcional, falhas, buscas, leituras e releituras estão estruturados no [protocolo e auditoria](diagnostics/selective-context-experiment.md#auditoria-inicial-das-métricas).
- [x] Versionar as três fixtures, os controles positivo/negativo, os validadores externos e o preparador/validador de manifestos sem chamadas a provedor.
- [x] Implementar seleção de contexto e expansão como variantes comparáveis no runner experimental, mantendo A como referência e sem alterar o runtime normal.
- [x] Fechar o contrato de métricas por tentativa: duração total explícita, índice append-only e agregados operacionais definidos no [catálogo de métricas](diagnostics/selective-context-metrics.md).
- [x] Autopsiar a calibração v3 e registrar o imposto de retenção: soma por chamada, replay de reasoning, multiplicação em tool calls paralelas, lacuna entre budget estimado e prompt real e redundâncias operacional/semântica/temporal.
- [x] Concluir as 27 células da comparação principal v3 sob o mesmo runtime congelado; a pausa após 6/27 preservou as células e a retomada continuou exatamente na posição 7.
- [x] Congelar e validar a proteção de teto por intervalo: custo exato permaneceu unavailable, e o hard cap usou o pior caso configurado para duas chamadas sem usage.
- [x] Fechar e interpretar o lote v3 pelos gates predefinidos: A 6/9, B 5/9, C 6/9; referência abaixo do gate, nenhuma adoção e hipótese específica de C não exercitada.
- [ ] Versionar a calibração de confiabilidade pré-v4: expor o critério de singular da SC-2 no contrato público, diagnosticar o relatório `unresolvedIssues` e repetir primeiro A na SC-2. Não pagar novo A/B/C enquanto A não alcançar 2/3 nessa tarefa e 8/9 no conjunto de referência.
- [ ] Versionar a investigação v4 e adicionar telemetria estrutural por componente, sem persistir conteúdo: system/instructions, objetivo, contexto inicial, schemas, assistant content, reasoning, tool arguments, observações, receipts, caracteres únicos/repetidos, idade e número de replays.
- [ ] Corrigir a paridade de orçamento: incluir metadados nativos no custo antes de selecionar working memory e validar o tamanho efetivo depois da reconstrução.
- [ ] Separar turno cognitivo de operações: preservar uma resposta assistant com múltiplas tool calls como um único turno lógico, sem duplicar raciocínio, mantendo o contrato de transporte DeepSeek.
- [x] Demonstrar lifetime/checkpoint isolado após uma decisão aceita: DeepSeek e Z.AI passaram 12/12 nos dois braços do benchmark denso, com provenance completa e redução líquida de input; invalidação por versão, recuperação limitada e omissão de literal/reasoning têm cobertura determinística. Isso ainda não é lifetime por consumidores nem integração de produção.
- [ ] Executar o plano decision-scoped: `DecisionState → GapSignal/MaterialGap → Observation/DecisionSupport → Sufficiency/Closure → gap-forced live → RetentionLease → WorkingSet → PromptProjection → DecisionCheckpoint → ActivationSession → Executive Controller`, conforme o [plano de ataque ativo](product/post-foundation-attack-plan.md#5-decision-attention-and-lifetime). O núcleo determinístico e a infraestrutura live versionada estão implementados e testados; o reducer controla estado e autoridade, enquanto o modelo apenas interpreta e propõe. Aquisição obrigatória mais turno terminal sem tools passou DeepSeek 3/3. No Z.AI, 4.096 tokens restauraram uma resposta completa, mas o modelo continuou recuperando o primeiro locator, referente a um contrato já satisfeito, e foi bloqueado com recall de provenance 0,5. A próxima projeção ordena locators pela cobertura pública do estado decisório: fontes já consumidas por contratos satisfeitos ficam depois dos demais candidatos, sem sinal do evaluator. A revisão final precisa de nova calibração e 3/3 nos dois modelos antes de iniciar leases.
- [ ] Depois de estabilizar lifetime orientado por consumidores e telemetria, medir a matriz denso × esparso e a política adaptativa; somente então prototipar recuperação associativa iterativa com frontier explícita, relações de provenance, limites de profundidade/fan-out e critérios de novidade, utilidade e suficiência.
- [ ] Medir a v4 contra a referência apropriada em nova calibração e lote versionado; não reutilizar células v3. Somente depois avaliar artifact-backed outputs, compressão extrativa ou explorador especializado como experimentos separados.
- [ ] Se houver ganho preservando qualidade e segurança, avaliar outros modelos em uma comparação separada.
