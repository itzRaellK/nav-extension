# Subtask Orchestration Pendencias

Status: diagnostic
Updated: 2026-09-19

## Retomada Atual

Baseline historica de codigo: `b7b3873`, de 2026-08-27, com correcoes locais posteriores usadas nas rodadas de setembro. A prioridade e reproduzir falhas observadas e corrigir uma causa comprovada por vez. O modelo desta rodada e o DeepSeek V4 Flash configurado no Nav. Luna esta indisponivel por falta de credito; DeepSeek V4 Pro tambem aparece desabilitado na configuracao fornecida.

O protocolo, os comandos e os resultados da rodada ficam em [agent-model-matrix.md](agent-model-matrix.md#deepseek-v4-flash-retomada-2026-09-17). Teste preparado nao equivale a teste live aprovado.

Primeira tentativa: usuario relatou cerca de 50 minutos sem finalizar, com leituras de JSON/MJS no ultimo estado lembrado. A edicao `pending -> ready` aconteceu e o smoke externo passou, mas nao ha evidencia de encerramento do agente. A janela de diagnostico carregou o build atual do checkout; o timeout atual do perfil DeepSeek e 180 s por chamada. A causa da espera permanece inconclusiva sem a trilha da rodada; nao marcar esse fluxo como aprovado.

## Avancos Posteriores Ao Handoff De Agosto

- Em 18/09, foram corrigidos o comparador de evidencia de comandos e a leitura de artefatos entre children, preservando escopo de escrita e mutacoes na agregacao. A ultima Aurora Coffee concluiu em aproximadamente 1min55s, com cards estilizados em desktop/mobile; suite final com 302 testes. Ver [estudo de caso e limites](deepseek-2026-09-17.md#estudo-de-caso-aurora-coffee).
- Em 17/09, DeepSeek real completou smoke, checkout e followup apos corrigir nomes de tools no transporte e preservacao de mutacoes apos releitura. Ver [relatorio](deepseek-2026-09-17.md). O runner automatizado nao valida os cliques/aprovacoes do chat nem reproduz a espera original de 50 minutos.
- `agentTaskController.ts` implementa continuacao automatica com estado resumido, agregacao de resultados e undo: ate 3 continuacoes na conversa e 2 por child.
- O runner principal recebe 20/24/28 passos por rodada conforme o contexto; children recebem 8/8/10. As metas antigas de 3-4 ou 4-6 passos abaixo sao historicas, nao os limites atuais.
- Limites recuperaveis de passos, leituras e repeticao podem iniciar uma nova rodada. Timeout de provedor e tratado separadamente, com uma repeticao da decisao antes de falhar.
- Repeticao de ferramentas e leitura de caminhos ja ausentes recebem orientacao recuperavel; observacoes bem-sucedidas zeram o contador de recuperacoes.
- O planner declara escopo de artefatos para evitar decompor incorretamente pedidos de arquivo unico.
- Preview de subtarefas fica para a verificacao final. Ha verificacao de `index.html` no lugar errado em projetos Vite e tratamento de Git ausente.
- Ha cobertura deterministica dessas mudancas no codigo. Os resultados live de 25/08 abaixo nao avaliam esta revisao.

## Pendencias Atuais

**Handoff mais recente (18-19/09):** a falha de continuacao da correcao foi reproduzida deterministicamente e fechada em replay live isolado. A sequencia aplica a correcao permitida em `src/app.js`, rejeita a tentativa posterior de incluir `index.html`, esgota o unico recovery do bloco e entra na continuacao. A causa inicial era o uso do objetivo generico da subtarefa: o novo request perdia o objetivo da correcao, a pendencia que a iniciou e uma lista explicita do `writeSet` permitido.

A continuacao de correcao agora tem prompt proprio. Ele preserva o objetivo original da correcao e seu report, enumera somente os caminhos mutaveis do child, manda abandonar tentativas fora de escopo e orienta concluir imediatamente quando a correcao anterior ja resolveu a pendencia. O primeiro replay focalizado revelou que o adaptador descartava `reasoning_content` entre rodadas nativas do DeepSeek; quando uma resposta trazia duas tool calls, o historico reconstruido precisava preservar esse campo para ambas. O transporte e os drivers agora mantem o valor apenas no historico transitorio, sem expo-lo em receipts ou logs. O replay final `2026-09-19T01-51-24-290Z-20588-correction-continuation` concluiu em 8.302 ms, com tres chamadas reais, assessment `completed`, lista de issues vazia, `index.html` intacto e apenas uma atribuicao final em `src/app.js`. **353 testes**, tipos e lint passaram. Nenhum budget, aprovacao ou protecao de escopo foi ampliado.

O esgotamento distinto do runtime principal foi tratado depois no controlador compartilhado, nao no orquestrador de children. A mesclagem entre rodadas descartava o `changeSet`; agora preserva o plano efetivo e a continuacao recebe operacoes pendentes, mutacoes aceitas e resultados de comandos, alem de instrucao de encerramento quando nao resta trabalho concreto. O replay `2026-09-19T08-59-46-317Z-21096-main-continuation` atravessou 28 decisoes, uma verificacao de comando rejeitada e uma continuacao automatica; concluiu em 6.400 ms com duas chamadas DeepSeek, somente `index.html` alterado e arquivo protegido intacto. O preflight passou **354 testes**, tipos e lint. Isso fecha o caminho focalizado, nao toda a confiabilidade do runtime.

A investigacao de memoria confirmou que uma releitura podia retornar apenas uma referencia a conteudo ja removido do prompt. Essa substituicao foi removida; a captura real da rodada `16-17-13` confirmou a evidencia restaurada na chamada seguinte ao modelo. Runner aprovado em 117.557 ms; contador 0/1/2/3, singular/plural e layout conferidos externamente. Foram 32 chamadas de ferramentas, contra 31 na rodada anterior: nao ha ganho de eficiencia demonstrado.

A [classificacao das 19 leituras](deepseek-2026-09-17.md#classificacao-das-19-leituras-da-rodada-16-17-13) foi concluida: 12 recuperam/complementam contexto, 5 sao acesso inicial/conferencia apos escrita e 2 consultam arquivo ainda ausente. Nenhum novo patch de producao foi justificado; nao bloquear releituras apenas porque o SHA e igual. Eventual otimizacao de retencao deve ser comparada com esta referencia. As verificacoes de interacao pelo proprio Nav e a confiabilidade em outros cenarios continuam pendentes.

A [migracao de contrato em quatro arquivos](deepseek-2026-09-17.md#mudanca-de-contrato-entre-quatro-arquivos-em-1809) ampliou o diagnostico para codigo existente. A primeira rodada produziu codigo correto, mas falhou por rejeitar um comando literal equivalente ao plano. O comparador de escopo agora compartilha o parser de evidencia e preserva executavel/args; 318 testes, tipos, lint e build passaram. A repeticao concluiu em 72.070 ms, com 6/6 testes publicos e 9/9 checks externos. O cenario passou pelo runtime principal, sem children; nao e uma nova validacao da orquestracao de subtarefas.

A [investigacao das conclusoes repetidas](deepseek-2026-09-17.md#conclusao-apos-revisao-de-plano-em-1809) confirmou perda de evidencias ao revisar o mesmo plano. O runtime agora preserva confirmacoes das operacoes mantidas; 325 testes, tipos, lint e build passaram. O replay encerra no passo 18 em vez de exigir novamente as quatro edicoes. A rodada live `17-28-11` gerou codigo aprovado externamente (6/6 + 9/9), mas falhou por budget de verificacao; permanece registrada como falha.

O [filtro de verify.command](deepseek-2026-09-17.md#escopo-de-verifycommand-no-terminal-em-1809) foi corrigido sem ampliar limites ou aprovacoes; 330 testes, tipos, lint e build passaram. A rodada `17-39-54` concluiu em 46.660 ms, uma decisao final, nenhum budget esgotado e aceite externo 6/6 + 9/9. O terminal executou a verificacao declarada no plano misto, mas o contexto de 22K caracteres do revisor cortou essa evidencia e gerou um warning indevido.

A [preservacao de evidencia recente na revisao](deepseek-2026-09-17.md#evidencia-recente-no-contexto-do-revisor-em-1809) foi corrigida sem aumentar o limite: secoes limitadas, resultados recentes primeiro, status explicito e cortes sinalizados. 333 testes, tipos, lint e build passaram; o replay do trace antigo recupera a execucao antes omitida. A rodada `18-02-06` concluiu em 44.273 ms, verifier `passed`, review `clean`, aceite 6/6 + 9/9 e uma decisao final. A captura real comprova que a saida Node chegou ao revisor. O nome de ferramenta malformado observado foi recuperado e nao impediu a conclusao.

O [lote de repetibilidade](deepseek-2026-09-17.md#tres-repeticoes-na-mesma-revisao-em-1809) esta concluido: tres tentativas predefinidas, mesma revisao/fixture/perfil, **3/3 conclusoes verificadas** e aceite 6/6 + 9/9 em cada uma. Tempos: 40.471, 71.134 e 40.372 ms; uma continuacao automatica. Os hashes de fonte/build ficaram identicos. Review `clean` em 1/3; as demais trouxeram observacoes de evidencia/cobertura, sem finding `error`. Nenhuma mudanca de producao foi feita durante o lote. Essa referencia vale para o cenario de migracao de contrato; proximo marco e ampliar cobertura de tarefas ou executar o smoke interativo, sem declarar confiabilidade geral a partir dessas tres repeticoes.

A [correcao localizada do contador](deepseek-2026-09-17.md#correcao-localizada-do-contador-em-1809) ampliou a cobertura com **3/3 aceites funcionais**, cada um com 3 testes e 29 checks reais no Edge. As tres rodadas executaram dois children e nenhuma continuacao. Duas expuseram um defeito do fallback: `nao crie arquivos` era interpretado como criacao. A [correcao de negacao](deepseek-2026-09-17.md#negacao-na-inferencia-de-operacoes-em-1809) passou 339 testes e a repeticao real selecionou `edit`, mantendo o aceite 3/3 + 29/29 em 71.512 ms. Ha uma nova pendencia concreta: o child duplicou uma atribuicao no JS, reconheceu o problema no texto final, e a revisao alertou, mas o runner concluiu. A evidencia foi preservada; investigar mutacao desnecessaria e propagacao/tratamento dessa pendencia antes de declarar qualidade consistente. O navegador externo nao demonstra validacao visual pelo proprio Nav.

A [investigacao de escopo alternativo](deepseek-2026-09-17.md#arquivos-alternativos-nao-sao-mutacoes-obrigatorias-em-1809) corrigiu a imposicao automatica de edicoes em todos os caminhos unidos por `e/ou` ou `and/or`. Cinco testes novos cobrem fallback, cobertura e preservacao de planos concretos; suite de **344 testes** aprovada. Na repeticao de 42.129 ms, nao houve grafo de dois children, e o aceite 3/3 + 29/29 passou. O modelo ainda alterou JS sem necessidade, mas removeu sua propria duplicacao antes de concluir. Continua aberta a qualidade da selecao de mutacoes e do relato; pendencias semanticas declaradas somente no texto final nao sao verificadas pelo assessment estrutural. A correcao de escopo nao muda essa regra nem torna todos os warnings bloqueantes.

1. Revalidar pelo chat interativo as etapas ja aprovadas no runner real: edicao simples, tarefa em tres arquivos, follow-up e undo. Capturar espera por aprovacao e contexto, que o runner isolado nao mede.
2. Distinguir timeout por chamada, espera em planejamento/contexto/revisao, limite de runtime, falha de verificacao e falsa conclusao. O adapter OpenAI-compatible usa 60 s por chamada quando o perfil nao informa `timeoutMs`; nao ha deadline unico da tarefa no runner.
3. Validar cancelamento e recuperacao apos falha real. Nao contar envio manual de "continue" como conclusao autonoma nem uma tarefa curta como prova de continuacao automatica.
4. Calibrar budgets com evidencia. Overrides por perfil e selecao segura entre varias execucoes incompletas ja foram implementados.
5. **Concluido em 19/09:** separar builder/validator, verificacao e receipts nos quatro modulos planejados, preservando reexports de compatibilidade.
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
- O fluxo foi componentizado em modulos menores, incluindo builder, validator, verifier e receipts dedicados.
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

1. Estado historico da refatoracao em 25/08.

- `agentSubtaskOrchestrator.ts` havia caido de cerca de 1452 para cerca de 1024 linhas, mas ainda nao era apenas um maestro pequeno.
- `agentRuntime.ts` continua grande.
- `agentSubtasks.ts` misturava tipos, builder e validator; essa separacao foi concluida em 19/09.

2. Modulos finais que faltavam em 25/08, criados em 19/09.

- `agentTaskGraphBuilder.ts`
- `agentTaskGraphValidator.ts`
- `agentSubtaskVerifier.ts`
- `agentSubtaskReceipts.ts`

Os quatro modulos agora existem. `agentSubtasks.ts` preserva contratos, estado/agendamento e reexports de compatibilidade.

3. Receipt/verificacao ainda podem ganhar mais granularidade.

- SHA antes/depois explicito ja entrou.
- Acceptance criteria aceitos/falhados em estrutura propria ja entrou.
- `verify` ja fecha como operacao/subtask com regra propria.
- Ainda falta detalhar acceptance por criterio especifico quando uma subtask tem varios criterios heterogeneos; hoje a avaliacao estrutural ainda e por resultado agregado da child.

4. Os controles de budget por perfil foram implementados; a calibracao ainda nao terminou.

Meta:

- root planner: 3-4 steps;
- child: 4-6 steps;
- verifier: 2-4 steps;
- retry limitado por child.

O Settings Hub e `nav.models` agora aceitam contexto, output, steps e artifacts por child. Campos vazios preservam os defaults adaptativos, e contexto/output nunca ultrapassam os limites do executor. Os valores ideais por modelo ainda precisam ser calibrados com os E2Es locais e cloud.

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

A arquitetura esta na direcao certa e as falhas perigosas do contrato foram corrigidas: mutacao exige evidencia real, verify exige evidencia propria e receipts carregam SHA before/after com acceptance estruturado. A branch agora trata a Nav como runtime transacional: invariantes de seguranca ficam duros, enquanto repeticoes recuperaveis e sequencias nao canonicas viram qualidade/eficiencia. As rodadas live com `qwen2.5-coder:7b`, `qwen2.5-coder:3b`, `xLAM-2-3B-fc-r`, `granite4:3b`, `ibm/granite4.1:3b`, `ministral-3:3b` e `qwen3.5:4b` ainda nao aprovam todos os cenarios de subtarefas. `qwen3.5:4b` chegou mais perto na landing, com verification passada; o proximo reteste deve usar os novos placares de compliance hard e eficiencia de protocolo. A componentizacao planejada foi concluida; ainda falta calibrar budgets por modelo, testar um modelo melhor ou criar uma rota compativel para modelos function-calling especializados antes de chamar essa estrutura de final.
