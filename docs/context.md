# Nav — Contexto de continuidade

## Estado atual

A Nav já passou da fase de estrutura inicial. O projeto agora é uma extensão funcional do Visual Studio Code com um primeiro fluxo real de conversa com IA dentro da Secondary Sidebar.

O ciclo principal já funciona:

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

## O que já foi implementado

- Estrutura TypeScript da extensão.
- Build com esbuild.
- Registro da extensão no VS Code.
- View da Nav na Secondary Sidebar.
- Comando para abrir o chat.
- Comando para iniciar uma nova conversa.
- Comando placeholder para histórico.
- Armazenamento seguro da chave da NVIDIA via Secret Storage.
- Provider da NVIDIA usando API compatível com OpenAI.
- Provider local do Ollama usando `http://localhost:11434/api/chat`.
- Provider OpenAI-compatible genérico para APIs custom com base URL e API key.
- Factory de providers para criar o provider correto a partir do `ModelProfile`.
- Contrato comum `AIProvider`.
- Presets sugeridos de modelos e capacidades.
- Configuração `nextdev.models` para modelos definidos pelo usuário.
- Roteador simples de modelo por intenção usando apenas modelos configurados.
- Comandos para adicionar, remover e testar modelos.
- Comando para editar modelo configurado, incluindo endpoint, API key, capacidades e limites.
- Envio de mensagem do webview para a extensão.
- Chamada real a modelos NVIDIA NIM via `NvidiaProvider`.
- Chamada real a modelos locais instalados no Ollama via `OllamaProvider`.
- Retorno da resposta para o webview.
- Renderização de mensagens do usuário e do assistente.
- Estado de loading enquanto a Nav aguarda resposta.
- Tratamento básico de erro.
- Timeout por modelo para evitar requisições presas.
- Comando para parar resposta em andamento.
- Settings Hub visual dentro da sidebar para modelos, providers, NavBrain e ações avançadas.
- NavBrain local para indexar, gerar embeddings e buscar arquivos do workspace.
- Renderização básica de Markdown nas mensagens.
- Tela inicial visual da Nav.

## Decisão arquitetural importante

A Nav deve crescer em camadas, mantendo o modelo como uma peça substituível, não como o centro do sistema.

A separação desejada é:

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

O `ChatViewProvider` ainda coordena a conversa, mas agora carrega modelos configurados em `nextdev.models`, escolhe um deles através de `ModelRouter` e usa uma factory para criar o provider concreto. Isso reduz o acoplamento com um único modelo/provedor e prepara a Nav para agentes.

O próximo ajuste arquitetural natural é introduzir uma camada de conversa dedicada ou injetar um serviço de conversa no chat, de modo que a UI faça apenas algo conceitualmente parecido com:

```ts
const response = await this.conversation.send({
  message,
});
```

Assim, trocar NVIDIA por Ollama, Kimi ou outro provider não deve exigir mudanças relevantes na UI.

## Modelos configuráveis

