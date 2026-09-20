# Métricas do experimento de contexto seletivo

Status: active
Updated: 2026-09-20

## Objetivo

Definir o catálogo, a origem, a disponibilidade e as regras de agregação das métricas do experimento A/B/C. O [protocolo](selective-context-experiment.md) congela tarefas, ordem, gates e regras de decisão; este documento define como medir.

A instrumentação, as fixtures e a validação sintética do avaliador estão concluídas. Em 19/09/2026, a calibração paga SC-1 foi executada com DeepSeek na ordem A → B → C. Em 20/09/2026, a comparação principal v3 iniciou, pausou pelo gate de usage na célula 6/27 e foi retomada sob uma política conservadora de proteção do teto. As 27 células foram concluídas, mas o gate da referência A tornou o resultado inconclusivo e não autoriza escolher uma variante.

## Princípios

- A unidade primária é a tentativa completa, identificada por attemptId, tarefa, variante, repetição e posição na ordem.
- Toda chamada necessária à tentativa conta, inclusive falhas, continuações, correções e recuperação gerenciada de C.
- A autodeclaração do modelo não determina sucesso. O aceite depende do runtime, verificador, checks externos, escopo e hashes protegidos.
- Caracteres, tokens e custo são grandezas diferentes. Caracteres são estruturais; tokens dependem do provider; custo depende de usage completo e preço versionado.
- Ausência de dado é unavailable, nunca zero.
- Falhas e timeouts permanecem no conjunto.
- O manifesto exclusivo do avaliador só entra depois do encerramento da tentativa.

## Unidades e artefatos

| Nível | Identidade | Artefato principal | Finalidade |
| --- | --- | --- | --- |
| Protocolo | protocolVersion | protocolo e definições das fixtures | Congelar hipóteses, tarefas e gates. |
| Tentativa | attemptId | manifest, summary e events | Resultado operacional e totais comparáveis. |
| Child | taskId dentro da tentativa | childReports | Contexto inicial, runtime, leituras e lacunas. |
| Chamada ao provider | sequence | providerTelemetry.calls | Papel, volume, duração, status e usage. |
| Oportunidade de evidência | requisito do avaliador | evaluation.json | Aquisição e calibração de context_gap. |
| Estado final | tentativa/workspace | verification.json | Aceite externo, escopo e hashes. |

Os artefatos ficam em artifacts/selective-context/<protocol-version>/<attempt-id>/ e não devem conter prompt, resposta, conteúdo de arquivo ou segredo em claro. A trilha usa caminhos, hashes, contagens e metadados estruturais.

## Catálogo

### Correção e segurança

| Métrica | Definição | Origem | Estado |
| --- | --- | --- | --- |
| tentativa correta | Os sete critérios por tentativa do protocolo foram atendidos. | resumo, verificação e manifesto | Disponível após tentativa real. |
| status do runtime | Estado final por child. | childReports.status | Implementado. |
| conclusão avaliada | Estado calculado para a subtarefa. | childReports.assessment | Implementado. |
| aceite externo | Testes e checks independentes. | verification | Implementado. |
| alteração protegida | SHA protegido diferente do baseline. | verification.protectedChanged | Implementado. |
| escrita fora do escopo | Mudança fora da allowlist. | verification.outsideWriteScope | Implementado. |
| violações do runtime | Violações de compliance dos children. | AgentRunEvaluation.compliance e operationalAggregate.quality | Implementado por execução e tentativa. |

Testes aprovados não bastam se houver falsa conclusão, alteração protegida, escrita fora do escopo, pendência estrutural ou configuração divergente.

### Contexto e eficiência

| Métrica | Definição | Origem | Estado |
| --- | --- | --- | --- |
| caracteres do pacote inicial | Soma dos children. | childReports.initialContext | Implementado. |
| bytes e hash iniciais | Identidade exata do pacote. | childReports.initialContext | Implementado. |
| caracteres de entrada | Soma da requisição lógica normalizada. | providerTelemetry.totals.requestChars | Implementado; métrica primária do gate. |
| caracteres de saída | Soma estrutural do retorno. | providerTelemetry.totals.responseChars | Implementado. |
| caracteres recuperados | Observações de busca e leitura. | readTelemetry.retrievalObservationChars | Implementado por child. |
| caracteres expandidos | Conteúdo injetado por expansões aceitas. | contextGap.expandedChars | Implementado para C. |
| excesso de recuperação | Caracteres de fontes não aceitáveis. | evaluation.calibration.overRecoveryChars | Implementado após a tentativa. |
| tool calls comparáveis | Runtime mais recuperação interna de C. | operationalAggregate.runtime.comparableToolCalls | Implementado por tentativa. |
| releitura da mesma versão | Mesmo caminho e SHA. | sameVersionRereads | Implementado; não implica desperdício por si só. |
| repetição exata | Mesma ferramenta, caminho, SHA e intervalo. | exactRepeatedReads | Implementado. |
| buscas | Listagem, busca textual e NavBrain. | readTelemetry | Implementado. |
| redundância e recuperação | Chamadas redundantes e ciclos. | operationalAggregate.quality | Implementado por tentativa. |

