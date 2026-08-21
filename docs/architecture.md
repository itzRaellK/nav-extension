# Nav — Architecture

## Objetivo

Nav é uma extensão para Visual Studio Code voltada ao uso de modelos de IA como assistentes de programação.

O projeto deve suportar providers locais e em cloud. O primeiro provider funcional é a NVIDIA, usando endpoints NIM compatíveis com a API da OpenAI.

O objetivo arquitetural é manter a UI, a conversa, o roteamento de modelos e os providers separados o suficiente para que novos modelos possam ser adicionados sem reescrever o chat.

## Estrutura atual

```text
nextdev/
├── docs/
│   ├── context.md
│   └── architecture.md
│
├── src/
│   ├── extension.ts
│   ├── commands/
│   ├── core/
│   │   ├── context/
│   │   ├── modelRegistry.ts
│   │   ├── modelRouter.ts
│   │   ├── navBrain/
│   │   ├── userModelSettings.ts
│   │   └── secretStorage.ts
│   ├── providers/
│   │   ├── nvidia/
│   │   ├── ollama/
│   │   ├── openaiCompatible/
│   │   └── providerFactory.ts
│   └── ui/
│       ├── components/
│       ├── scripts/
│       └── styles/
│
├── package.json
└── ...
```

## `src/extension.ts`

Ponto de entrada da extensão.

Responsável por iniciar a Nav quando o VS Code ativar a extensão, criar dependências principais e registrar comandos/views.

Deve permanecer pequeno, evitando concentrar nele a lógica da aplicação.

Atualmente ele:

- Cria o `SecretStorage`.
- Cria o `ChatViewProvider`.
- Registra comandos da extensão.
- Registra a webview da Nav na Secondary Sidebar.

## `src/commands/`

Contém os comandos disponibilizados pela extensão ao VS Code.

Comandos atuais:

- Abrir o chat da Nav.
- Iniciar uma nova conversa.
- Abrir placeholder de histórico.
- Definir a chave da NVIDIA.
- Testar conexão com a NVIDIA.
- Testar conexão com Ollama.
- Parar resposta em andamento.
- Abrir Settings Hub da Nav.
- Adicionar modelo.
- Editar modelo.
- Remover modelo.
- Testar modelos configurados.
- Indexar workspace no NavBrain.
- Buscar no NavBrain.
- Mostrar status do NavBrain.
- Comando inicial `Hello World`.

Cada comando deverá apenas receber a ação do VS Code e encaminhá-la para a parte responsável pela lógica.

## `src/core/`

Contém a lógica central da Nav.

Aqui ficam funcionalidades que não pertencem diretamente à interface nem a um provider específico.

Responsabilidade atual:

- Wrapper de `SecretStorage` para guardar e recuperar segredos da extensão.
- Presets sugeridos de modelos e suas capacidades.
- Leitura e escrita dos modelos configurados pelo usuário em `nextdev.models`.
- Roteamento simples de intenção para modelo configurado.
- Condensação estruturada do histórico usuário/IA, contexto anterior e referências do NavBrain usando um modelo com capability `context`.
- NavBrain local para localizar e persistir referências navegáveis do workspace usando indexação, chunking, busca e embeddings.

Exemplos futuros:

- Controle do agente.
- Extração de um `ContextOrchestrator` dedicado para coordenar as fontes e o condensador já implementado.
- Working set de referências mantido pelo NavBrain.
- Coordenação de requisições.
- Controle de ferramentas disponíveis para a IA.
- Regras internas da aplicação.

Este diretório deverá ser independente do modelo utilizado sempre que possível.

## `src/providers/`

Contém as integrações com os modelos de IA.

Cada provider será responsável por saber como conversar com determinado serviço ou runtime.

Estrutura atual:

```text
providers/
├── aiProvider.ts
├── providerFactory.ts
├── openaiCompatible/
│   └── openaiCompatibleProvider.ts
├── ollama/
│   └── ollamaProvider.ts
└── nvidia/
    └── nvidiaProvider.ts
```

`aiProvider.ts` define o contrato comum:

- `AIMessage`
- `AIChatRequest`
- `AIChatResponse`
- `AIProvider`

`nvidiaProvider.ts` implementa `AIProvider` usando o SDK `openai` com `baseURL` da NVIDIA. Ele recebe um `ModelProfile`, usa o `id` do modelo e aplica opções específicas do perfil, como `temperature`, `top_p`, `reasoning_effort`, `seed` e `max_tokens`.

