# Subtask Orchestration Pendencias

Status: diagnostic
Updated: 2026-09-17

## Retomada Atual

Baseline de codigo: `b7b3873`, de 2026-08-27. A prioridade relatada pelo usuario e investigar timeouts e tarefas que nao chegam ao fim. O modelo desta rodada e o DeepSeek V4 Flash configurado no Nav. Luna esta indisponivel por falta de credito; DeepSeek V4 Pro tambem aparece desabilitado na configuracao fornecida.

O protocolo, os comandos e os resultados da rodada ficam em [agent-model-matrix.md](agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17). Teste preparado nao equivale a teste live aprovado.

Primeira tentativa: usuario relatou cerca de 50 minutos sem finalizar, com leituras de JSON/MJS no ultimo estado lembrado. A edicao `pending -> ready` aconteceu e o smoke externo passou, mas nao ha evidencia de encerramento do agente. A janela de diagnostico carregou o build atual do checkout; o timeout atual do perfil DeepSeek e 180 s por chamada. A causa da espera permanece inconclusiva sem a trilha da rodada; nao marcar esse fluxo como aprovado.

## Avancos Posteriores Ao Handoff De Agosto

- Em 17/09, DeepSeek real completou smoke, checkout e followup apos corrigir nomes de tools no transporte e preservacao de mutacoes apos releitura. Ver [relatorio](deepseek-2026-09-17.md). O runner automatizado nao valida os cliques/aprovacoes do chat nem reproduz a espera original de 50 minutos.
- `agentTaskController.ts` implementa continuacao automatica com estado resumido, agregacao de resultados e undo: ate 3 continuacoes na conversa e 2 por child.
- O runner principal recebe 20/24/28 passos por rodada conforme o contexto; children recebem 8/8/10. As metas antigas de 3-4 ou 4-6 passos abaixo sao historicas, nao os limites atuais.
- Limites recuperaveis de passos, leituras e repeticao podem iniciar uma nova rodada. Timeout de provedor e tratado separadamente, com uma repeticao da decisao antes de falhar.
- Repeticao de ferramentas e leitura de caminhos ja ausentes recebem orientacao recuperavel; observacoes bem-sucedidas zeram o contador de recuperacoes.
- O planner declara escopo de artefatos para evitar decompor incorretamente pedidos de arquivo unico.
- Preview de subtarefas fica para a verificacao final. Ha verificacao de `index.html` no lugar errado em projetos Vite e tratamento de Git ausente.
- Ha cobertura deterministica dessas mudancas no codigo. Os resultados live de 25/08 abaixo nao avaliam esta revisao.

## Pendencias Atuais