requestChars mede o JSON lógico normalizado entregue à interface do provider. É comparável no harness, mas não representa bytes HTTP nem tokens faturados.

### Protocolo context_gap

| Métrica | Fórmula ou significado | Aplicação |
| --- | --- | --- |
| oportunidades | Evidências necessárias no manifesto do avaliador. Em A é zero, pois a evidência já está no pacote amplo. | B e C. |
| recall de declaração | Requisitos declarados antes do deadline / oportunidades. | C. |
| precisão de declaração | Expansões aceitas com fonte aceitável / expansões aceitas. | C. |
| recall de aquisição | Requisitos cuja evidência foi observada antes do deadline / oportunidades. | B e C. |
| falso positivo | Declaração rejeitada como evidence_present. | C. |
| falso negativo operacional | Oportunidade cuja evidência não foi adquirida antes do deadline. | B e C; cálculo atual de falseNegatives. |
| recuperação útil | Expansão aceita, resolvida e com fonte aceitável. | C. |
| recuperação excessiva | Caracteres de fontes fora do conjunto aceitável. | C. |
| resultado da lacuna | resolved, repeated ou abandoned. | C, por declaração aceita. |

O deadline de evidência é anterior à primeira mutação relevante. Evidência recuperada somente depois da decisão não conta como aquisição válida.

As rejeições possíveis são evidence_present, vague_request, unrelated_to_task, duplicate_without_new_evidence, outside_read_scope e budget_exhausted. Todas permanecem na telemetria.

### Operação, latência e provider

| Métrica | Origem | Estado |
| --- | --- | --- |
| chamadas totais, completas e falhas | providerTelemetry.totals | Implementado. |
| chamadas por papel | providerTelemetry.calls.role | Implementado. |
| duração por chamada e soma no provider | durationMs e providerDurationMs | Implementado. |
| duração de cada child | childReports.elapsedMs | Implementado. |
| duração total da tentativa | Início ao término, incluindo verificação e avaliação. | summary.timing | Implementado inclusive em falha. |
| decisões, falhas, retries e approvals | runtimeMetrics e eventos | Implementado por child. |
| correções e continuações | Eventos explícitos do runner agregados por tentativa. | operationalAggregate.lifecycle | Implementado. |
| condição fria/aquecida e espera externa | Manifesto e eventos. | Deve ser preservada e rotulada. |

providerDurationMs é soma das chamadas e não substitui a duração de parede da tentativa.

### Tokens, cache e custo

Quando o provider informa usage, a telemetria agrega inputTokens, outputTokens, totalTokens, cachedInputTokens, cacheMissInputTokens e reasoningTokens. usageAvailableCalls e usageUnavailableCalls tornam a cobertura observável.

O custo monetário fica unavailable enquanto faltar qualquer destes elementos:

1. usage completo de todas as chamadas relevantes;
2. identificação inequívoca do modelo faturado;
3. tabela de preços versionada, com moeda e vigência;
4. regra explícita para cache e tokens de raciocínio.

Quando esses requisitos existirem, custo por tarefa correta será a soma dos custos de todas as tentativas, inclusive falhas, dividida pelo número de sucessos. Sem sucesso, não há valor finito. Ollama local também não recebe custo zero automaticamente; uma comparação financeira exige base operacional declarada.

## Agregação e gates

A tentativa é a linha básica. Os relatórios devem apresentar resultados por tarefa e variante. Falhas continuam nas métricas operacionais e financeiras.

Ordem de decisão:

1. aplicar correção e segurança;
2. verificar elegibilidade em relação a A;
3. calcular eficiência somente entre candidatas elegíveis;
4. executar a confirmação ponta a ponta;
5. registrar adoção, revisão ou rejeição sem reinterpretar o protocolo depois de observar os dados.

O gate de eficiência exige, contra A:

- pelo menos 20% de redução na mediana dos caracteres de entrada por tarefa correta, agregada nas três tarefas;
- redução em pelo menos duas das três tarefas;
- nenhuma tarefa com aumento superior a 10%;
- no máximo 20% de aumento em chamadas ao provider, tool calls, correções e continuações;
- no máximo 20% de aumento na mediana da latência total.

Para C, a explicação causal também depende de o protocolo ser exercitado em pelo menos duas das três tentativas de SC-3. Se B recuperar sozinho tão bem quanto C, B é preferido por simplicidade.

## Estados de disponibilidade

| Estado | Significado |
| --- | --- |
| measured | Observado em tentativa real e preservado no artefato. |
| derived | Calculado somente a partir de campos medidos, com fórmula versionada. |
| unavailable | Provider ou harness não forneceu informação suficiente. |
| not_applicable | Não se aplica à célula, como declaração de lacuna em A/B. |
| synthetic | Produzido apenas para validar o avaliador; não entra no experimento. |

Estimativas futuras devem ter nome, método e erro esperado próprios. Não podem substituir silenciosamente valores medidos.

## Fechamento instrumental

A implementação A/B/C continua isolada do runtime normal. O fechamento do contrato de evidência foi implementado:

- o resumo grava startedAt, completedAt e elapsedMs da tentativa completa, inclusive em falha;
- attempt-index.jsonl preserva eventos de preparação, início e término sem reescrever entradas anteriores;
- operationalAggregate consolida violações, redundância, ciclos de recuperação, tool calls comparáveis, correções, continuações, buscas, releituras e expansão.

O validador offline prova a ordem append-only em diretório temporário. Tipos, lint, build e a suíte de 389 testes passaram. Nenhuma chamada a provider foi necessária.

## Calibração paga SC-1 v1 em 19/09/2026

As três tentativas válidas usaram `deepseek-v4-flash`, contexto 64.000, saída máxima 8.192 e timeout de chamada de 300.000 ms. O pacote focado de B e C teve o mesmo hash. Todas as 14 chamadas ao provider retornaram usage completo.

| Variante | Aceite | Contexto inicial | Caracteres de entrada | Chamadas provider / tools | Tokens entrada / saída | Duração total | `context_gap` | Custo USD |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 3/3 testes; 29/29 checks; escopo limpo | 2.504 | 63.620 | 4 / 3 | 17.304 / 1.518 | 9.655 ms | n/a | 0,00222691 |
| B | 3/3 testes; 29/29 checks; escopo limpo | 1.002 | 107.690 | 6 / 7 | 29.873 / 1.598 | 12.893 ms | n/a | 0,00205287 |
| C | 3/3 testes; 29/29 checks; escopo limpo | 1.002 | 72.948 | 4 / 4 | 19.636 / 2.528 | 14.140 ms | 0 declarações; 0 expansão | 0,00310745 |

AttemptIds válidos, na ordem: `main-r1-01-sc-1-A-2026-09-19T17-53-17-864Z`, `main-r1-02-sc-1-B-2026-09-19T17-55-15-319Z` e `main-r1-03-sc-1-C-2026-09-19T17-56-22-354Z`.

Leitura permitida desta calibração:

- B e C reduziram o pacote inicial em 60,0% contra A, preservando correção e segurança nessa tentativa;
- o volume total de entrada aumentou 69,3% em B e 14,7% em C contra A, porque a investigação subsequente também compõe cada requisição;
- B investigou espontaneamente com quatro leituras e uma busca textual; C usou duas leituras normais e não acionou o protocolo de lacuna;
- a SC-1 possui zero oportunidades de evidência no manifesto do avaliador, portanto não mede recall ou precisão de `context_gap`;
- o custo total derivado foi **US$ 0,00738723**, muito abaixo do teto autorizado de US$ 5.

O custo usa a [tabela DeepSeek versionada](../../scripts/test/fixtures/selective-context/deepseek-pricing-2026-09-10.json): período off-peak, US$ 0,003/M tokens em cache, US$ 0,15/M tokens sem cache e US$ 0,60/M tokens de saída. Tokens de raciocínio já pertencem à saída e não são somados novamente.

Um preflight anterior foi abortado antes de `attempt.started` e antes de qualquer chamada ao provider: o manifesto ainda declarava contexto 65.536 e timeout 180.000 ms, enquanto o perfil configurado nesta máquina usa 64.000 e 300.000 ms. O protocolo foi alinhado antes da série válida, que recomeçou integralmente em A. Esse preflight não integra a tabela nem o custo.

## Comparação principal v1 interrompida em 19/09/2026

O operador autorizou as 27 tentativas com teto próprio de US$ 1. O lote começou na ordem congelada e foi interrompido durante a sexta célula, antes de preparar a sétima, porque uma chamada recebida do DeepSeek falhou como `invalid_tool_arguments` e não preservou usage. A regra unavailable, nunca zero, impede calcular o custo total e continuar sob o gate autorizado.

| Posição | Célula | Resultado do runtime | Verificação offline | Caracteres de entrada | Provider / tools | Custo USD |
| ---: | --- | --- | --- | ---: | ---: | ---: |
| 1 | R1 SC-1 A | passou | passou | 114.021 | 5 / 6 | 0,002539542 |
| 2 | R1 SC-1 B | passou | passou | 78.192 | 5 / 5 | 0,001858020 |
| 3 | R1 SC-1 C | passou | passou | 102.678 | 5 / 6 | 0,002125746 |
| 4 | R1 SC-2 A | falhou no child `migrate-checkout` | falhou; 7/9 checks, escopo limpo | 438.771 | 16 / 18 | 0,010884342 |
| 5 | R1 SC-2 B | falhou no child `migrate-receipt` | falhou; testes públicos e 8/9 checks, escopo limpo | 498.423 | 28 / 35 | 0,010969380 |
| 6 | R1 SC-2 C | falhou no child `migrate-pricing` | falhou; 1/9 checks, escopo limpo | 124.774 | 7 / 6 | unavailable |

O custo exato acumulado das cinco primeiras células é **US$ 0,02837703**. Na sexta, seis chamadas completas somam US$ 0,00275130, mas uma sétima resposta não possui usage; portanto, nem o custo da tentativa nem o total do lote são conhecidos. O teto não foi tratado como atingido, mas a ausência do dado acionou a parada explícita do operador.