`ollamaProvider.ts` implementa `AIProvider` usando a API local do Ollama em `http://localhost:11434/api/chat`. Ele usa `endpoint` quando configurado no modelo, aplica timeout mínimo de 180s para acomodar primeiro carregamento local, usa `think: false` por padrão e mantém o modelo carregado por 10 minutos com `keep_alive`.

`openaiCompatibleProvider.ts` implementa `AIProvider` para qualquer API compatível com OpenAI Chat Completions. Ele usa `endpoint`, `apiKeySecretKey`, `id`, `maxTokens`, `timeoutMs` e `requestOptions` do `ModelProfile`.

O contrato comum também normaliza tool calling. `AIChatRequest` pode transportar definições `tools`, `toolChoice`, controle de paralelismo e mensagens `assistant`/`tool` relacionadas por `toolCallId`; `AIChatResponse` pode devolver `toolCalls` com `id`, nome e entrada já validada como objeto. NVIDIA e providers OpenAI-compatible convertem esse contrato para Chat Completions. Ollama converte para `/api/chat`. A registry e o runtime continuam independentes do formato de cada API.

`NativeAgentTurnDriver` é a primeira escolha no modo Agent quando o provider anuncia suporte. Ele envia schemas formais, preserva o ciclo `assistant tool_call -> tool result` e normaliza a resposta para `AgentDecision`. Apenas uma tool é executada por passo. Se o endpoint rejeitar tool calling explicitamente, o driver memoriza a incompatibilidade durante a rodada e usa `JsonAgentTurnDriver` como fallback. Templates locais que recebem `tools`, mas imprimem um envelope textual `{ name, arguments }`, passam por uma ponte de compatibilidade sem alterar o runtime.

Desempenho também segue o mesmo princípio. Streaming, native tools, warmup, structured output, usage e cancelamento são capacidades normalizadas de `AIProvider`, não condicionais por nome de modelo ou marca. `providerSupports` centraliza a consulta e mantém compatibilidade temporária com integrações anteriores. O orquestrador usa a melhor capacidade disponível e mantém fallback; a UI nunca chama diretamente um runtime local ou uma API cloud.

`providerFactory.ts` recebe um `ModelProfile` e cria o provider correto. Isso evita que a UI precise conhecer `NvidiaProvider`, `OllamaProvider` ou futuros providers concretos. Providers conhecidos como `nvidia` e `ollama` têm tratamento próprio; qualquer outro provider com `endpoint` é tratado como OpenAI-compatible.

Exemplos futuros:

```text
providers/
├── nvidia/
├── ollama/
├── openaiCompatible/
└── ...
```

O restante da Nav não deverá precisar conhecer detalhes específicos da API de cada modelo.

## Model Registry, Settings e Router

`src/core/modelRegistry.ts` define o formato dos perfis de modelo e presets sugeridos:

- `id`
- `label`
- `provider`
- `capabilities`
- `contextWindow`
- `maxTokens`
- `timeoutMs`
- `status`
- `notes`
- `requestOptions`
- `endpoint`
- `apiKeySecretKey`

Presets sugeridos:

- `poolside/laguna-xs-2.1`: boa opção para `coder` e `agent`.
- `nvidia/nemotron-3-ultra-550b-a55b`: opção para análise, planejamento, review, contexto longo e agente pesado.
- `nvidia/nemotron-3-super-120b-a12b`: modelo já validado.
- `minimaxai/minimax-m3`: opção para coding, reasoning, tool-calling e agente com contexto grande.
- `moonshotai/kimi-k2.6`: opção para long-horizon coding, agentic tool use e raciocínio geral.
- `gemma4:e2b`: preset local compacto e exclusivo para condensação de contexto.
- `qwen2.5-coder:7b`: preset local para Ollama, desde que instalado localmente.

Presets registrados como indisponíveis:

- `mistralai/mistral-medium-3.5-128b`: atingiu end of life na NVIDIA API em 2026-08-07.
- `mistralai/mistral-nemotron`: removido das sugestões após travar em availability checks.
- `stepfun-ai/step-3.7-flash`: removido das sugestões principais até validação prática.
- `z-ai/glm-5.2`: bom encaixe arquitetural, mas indisponível no ambiente atual.

`src/core/userModelSettings.ts` lê e escreve a configuração `nextdev.models`. Essa configuração é a fonte real de modelos usados pela Nav. Presets não entram no roteamento automaticamente; o usuário precisa adicioná-los. Presets marcados como indisponíveis não aparecem no fluxo `Suggested NVIDIA model`.

Exemplo:

