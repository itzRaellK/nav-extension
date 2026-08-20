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
- NavBrain local para indexação, chunking, embeddings, persistência e busca no workspace.

Exemplos futuros:

- Controle do agente.
- Gerenciamento de contexto.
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

A interface não deverá concentrar regras de negócio ou comunicação direta com modelos.

Observação importante: o `ChatViewProvider` ainda contém lógica de conversa. O próximo passo arquitetural é extrair uma camada dedicada de conversa, reduzindo a responsabilidade da UI.

## NavBrain

`src/core/navBrain/` contém a primeira versão do cérebro local de projeto.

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

O NavBrain não usa vector DB externo. A busca semântica carrega os vetores do workspace e calcula similaridade em memória. O próximo passo é conectar retrieval semântico, compressão de contexto e envio automático de trechos relevantes ao chat/agente.

O chat já usa `NavBrainContextProvider` para recuperar trechos relevantes quando há índice e embeddings disponíveis. O contexto é injetado no system prompt como um bloco `NavBrain context`.

Settings de contexto:

- `nextdev.navBrain.enabled`: ativa contexto automático no chat. Padrão `true`.
- `nextdev.navBrain.maxContextChunks`: máximo de chunks enviados ao chat. Padrão `5`.
- `nextdev.navBrain.maxCharsPerChunk`: máximo de caracteres por chunk. Padrão `1400`.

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
AIProvider
  ↓
ProviderFactory
  ↓
NvidiaProvider ou OllamaProvider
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
ModelRouter
  ↓
AIProvider
  ↓
Provider concreto
```

Futuramente, quando a Nav evoluir para agente, o modelo deve continuar sendo apenas uma das peças:

```text
Agent
  ↓
Conversation
  ↓
Tools
  ├── readFile
  ├── writeFile
  ├── editFile
  ├── searchFiles
  ├── terminal
  └── tests
  ↓
AIProvider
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
- NavBrain implementado com indexação local, busca lexical, embeddings locais e busca semântica.
- NavBrain conectado ao chat como contexto semântico automático.
- Presets de modelos e capacidades implementados.
- Configuração `nextdev.models` implementada.
- Roteamento inicial por intenção implementado.
- Roteamento usa os modelos configurados pelo usuário, em ordem.
- Comandos `Nav: Add Model`, `Nav: Remove Model` e `Nav: Test Models` implementados.
- `Nav: Test Models` remove automaticamente da configuração os modelos que falham.
- Erros de setup do provider, como NVIDIA sem API key ou Ollama desligado, não removem modelos; eles aparecem como testes pulados.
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

Objetivo concluído: criar a base local do NavBrain para indexar workspace, salvar chunks no storage da extensão e buscar trechos relevantes.

**Milestone concluído: NavBrain Local Embeddings**

Objetivo concluído: adicionar embeddings locais via Ollama, salvar vetores por workspace sem vector DB externo e habilitar busca semântica.

**Milestone concluído: NavBrain Chat Context**

Objetivo concluído: recuperar chunks semânticos do NavBrain e injetá-los automaticamente no prompt do chat.

**Milestone concluído: Request Control**

Objetivo concluído: impedir requests presos com timeout por modelo e permitir cancelamento manual pela view.

## Próximos passos arquiteturais

1. Consolidar uma camada de conversa fora do `ChatViewProvider`.
2. Adicionar compressão de contexto/memória da conversa.
3. Validar empiricamente os modelos configurados pelo usuário.
4. Implementar persistência e histórico real de conversas.
5. Adicionar streaming de resposta.
6. Adicionar seleção manual de provider/modelo.
7. Evoluir para tools e agente.