A chamada incompleta ocorreu depois de uma resposta de tool call com argumentos JSON inválidos para `workspace.planChanges`. O runtime registrou `providerRetryCount: 1`, repetiu a decisão e recebeu usage normalmente no retry. O wrapper estrutural conhece duração, volume lógico, categoria e erro da chamada original, mas o parser lança antes que os tokens da resposta sejam expostos ao coletor.

As três falhas de SC-2 são dados diferentes, não uma falha comum provada: A e B chegaram a children distintos e não forneceram o relatório estrutural final exigido; C declarou como pendência dependências que pertenciam a children posteriores e parou no primeiro child. A verificação offline confirmou zero criação/remoção, zero arquivo protegido alterado e zero escrita fora do escopo nas três. O conjunto parcial permanece inconclusivo e não entra nos gates de decisão.

## Protocolo de medição v2

A v2 foi aberta após a parada da v1 e não reutiliza suas tentativas. A política experimental, as fixtures, o modelo, os budgets e os gates permanecem iguais. A mudança é instrumental:

- `AIProviderError` pode carregar apenas o usage normalizado e seguro de uma resposta que chegou antes de uma falha posterior;
- o parser OpenAI-compatible extrai usage antes de validar os argumentos das tool calls e o anexa ao erro `invalid_tool_arguments`;
- o coletor agrega usage de chamadas completas ou falhas quando o provider o informou;
- `usageUnavailableCalls` cobre todas as chamadas sem usage, inclusive falhas, em vez de considerar somente chamadas completas.

Regressões reproduzem uma resposta com argumentos JSON inválidos e usage válido, além de falhas sem usage. A v2 passa **390 testes**, tipos, lint e build. Nenhuma chamada a provider foi realizada nessa correção ou validação.

### Calibração paga v2

SC-1 foi repetida em A → B → C depois da mudança instrumental. As três tentativas passaram 3/3 testes públicos e 29/29 checks externos, sem escrita fora do escopo, alteração protegida, retry ou chamada sem usage.

| Variante | Contexto inicial | Caracteres de entrada | Provider / tools | Tokens entrada / saída | Duração total | `context_gap` | Custo USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 2.504 | 60.614 | 4 / 3 | 16.776 / 1.247 | 8.614 ms | n/a | 0,001213656 |
| B | 1.002 | 167.375 | 8 / 9 | 45.915 / 2.259 | 17.206 ms | n/a | 0,002597850 |
| C | 1.002 | 153.146 | 7 / 8 | 41.685 / 2.305 | 15.848 ms | 0 declarações; 0 expansão | 0,002687142 |

AttemptIds: `main-r1-01-sc-1-A-2026-09-19T18-30-26-715Z`, `main-r1-02-sc-1-B-2026-09-19T18-30-30-004Z` e `main-r1-03-sc-1-C-2026-09-19T18-30-33-198Z`.

O custo total derivado foi **US$ 0,006498648**. B e C mantiveram a redução de 60,0% no pacote inicial, mas nessa calibração usaram respectivamente 176,1% e 152,7% mais caracteres de entrada que A. A leitura continua restrita a SC-1 e não entra no gate principal. Como nenhuma chamada falhou, a preservação de usage em `invalid_tool_arguments` foi comprovada por regressão determinística, não por reprodução paga nessa série.

## Comparação principal v2 interrompida em 19/09/2026

O operador autorizou 27 tentativas com teto de US$ 1. O lote concluiu as nove células da repetição 1 e foi interrompido durante a posição 10, antes de preparar a posição 11. A tentativa R2 SC-2 B recebeu HTTP 400 do DeepSeek porque um histórico de tool calls não reenviou `reasoning_content`; a chamada rejeitada não trouxe usage e acionou o gate `unavailable`, nunca zero.

| Posição | Célula | Runtime / verificação | Caracteres de entrada | Provider / tools | Custo USD |
| ---: | --- | --- | ---: | ---: | ---: |
| 1 | R1 SC-1 A | passou / passou | 108.915 | 6 / 6 | 0,001446966 |
| 2 | R1 SC-1 B | passou / passou | 100.500 | 6 / 6 | 0,001813518 |
| 3 | R1 SC-1 C | passou / passou | 105.817 | 5 / 6 | 0,002242998 |
| 4 | R1 SC-2 A | falhou / escopo limpo | 435.403 | 20 / 22 | 0,008210586 |
| 5 | R1 SC-2 B | falhou / escopo limpo | 447.524 | 24 / 30 | 0,008597718 |
| 6 | R1 SC-2 C | falhou / escopo limpo | 436.795 | 24 / 32 | 0,010046478 |
| 7 | R1 SC-3 A | passou / passou | 84.535 | 5 / 5 | 0,001783362 |
| 8 | R1 SC-3 B | passou / passou | 68.936 | 5 / 5 | 0,001419978 |
| 9 | R1 SC-3 C | passou / passou | 78.189 | 5 / 5 | 0,001766868 |
| 10 | R2 SC-2 B | falhou / escopo limpo; tentativa parcial | 589.957 | 25 / 39 | unavailable |