```json
"nextdev.models": [
  {
    "id": "poolside/laguna-xs-2.1",
    "label": "Laguna XS 2.1",
    "provider": "nvidia",
    "capabilities": ["chat", "coder", "agent", "reasoning", "tool-use"],
    "maxTokens": 8192,
    "timeoutMs": 60000
  },
  {
    "id": "qwen2.5-coder:7b",
    "label": "qwen2.5-coder:7b",
    "provider": "ollama",
    "capabilities": ["chat", "coder", "agent"],
    "timeoutMs": 60000,
    "endpoint": "http://localhost:11434"
  },
  {
    "id": "custom-model-id",
    "label": "Custom Cloud Model",
    "provider": "openai",
    "capabilities": ["chat", "coder", "agent"],
    "timeoutMs": 60000,
    "endpoint": "https://provider.example/v1",
    "apiKeySecretKey": "provider.openai.apiKey"
  }
]
```

API keys não são salvas em `settings.json`. Elas ficam no Secret Storage do VS Code. Perfis custom usam `apiKeySecretKey` para apontar qual segredo deve ser carregado.

`src/core/modelRouter.ts` detecta uma intenção inicial a partir da mensagem do usuário:

```text
chat
coder
agent
review
```

E escolhe o primeiro modelo configurado e disponível com a capability correspondente. Se nenhum modelo atender, ele tenta um modelo configurado com `chat`. Se ainda assim não houver modelo, a Nav avisa o usuário para adicionar ou ajustar modelos.

O composer também permite escolher explicitamente um modelo de resposta. Nesse caso o router preserva a detecção de intenção para montar o system prompt, mas usa exatamente o perfil selecionado, desde que esteja disponível e tenha capability de resposta. `Auto` mantém o roteamento por capability. Modelos exclusivos de `context`, como o condensador, não aparecem nessa seleção.

### Modo solicitado e workflow executado

O modo do composer e o workflow executado são conceitos separados. `ComposerMode` representa a escolha do usuário (`Auto`, `Chat` ou `Agent`), enquanto `ConversationWorkflow` representa o pipeline efetivamente usado nesta mensagem.

Em `Auto`, a intenção detectada pelo `ModelRouter` decide o workflow: conversa, código e revisão usam o fluxo de chat; pedidos que exigem ferramentas, leitura do workspace ou manipulação do repositório usam o `AgentRuntime`. A atividade de roteamento mostra a decisão como `chat (auto)` ou `agent (auto)`. `Chat` e `Agent` permanecem como overrides explícitos e previsíveis.

Essa tradução fica isolada em `src/core/conversationWorkflow.ts`. Um workflow futuro pode ser incluído ali sem misturar a decisão de produto com o provider ou com a webview.

## `src/ui/`

Contém tudo relacionado à interface visual da Nav dentro do VS Code.

Estrutura atual:

```text
ui/
├── chatViewProvider.ts
├── components/
├── scripts/
└── styles/
```

`ChatViewProvider` é a ponte entre o VS Code e o webview. Atualmente ele:

- Resolve a webview.
- Renderiza o HTML do chat.
- Recebe mensagens do webview.
- Mantém a conversa atual em memória.
- Recupera a chave da NVIDIA no Secret Storage.
- Carrega modelos configurados em `nextdev.models`.
- Usa `ModelRouter` para escolher o modelo.
- Usa `providerFactory` para criar o provider concreto com o `ModelProfile` selecionado.
- Resolve e revalida arquivos/pastas anexados contra o workspace antes de coletar evidência para o condensador.
- Envia mensagens, erros e estado de loading de volta ao webview.
- Alterna entre chat e Settings Hub dentro da mesma sidebar.
- Envia dados de modelos e NavBrain para o Settings Hub.
- Quando um modelo falha, oferece remover o modelo ou abrir settings.
- Permite abortar uma resposta em andamento com `Nav: Stop Response`.

Os componentes, scripts e estilos separam a estrutura visual, o comportamento do chat e a aparência.

A interface já renderiza:

- Tela inicial da Nav.
- Mensagens do usuário.
- Mensagens do assistente.
- Settings Hub para modelos, providers, NavBrain e diagnósticos.
- Estado vazio.
- Estado de loading.
- Erros.
- Markdown básico em respostas.
- Seletor de workflow `Auto`/`Chat`/`Agent`, com decisão automática por intenção e overrides manuais.
- Seletor `Auto`/modelo no composer.
- Ações manuais compactas para reindexar e reconstruir embeddings.
- Seleção por diálogo ou drag-and-drop de itens do repositório, renderizados como chips por tipo.

A interface não deverá concentrar regras de negócio ou comunicação direta com modelos.

Observação importante: o `ChatViewProvider` ainda contém lógica de conversa. O próximo passo arquitetural é extrair uma camada dedicada de conversa, reduzindo a responsabilidade da UI.