A Nav não deve depender de modelos hardcoded como se fossem permanentes. Os modelos realmente usados vêm da configuração do usuário:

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
  }
]
```

Providers também são configuráveis. `nvidia` e `ollama` têm integrações próprias, mas qualquer provider custom com `endpoint` é tratado como OpenAI-compatible. A API key fica no Secret Storage do VS Code e o perfil guarda apenas `apiKeySecretKey`, não a chave real.

Se o usuário informar URL ou API key errada, deve usar `Nav: Edit Model`. Se apagar um modelo com `Nav: Remove Model`, o perfil sai de `nextdev.models` e a API key associada é removida do Secret Storage quando nenhum outro modelo usa o mesmo `apiKeySecretKey`.

Existem presets sugeridos para facilitar cadastro, mas eles não são fallback automático. Se um modelo configurado falhar durante `Nav: Test Models`, a Nav remove esse modelo da configuração. Erros de setup do provider, como NVIDIA sem API key ou Ollama desligado, são tratados como teste pulado e não removem modelos.

Presets sugeridos:

- `poolside/laguna-xs-2.1`: boa opção para programação, agente, tarefas de terminal e tool use.
- `nvidia/nemotron-3-ultra-550b-a55b`: opção para análise, planejamento, review, contexto longo e agente pesado.
- `nvidia/nemotron-3-super-120b-a12b`: opção já validada para chat, review, planejamento e raciocínio longo.
- `minimaxai/minimax-m3`: opção para coding, reasoning, tool-calling e agente com contexto grande.
- `moonshotai/kimi-k2.6`: opção para long-horizon coding, agentic tool use e raciocínio geral.
- `qwen2.5-coder:7b`: preset local para Ollama, desde que instalado com `ollama pull qwen2.5-coder:7b`.

Modelos indisponíveis conhecidos:

- `mistralai/mistral-medium-3.5-128b`: atingiu end of life na NVIDIA API em 2026-08-07.
- `mistralai/mistral-nemotron`: removido das sugestões após travar em availability checks.
- `stepfun-ai/step-3.7-flash`: removido das sugestões principais até validação prática.
- `z-ai/glm-5.2`: bom encaixe arquitetural, mas indisponível no ambiente atual.

Esses modelos podem existir como preset/memória arquitetural, mas não aparecem mais na lista de sugestões. Só devem ser usados como custom model se forem validados manualmente.

Roteamento atual:

```text
chat   → primeiro modelo configurado com capability "chat"
coder  → primeiro modelo configurado com capability "coder"
agent  → primeiro modelo configurado com capability "agent"
review → primeiro modelo configurado com capability "review"
```

## Marco concluído

**Milestone: First AI Conversation**

Objetivo concluído: enviar uma mensagem pelo chat da Nav e receber/renderizar uma resposta real do Nemotron dentro da própria Secondary Sidebar do VS Code.

**Milestone: Model Capability Routing**

Objetivo concluído: introduzir catálogo de modelos, perfis de capacidades e roteamento inicial para evitar depender de um único modelo para chat, código e agente.

**Milestone: User Configured Models**

Objetivo concluído: mover os modelos usados para `nextdev.models`, adicionar presets apenas como sugestão e permitir adicionar, testar e remover modelos pela própria extensão.

**Milestone: Auto Remove Failed Models**

Objetivo concluído: quando `Nav: Test Models` encontra modelos indisponíveis, eles são removidos da configuração em vez de permanecerem ocupando espaço.

**Milestone: Request Control**

Objetivo concluído: adicionar timeout por modelo e comando de parar resposta para impedir que chamadas travadas deixem a UI presa em loading.

**Milestone: Local Ollama Provider**

Objetivo concluído: adicionar suporte inicial a providers locais com `OllamaProvider`, seleção de modelos instalados via `/api/tags` e criação de providers por factory.

**Milestone: User Custom Providers**

Objetivo concluído: adicionar provider OpenAI-compatible genérico e fluxo para o usuário cadastrar provider, endpoint, modelo e API key sem prender a extensão a uma lista fixa.

**Milestone: Model Edit and Secret Cleanup**

Objetivo concluído: adicionar edição de modelo configurado e limpeza de segredo custom quando o modelo é removido.

**Milestone: Settings Hub**

Objetivo concluído: adicionar `Nav: Settings` com engrenagem na sidebar e abrir um painel próprio de configuração fora da right sidebar. Os comandos continuam disponíveis como fallback, mas o fluxo principal de configuração passa a ser visual. O layout atual usa navegação lateral por seção e painel de conteúdo, com ações de editar/remover por modelo. Add/Edit de modelo usa uma janela de formulário dentro do painel.

**Milestone: Ollama Slow Model Handling**

Objetivo concluído: ajustar modelos locais lentos com timeout mínimo de 180s, `keep_alive` padrão de 10 minutos, `think: false` no provider e health check com geração curta.

Observação: o health check aceita resposta vazia concluída em modelos locais de reasoning, porque modelos como DeepSeek R1 podem consumir a geração curta em pensamento e não preencher `message.content`. Conversa normal continua tratando resposta vazia como erro.

**Milestone: NavBrain Foundation**

Objetivo concluído: criar a primeira base local do NavBrain, com indexação de arquivos do workspace, chunking, persistência em storage da extensão e busca lexical por trechos relevantes.

Comandos atuais:

- `NavBrain: Index Workspace`
- `NavBrain: Search`
- `NavBrain: Build Embeddings`
- `NavBrain: Semantic Search`
- `NavBrain: Status`

O NavBrain agora usa embeddings locais via Ollama e salva vetores em arquivos locais por workspace, sem vector DB externo.

Persistência:

- Os dados ficam fora do repo, no storage global da extensão.
- O storage é particionado por workspace em `context.globalStorageUri/navbrain/workspaces/<workspace-slug>-<hash>/`.
- O hash é derivado do workspace atual, evitando misturar índices de projetos diferentes.
- Esses arquivos não entram no Git e permanecem locais à máquina.

Configurações:

- `nextdev.navBrain.embeddingModel`: modelo local de embedding. Padrão: `nomic-embed-text`.
- `nextdev.navBrain.ollamaEndpoint`: endpoint do Ollama. Padrão: `http://localhost:11434`.

Arquivos locais do índice:

- `navbrain-index.json`: chunks e metadados.
- `navbrain-vectors.json`: manifesto dos vetores.
- `navbrain-vectors.bin`: vetores em `Float32Array`.

Concluído: quando `nextdev.navBrain.enabled` está ativo e existem índice/vetores, o chat recupera chunks semânticos relevantes e injeta um bloco `NavBrain context` no system prompt.

**Milestone: NavBrain Local Embeddings**

Objetivo concluído: adicionar embeddings locais via Ollama, vector store local em arquivo e busca semântica top K por workspace.

**Milestone: NavBrain Chat Context**

Objetivo concluído: conectar busca semântica do NavBrain ao chat para enviar trechos relevantes do workspace automaticamente ao modelo principal.

Settings de contexto:

- `nextdev.navBrain.enabled`: ativa contexto automático no chat. Padrão: `true`.
- `nextdev.navBrain.maxContextChunks`: máximo de chunks enviados. Padrão: `5`.
- `nextdev.navBrain.maxCharsPerChunk`: tamanho máximo por chunk. Padrão: `1400`.

## Próximos marcos prováveis

1. Consolidar a camada de conversa para reduzir lógica no `ChatViewProvider`.
2. Adicionar compressão de contexto/memória da conversa.
3. Validar empiricamente os modelos configurados pelo usuário com prompts de programação.
4. Persistir estado da conversa e implementar histórico real.
5. Melhorar loading visual e streaming de resposta.
6. Adicionar seleção manual de provider/modelo.
7. Evoluir para agente com tools.

Visão futura:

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

## Prioridade atual

O chat simples já está funcionando de ponta a ponta. A prioridade agora é estabilizar a arquitetura ao redor desse fluxo antes de adicionar camadas maiores como histórico completo, múltiplos providers, contexto de workspace, tools e agentes.

Com modelos configuráveis e roteamento por capacidade, a próxima prioridade prática é testar os modelos cadastrados com tarefas reais de programação e depois extrair a camada de conversa para preparar o agente.
