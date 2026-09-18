# Nav — arquitetura e evolução

Status: active
Updated: 2026-09-18

## Objetivo e escopo

Visão consolidada do Nav: implementação atual, direção de evolução e critérios para validar as próximas mudanças. Cobre funcionalidades, NavBrain, memória e ciclo do agente; a seção de evolução distingue propostas de capacidades implementadas.

Complementa os documentos de [arquitetura](architecture/overview.md), que detalham cada componente. A proposta de contexto seletivo fica centralizada aqui enquanto estiver em avaliação; resultados de execuções devem ser registrados no [diagnóstico de desempenho e qualidade](diagnostics/performance-quality.md).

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

O repo oferece `npm run check-types`, `npm run lint`, `npm test` e suítes de smoke/E2E do agente. O [estudo de caso Aurora Coffee](diagnostics/deepseek-2026-09-17.md#estudo-de-caso-aurora-coffee) registra falhas reproduzidas, correções, 302 testes de regressão aprovados e repetição real em aproximadamente 1min55s. A conferência externa confirmou a integração visual dos cards; texto duplicado no carrinho e leituras redundantes permanecem. Esse resultado não estabelece uma taxa geral de sucesso nem economia de tokens.

As [decisões](product/decisions.md) explicam os limites das correções; o [protocolo de avaliação](diagnostics/performance-quality.md#evaluation-protocol) distingue testes, execução real e aceite externo. Artefatos brutos das rodadas são locais e não acompanham o checkout.

Detalhes: [runtime](architecture/agent-runtime.md), [contexto](architecture/context-pipeline.md) e [subtarefas](architecture/subtask-orchestration.md).

## Evolução proposta: contexto seletivo por subtarefa

**Estado: proposta para experimento; sem resultados comparativos.** O Nav já possui recuperação sob demanda por ferramentas, memória limitada e receipts. O avanço proposto é selecionar explicitamente o contexto de cada subtarefa e avaliar uma política de expansão diante de lacunas concretas.

**Prioridade atual:** reproduzir falhas reais, identificar a primeira divergência comprovada, corrigir e repetir o cenário. A proposta abaixo só avança para implementação após estabelecer uma referência repetível de confiabilidade; novas ideias, isoladamente, não alteram essa sequência.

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

Medir por tarefa completa, incluindo planejamento, recuperação, condensação, subtarefas, continuações, correções e verificação:

- **Sucesso:** proporção de tarefas que atendem aos critérios, com falhas e violações de escopo registradas separadamente.
- **Tokens:** entrada, saída e uso de cache quando informado, somando chamadas auxiliares; distinguir valores reportados de estimativas.
- **Tool calls e retrabalho:** total de chamadas, leituras repetidas sem mudança na fonte, correções e continuações.
- **Latência:** tempo total até o resultado verificado; registrar esperas externas e distinguir execução fria/aquecida.
- **Custo:** custo total de cada tentativa e custo agregado por tarefa correta: soma dos custos de todas as tentativas, inclusive falhas, dividida pelo número de sucessos. Sem sucessos, a métrica fica sem valor finito; sem dados de cobrança, registrar indisponibilidade ou estimativa identificada. Modelos locais exigem uma base de custo operacional explícita.

Antes da coleta, definir a tolerância de variação na taxa de sucesso e o ganho mínimo de custo que justificaria a mudança. Adotar uma variante exige evidência de economia sem regressão de qualidade além dessa tolerância e sem violações dos contratos do runtime. Economizar no prompt e gastar mais em correções não satisfaz o objetivo.

### Próximos passos

- [ ] Estabelecer a referência de confiabilidade após investigar as falhas observadas; as etapas seguintes pertencem ao experimento futuro.
- [ ] Definir tarefas, critérios, repetições e limites de aceitação do experimento.
- [ ] Verificar quais métricas já existem e completar a contabilização de toda a tarefa.
- [ ] Implementar seleção de contexto e expansão como variantes comparáveis, mantendo A como referência.
- [ ] Executar a comparação com o mesmo modelo e registrar resultados no diagnóstico existente.
- [ ] Decidir pela adoção, revisão ou rejeição da hipótese com base nos resultados.
- [ ] Se houver ganho, avaliar outros modelos em uma comparação separada.