## NavBrain

`src/core/navBrain/` contém a primeira versão da camada local de referências do projeto.

Apesar do nome e do uso atual de embeddings, o NavBrain não é definido como um RAG absoluto nem deve ser o responsável pelo contexto completo da conversa. Seu propósito é encontrar, quantificar e manter links verificáveis para dados do repositório — arquivos, símbolos e trechos relacionados ao que o usuário e o agente estão tratando no momento.

Estrutura atual:

```text
navBrain/
├── navBrainEmbeddings.ts
├── navBrainIndexer.ts
├── navBrainSearch.ts
├── navBrainSemanticSearch.ts
├── navBrainStore.ts
├── navBrainText.ts
├── navBrainTypes.ts
└── navBrainWorkspaceStorage.ts
```

Responsabilidades atuais:

- Encontrar arquivos textuais do workspace.
- Ignorar diretórios pesados como `.git`, `node_modules`, `dist`, `out`, `build`, `coverage` e `.next`.
- Dividir arquivos em chunks com overlap.
- Persistir o índice fora do repo, em `context.globalStorageUri/navbrain/workspaces/<workspace-slug>-<hash>`.
- Isolar índice e embeddings por workspace usando hash do workspace atual.
- Fazer busca lexical por termos.
- Gerar embeddings locais via Ollama.
- Persistir manifesto e vetores em arquivos locais.
- Fazer busca semântica top K com cosine similarity.
- Abrir o arquivo e linha do resultado escolhido.

Responsabilidades desejadas na evolução do NavBrain:

- Manter um working set das referências usadas durante a tarefa.
- Relacionar referências com mensagens, decisões, tool calls e alterações.
- Atualizar ou invalidar referências quando arquivos mudarem.
- Entregar id, arquivo, símbolo, intervalo de linhas, link/URI, trecho e motivo de relevância ao orquestrador de contexto.
- Quantificar e ordenar referências por relevância sem apresentar o score como certeza factual.
- Informar versão, hash ou freshness suficiente para detectar referências desatualizadas.
- Continuar sendo navegável e verificável pelo usuário.

Comandos:

- `NavBrain: Index Workspace`
- `NavBrain: Search`
- `NavBrain: Build Embeddings`
- `NavBrain: Semantic Search`
- `NavBrain: Status`

Arquivos persistidos:

- Pasta por workspace: `context.globalStorageUri/navbrain/workspaces/<workspace-slug>-<hash>/`.
- `navbrain-index.json`: índice lexical com chunks.
- `navbrain-vectors.json`: manifesto com modelo de embedding, dimensão e ids dos chunks.
- `navbrain-vectors.bin`: vetores normalizados em `Float32Array`.

Configurações:

- `nextdev.navBrain.embeddingModel`: padrão `nomic-embed-text`.
- `nextdev.navBrain.ollamaEndpoint`: padrão `http://localhost:11434`.

O NavBrain não usa vector DB externo. A busca semântica carrega os vetores do workspace e calcula similaridade em memória. Busca lexical e embeddings são mecanismos de localização de referências; não substituem a camada de contexto nem determinam sozinhos o que o modelo principal deve receber.

O chat já usa `NavBrainContextProvider` para recuperar referências relacionadas quando há índice e embeddings disponíveis. Quando o condensador funciona, esses trechos entram como evidência bruta para a tradução de contexto; o modelo principal recebe o `TranslatedContext`, não os chunks brutos. No fallback sem condensador, o bloco textual do NavBrain ainda pode ser entregue diretamente ao modelo principal.

Settings de contexto:

- `nextdev.navBrain.enabled`: ativa contexto automático no chat. Padrão `true`.
- `nextdev.navBrain.maxContextChunks`: máximo de chunks enviados ao chat. Padrão `5`.
- `nextdev.navBrain.maxCharsPerChunk`: máximo de caracteres por chunk. Padrão `1400`.
- `nextdev.navBrain.cacheTtlMs`: TTL ocioso do cache de índice/vetores. Padrão `600000` ms.
- `nextdev.navBrain.liveIndexing.enabled`: ativa atualização incremental de um índice existente. Padrão `true`.
- `nextdev.navBrain.liveIndexing.debounceMs`: janela para agrupar eventos de arquivos. Padrão `750` ms.
- `nextdev.navBrain.autoBootstrap.enabled`: cria o primeiro índice automaticamente ao abrir um workspace elegível. Padrão `true`.
- `nextdev.navBrain.autoEmbeddings.enabled`: agenda rebuild vetorial depois do bootstrap ou de mudanças lexicais. Padrão `true`.
- `nextdev.navBrain.autoEmbeddings.debounceMs`: janela ociosa antes do rebuild vetorial completo. Padrão `30000` ms.

