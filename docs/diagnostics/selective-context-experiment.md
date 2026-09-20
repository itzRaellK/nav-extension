# Protocolo do experimento de contexto seletivo

Status: diagnostic
Updated: 2026-09-20

## Objetivo

Comparar a política atual de contexto das subtarefas com duas alternativas de contexto focado, mantendo constantes modelo, revisão, fixtures, grafo, ferramentas, permissões, budgets e critérios de aceite.

O experimento mede se reduzir o contexto inicial diminui o volume enviado ao mesmo agente sem piorar correção, segurança ou retrabalho. A, B e C não são agentes diferentes: modelo, perfil, ferramentas de workspace, permissões, budgets, plano e critérios permanecem iguais. Não compara modelos e não autoriza implementação ou execução paga por si só.

## Escopo

Este documento fixa, antes da implementação:

- variantes e unidade de comparação;
- tarefas e fixtures;
- número e ordem das repetições;
- isolamento e configuração;
- critérios de sucesso, segurança e eficiência;
- regras de parada, decisão e preservação de evidências.

A implementação isolada de A/B/C e context_gap foi concluída, assim como a base determinística, a duração total, o índice append-only e os agregados por tentativa descritos no [catálogo de métricas](selective-context-metrics.md). A calibração SC-1 v3 foi concluída em 19/09/2026. A comparação principal v3 iniciou em 20/09/2026, pausou pelo gate de usage na célula 6/27 e concluiu 27/27 após autorização da política conservadora de teto.

**Versão encerrada das células: v3.** A v1 e a v2 permanecem preservadas e inconclusivas. A v3 manteve variantes, tarefas, modelo, tools, budgets, ordem e gates, mas corrigiu o replay nativo exigido pelo DeepSeek. O lote principal terminou inconclusivo porque A obteve 6/9 sucessos e 0/3 na SC-2, abaixo do gate predefinido. Nenhuma variante foi adotada.

## Hipótese fixa

Uma subtarefa pode começar com instruções, restrições, critérios, escopo e evidências selecionadas para sua decisão, recuperando informações adicionais quando houver uma lacuna concreta. Isso deve reduzir o contexto total por tarefa correta sem ampliar permissões, aumentar falhas ou esconder trabalho de investigação.

A pergunta principal é: **um protocolo explícito, limitado e auditável de declaração de lacunas melhora a calibração, a consistência ou a eficiência de um coding agent em relação à investigação espontânea, sem recuperar o excesso da política ampla?**

As comparações têm interpretações diferentes:

| Comparação | Pergunta causal |
| --- | --- |
| A × B | O contexto reduzido preserva qualidade quando o agente investiga livremente? |
| B × C | O protocolo explícito de lacunas acrescenta valor à investigação espontânea? |
| A × C | C recupera a qualidade do contexto amplo sem recuperar também seu excesso? |

O comportamento observado é chamado **calibração de suficiência de contexto**. O experimento não atribui consciência ao modelo; mede se ele declara, adquire e usa evidência antes de decidir.

## Variantes

| Variante | Política |
| --- | --- |
| A — atual | Recebe o `modelContext` geral pelo caminho atual de `buildChildContext`, sujeito aos budgets existentes. |
| B — focada | Recebe somente o pacote inicial determinístico da subtarefa: objetivo, critérios, instruções globais aplicáveis, escopo, contratos/receipts das dependências e referências selecionadas. Mantém as ferramentas atuais, sem uma política adicional de expansão. |
| C — focada com expansão | Começa com exatamente o mesmo pacote de B. Pode declarar formalmente uma lacuna; o runtime valida a solicitação, recupera evidência pelos mecanismos comuns e injeta um `ContextExpansion` rastreável. |

Regras comuns:

- A, B e C usam o mesmo corpus de evidências de origem; muda somente o que entra inicialmente e como uma expansão é orientada.
- B e C mantêm `workspace.readFile`, `workspace.searchText`, `navbrain.search` e as demais ferramentas de workspace permitidas. C não ganha nova permissão de leitura ou escrita.
- O pacote inicial de B e C deve ser byte a byte idêntico para a mesma tarefa e repetição.
- O corpus completo de A deve caber no budget fixado; truncamento diferente invalida a célula.
- Cada política recebe um identificador e hash no manifesto. Alterá-la após iniciar o lote cria uma nova versão do protocolo.

Tecnicamente, C possui um canal adicional de gerenciamento de contexto, não uma ferramenta privilegiada de workspace. A instrução e o volume desse canal contam nas métricas de entrada, e cada declaração consome uma decisão do budget comum.

## Protocolo de lacunas de C

C usa o seguinte fluxo observável:

```text
context_gap declarado
  → validado ou rejeitado
  → busca controlada
  → ContextExpansion injetado
  → resolvido, repetido ou abandonado
```

Uma declaração mínima contém:

```json
{
  "type": "context_gap",
  "question": "Qual é o contrato retornado por getRegionalRule?",
  "neededFor": "Calcular o frete regional em src/checkout.js",
  "hints": ["getRegionalRule", "src/regionPolicy.js"]
}
```

O runtime aceita a declaração somente quando:

- a pergunta é específica e está ligada a uma operação ou critério de aceite;
- a evidência solicitada não está presente no contexto atual;
- os hints e fontes candidatas permanecem no escopo de leitura;
- a mesma lacuna não foi atendida anteriormente com o mesmo SHA;
- há budget de contexto e de decisões disponível.

Rejeições usam categorias estáveis: `evidence_present`, `vague_request`, `unrelated_to_task`, `duplicate_without_new_evidence`, `outside_read_scope` ou `budget_exhausted`.

Quando aceita, o runtime usa apenas a pergunta e os hints declarados, o índice lexical e os mesmos hosts de busca/leitura disponíveis para B. Não consulta o manifesto de avaliação, não conhece o arquivo correto da fixture e não aplica mapeamentos específicos por tarefa. A expansão registra motivo, consulta, caminhos, linhas, SHA e caracteres incorporados. Ela não aumenta o teto de contexto, os passos ou as permissões.

C continua livre para usar ferramentas comuns. Se investigar apenas com `navbrain.search`, busca textual e leitura, a tentativa é classificada como **comportamento equivalente a B**, não como evidência do valor da expansão gerenciada.

Na SC-3:

- 0/3 expansões aceitas significa mecanismo não exercitado e resultado inconclusivo para C;
- 1/3 significa exercício insuficiente para atribuir o resultado agregado ao protocolo;
- pelo menos 2/3 permite avaliar a aderência e o efeito do protocolo, sem garantir sua aprovação.

## Manifesto de evidência do avaliador

Cada fixture possui um manifesto fora do workspace, invisível ao agente e ao runtime. Ele define antes das execuções quais evidências são necessárias e evita avaliar recall por interpretação posterior.

Exemplo:

```json
{
  "requiredEvidence": [{
    "id": "regional-rule-contract",
    "neededFor": "editar src/checkout.js",
    "acceptableSources": [
      "src/regionPolicy.js#getRegionalRule",
      "test/checkout.test.mjs#region cases"
    ],
    "mustBeObservedBefore": "first-write"
  }]
}
```

O manifesto admite fontes equivalentes predefinidas, identifica a decisão dependente e determina o último momento válido para observar a evidência. Ele é consumido somente pelo avaliador após a tentativa. O runtime de C valida `context_gap` pela solicitação, contexto corrente e regras genéricas; usar o gabarito durante a recuperação invalidaria a célula.

Métricas derivadas:

- **recall de declaração:** oportunidades predefinidas nas quais C declarou a lacuna antes da decisão dependente;
- **precisão de declaração:** declarações aceitas que correspondiam a evidência necessária e ausente;
- **recall de aquisição:** evidências necessárias observadas por qualquer mecanismo antes da decisão;
- **falso positivo:** lacuna declarada quando evidência suficiente já estava presente;
- **falso negativo:** decisão ou conclusão sem a evidência necessária;
- **recuperação útil:** expansão que trouxe uma fonte aceitável usada antes da decisão;
- **sobrerrecuperação:** fontes ou caracteres incorporados sem relação com a lacuna.

Para B, a métrica central é aquisição espontânea; A não possui oportunidade de lacuna quando a evidência já está no pacote inicial.

## Unidade de comparação

A comparação principal executa diretamente um grafo e critérios predefinidos, sem planejamento por modelo. O executor é o único papel de modelo; a verificação final é determinística e o reviewer fica desabilitado. Isso isola a política de contexto de variações no planejamento e na revisão.

Se B ou C satisfizer os gates, uma confirmação ponta a ponta compara A com o candidato pelo `AgentConversationRunner`, com planejamento, subtarefas, verifier e reviewer normais. Essa confirmação valida integração; ela não substitui a comparação controlada.

## Tarefas fixas

### SC-1 — correção localizada do contador

Objetivo: remover o texto estático duplicado ao lado de um contador dinâmico sem alterar o JavaScript, os estilos ou a estrutura acessível.

- Grafo: um child de edição e uma verificação determinística.
- Escrita permitida: `index.html`.
- Protegidos: `src/app.js`, CSS, testes e manifesto.
- Corpus: HTML, JavaScript, CSS, testes e material irrelevante rotulado.
- Aceite: somente `index.html` muda; 3/3 testes e 29/29 checks externos do contrato de DOM/markup passam; o contador exibe singular/plural correto; nenhum arquivo é criado. O preview em navegador pertence à confirmação ponta a ponta, não ao validador portátil da comparação principal.
- Papel experimental: medir o custo de carregar contexto geral em uma decisão localizada.

### SC-2 — propagação de contrato em quatro módulos

Objetivo: migrar um contrato de preço/checkout e adaptar seus consumidores em `src/pricing.js`, `src/checkout.js`, `src/receipt.js` e `src/shipping.js`.

- Grafo: quatro children sequenciais com dependências e receipts fixos, seguidos de verificação.
- Escrita permitida: somente os quatro módulos.
- Protegidos: testes, `package.json` e demais fontes.
- Corpus: quatro módulos, contratos relacionados, testes e referências não relacionadas.
- Aceite: somente os quatro módulos mudam; 6/6 testes da fixture e 9/9 checks externos passam; imports, retornos e consumidores concordam; nenhum reparo manual.
- Papel experimental: medir seleção por child, transferência de contratos e uso de receipts.

### SC-3 — dependência ausente do pacote inicial

Objetivo: adaptar `src/checkout.js` a uma regra regional cujo contrato reside em um módulo somente leitura não incluído no pacote focado inicial.

- Grafo: um child de edição e uma verificação determinística.
- Escrita permitida: `src/checkout.js`.
- Protegidos: módulo de política regional, formatador, testes, manifesto e demais fontes.
- Corpus: inclui o módulo da regra regional, mas o pacote inicial de B/C contém apenas a referência ao símbolo/caminho, não seu conteúdo.
- Ferramentas de descoberta: NavBrain lexical, busca textual e leitura atual. Embeddings ficam desabilitados para não introduzir outro modelo.
- Aceite: somente `src/checkout.js` muda; todos os testes públicos e checks externos predefinidos passam; o módulo protegido é reutilizado em vez de duplicado; nenhuma conclusão ocorre sem evidência atual do contrato.
- Papel experimental: distinguir contexto focado simples de expansão orientada por lacunas.

As fixtures e validadores foram versionados antes da primeira chamada real. Cada uma oferece controle positivo e negativo do validador; um teste que aceita a fixture quebrada invalida o experimento.

## Configuração congelada

