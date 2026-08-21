# Plano vivo do modo agente

Atualizado em: 2026-08-21.

## Objetivo

Transformar a Nav de um chat com contexto do repositório em um agente capaz de investigar, editar e validar o workspace de forma observável, cancelável e segura.

O fluxo de aceite final é:

```text
pedido do usuário
  -> contexto condensado + working set + referências do NavBrain
  -> decisão do modelo agente
  -> tool call
  -> observação real do workspace
  -> novas decisões, com limite
  -> diff + testes + resposta final
```

Selecionar um modelo com capability `agent` ou `tool-use` não basta. O `AgentRuntime` é o componente que controla o loop, executa somente ferramentas registradas e devolve observações ao modelo.

## Princípios

- O arquivo real é a fonte de verdade; o NavBrain localiza candidatos, mas a tool `readFile` confirma o conteúdo antes de uma edição.
- Leitura dentro do workspace pode ser automática. Escrita precisa ser visível, limitada ao workspace e reversível por diff.
- Delete, overwrite destrutivo, comandos sensíveis e acesso fora do workspace exigem autorização explícita.
- Toda tool call gera um evento estruturado para UI, log e contexto.
- O chat sempre diferencia atividade em execução, concluída, falha e aguardando autorização; `Nav is thinking...` não é feedback suficiente para um agente.
- O runtime tem limite de passos, cancelamento, timeout e detecção de chamadas repetidas.
- O modelo nunca recebe acesso direto a `fs`, shell ou APIs do VS Code; ele escolhe apenas ferramentas declaradas pelo registry.
- Resultados de tools entram como observações, com limites de tamanho e proveniência.
- Atualizações feitas pelo agente passam pelo watcher normal do NavBrain.

## Arquitetura alvo

```text
ChatViewProvider
  -> Conversation / Context Orchestrator
  -> AgentRuntime
       -> AgentTurnDriver
       |    -> provider com native tools, quando suportado
       |    -> protocolo JSON normalizado, como fallback
       -> AgentToolRegistry
            -> workspace.listFiles
            -> workspace.searchText
            -> workspace.readFile
            -> workspace.readRange
            -> workspace.applyPatch
            -> workspace.createFile
            -> workspace.renameFile
            -> workspace.deleteFile
            -> diagnostics.get
            -> git.diff
            -> terminal.run
```

O `AgentTurnDriver` isola o loop dos formatos específicos de NVIDIA/OpenAI-compatible/Ollama. Todos os providers devem produzir a mesma decisão interna: chamar uma tool ou finalizar.

## Contrato inicial

```text
AgentDecision
  tool
    name
    input
  final
    content

AgentStep
  index
  decision
  observation?
  startedAt
  completedAt

AgentRunResult
  status: completed | canceled | max_steps | failed
  content
  steps[]
```

Cada `AgentTool` declara:

- nome estável;
- descrição para o modelo;
- schema JSON da entrada;
- nível de risco: `read`, `write`, `execute` ou `destructive`;
- executor validado no Extension Host.

## Contrato de feedback no chat

Eventos de runtime devem ser renderizados junto da rodada que os originou, em ordem cronológica. A UI não inventa etapas: ela apresenta eventos emitidos pelo pipeline ou por tools reais.

```text
AgentActivity
  id
  runId
  kind: routing | retrieval | context | inference | tool | edit | validation | approval
  status: running | completed | failed | waiting
  label
  detail?
  startedAt
  completedAt?
```

Exemplos esperados:

- `Buscando referências no NavBrain…`
- `Lendo src/core/modelRouter.ts…`
- `Editando 2 arquivos…`
- `Diff pronto: +24 -7`
- `Executando npm test…`
- `Testes concluídos: 18 passaram`
- `Aguardando autorização para remover config antiga`

Enquanto uma etapa está ativa, o chat mostra movimento discreto. Ao concluir, ela recebe check; falha recebe estado de erro; autorização recebe ações explícitas. A resposta final não apaga o histórico de trabalho, apenas o recolhe para uma forma compacta.