### Ciclo de vida atual do NavBrain

Ao abrir um workspace elegível, `NavBrainLifecycle` aguarda brevemente a ativação e cria o primeiro snapshot automaticamente quando ele ainda não existe. O usuário não depende mais do campo Search nem de executar `Index Workspace` para iniciar o ciclo. Os botões do composer e os comandos continuam disponíveis para reindexação e diagnóstico manuais.

Depois do bootstrap, o lifecycle registra um `FileSystemWatcher` e mantém o lexical atualizado:

- create/change substitui somente os chunks do arquivo afetado;
- delete remove seus chunks;
- rename é tratado pela combinação delete/create emitida pelo watcher;
- diretórios excluídos, arquivos binários/extensões não suportadas e arquivos acima do limite permanecem fora do índice;
- eventos são agrupados por debounce, e batches que não alteram conteúdo não regravam o snapshot;
- qualquer mudança lexical real remove manifesto e binário vetorial derivados, impedindo uso de embeddings stale;
- quando embeddings automáticos estão ativos, um rebuild completo é agendado depois de 30 segundos sem nova alteração; pedidos ocorridos durante um build são reagendados.

Enquanto os embeddings estão ausentes, o `NavBrainContextProvider` usa busca lexical atualizada. Depois de `NavBrain: Build Embeddings`, o provider detecta o novo vetor e retorna ao modo semântico. Falha do Ollama durante uma consulta semântica também cai para o modo lexical.

`NavBrainStore` compartilha índice e `Float32Array` entre instâncias por chave de workspace. Cada acesso renova um TTL ocioso de 10 minutos; save/reindex atualiza o cache, invalida os vetores imediatamente e o encerramento do Extension Host limpa todos os timers e referências.

O chat chama o NavBrain somente quando `shouldRetrieveNavBrainContext` detecta intenção relacionada ao repo. A decisão é determinística e usa termos explícitos de workspace/repositório, referências de arquivo/caminho e a combinação de intenção de coding/agente/review com verbos de intervenção. Nenhuma LLM adicional é chamada para decidir a recuperação.

Anexar explicitamente um arquivo ou pasta também sinaliza intenção de repo. `workspaceAttachments.ts` valida que a URI continua dentro de um workspace aberto, classifica o chip como source/test/docs/config/folder/other e coleta conteúdo textual limitado ou uma listagem limitada da pasta. Essa evidência explícita é combinada com as referências recuperadas pelo NavBrain e entregue ao condensador; binários não são despejados no prompt.

## Pipeline de contexto

O contexto geral da Nav pertence a uma camada separada do NavBrain. A decisão arquitetural é usar um modelo de linguagem rápido e objetivo como **condensador/tradutor de contexto** para preparar o estado que será entregue ao modelo principal, ao agente ou a outro modelo especializado do workflow.

A fonte central dessa continuidade é o histórico de mensagens do chat, incluindo tanto as mensagens do usuário quanto as respostas da própria IA. O NavBrain participa como fonte auxiliar de dados objetivos e referências quantificadas sobre o repositório; ele não substitui o tratamento do histórico da conversa.

Fluxo planejado:

```text
Chat History
├── User Messages
└── Assistant Messages
Editor State
Diagnostics / Git / Tool Observations
Quantified NavBrain References
          ↓
Context Orchestrator
          ↓
Fast Context Translator Model
          ↓
Translated Context
          ↓
Agent / Coder / Reviewer Model
```

O `Context Orchestrator` será responsável por coletar as fontes brutas, aplicar limites e solicitar a tradução. O modelo tradutor não responde ao usuário e não executa tools. Ele deve gerar uma representação curta e estruturada contendo, no mínimo:

- objetivo e intenção atuais;
- pedidos, correções e mudanças de direção do usuário;
- respostas, decisões e compromissos anteriores da IA;
- decisões, regras e restrições relevantes;
- working set de arquivos, símbolos e linhas;
- fatos observados e alterações recentes;
- incertezas, pendências e próximo passo esperado.

Contrato implementado no primeiro corte:

```text
PreparedContext
├── translatedContext
│   ├── currentGoal
│   ├── userInstructions[]
│   ├── assistantCommitments[]
│   ├── constraints[]
│   ├── confirmedFacts[]
│   ├── decisions[]
│   ├── references[]      # sourceId + summary
│   ├── recentChanges[]
│   ├── openQuestions[]
│   └── suggestedNextStep
├── recentMessages[]      # mensagens literais do usuário e da IA
└── condenserProfile
```