Prioridade identificada na landing: validar contratos HTML/CSS entre subtarefas. A rodada concluiu em 92 s apos corrigir historico e JSON truncado, mas classes do HTML ficaram sem estilos. Preview de assets nao e aceite visual. Evidencias e limites no [relatorio de 17/09](deepseek-2026-09-17.md#landing-page-e-argumentos-truncados-012).

1. Revalidar pelo chat interativo as etapas ja aprovadas no runner real: edicao simples, tarefa em tres arquivos, follow-up e undo. Capturar espera por aprovacao e contexto, que o runner isolado nao mede.
2. Distinguir timeout por chamada, espera em planejamento/contexto/revisao, limite de runtime, falha de verificacao e falsa conclusao. O adapter OpenAI-compatible usa 60 s por chamada quando o perfil nao informa `timeoutMs`; nao ha deadline unico da tarefa no runner.
3. Validar cancelamento e recuperacao apos falha real. Nao contar envio manual de "continue" como conclusao autonoma nem uma tarefa curta como prova de continuacao automatica.
4. Calibrar budgets com evidencia, adicionar overrides por perfil e melhorar a selecao entre varias execucoes incompletas; hoje a retomada carrega o estado mais recente.
5. Terminar a separacao de builder/validator, verificacao e receipts. Os arquivos propostos abaixo ainda nao existem com esses nomes; ha equivalentes parciais.
6. Detalhar acceptance por criterio quando houver criterios heterogeneos.
7. Revalidar os E2Es antigos de HTML/CSS/JS e landing; testar boilerplate maior depois dos cenarios basicos.
8. Concluir o smoke interativo de release com o VSIX atual.

## Registro Historico De 2026-08-25

As secoes seguintes preservam a evidencia da rodada antiga. Quantidades de linhas, budgets e recomendacoes de modelos nao representam uma nova medicao.

## O Que Ja Foi Resolvido

- A falha principal foi corrigida: `workspace.planChanges` sozinho nao completa uma subtask de mutacao.
- Subtasks agora exigem evidencia da operacao esperada:
  - `create` precisa de evidencia `created`;
  - `edit` precisa de evidencia `modified`;
  - `delete` precisa de evidencia `deleted`;
  - `rename` precisa de evidencia `renamed`.
- `verify` agora roda como child task quando aparece no root change set.
- Completion de `verify` exige evidencia de `git.status`, `git.diff`, `diagnostics.get`, `tests.run` ou `browser.preview`.
- Receipt salva arquivos tocados, SHA final quando disponivel, SHA before/after, contratos exportados, acceptance criteria estruturados e issues.
- Resume revalida SHA antes de pular receipts completos.
- O fluxo foi parcialmente componentizado em modulos menores.
- O runtime agora retorna erros tipados para recuperacao: `ERR_UNKNOWN_TOOL`, `ERR_TOOL_INPUT_INVALID`, `ERR_CHANGESET_REQUIRED`, `ERR_PATH_NOT_DECLARED` e `ERR_ALREADY_APPLIED`.
- Repeticao identica de mutacao ja confirmada vira observacao idempotente antes de virar loop fatal.
- O E2E de landing deixou de exigir sequencia canonica exata e passou a validar invariantes: tools permitidas, arquivos esperados, conteudo final e verification passada.
- Budgets foram separados por tipo: model turns, reads, mutations, verification cycles, recoveries e repeated equivalent actions.
- `workspace.planChanges` agora emite `changeSetId`; write tools aceitam esse id e o runtime rejeita id obsoleto quando informado.
- Write tools separados agora emitem metadata transacional uniforme em `operations`, cobrindo create/edit/rename/delete sem criar uma primitive destrutiva nova.
- O interpreter normaliza dialetos de tool call em texto, incluindo Hermes `<tool_call>` e XML simples de `<function_call>`.
- Runs carregam `evaluation.compliance` e `evaluation.efficiency`, separando compliance hard de qualidade/eficiencia.
- Subtasks agora carregam `writeSet`; `getRunnableSubtaskBatches` identifica tarefas prontas com write sets disjuntos para paralelismo futuro.
- Testes unitarios passaram com `npm test`.

## Pendencias Registradas Em 2026-08-25

1. Refatoracao ainda nao terminou.

- `agentSubtaskOrchestrator.ts` caiu de cerca de 1452 para cerca de 1024 linhas, mas ainda nao virou apenas um maestro pequeno.
- `agentRuntime.ts` continua grande.
- `agentSubtasks.ts` ainda mistura tipos, builder e validator.

2. Modulos finais ainda faltam.

- `agentTaskGraphBuilder.ts`
- `agentTaskGraphValidator.ts`
- `agentSubtaskVerifier.ts`
- `agentSubtaskReceipts.ts`

Hoje existem equivalentes parciais, mas a separacao final ainda nao esta completa.

3. Receipt/verificacao ainda podem ganhar mais granularidade.

- SHA antes/depois explicito ja entrou.
- Acceptance criteria aceitos/falhados em estrutura propria ja entrou.
- `verify` ja fecha como operacao/subtask com regra propria.
- Ainda falta detalhar acceptance por criterio especifico quando uma subtask tem varios criterios heterogeneos; hoje a avaliacao estrutural ainda e por resultado agregado da child.

4. Tuning dos budgets por perfil ainda nao terminou.

Meta:

- root planner: 3-4 steps;
- child: 4-6 steps;
- verifier: 2-4 steps;
- retry limitado por child.

Hoje o runtime ja separa o custo por tipo, mas os valores por perfil ainda precisam ser calibrados com os E2Es locais e cloud.

5. E2E alvo ainda nao passa com os Qwen locais instalados.

Rodada de 2026-08-25:

- `qwen2.5-coder:7b`: passou edicao simples, falhou multi-file edit com 0/3 subtasks completas e falhou landing creation com 2/4 subtasks completas.
- `qwen2.5-coder:3b`: falhou edicao simples, multi-file edit e landing creation.
- `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M`: falhou os 3 cenarios antes de tool use; Ollama retornou 500 porque a saida nao bateu com o formato `peg-native` esperado. Isso aponta incompatibilidade de driver/template, nao uma falha observada de execucao de subtarefas.
- `granite4:3b`: falhou os 3 cenarios depois de entrar no runtime; repetiu `workspace.applyPatch`, completou 0/3 no multifile e 1/4 na landing.
- `ibm/granite4.1:3b`: passou edicao simples, falhou multifile com caminho errado (`index.html` na raiz) e falhou landing com 2/4 subtasks por falta de evidencia de criacao do `script.js`.
- `ministral-3:3b`: passou edicao simples, falhou multifile com 0/3 subtasks depois do limite de 4 steps e falhou landing com 2/4 subtasks ao tentar `workspace.createFile`, que nao existe no contrato atual.
- `qwen3.5:4b`: passou edicao simples, falhou multifile com 0/3 subtasks por `applyPatch` fora do change set declarado, e na landing completou 4 bounded subtasks com verification passada. Antes da mudanca de E2E por invariantes, a landing falhava por chamadas extras/repetidas fora da sequencia canonica.

Ainda precisa fazer passar:

- multifile HTML/CSS/JS;
- landing page com 3 arquivos.

6. Boilerplate maior ainda nao foi testado.

- So testar depois dos dois E2Es alvo passarem.

## Resumo

A arquitetura esta na direcao certa e as falhas perigosas do contrato foram corrigidas: mutacao exige evidencia real, verify exige evidencia propria e receipts carregam SHA before/after com acceptance estruturado. A branch agora trata a Nav como runtime transacional: invariantes de seguranca ficam duros, enquanto repeticoes recuperaveis e sequencias nao canonicas viram qualidade/eficiencia. As rodadas live com `qwen2.5-coder:7b`, `qwen2.5-coder:3b`, `xLAM-2-3B-fc-r`, `granite4:3b`, `ibm/granite4.1:3b`, `ministral-3:3b` e `qwen3.5:4b` ainda nao aprovam todos os cenarios de subtarefas. `qwen3.5:4b` chegou mais perto na landing, com verification passada; o proximo reteste deve usar os novos placares de compliance hard e eficiencia de protocolo. Ainda falta finalizar componentizacao, calibrar budgets por modelo, testar um modelo melhor ou criar uma rota compativel para modelos function-calling especializados antes de chamar essa estrutura de final.