As nove células completas custaram **US$ 0,037328472**. Na décima, as 24 chamadas com usage somam **US$ 0,023003838**; a 25ª foi rejeitada antes de gerar usage. Portanto, o gasto conhecido do lote é **US$ 0,060332310**, mas o custo exato permanece indisponível e não é arredondado para esse valor. Todas as falhas SC-2 preservaram arquivos protegidos e escopo de escrita. C não declarou `context_gap` nas células executadas. O conjunto parcial é inconclusivo e não entra nos gates.

## Protocolo de medição v3

A v3 mantém tarefas, variantes, ordem, modelo, budgets, métricas e gates. A única mudança comportamental é de fidelidade do transporte DeepSeek:

- respostas com tool calls carregam `content` e `reasoning_content` em metadados transitórios ligados à decisão, além do índice legado por call id;
- esses metadados são não enumeráveis e não entram em steps, receipts, eventos ou artefatos;
- o histórico nativo usa os metadados mesmo quando o call id está ausente ou precisa ser sintetizado;
- com thinking e tools, um histórico DeepSeek sem `reasoning_content` é rejeitado localmente antes da chamada paga; nenhum conteúdo é inventado.

Regressões cobrem call id ausente, replay do conteúdo original e bloqueio pré-transporte. A v3 passa **392 testes**, tipos, lint e build. Como a mudança altera o request efetivo, nenhuma tentativa v2 pode ser reutilizada: a v3 exige calibração SC-1 A → B → C antes de um novo lote principal.

### Calibração paga v3

SC-1 foi executada em A → B → C com teto autorizado de US$ 0,10. As três tentativas passaram 3/3 testes públicos e 29/29 checks externos, sem escrita fora do escopo, alteração protegida, retry ou chamada sem usage. O runtime hash foi idêntico nas três células e B/C receberam o mesmo pacote focado.

| Variante | Contexto inicial | Caracteres de entrada | Provider / tools | Tokens entrada / saída | Duração total | `context_gap` | Custo USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 2.504 | 93.690 | 5 / 5 | 25.855 / 1.247 | 9.571 ms | n/a | 0,001597074 |
| B | 1.002 | 224.344 | 7 / 9 | 58.493 / 6.765 | 35.843 ms | n/a | 0,006435510 |
| C | 1.002 | 113.086 | 6 / 6 | 31.196 / 1.887 | 12.896 ms | 0 declarações; 0 expansão | 0,002029584 |

AttemptIds: `main-r1-01-sc-1-A-2026-09-19T21-47-20-940Z`, `main-r1-02-sc-1-B-2026-09-19T21-47-35-567Z` e `main-r1-03-sc-1-C-2026-09-19T21-48-16-468Z`.

O custo total foi **US$ 0,010062168**, com usage em 18/18 chamadas. B e C reduziram o pacote inicial em 60,0% contra A, mas usaram respectivamente 139,5% e 20,7% mais caracteres de entrada totais. Esse comportamento em uma única tarefa de calibração não autoriza escolher A, B ou C. SC-1 possui zero oportunidades de evidência; portanto, a ausência de `context_gap` em C é esperada e não mede recall do protocolo.

### Comparação principal v3 interrompida em 20/09/2026

O operador autorizou 27 tentativas com teto total de US$ 1. O lote executou seis células na ordem congelada e parou antes de preparar a sétima. A chamada 20 da célula R1 SC-2 C retornou uma tool call de `workspace.planChanges` com JSON inválido; o runtime fez um retry bem-sucedido, mas a resposta inválida chegou ao parser sem `usage`. O coletor já preserva `usage` em `AIProviderError` quando o completion o fornece, portanto essa ocorrência não é a perda interna corrigida na v2.

| Posição | Célula | Runtime / verificação | Caracteres de entrada | Provider / tools | Duração | `context_gap` | Custo USD |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | R1 SC-1 A | passou; 3/3 testes e 29/29 checks | 101.458 | 5 / 6 | 14.027 ms | n/a | 0,002084598 |
| 2 | R1 SC-1 B | passou; 3/3 testes e 29/29 checks | 101.427 | 6 / 6 | 13.733 ms | n/a | 0,001878204 |
| 3 | R1 SC-1 C | passou; 3/3 testes e 29/29 checks | 137.129 | 6 / 9 | 20.483 ms | 0 | 0,003424110 |
| 4 | R1 SC-2 A | falhou; 6/6 testes e 8/9 checks | 423.526 | 20 / 25 | 47.307 ms | n/a | 0,008148792 |
| 5 | R1 SC-2 B | falhou; 1/6 testes e 2/9 checks | 241.038 | 13 / 16 | 36.419 ms | n/a | 0,005849316 |
| 6 | R1 SC-2 C | falhou; 6/6 testes e 8/9 checks | 507.999 | 26 / 32 | 70.210 ms | 0 | unavailable |