O `TranslatedContext` é uma projeção derivada e descartável, não a fonte de verdade. Cada fato ou resumo relevante deve manter proveniência para mensagens, tool observations ou referências de arquivo. Mudanças nas entradas devem invalidar ou atualizar a tradução, e o modelo seguinte deve poder solicitar a fonte original quando precisar confirmar detalhes.

As mensagens recentes e as instruções críticas devem ser preservadas literalmente. O histórico antigo pode ser condensado, desde que autoria, ordem, correções, restrições e decisões não sejam perdidas. Em caso de conflito, as mensagens originais aplicáveis — especialmente as instruções mais recentes do usuário — têm precedência sobre o resumo do condensador.

A seleção do tradutor deve ser explícita por papel no pipeline, independente do roteamento do modelo principal por intenção. O modelo escolhido deve priorizar baixa latência, custo reduzido, consistência estrutural e fidelidade ao contexto; não precisa ser o melhor modelo de coding disponível.

Estado de implementação:

- `ContextCondenser` implementado em `src/core/context/`.
- `TranslatedContext` estruturado com objetivo, instruções, compromissos, restrições, fatos, decisões, referências, alterações, perguntas e próximo passo.
- O primeiro modelo configurado e disponível com capability `context` é selecionado explicitamente para condensação.
- `gemma4:e2b` é o preset local recomendado para esse papel, com limite de 512 tokens, `think: false` e `keep_alive: 10m`.
- O condensador recebe mensagens do usuário e da IA, o contexto condensado anterior e as referências textuais atuais do NavBrain.
- O modelo principal recebe o `TranslatedContext` e apenas a quantidade configurada de mensagens recentes literais.
- Parsing e validação básica de JSON implementados.
- Falhas do condensador ou do NavBrain retornam ao fluxo de conversa sem condensação/referências, sem bloquear o modelo principal.
- Ainda não existe um `ContextOrchestrator` separado; o `ChatViewProvider` coordena essa chamada.
- As referências do NavBrain ainda entram como texto, sem contrato quantificado próprio.
- Ainda não existem ids/proveniência completos de mensagens, persistência entre sessões ou working set vivo do NavBrain.

Configurações:

- `nextdev.context.enabled`: ativa o condensador. Padrão `true`.
- `nextdev.context.model`: perfil exato `{ provider, id }` usado no papel; sem seleção, usa o primeiro modelo `context` disponível.
- `nextdev.context.recentMessageCount`: mensagens recentes preservadas literalmente. Padrão `6`.
- `nextdev.context.maxInputChars`: orçamento aproximado das entradas do condensador. Padrão `30000`.
- `nextdev.context.maxOutputTokens`: limite de saída do papel. Padrão `2048`; respeita limites menores do perfil.
- `nextdev.context.temperature`: temperatura exclusiva da condensação. Padrão `0.2`.
- `nextdev.context.keepAlive`: `keep_alive` aplicado somente quando o condensador usa Ollama. Padrão `10m`.
- Capability `context`: marca modelos aptos a exercer o papel de condensador; o primeiro disponível na ordem configurada é utilizado.

O Settings Hub expõe essas opções em uma seção `Context`. O `ContextCondenser` cria um clone transitório do perfil selecionado para aplicar limite de saída, temperatura e opções do Ollama; o perfil original continua disponível para outros papéis sem essas sobrescritas. A edição geral de modelos preserva `requestOptions` existentes quando o provider permanece o mesmo.

As medições locais que motivaram a recomendação da Gemma e a análise de latência do pipeline estão registradas em [`diagnostic-context-pipeline.md`](diagnostic-context-pipeline.md). No ambiente medido, a Gemma quente respondeu em aproximadamente 1,6-1,8 s e produziu 3/3 JSONs válidos; o Qwen 7B quente levou aproximadamente 23,8-29,1 s.
- O NavBrain ainda não mantém um working set vivo das referências utilizadas por uma tarefa.

## Fluxo de conversa atual

O primeiro ciclo real de IA já está implementado:

```text
textarea
  ↓
webview.postMessage()
  ↓
ChatViewProvider
  ↓
ModelRouter
  ↓
NavBrain References
  ↓
ContextCondenser (opcional, modelo com capability "context")
  ↓
AIProvider principal via ProviderFactory
  ↓
ChatViewProvider
  ↓
webview.postMessage()
  ↓
mensagem renderizada
```

Esse fluxo marca a conclusão do primeiro marco funcional da Nav: uma conversa real com IA dentro da própria Secondary Sidebar do VS Code.

## `docs/`

Documentação interna do projeto.

### `context.md`