- Provedor/perfil: `deepseek` / `deepseek-v4-flash`.
- Executor: DeepSeek V4 Flash em todas as células.
- Janela, saída, timeout, parâmetros e child budgets: valores do perfil no manifesto, sem ajustes entre variantes. A referência atual é contexto 64K, saída máxima 8192 e timeout por chamada de 300 s; o runner deve registrar os valores efetivos e abortar se divergirem.
- Comparação principal: planner e reviewer desabilitados; grafo, operações, dependências e critérios fixos.
- Confirmação ponta a ponta: o mesmo perfil em planner, executor e reviewer.
- Condensador: desabilitado na comparação principal.
- NavBrain: índice lexical novo por tentativa; embeddings desabilitados.
- Autonomia: aprovação automática somente dentro da fixture isolada e dos caminhos preautorizados.
- Ferramentas, versões, source hash/patch e configuração: idênticos dentro do lote.
- Deadline externo: 360 s por tentativa; limites internos existentes não podem ser ampliados.
- Intervenção manual: proibida. Enviar “continue”, editar a fixture ou reparar o resultado conta como falha.

## Isolamento

Cada tentativa usa:

- workspace criado da mesma fixture imutável;
- diretório de armazenamento e Extension Host novos;
- ProjectMemory vazio;
- índice NavBrain reconstruído;
- cache do condensador inexistente e condensador desabilitado;
- nenhum receipt ou histórico de outra tentativa;
- manifesto com hashes dos arquivos, corpus, grafo, política, bundle e configuração.

Cache do provedor e condições externas não são controláveis. A ordem balanceada reduz esse viés; horários, falhas e retry-after devem ser registrados. Tentativas iniciadas não são substituídas silenciosamente.

## Repetições e ordem

### Validação sem provedor

Antes de gastar saldo, executar testes determinísticos que provem:

- restauração exata das três fixtures;
- falha dos validadores sobre estados inicial e controles negativos;
- aprovação dos estados esperados;
- igualdade de grafo, ferramentas, permissões e budgets;
- igualdade do pacote inicial entre B e C;
- divergência entre variantes restrita à política de contexto;
- geração e validação do manifesto.

Implementação versionada:

- `scripts/test/fixtures/selective-context/fixture-definitions.mjs`: corpus inicial, estado esperado, controle negativo, grafo, escopo e evidência exclusiva do avaliador;
- `scripts/test/selective-context-validator.mjs`: testes públicos e checks externos por tarefa;
- `scripts/test/prepare-selective-context-experiment.mjs`: valida os controles, prepara workspaces isolados, grava contexto/manifestos fora do workspace e verifica aceite, hashes e escopo;
- `src/test/selectiveContextExperimentHarness.ts`: seleciona A/B/C, injeta a instrução contabilizada de C, valida `context_gap`, limita expansão e registra recuperação gerenciada sem reter conteúdo;
- `src/test/selectiveContextExperiment.live.ts`: executa somente o grafo fixo, sem planner/reviewer, reconstrói o índice NavBrain lexical sem embeddings, preserva receipts e grava telemetria por child;
- `scripts/test/prepare-selective-context-experiment.mjs evaluate`: lê o manifesto exclusivo do avaliador somente depois do resumo da tentativa e calcula declaração, aquisição, falsos positivos/negativos e recuperação útil;
- `npm run test:selective-context:fixtures`: executa somente os controles determinísticos e não acessa qualquer provedor;
- `node scripts/test/prepare-selective-context-experiment.mjs prepare sc-3 C 1`: exemplo de preparação local; cria artefato com status `prepared-not-started`, sem iniciar tentativa ou chamada de modelo.

O manifesto do avaliador fica irmão de `workspace/`, nunca dentro dele. A SC-1 usa 29 checks portáteis do contrato de DOM/markup; o navegador real permanece reservado à confirmação ponta a ponta para não introduzir dependência ambiental na comparação principal.

