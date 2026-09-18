# Nav — resumo técnico

Status: active
Updated: 2026-09-18

## Objetivo e escopo

Visão condensada da implementação atual do Nav, com foco em funcionalidades, NavBrain, condensador e ciclo do agente. Complementa os documentos de [arquitetura](architecture/overview.md), que detalham cada componente.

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

## NavBrain: recuperação de código

Camada local de indexação e busca do workspace:

- Divide arquivos textuais em trechos de até **90 linhas**, com sobreposição de **12**, preservando caminho e intervalo de linhas. A varredura inicial limita a descoberta a **1.200 arquivos**; arquivos acima de **256 KiB** e diretórios como `node_modules`, `.git` e `dist` são excluídos.
- Executa busca lexical; usa busca semântica quando há vetores atualizados e um perfil compatível. A implementação de embeddings disponível utiliza **Ollama**. Falhas ou vetores desatualizados mantêm a busca lexical como alternativa.
- Faz bootstrap automático e acompanha criação, alteração, exclusão e renomeação. Mudanças invalidam os vetores; sua reconstrução pode ser agendada após inatividade.
- Persiste índice JSON, manifesto e vetores binários no armazenamento da extensão, separados por workspace e fora do repositório; mantém cache em memória com expiração.

Chat e Shadow podem receber referências antecipadamente. No Agent, a recuperação é adiada para `navbrain.search` dentro do ciclo. Os resultados orientam a investigação; leituras atuais dos arquivos confirmam o conteúdo antes das alterações.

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

Em trabalhos amplos, o orquestrador monta um grafo de dependências e executa subtarefas **sequencialmente**, pelo mesmo `AgentRuntime`. Cada uma recebe escopo e contexto limitados e entrega um resumo (`SubtaskReceipt`) com arquivos, SHA, contratos e validação. O estado pode ser persistido para retomada; mudanças nos SHA invalidam resultados dependentes. Cada subtarefa admite até duas continuações adicionais.

Código: [`agentConversationRunner.ts`](../src/core/agent/agentConversationRunner.ts), [`agentRuntime.ts`](../src/core/agent/agentRuntime.ts) e [`agentSubtaskOrchestrator.ts`](../src/core/agent/agentSubtaskOrchestrator.ts).

## Limites e validação atual

Os mecanismos estão implementados; a confiabilidade em tarefas com vários arquivos, retomadas e modelos reais ainda exige validação, assim como o smoke interativo do VSIX instalado. O timeout por requisição ao provedor não constitui um prazo global para toda a tarefa.

O repo oferece `npm run check-types`, `npm run lint`, `npm test` e suítes de smoke/E2E do agente. Este resumo foi conferido por leitura do código; não representa uma nova execução desses testes.

Detalhes: [runtime](architecture/agent-runtime.md), [contexto](architecture/context-pipeline.md) e [subtarefas](architecture/subtask-orchestration.md).