Mantém contexto geral, decisões importantes e informações necessárias para continuar o desenvolvimento do projeto.

### `architecture.md`

Documenta a arquitetura técnica atual da Nav, incluindo diretórios, responsabilidades e decisões estruturais.

Este arquivo deve ser atualizado sempre que uma mudança relevante na arquitetura for realizada.

## Princípio atual

A Nav será construída incrementalmente.

Primeiro foi criada uma base simples e funcional. Novas camadas devem ser adicionadas apenas quando existir necessidade real.

A prioridade é manter cada parte com uma responsabilidade clara e evitar complexidade prematura.

A direção arquitetural desejada é:

```text
UI
  ↓
Chat / Conversation layer
  ↓
Context Orchestrator
  ├── Context Translator Model
  └── NavBrain References
  ↓
ModelRouter
  ↓
AIProvider
  ↓
Provider concreto
```

Futuramente, quando a Nav evoluir para agente, o modelo deve continuar sendo apenas uma das peças:

```text
Agent Runtime
  ├── Conversation
  ├── Context Orchestrator
  │   ├── Context Translator Model
  │   └── NavBrain References
  ├── Tools
  │   ├── readFile
  │   ├── writeFile
  │   ├── editFile
  │   ├── searchFiles
  │   ├── terminal
  │   └── tests
  └── ModelRouter → AIProvider
```

## Estado atual

- Projeto TypeScript criado.
- Build utilizando esbuild.
- Extensão executada com sucesso no Extension Development Host.
- Comando inicial `Hello World` funcionando.
- Estrutura inicial de diretórios definida.
- View da Nav criada na Secondary Sidebar.
- Chat visual funcionando no webview.
- Envio de mensagem do webview para a extensão.
- Integração real com NVIDIA implementada.
- Integração inicial com Ollama local implementada.
- Provider OpenAI-compatible genérico implementado para providers custom do usuário.
- Resposta do Nemotron renderizada no chat.
- NavBrain implementado com indexação local, busca lexical, embeddings locais e descoberta semântica de referências.
- NavBrain conectado ao condensador como fonte auxiliar de referências; sem condensador disponível, seus trechos continuam usando a ponte direta e provisória com o chat.
- Condensador de contexto implementado com modelo selecionado por capability `context`, saída estruturada e fallback seguro.
- Presets de modelos e capacidades implementados.
- Configuração `nextdev.models` implementada.
- Roteamento inicial por intenção implementado.
- Roteamento usa os modelos configurados pelo usuário, em ordem.
- Primeiro corte do `AgentRuntime` implementado com registry, limites, cancelamento, proteção contra loops e tools read-only.
- Activity feed do chat implementado para mostrar roteamento, retrieval, anexos, contexto e inferência como etapas reais.
- Composer permite usar `Auto` ou forçar `Chat`/`Agent`; cada modo preserva sua seleção de modelo.
- `NativeAgentTurnDriver` conecta NVIDIA, providers OpenAI-compatible e Ollama a tools formais, com histórico nativo de resultados e uma tool por passo.
- `JsonAgentTurnDriver` permanece como fallback para endpoints sem tool calling, com uma tentativa de reparo de JSON inválido.
- `workspace.applyPatch` permite substituições exatas em arquivos existentes somente depois de validar SHA-256 e receber autorização no diff exibido pelo chat.
- Comandos `Nav: Add Model`, `Nav: Remove Model` e `Nav: Test Models` implementados.
- `Nav: Test Models` remove automaticamente da configuração os modelos que falham.
- Erros de setup do provider, como NVIDIA sem API key ou Ollama desligado, não removem modelos; eles aparecem como testes pulados.

O roadmap, os contratos de segurança e o progresso do modo agente ficam no plano vivo [`agent-runtime-plan.md`](agent-runtime-plan.md).

O caminho crítico, as metas de latência, a política de aquecimento, a matriz de qualidade e a proposta de feedback visual ficam em [`performance-quality-plan.md`](performance-quality-plan.md).
- `Nav: Add Model` permite escolher modelos instalados no Ollama local.
- `Nav: Add Model` permite cadastrar provider OpenAI-compatible com base URL, modelo e API key.
- `Nav: Edit Model` permite corrigir endpoint, API key, model ID, nome, capacidades, timeout e max tokens.
- `Nav: Remove Model` remove o perfil e apaga a API key do Secret Storage quando nenhum outro modelo usa o mesmo segredo.
- `providerFactory` implementada para desacoplar a UI dos providers concretos.
- Timeout por modelo e cancelamento manual de resposta implementados.
- Ícones da title bar ajustados para novo chat, parar resposta, adicionar modelo e testar modelos.
- Estado de conversa mantido em memória.
- Novo chat limpa a conversa atual.
- Histórico ainda é placeholder.
- Markdown básico renderizado nas mensagens.
- Tratamento básico de loading e erro implementado.