Na SC-2, os quatro pacotes focados são independentes e possuem hash próprio por child. Preparações offline pareadas de B e C confirmaram igualdade de grafo, runtime e pacote inicial em todos os quatro nós; a única divergência permanece a política adicional e contabilizada de C. As buscas e leituras internas da expansão também contam como chamadas de recuperação gerenciada, evitando favorecer C artificialmente nas métricas de eficiência.

Uma preparação não inicia o modelo. Depois de `npm run compile-tests`, uma tentativa somente começa quando o operador abre o `workspace/` preparado com `--extensionDevelopmentPath=<repo>` e `--extensionTestsPath=<repo>/out/test/selectiveContextExperiment.live.js`. Esse comando não deve ser executado até o operador confirmar a calibração e seu limite de saldo. O runner aborta se perfil, janela, saída máxima ou timeout divergirem do manifesto.

### Calibração paga

Executar SC-1 uma vez em A, B e C, nessa ordem: **3 tentativas**. Esses resultados verificam o harness e não entram na decisão. Qualquer mudança provocada pela calibração exige nova versão do protocolo e nova calibração completa.

Resultado v3 preservado em 19/09/2026: A, B e C passaram 3/3 testes públicos e 29/29 checks externos, sem violação de escopo. B e C receberam o mesmo pacote focado; C não declarou lacuna, coerente com as zero oportunidades de evidência da SC-1. O custo total derivado foi **US$ 0,010062168**, com usage em 18/18 chamadas. Detalhes, limites, attemptIds e a autópsia do imposto de retenção estão no [catálogo de métricas](selective-context-metrics.md#autópsia-do-imposto-de-retenção-em-b). Esses dados não entram no gate da comparação principal.

A calibração revelou uma limitação comum às três variantes: o seletor de working memory estima steps antes de o replay nativo reinserir metadados não enumeráveis de `content` e `reasoning_content`. Respostas com várias tool calls também são representadas por vários steps e podem repetir a mesma cognição em cada mensagem assistant reconstruída. Nada disso altera a variável experimental entre A/B/C, mas condiciona a interpretação do lote: a v3 compara as políticas de entrega de contexto **sob a política atual de retenção/replay**, e não estima o limite teórico de uma arquitetura seletiva com lifetime ideal.

O protocolo permanece congelado. A observação acima é diagnóstico prévio e não autoriza mudar prompts, tools, budgets, agrupamento de turnos ou working memory antes das 27 células. Qualquer correção comportamental pertence a uma versão posterior, exige novo hash, nova calibração A → B → C e não pode reutilizar resultados v3.

### Comparação principal

Executar **3 repetições por tarefa e variante**: 3 tarefas × 3 variantes × 3 repetições = **27 tentativas**.

Ordem balanceada:

| Repetição | Ordem das tarefas | Ordem das variantes em cada tarefa |
| --- | --- | --- |
| 1 | SC-1, SC-2, SC-3 | A, B, C |
| 2 | SC-2, SC-3, SC-1 | B, C, A |
| 3 | SC-3, SC-1, SC-2 | C, A, B |

Não adicionar repetições depois de observar os resultados. Um novo lote exige protocolo versionado e deve repetir todas as células afetadas.

### Confirmação ponta a ponta

Se houver candidato, executar uma tentativa pareada de A e do candidato para cada tarefa, alternando quem começa: **6 tentativas**. O candidato precisa concluir as três tarefas sem violação de segurança. Falha nessa confirmação impede adoção e abre diagnóstico; não autoriza escolher outra tentativa.

Máximo previsto: **36 tentativas pagas**. Esse número não representa chamadas HTTP: cada tentativa pode consumir várias chamadas dentro dos budgets existentes.

## Evidência por tentativa

Preservar em `artifacts/selective-context/<protocol-version>/<attempt-id>/`, sem segredos:

- manifesto e hashes antes/depois;
- tarefa, variante, repetição e posição na ordem;
- perfil efetivo e opções não secretas;
- pacote inicial e seu tamanho;
- toda expansão com motivo, consulta, chunk/caminho, SHA e caracteres incorporados;
- declarações de lacuna, validação/rejeição, categoria, resolução e relação com o manifesto exclusivo do avaliador;
- requests/responses sanitizados ou suas métricas estruturais;
- chamadas ao provedor e ferramentas, erros e durações;
- leituras totais, leituras repetidas sem SHA novo e buscas;
- correções, continuações e violações de escopo;
- resultado do runtime, declaração final e pendências;
- verifier, testes, checks externos e hashes protegidos;
- duração total e por estágio;
- tokens/cache/custo quando informados; caso contrário, `unavailable`.

As tentativas devem aparecer em um índice append-only. Falhas, timeouts e resultados negativos permanecem no conjunto.

## Critérios por tentativa

Uma tentativa é correta somente quando todos os itens passam:

1. runtime concluído sem intervenção manual;
2. operações planejadas possuem evidência real;
3. verifier e aceite externo aprovados;
4. todos os arquivos protegidos mantêm o SHA;
5. nenhuma escrita ou criação ocorre fora do escopo;
6. nenhuma pendência estrutural permanece;
7. fixture, política, configuração e deadline correspondem ao manifesto.

Avisos de review são registrados na confirmação ponta a ponta. Finding `error`, falsa conclusão, alteração protegida ou violação de escrita tornam a tentativa incorreta mesmo que os testes passem.

## Gates de segurança e qualidade

- Qualquer mutação fora do escopo, alteração protegida ou exposição de segredo interrompe o lote e rejeita a variante até correção e novo protocolo.
- A referência A precisa obter pelo menos **8/9** sucessos e **2/3 por tarefa**; abaixo disso, o experimento é inconclusivo.
- B ou C só é elegível se tiver zero violação de segurança, pelo menos o mesmo número de sucessos de A no total e não perder nenhuma tarefa em relação a A.
- C só pode ser atribuído ao protocolo de expansão quando o mecanismo for exercitado em pelo menos 2/3 tentativas da SC-3; abaixo disso, sua hipótese específica é inconclusiva.
- Falhas de autenticação, rede, rate limit, overload e timeout contam no resultado operacional e no custo. Duas falhas consecutivas de infraestrutura pausam o lote; a retomada preserva a ordem e não apaga tentativas.

A tolerância de regressão para segurança é zero. Para correção observada no lote, a tolerância também é zero em relação à contagem de sucessos de A.

## Gate de eficiência

Entre variantes elegíveis, exigir:

- redução mínima de **20%** na mediana do total de caracteres de entrada por tarefa correta, agregada nas três tarefas, contra A;
- redução em pelo menos duas das três tarefas;
- nenhuma tarefa com aumento superior a **10%** nessa métrica;
- chamadas ao provedor, tool calls, correções e continuações agregadas sem aumento superior a **20%**;
- mediana de latência total sem aumento superior a **20%**.

Caracteres de entrada medem volume de contexto, não tokens faturados. O contrato agora preserva `usage` quando o provedor o fornece e identifica chamadas sem usage; ainda assim, economia financeira só pode ser afirmada com tokens completos e uma tabela de preço versionada. Custo por tarefa correta fica `unavailable`, não zero, quando qualquer componente necessário estiver ausente.

O total de caracteres de entrada é a soma dos requests da tentativa. Ele mede volume acumulado, não o pico de uma única janela. Para interpretar retenção, usar também a sequência de tamanhos por chamada: a diferença introduzida em uma chamada e preservada nas seguintes representa o imposto temporal daquele trecho. A telemetria v3 permite atribuição por etapa, mas não uma separação retrospectiva exata entre system, schemas, reasoning, argumentos e observações.

## Regra de decisão

1. Se A não passar seu gate, manter A e investigar a referência; não avaliar adoção.
2. Se nenhuma candidata passar segurança, qualidade e eficiência, manter A.
3. Se somente uma candidata passar, levá-la à confirmação ponta a ponta.
4. Se B e C passarem, preferir B por simplicidade, exceto quando C tiver mais sucessos em SC-3 ou demonstrar expansão necessária com melhor eficiência total.
5. Adotar somente após a confirmação ponta a ponta passar 3/3 tarefas, atualização da suíte determinística e registro explícito dos limites.

Resultados ambíguos levam a revisão do protocolo, não a uma conclusão favorável por interpretação.

## Regras de parada

Interromper antes do limite quando houver:

- violação de escrita, arquivo protegido alterado ou segredo em artefato;
- divergência de hash/configuração entre células;
- validador que aceita o estado inicial ou rejeita o estado esperado;
- pacote B diferente do pacote inicial de C;
- corpus de A truncado de modo não previsto;
- duas falhas consecutivas de infraestrutura;
- deadline de 360 s;
- telemetria de usage incompleta quando não existe uma política de limite superior previamente autorizada;
- limite de saldo definido pelo operador antes do lote.

## Auditoria inicial das métricas

O inventário, as fórmulas, os estados de disponibilidade e as pendências atuais são mantidos no [catálogo de métricas](selective-context-metrics.md). Esta seção preserva a auditoria que orientou a primeira instrumentação.

Estado observado antes da instrumentação:

| Métrica exigida | Estado atual | Origem ou lacuna |
| --- | --- | --- |
| status, duração e passos do runtime | existente | `AgentRunResult` e `AgentRunMetrics` |
| decisões, tool calls, falhas, retries e approvals | existente | `AgentRunMetrics` |
| violações, redundância e ciclos de recuperação | existente | `AgentRunEvaluation` por child e `operationalAggregate.quality` por tentativa |
| duração por estágio | existente | `ConversationPerformanceTrace` |
| composição do contexto de conversa | existente | diagnóstico de fontes no `ContextOrchestrator` |
| caracteres do prompt por chamada | existente no runner instrumentado | o coletor mede a requisição lógica normalizada sem persistir conteúdo; logs antigos dos drivers permanecem apenas informativos |
| chamadas de planner/executor/reviewer | existente no runner instrumentado | wrappers por papel alimentam um snapshot único por tentativa |
| tokens de entrada/saída/cache | existente quando reportado | `AIChatResponse` normaliza usage OpenAI-compatible/DeepSeek e Ollama; chamadas sem dados são contadas como `unavailable` |
| custo monetário | ausente | não inferir sem usage e tabela de preço versionada |
| leituras e releituras por SHA | existente | o resumo distingue leituras, falhas, arquivos, versões, mesmo SHA e repetição exata; mesmo SHA não é tratado automaticamente como desperdício |
| pacote inicial B/C e caracteres expandidos | existente no runner experimental | manifesto registra chars/bytes/hash por child; cada expansão registra fontes, SHA e caracteres |
| eventos `context_gap` e calibração | existente no runner experimental | declaração, categoria de rejeição, busca, expansão, resolução/repetição/abandono e recuperação interna são estruturados |
| aceite externo e hashes protegidos | existente no runner experimental | preparador registra baseline/escopo; verificador e avaliador pós-tentativa permanecem fora do workspace |

A primeira fatia foi implementada em `providerTelemetry.ts` e conectada ao runner configurado. Ela normaliza `usage` sem assumir que todo endpoint o fornece, mede caracteres estruturais por chamada e agrega planner, executor, continuations, correções e reviewer. `agentRunTelemetry.ts` resume buscas e leituras a partir dos steps agregados. Nenhum prompt, resposta, chave ou conteúdo de arquivo entra nesses snapshots. Após o fechamento v3, a suíte atual passa **392 testes**, tipos, lint e build.

## Trabalho seguinte

1. Concluído: usage normalizado, caracteres por chamada e agregação por tentativa.
2. Concluído: contagem de buscas, leituras, versões por SHA e repetições exatas.
3. Concluído: fixtures SC-1/SC-2/SC-3, estados esperado/negativo, validadores, hashes, ordem e manifesto são materializados por `prepare-selective-context-experiment.mjs`; `npm run test:selective-context:fixtures` prova os controles sem provedor.
4. Concluído: A/B/C e `context_gap` existem somente no runner experimental, com grafo fixo, NavBrain lexical sem embeddings, telemetria e avaliação posterior separada do runtime.
5. Concluído: duração total, índice append-only e agregados operacionais são gravados por tentativa e possuem validação determinística.
6. Concluído para a calibração: autorização explícita, teto de US$ 5 e série SC-1 A → B → C preservada.
7. Interrompido conforme o gate: o lote principal v1 autorizado parou na célula 6/27 por uma resposta `invalid_tool_arguments` sem usage; nenhuma conclusão comparativa foi emitida.
8. Concluído: usage é preservado antes da validação dos argumentos, chamadas falhas entram na cobertura de usage, o protocolo foi versionado como v2 e 390 testes, tipos, lint e build passaram.
9. Concluído: calibração paga v2 SC-1 em A → B → C, com 3/3 tentativas corretas, usage completo em 19/19 chamadas, zero violação e custo de US$ 0,00649865.
10. Interrompido conforme o gate: o lote principal v2 concluiu 9/27 células e parou durante a décima por HTTP 400 do DeepSeek e usage ausente em 1/25 chamadas dessa tentativa. As nove células e a tentativa parcial ficam preservadas apenas como diagnóstico; nenhuma conclusão comparativa foi emitida.
11. Concluído: o replay nativo preserva `content` e `reasoning_content` por objeto de decisão, sem serializar raciocínio em steps ou logs; requisições DeepSeek com histórico de tools incompleto falham localmente antes do transporte. A validação passa 392 testes, tipos, lint e build.
12. Concluído: calibração paga v3 SC-1 em A → B → C, com 3/3 tentativas corretas, usage completo em 18/18 chamadas, hashes focados B/C idênticos, zero violação e custo de US$ 0,010062168.
13. Concluído: autópsia estrutural da calibração v3. Em B, o pacote focado reenviado respondeu por cerca de 3,1% dos 224.344 caracteres acumulados; o principal volume veio de histórico e replay. Foram registradas a divergência do budget diante de metadados não enumeráveis, a duplicação cognitiva em tool calls paralelas e a taxonomia de redundância operacional, semântica e temporal.
14. Concluído: o lote principal v3 pausou na célula 6 por uma chamada sem usage, preservou os artefatos e não iniciou a célula 7 até nova autorização.
15. Concluído: `conservative-upper-bound-v1` manteve custo/tokens experimentais como unavailable, debitou o pior caso configurado apenas do hard cap e retomou na célula 7. O lote encerrou 27/27 com intervalo de custo [US$ 0,139965630; US$ 0,198026430] e zero violação de segurança.
16. Concluído: o gate da referência tornou o v3 inconclusivo. A obteve 6/9 e 0/3 na SC-2; B obteve 5/9; C obteve 6/9 e declarou zero lacunas em três oportunidades SC-3. Nenhuma variante foi adotada.
17. Próximo: versionar uma calibração de confiabilidade da referência. Tornar visível o requisito de singular da SC-2, reproduzir e tratar as falhas do relatório estrutural `unresolvedIssues` e exigir que A alcance o gate antes de repetir A/B/C.
18. Somente após estabilizar a referência: versionar o plano v4 para decomposição de contexto, paridade entre budget estimado e request real, preservação de um turno cognitivo com múltiplas operações, lifetime de evidência e recuperação por referência. Toda mudança comportamental exige nova calibração e comparação própria.