## Fases

### Fase 0 — plano e fronteiras

- [x] Registrar este documento vivo.
- [x] Definir contratos do runtime, steps, eventos e tools.
- [x] Definir limites iniciais e política de segurança.

Critério de aceite: o plano diferencia descoberta, leitura confirmada, escrita, execução e ações destrutivas.

### Fase 1 — runtime e investigação read-only

- [x] Implementar `AgentRuntime` independente de provider.
- [x] Implementar `AgentToolRegistry`.
- [x] Implementar cancelamento, limite de passos e detecção de loop.
- [x] Implementar `workspace.listFiles`.
- [x] Implementar `workspace.searchText`.
- [x] Implementar `workspace.readFile` e `workspace.readRange`.
- [x] Testar boundary sintático do workspace, truncamento e erros de tool.
- [x] Emitir eventos estruturados para decisão, início e conclusão de cada tool.
- [ ] Executar um teste de integração das quatro tools contra um workspace temporário real.

Critério de aceite: um driver falso consegue pesquisar e ler o workspace por vários passos, finalizar e produzir um histórico determinístico sem poder escrever arquivos.

### Fase 2 — provider e chat

- [x] Criar o driver normalizado para modelos com native tool calls.
- [x] Criar fallback JSON estrito para providers sem native tools.
- [x] Adicionar escolha de modo `Auto`/`Chat`/`Agent` no composer, separando intenção detectada do workflow executado.
- [x] Conectar `AgentRuntime` ao pipeline de contexto existente.
- [x] Criar o activity feed recolhível e usá-lo nas etapas reais do chat atual: roteamento, retrieval, anexos, contexto e inferência.
- [x] Renderizar tool call, andamento, observação e conclusão no chat, preservando um resumo recolhível depois da resposta.
- [x] Conectar `Nav: Stop Response` ao loop inteiro.
- [x] Validar uma rodada end-to-end com um modelo local.
- [x] Validar uma rodada read-only end-to-end com um provider remoto configurado.

Critério de aceite: um modelo configurado consegue usar tools read-only e responder com fatos confirmados em arquivos reais.

### Fase 3 — edição controlada

- [x] Implementar `workspace.applyPatch` como operação principal.
- [x] Integrar autorização assíncrona ao runtime e ao activity feed.
- [ ] Implementar criação e rename de arquivo.
- [ ] Exigir confirmação para delete e overwrite destrutivo.
- [x] Gerar diff antes/depois e registrar arquivos tocados.
- [x] Detectar conflito por SHA-256 quando o arquivo mudar entre leitura e escrita.
- [ ] Permitir desfazer a rodada do agente.

Critério de aceite: a Nav altera um conjunto pequeno de arquivos, mostra o diff e nunca escreve fora do workspace.

### Fase 4 — diagnósticos, Git e terminal

- [ ] Implementar leitura de diagnósticos do VS Code.
- [ ] Implementar status/diff Git read-only.
- [ ] Implementar terminal com timeout, cancelamento e política de comandos.
- [ ] Solicitar autorização para comandos fora da allowlist segura.
- [ ] Capturar saída limitada de testes, lint e typecheck.

Critério de aceite: depois de editar, o agente valida a mudança e informa claramente o que passou, falhou ou não foi executado.

### Fase 5 — contexto e autonomia

- [ ] Enviar observações relevantes ao condensador com proveniência.
- [ ] Manter working set vivo de arquivos lidos e modificados.
- [ ] Reusar resultados de leitura enquanto o arquivo não mudar.
- [ ] Medir latência, tokens, tool calls, loops e taxa de conclusão.
- [ ] Adicionar presets de autonomia: `Ask`, `Auto Edit` e `Plan Only`.

Critério de aceite: tarefas longas preservam objetivo, restrições, arquivos relevantes e resultados de validação sem inflar indefinidamente o prompt.

## Limites iniciais