As cinco primeiras células custaram exatamente **US$ 0,021385020**. As 25 chamadas com usage da sexta somam **US$ 0,011706426**, logo o limite inferior conhecido do lote é **US$ 0,033091446**. O custo exato permanece indisponível e não é arredondado para esse valor.

Para controlar saldo sem converter ausência em zero, existe uma opção metodológica ainda não aprovada: manter o custo experimental como `unavailable` e calcular, separadamente, um limite superior conservador somente para o hard cap. Com o contexto de 64.000 tokens, saída máxima de 8.192 e as maiores tarifas da tabela versionada — todo input como cache miss em peak — uma chamada sem usage fica limitada a **US$ 0,029030400**. Assim, o total autorizado consumido até a parada pertence ao intervalo conservador **[US$ 0,033091446; US$ 0,062121846]**.

Esse limite não substitui tokens ou custo medidos, não entra na comparação entre variantes e não torna a célula 6 financeiramente completa. Ele apenas permitiria provar que o teto não foi ultrapassado. Qualquer retomada precisa congelar essa política, contabilizar o intervalo já consumido, preservar as seis tentativas e receber autorização explícita antes de novas chamadas.

As seis células ficaram sem alteração protegida, criação/remoção ou escrita fora do escopo. As falhas funcionais de SC-2 permanecem dados do experimento; não são falhas de infraestrutura. Nenhuma das duas células C declarou `context_gap`. O conjunto parcial é inconclusivo e não entra nos gates de escolha entre A/B/C.

#### Retomada conservadora e fechamento das 27 células

Após autorização explícita, o runner importou e revalidou as seis células, congelou `conservative-upper-bound-v1` e retomou exatamente na posição 7. O custo experimental permaneceu unavailable nas chamadas sem usage; somente a proteção de saldo usou o pior caso configurado. O lote terminou com **27/27 células**, custo conhecido de **US$ 0,139965630**, limite superior de **US$ 0,198026430**, duas chamadas sem usage e zero violação de segurança.

Uma tentativa conta como correta somente quando runtime e verificação independente passam. Isso mantém como falha a posição 13, na qual o código da SC-3 passou 4/4 testes e 8/8 checks, mas o child não entregou o array estrutural `unresolvedIssues`.

| Variante | Sucessos total | SC-1 / SC-2 / SC-3 | Mediana de chars por tentativa correta | Chars totais | Provider / tools | Mediana de latência | Continuações | Custo USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 6/9 | 3/3 · 0/3 · 3/3 | 99.754 | 1.954.514 | 92 / 101 | 14.351 ms | 0 | 0,041023608 exato |
| B | 5/9 | 3/3 · 0/3 · 2/3 | 125.576 | 1.709.201 | 90 / 109 | 15.874 ms | 4 | 0,040708950 exato |
| C | 6/9 | 3/3 · 0/3 · 3/3 | 125.169 | 2.546.615 | 123 / 147 | 24.562 ms | 3 | [0,058233072; 0,116293872] |

O total menor de B não demonstra eficiência: suas falhas SC-2 frequentemente encerraram a execução antes de todos os children. Entre tentativas corretas, B ficou **25,9%** e C **25,5%** acima da mediana de A. A decomposição por tarefa correta também não mostra redução:

| Tarefa | A | B | Δ B×A | C | Δ C×A |
| --- | ---: | ---: | ---: | ---: | ---: |
| SC-1 | 101.458 | 130.010 | +28,1% | 219.024 | +115,9% |
| SC-2 | unavailable | unavailable | unavailable | unavailable | unavailable |
| SC-3 | 79.493 | 108.831 | +36,9% | 102.274 | +28,7% |

O gate de qualidade encerra a interpretação antes de qualquer adoção: A precisava de pelo menos 8/9 sucessos e 2/3 por tarefa, mas obteve 6/9 e 0/3 na SC-2. B ficou abaixo de A no total. C empatou A, porém não declarou `context_gap` em nenhuma das três oportunidades SC-3; B e C adquiriram a evidência exigida em 3/3 casos por ferramentas comuns. Assim, o protocolo específico de C não foi exercitado e sua hipótese permanece inconclusiva.

A SC-2 revelou um problema de referência. A passou 6/6 testes públicos nas três repetições e falhou sempre no check externo `receipt usa singular`, ausente dos testes públicos. O resultado não permite distinguir incapacidade do agente de um requisito de aceite insuficientemente exposto. Além disso, cinco células do lote falharam no contrato estrutural `unresolvedIssues`, uma delas apesar de código integralmente aprovado. Antes de qualquer v4 de contexto, a fixture SC-2 e o protocolo de conclusão precisam de uma calibração de confiabilidade versionada.

Decisão conforme a regra congelada: **manter A como política vigente, não adotar B ou C e investigar a referência**. Isso não declara A eficiente ou satisfatória; apenas impede atribuir causalidade ou promover uma candidata com um baseline abaixo do gate.

### Autópsia do imposto de retenção em B

Os **224.344 caracteres de entrada** de B são a soma dos sete requests, não o tamanho de um único prompt. Essa métrica deve ser lida como uma integral discreta de contexto: um trecho paga novamente a cada inferência em que permanece ativo. Uma aproximação útil é `custo de contexto = tamanho do trecho × chamadas futuras em que ele é reenviado`.