## Marco atual

**Milestone concluído: First AI Conversation**

Objetivo concluído: enviar uma mensagem pelo chat da Nav e receber/renderizar uma resposta real do Nemotron dentro da Secondary Sidebar.

**Milestone concluído: Model Capability Routing**

Objetivo concluído: adicionar registry de modelos, perfis de capacidade e seleção automática inicial de modelo por intenção.

**Milestone concluído: User Configured Models**

Objetivo concluído: mover a seleção real de modelos para `nextdev.models`, manter presets apenas como sugestão e permitir adicionar, testar e remover modelos pela extensão.

**Milestone concluído: Auto Remove Failed Models**

Objetivo concluído: limpar automaticamente de `nextdev.models` os modelos que falham durante `Nav: Test Models`.

**Milestone concluído: Local Ollama Provider**

Objetivo concluído: adicionar `OllamaProvider`, leitura de modelos locais via `/api/tags` e criação de providers por factory.

**Milestone concluído: User Custom Providers**

Objetivo concluído: permitir que o usuário cadastre providers externos compatíveis com OpenAI Chat Completions informando provider, endpoint, modelo e API key sem alterar o código da extensão.

**Milestone concluído: Model Edit and Secret Cleanup**

Objetivo concluído: permitir edição de modelos configurados e remover segredos custom do Secret Storage quando o modelo associado é apagado e a chave não está mais em uso.

**Milestone concluído: Settings Hub**

Objetivo concluído: adicionar uma engrenagem na title bar da sidebar e abrir um painel próprio de settings fora da sidebar para modelos, providers, NavBrain e ações avançadas, reduzindo dependência da Command Palette para uso diário. O hub usa navegação lateral por seção e painel de detalhes à direita; modelos têm ações próprias para editar e remover. Add/Edit de modelo agora abre uma janela visual no próprio painel, em vez de depender do QuickPick antigo.

**Milestone concluído: Ollama Slow Model Handling**

Objetivo concluído: evitar cancelamentos prematuros em modelos locais lentos usando timeout mínimo de 180s, `think: false`, `keep_alive` e health check com `num_predict` curto.

Observação: `AIChatRequest.allowEmptyResponse` é usado apenas em health checks para não remover modelos de reasoning locais quando o Ollama conclui a chamada sem `message.content`. No chat normal, resposta vazia continua sendo erro.

**Milestone concluído: NavBrain Foundation**

Objetivo concluído: criar a base local do NavBrain para indexar o workspace, salvar chunks no storage da extensão e localizar referências relevantes.

**Milestone concluído: NavBrain Local Embeddings**

Objetivo concluído: adicionar embeddings locais via Ollama, salvar vetores por workspace sem vector DB externo e habilitar descoberta semântica de referências.

**Milestone concluído: NavBrain Chat Context**

Objetivo concluído: criar uma primeira ponte que recupera referências do NavBrain e injeta seus trechos no prompt do chat. Essa integração não representa o pipeline final de contexto.

**Milestone concluído: Context Condenser Foundation**

Objetivo concluído: selecionar um modelo dedicado pela capability `context`, condensar histórico usuário/IA, contexto anterior e referências do NavBrain em `TranslatedContext`, preservar mensagens recentes literalmente e manter fallback para o fluxo anterior quando a condensação não estiver disponível.

**Milestone concluído: Context Condenser Settings**

Objetivo concluído: permitir ativação, seleção explícita ou automática de modelo, orçamento de entrada, mensagens literais, limite de saída, temperatura e `keep_alive` através do Settings Hub e das configurações `nextdev.context.*`.

**Milestone concluído: Request Control**

Objetivo concluído: impedir requests presos com timeout por modelo e permitir cancelamento manual pela view.

## Próximos passos arquiteturais

1. Consolidar uma camada de conversa fora do `ChatViewProvider`.
2. Extrair o `Context Orchestrator` para separar coleta, condensação e preparação do modelo principal.
3. Definir e usar referências estruturadas, quantificadas e navegáveis na saída do NavBrain.
4. Adicionar ids e proveniência verificável a mensagens, tool observations e referências.
5. Evoluir o NavBrain para manter o working set de referências da tarefa.
6. Validar fidelidade, latência e custo do condensador com tarefas reais.
7. Implementar persistência e histórico real de conversas e do contexto condensado.
8. Adicionar streaming e seleção manual de modelos.
9. Evoluir para tools e agente.