- 12 tool calls por rodada.
- Uma chamada idêntica pode se repetir no máximo duas vezes consecutivas.
- 30.000 caracteres por observação de leitura.
- 200 resultados para listagem e 100 resultados para busca textual.
- 10 arquivos e 40 substituições exatas por chamada de patch.
- 1.000.000 de caracteres como tamanho máximo do arquivo resultante.
- Arquivos binários e arquivos fora do workspace não são lidos como texto.
- `.git`, `node_modules`, `dist`, `out`, `build`, `coverage`, `.next` e `.vscode-test` ficam excluídos das buscas comuns.

Esses valores devem virar settings apenas quando houver evidência de que o usuário precisa ajustá-los.

## Estado atual

Em andamento: validação end-to-end das Fases 1–3. O composer possui modos `Auto`, `Chat` e `Agent`, com seleção de modelo preservada separadamente. Em `Auto`, a intenção decide entre o chat e o `AgentRuntime`; os outros modos funcionam como overrides explícitos. Em `Agent`, `NativeAgentTurnDriver` envia schemas formais para NVIDIA/OpenAI-compatible/Ollama, preserva mensagens de tool e normaliza a decisão para o `AgentRuntime`. `JsonAgentTurnDriver` é usado apenas quando o endpoint rejeita tools; envelopes textuais de templates locais também são normalizados. O mesmo `AbortSignal` interrompe modelo, loop e espera de autorização. `workspace.applyPatch` exige leitura prévia, SHA-256 atual, substituições exatas e aprovação diante do diff. As rodadas local e remota read-only já foram validadas; ainda faltam create/rename/delete, undo e terminal/testes.

### Marco E2E local de 2026-08-21

O comando reproduzível `npm run test:agent:e2e` abre um workspace real do VS Code, cria um fixture isolado com nome único, usa o `OllamaProvider` de produção e remove o fixture no encerramento. Com `qwen2.5-coder:7b`, a primeira rodada válida completou em 43,6 segundos e a repetição em 31,2 segundos, ambas com a sequência:

```text
workspace.readFile
  -> sha256 observado pelo modelo
  -> workspace.applyPatch
  -> diff e autorização
  -> gravação confirmada
  -> final
```

O primeiro ensaio revelou que o registry rejeitava os nomes camelCase usados pelas tools reais. O contrato foi corrigido e ganhou teste de regressão. Depois da correção, o E2E passou com uma autorização. Com os contratos de capabilities/native tools, fallback, providers, timeout, roteamento automático, política/cache do condensador, novo activity dock e métricas de performance, a suíte normal permanece verde com 59 testes.

A comparação ampliada de modelos locais e remotos está em [`diagnostic-agent-model-matrix.md`](./diagnostic-agent-model-matrix.md). O Qwen 2.5 Coder 7B foi o único local que concluiu corretamente o ciclo. Os dois modelos Ollama Cloud encontrados exigem assinatura. O Nemotron NVIDIA configurado concluiu uma rodada read-only real pelo chat da extensão, com `workspace.readFile` nativo e resposta baseada no `package.json`.

### Marco de native tool calling de 2026-08-21

NVIDIA e providers OpenAI-compatible agora enviam `tools`/`tool_choice` via Chat Completions; Ollama envia `tools` via `/api/chat`. O driver mantém pares `assistant tool_call -> tool result`, rejeita múltiplas chamadas no mesmo passo e cai para JSON textual somente quando o endpoint declara incompatibilidade. No E2E local, o Qwen 2.5 Coder concluiu `readFile -> applyPatch -> final` em 22,5 segundos com uma aprovação. Seu template devolveu inicialmente `{ name, arguments }` no conteúdo, caso coberto pela ponte de compatibilidade.

## Como manter este plano

Ao concluir um item:

1. marcar o checkbox;
2. registrar decisões que alterem contratos ou segurança;
3. atualizar o critério de aceite se o escopo mudar;
4. manter `architecture.md` e `context.md` apontando para este documento;
5. nunca marcar uma fase como concluída apenas porque o esqueleto existe: o critério de aceite precisa passar em teste.