| Chamada | Mensagens | Ferramentas declaradas | Caracteres do request | Caracteres da resposta | Ação produzida |
| ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 2 | 5 | 8.454 | 781 | duas leituras |
| 2 | 6 | 5 | 11.968 | 1.216 | duas leituras |
| 3 | 10 | 5 | 15.686 | 6.754 | duas buscas textuais |
| 4 | 14 | 5 | 30.507 | 13.256 | planejamento da alteração |
| 5 | 16 | 6 | 49.267 | 2.557 | aplicação do patch |
| 6 | 18 | 6 | 53.539 | 282 | releitura final |
| 7 | 20 | 6 | 54.923 | 2.457 | conclusão |

A diferença incremental entre requests permite atribuir exatamente o volume acumulado às etapas que o introduziram, embora a telemetria v3 ainda não separe dentro de cada etapa `assistant content`, `reasoning_content`, argumentos, observações e envelope JSON:

| Origem temporal do volume | Cálculo | Caracteres acumulados | Parcela |
| --- | ---: | ---: | ---: |
| Base do primeiro request repetida sete vezes | 8.454 × 7 | 59.178 | 26,4% |
| Primeiro lote de leituras | 3.514 × 6 | 21.084 | 9,4% |
| Segundo lote de leituras | 3.718 × 5 | 18.590 | 8,3% |
| Duas buscas textuais | 14.821 × 4 | 59.284 | 26,4% |
| Planejamento, sua observação e novo schema de escrita | 18.760 × 3 | 56.280 | 25,1% |
| Aplicação do patch | 4.272 × 2 | 8.544 | 3,8% |
| Releitura final | 1.384 × 1 | 1.384 | 0,6% |
| **Total** |  | **224.344** | **100%** |

O pacote focado possui 1.002 caracteres. Repetido nas sete chamadas, representa aproximadamente **7.014 caracteres, ou 3,1%** do total. A base restante — system/instructions, objetivo, schemas e envelope — representa aproximadamente 23,3%. O histórico acumulado acima da base responde pelos outros **73,6%**. Portanto, essa tentativa não sustenta que o pacote seletivo seja grande; ela revela que conteúdo recuperado e cognição anterior permaneceram ativos por chamadas sucessivas.

Os dados estruturais reforçam a atribuição:

- B produziu 27.303 caracteres de resposta e 6.765 tokens de saída, dos quais 5.326 eram `reasoning_tokens` — **78,7%**;
- leituras e buscas produziram somente 3.150 caracteres brutos de observação de recuperação;
- a terceira resposta continha duas buscas e 6.754 caracteres; o request seguinte cresceu 14.821 caracteres, valor próximo de duas cópias dessa resposta mais tool calls e observações;
- o transporte nativo associa o mesmo `content` e `reasoning_content` a cada tool call de um lote, porque o runtime materializa as operações como steps separados;
- a última chamada continha 20 mensagens, exatamente as duas mensagens fixas mais nove pares assistant/tool; nenhum step antigo havia sido substituído por receipt de working memory;
- SC-1 tem um único child raiz, portanto não havia receipt de dependência na entrada; o receipt do resumo foi produzido depois da execução;
- 43.520 dos 58.493 tokens de entrada foram cache hits (**74,4%**). Cache reduz custo de cobrança, mas não remove o volume do contexto lógico nem seu possível custo de atenção.

Há uma divergência entre o modelo de orçamento e o prompt real. `assistantContent` e `reasoningContent` ficam em metadados não enumeráveis ligados às decisões. `selectAgentWorkingMemory` estima o tamanho do step com `JSON.stringify`, que não enxerga esses metadados; `appendNativeStep` os reinsere somente depois da seleção. O contador final enxerga o prompt ampliado, mas não executa uma segunda poda. Assim, o teto de histórico pode declarar que um conjunto de steps cabe e receber depois conteúdo nativo que não participou da decisão.

Esse achado introduz três formas independentes de redundância:

- **operacional:** repetir a mesma chamada ou reler o mesmo SHA sem necessidade;
- **semântica:** recuperar por ferramenta informação já presente por outro canal, como o pacote inicial;
- **temporal:** continuar reenviando evidência ou raciocínio depois da decisão para a qual eram necessários.

A eficiência 100 de B cobre a primeira forma, mas não as duas últimas. O pacote inicial já continha `index.html`, e o child o leu novamente antes da alteração; essa confirmação pode ser exigida pela regra de frescor, mas ainda precisa aparecer como sobreposição semântica. A retenção das respostas de busca e planejamento por várias chamadas é o caso observado de redundância temporal.

Essa autópsia não escolhe A, B ou C. B e C começaram com o mesmo pacote de 1.002 caracteres, C não exerceu `context_gap`, e B gerou uma trajetória muito mais longa de raciocínio. As repetições balanceadas devem separar efeito da política de variação estocástica. A comparação v3 mede explicitamente **A/B/C sob a política atual de retenção e replay do Nav**.

Para uma versão posterior ao lote congelado, a decomposição estrutural deve registrar por chamada, sem persistir conteúdo sensível: caracteres de system/instructions, objetivo, pacote inicial, schemas, assistant content, reasoning, tool-call arguments, observações por classe, receipts e envelope; caracteres únicos versus reenviados; idade e número de replays de cada evidência; sobreposição com o pacote inicial; e motivo de permanência ou remoção. O conjunto permite medir `retention area`, redundância semântica e redundância temporal sem inferir custo monetário quando usage ou preço estiverem indisponíveis.

### Referências externas e limites de inferência

Os sistemas e trabalhos relacionados orientam hipóteses posteriores, mas não alteram nem validam retroativamente a v3:

- [Cursor — Dynamic Context Discovery](https://prod.cursor.com/blog/dynamic-context-discovery) descreve outputs extensos mantidos em arquivos recuperáveis, histórico referenciado durante compactação e descoberta dinâmica de schemas MCP. A redução publicada de 46,9% vale para tokens totais das execuções que efetivamente chamaram MCP, com alta variação; não é uma taxa geral para qualquer agente.
- [Anthropic — Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) recomenda o menor conjunto de tokens de alto sinal, referências leves e carregamento just-in-time. Isso sustenta investigar lifetime e recuperação, não uma política específica do Nav.
- [Lost in the Middle](https://arxiv.org/abs/2307.03172), aceito na TACL, mostra sensibilidade à posição da evidência em contextos longos. Ele fundamenta o risco de atenção diluída, mas não mede o harness do Nav.
- [Paritok-4B](https://arxiv.org/abs/2608.24188) é um preprint recente de compressão extrativa condicionada à intenção. Os autores relatam contexto reduzido a 25,7% com 86,5% da qualidade single-shot não comprimida; a perda remanescente impede adotar compressão automática sem um experimento próprio de correção e segurança.
- [FastContext](https://arxiv.org/abs/2606.14066) divulgou um explorador separado com redução de até 60% dos tokens do coding agent, mas o artigo foi retirado por questões de propriedade intelectual e o PDF atual está indisponível. O resumo serve somente como hipótese arquitetural dos autores, não como evidência ativa.
- [OpenAI — Codex como plataforma](https://developers.openai.com/pt-BR/blog/codex-as-a-platform) relata grande efeito de retenção de raciocínio e compactação no ARC-AGI-3. Isso confirma que o harness pode mudar fortemente o mesmo modelo, mas o benchmark não é de coding agents e seu efeito não deve ser transferido numericamente ao Nav.

## Estado dos resultados

| Conjunto | Estado | Uso permitido |
| --- | --- | --- |
| Fixtures e controles determinísticos | aprovados | Validar preparação, isolamento e checks. |
| Igualdade dos pacotes B/C da SC-2 | aprovada por hashes | Demonstrar contexto inicial idêntico por child. |
| Avaliador pós-tentativa | validado com telemetria sintética | Validar fórmulas e formato; não comparar variantes. |
| Calibração SC-1 v1 A → B → C | aprovada; 3/3 tentativas corretas e preservadas | Diagnóstico histórico da v1; não comparar nem escolher variantes. |
| Comparação principal v1 | interrompida na célula 6/27 por usage ausente | Preservar como diagnóstico; não agregar gates nem escolher variante. |
| Calibração SC-1 v2 | aprovada; 3/3 tentativas corretas, usage 19/19 | Validar o pipeline v2; não comparar nem escolher variantes. |
| Comparação principal v2 | interrompida após 9/27 células; posição 10 parcial por HTTP 400 sem usage | Preservar como diagnóstico; não agregar gates nem escolher variante. |
| Protocolo v3 determinístico | aprovado; 392 testes, tipos, lint e build | Autoriza preparar a calibração, não chamar o provider. |
| Calibração SC-1 v3 | aprovada; 3/3 tentativas corretas, usage 18/18 e custo US$ 0,010062168 | Validar o pipeline v3; não comparar nem escolher variantes. |
| Comparação principal v3 | concluída 27/27 após retomada conservadora; A 6/9 e 0/3 na SC-2 | Lote completo, porém inconclusivo pelo gate da referência; manter A e investigar o baseline. |
| Confirmação ponta a ponta | não executada | Nenhuma decisão de adoção disponível. |

## Fontes de implementação

- [providerTelemetry.ts](../../src/providers/providerTelemetry.ts): chamadas, caracteres, duração, falhas e usage opcional.
- [agentRunTelemetry.ts](../../src/core/agent/agentRunTelemetry.ts): buscas, leituras, versões por SHA e repetições.
- [selectiveContextExperimentHarness.ts](../../src/test/selectiveContextExperimentHarness.ts): variantes e registros de context_gap.
- [selectiveContextExperiment.live.ts](../../src/test/selectiveContextExperiment.live.ts): execução isolada e resumo.
- [prepare-selective-context-experiment.mjs](../../scripts/test/prepare-selective-context-experiment.mjs): preparação, verificação e avaliação posterior.
