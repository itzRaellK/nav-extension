# Parecer geral do Nav — 2026-10-22

Status: diagnostic
Updated: 2026-10-22

## Propósito

Este documento é um parecer completo sobre o estado do repositório depois do C1.20. Ele cobre os gates de build, os testes e sua progressão, a cobertura, o benchmark C1 do começo ao fim, os erros encontrados, a janela de contexto, a estrutura do código, a documentação, as dependências e o processo de trabalho. Ele substitui o [health check de 2026-10-20](nav-health-check-2026-10-20.md) como retrato mais recente, sem invalidá-lo, e foi tirado sobre `main` em `4f9ade1`, com a restauração dos docs descrita abaixo.

## Resumo

| Área | Estado | Comentário curto |
| --- | --- | --- |
| Build, tipos, lint | verde | sem regressão desde 20/10 |
| Testes | verde, **741 passando**, 0 falhando | +23 desde 20/10 |
| Cobertura | média; **71,7% das linhas do projeto** | o número reportado pela ferramenta (82,5%) está inflado por `node_modules` |
| Agente (benchmark C1) | forte nas 3 tarefas atuais | DeepSeek e GLM verificam 100% nas últimas rodadas de cada tarefa |
| Janela de contexto | corrigida e coberta por testes | deixou de ser gargalo; o tamanho do prompt é limitado por tetos fixos |
| Documentação | 73 docs, 0 links quebrados | 3 docs estavam corrompidos pelo commit do C1.20; restaurados neste parecer |
| Dependências | 0 vulnerabilidades em produção | 7 altas só em ferramentas de empacotamento |
| Processo | produtivo, mas sem critério de parada até hoje | critério de saída do C1 registrado neste parecer |

**Veredito:** o projeto está em bom estado e o C1 avançou de verdade. Saiu de 9/30 tarefas verificadas para 100% nas rodadas mais recentes, e boa parte do ganho veio de bugs do próprio produto que o benchmark encontrou. O risco agora é outro: seguir otimizando as mesmas 3 tarefas pequenas. A próxima rodada (C1.21) deve ser a última nessas tarefas, com a regra de saída já registrada no [plano](../product/post-foundation-attack-plan.md#7-experimental-evaluation-program) (item 15j).

## Gates mecânicos

| Gate | 2026-10-20 | 2026-10-22 |
| --- | --- | --- |
| `npm run check-types` | pass | pass |
| `npm run lint` | pass | pass |
| `node esbuild.js --production` | pass, 913 KB | pass, **922 KB** |
| Testes (`vscode-test`) | 718 passando | **741 passando**, 0 falhando, ~60 s com cobertura |
| `.only` nos testes | nenhum | nenhum |
| `TODO`/`FIXME`/`HACK` fora de testes | nenhum | nenhum |

O ruído conhecido continua benigno: o aviso `DEP0169 url.parse()` vem do host do VS Code, e `consumer failed` é o log esperado de um teste que injeta falha.

## Testes e sua progressão

Testes declarados (`test(`/`it(`) no último commit de cada dia, e testes executados quando registrados nos docs. O número executado é maior que o declarado porque há testes parametrizados.

| Data | Commits acumulados | Arquivos de teste | Declarados | Executados (registro) |
| --- | --- | --- | --- | --- |
| 2026-08-21 | 7 | 12 | 60 | — |
| 2026-08-27 | 23 | 36 | 284 | — |
| 2026-09-18 | 26 | 38 | 324 | — |
| 2026-09-20 | 28 | 56 | 424 | — |
| 2026-09-22 | 69 | 85 | 530 | — |
| 2026-09-24 | 118 | 96 | 593 | 640 |
| 2026-10-19 | 134 | 101 | 646 | 667 → 683 |
| 2026-10-20 | 150 | 103 | 669 | 718 |
| **2026-10-22** | 163 | **107** | **692** | **741** |

Leitura: a suíte cresce junto com cada mudança de comportamento. Todo fix de C1.12 a C1.20 tem teste de regressão, e o bug do `$` tem testes para cada padrão (`src/test/workspaceExactEdits.test.ts`). De 25/09 a 18/10 o código ficou parado: nenhum teste novo, só dependências.

## Cobertura

`npx vscode-test --coverage` reporta 82,5% de linhas, mas o total **inclui 150 arquivos de `node_modules`**, a maior parte do SDK `openai` (~78 mil linhas a 94,7%). Considerando só `src/` (sem testes), o número real é:

| Métrica (só projeto) | Valor |
| --- | --- |
| Linhas | **71,7%** de 44,5 mil |
| Funções | 73,7% |

O health check de 20/10 reportou 75,5% pelo mesmo comando; o total provavelmente tinha a mesma inflação. Daqui em diante, compare só números do projeto.

| Domínio | Linhas | Cobertura |
| --- | --- | --- |
| `core/agent` (sem tools) | 14,1k | 89,0% |
| `core/agent/tools` | 5,4k | 66,6% |
| `core/projectMemory` | 0,6k | 87,7% |
| `core/shadow` | 1,1k | 83,0% |
| `providers` | 1,6k | 79,5% |
| `core/navBrain` | 2,7k | 74,5% |
| `core/context` | 1,3k | 51,6% |
| `core/dev` (harness) | 4,2k | 27,8% |
| `commands` | 2,0k | 14,4% |
| `ui` | 9,5k | 77,0% (inflado: scripts e estilos são templates de string) |

As recomendações de cobertura de 20/10 **não foram feitas**: `workspaceReadTools.ts` está em 31,1% (a ferramenta mais usada pelo agente), `contextCondenser.ts` em 26,1%, `navBrainEmbeddings.ts` em 14,5% e `navBrainSemanticSearch.ts` em 20,0%. `chatViewProvider.ts` (2,1k linhas, 14,9%) e `modelCommands.ts` (1,1k, 8,3%) seguem praticamente sem teste.

## Benchmark C1: do começo até aqui

Volume total das execuções de tarefa completa (`artifacts/agent-c1-full-task-pilot/`, 25 relatórios): **272 células, 161 verificadas, 3.982 chamadas de provedor, 24,0 M tokens e 14,9 horas de células**.

| Gate | Data | O que mediu | Resultado |
| --- | --- | --- | --- |
| C1.10 | 19/10 | linha de base, 3 tarefas × 2 provedores × 5 | **9/30** (DeepSeek 6/15, GLM 3/15) |
| C1.11 | 20/10 | GLM `reasoning_effort` default vs low | 11/15 vs 1/15; rejeitado como alavanca de custo |
| C1.12 | 20/10 | guards de disciplina, DeepSeek | 6/15 → 8/15 |
| C1.12b | 20/10 | guard de parada prematura, DeepSeek | **28/30** |
| C1.13 | 20/10 | backoff de rede, falhas injetadas | 13/15 vs 0/15 |
| C1.14 / 14b | 20/10 | GLM com tudo ligado | 9/15; contrato/consumidor 0/5 mesmo com 30 min |
| C1.15 | 21/10 | trajetória por passo | GLM relendo arquivos sem aplicar o plano |
| C1.16 | 21/10 | orientação de change set parado | 1/3 → 3/3 |
| C1.17 | 21/10 | **janela de contexto 8k vs resolvida** | 0/3 vs 2/3; **bug do produto** |
| C1.18 | 21/10 | orçamento de verificação pós-edição | GLM **11/12** na matriz toda |
| C1.19 | 21/10 | edições escritas como texto | GLM **18/18**; DeepSeek 10/12 |
| C1.20 | 21/10 | **bug do `$` no patch** | DeepSeek preço 3/6, 4/6 → **6/6**; **bug do produto** |

Estado mais recente por provedor e tarefa:

| Tarefa | DeepSeek `deepseek-v4-flash` | GLM `glm-5.3-flash` |
| --- | --- | --- |
| `local-edit-cart-count` | 4/4 (C1.19), mediana 15-17 s | 6/6 (C1.19), mediana 137-175 s |
| `contract-consumer-mfa` | 4/4 (C1.19), mediana 21-30 s | 6/6 (C1.19), mediana ~360 s |
| `test-fail-correction-price` | 6/6 (C1.20, pós-fix), mediana 17 s | 6/6 (C1.19, ainda com o bug do `$`), mediana ~300 s |

Tokens conhecidos por tarefa verificada (custo), antes e agora:

| Tarefa × provedor | C1.10 | Agora |
| --- | --- | --- |
| DeepSeek preço | 203k (1/5) | **35k** (6/6) |
| GLM contrato/consumidor | 612k (1/5) | **130-150k** (6/6) |
| DeepSeek edição local | 31k | 30-35k (estável) |
| GLM edição local | 84k | 55-80k |

### O que esses números provam e o que não provam

- **Provam** que o runtime ficou muito mais confiável nas 3 tarefas e que várias falhas atribuídas aos modelos eram do Nav. Três bugs reais saíram do benchmark: janela de 8k para modelos de nuvem (C1.17), orçamento de verificação que reprovava edições corretas (C1.18) e `$` expandido no patch (C1.20).
- **Não provam** confiabilidade geral. São 3 tarefas pequenas e as últimas rodadas usaram 2-6 repetições por célula. A variância é grande: GLM edição local foi 2/5 em C1.10 e 5/5 em C1.14, sem mudança relevante no meio.
- **Nenhuma rodada mediu os dois provedores com todos os fixes ao mesmo tempo.** Os números do GLM no preço são de antes do fix do `$`; os do DeepSeek no preço são de depois, mas só nessa tarefa. É isso que o C1.21 resolve.
- O GLM é **10-20× mais lento** que o DeepSeek por tarefa (minutos contra segundos). Esse é o gargalo de latência que continua de pé, e não é de corretude.

## Erros e falhas

### Bugs do produto achados pelo benchmark (todos corrigidos, com teste)

1. Janela de contexto de 8.192 tokens como padrão para modelos de nuvem sem `contextWindow` (C1.17).
2. Chamadas de status, diff e diagnóstico antes da edição consumindo o orçamento de verificação e reprovando runs corretas (C1.18).
3. `applyExactTextEdits` usando `String.replace` com string, o que expande `$$`, `$&`, `` $` ``, `$'` e `$1` (C1.20). Afetava qualquer edição com template literal, shell, PHP, regex ou preço.
4. Guard de parada prematura empurrando o agente a aplicar uma edição que o usuário tinha negado (achado no health check de 20/10).

Varredura deste parecer: nenhum outro `.replace` em `src/` recebe uma string de substituição dinâmica. Todos usam literal fixo, função (`browserTools.ts`) ou a API `WorkspaceEdit` do VS Code. O padrão do C1.20 não se repete no produto.

### Falhas do lado do modelo ainda abertas

- **Vazamento de markup DSML do DeepSeek em nomes de ferramenta** (C1.19): o runtime se recuperou, mas o adapter deveria normalizar ou rejeitar esses nomes. Visto uma vez.
- **Loops de patch na fase de correção** (C1.12b/C1.19): ao menos parte era o bug do `$`. Se não reaparecerem no C1.21, a hipótese pode ser fechada.
- **Latência do GLM** em tarefas de vários arquivos: candidato (b) do plano.

### Falhas do harness (resolvidas)

O launcher reusava uma janela de desenvolvimento aberta e misturava builds (C1.16/C1.17). Isso foi resolvido com o heartbeat e o encerramento pelo PID (item 15g).

## Janela de contexto

- **Resolução** (`src/core/modelContextWindow.ts`, 100% coberto): valor do perfil → família conhecida (`glm-5.3` = 1.048.576) → 131.072 para nuvem desconhecida → 8.192 para local (Ollama ou host local).
- **Perfis atuais:** o DeepSeek vem do perfil (64.000); o GLM, da família conhecida (1.048.576).
- **Caminho de produção:** `chatViewProvider.ts` passa a janela resolvida ao runner (`promptBudget`), às subtarefas e às decisões de exploração e evidência do repositório. Os `?? 8_192` que restam em `agentConversationRunner.ts`, `agentSubtaskBudget.ts`, `agentTaskGraphBuilder.ts` e `agentWorkingMemory.ts` só valem quando nenhum orçamento é passado, o que no fluxo do chat não acontece. Ainda assim são uma armadilha para novos chamadores, e vale centralizá-los em `LOCAL_DEFAULT_CONTEXT_WINDOW`.
- **Efeito prático:** acima de ~32k tokens, o tamanho do prompt passa a ser definido por **tetos fixos** em `createAgentPromptBudget` (histórico ≤ 18k caracteres, observações ≤ 10k, contexto inicial ≤ 10k) e pela repetição nativa da conversa, não pela janela. O maior input por chamada observado depois do fix foi ~37,5k tokens (GLM, C1.18), longe de 1M. A janela grande muda só o orçamento de passos (28) e libera a exploração read-only.
- **Observação:** em C1.14b, com a janela de 8k, houve chamadas de 58-64k tokens de input. O orçamento controla o formato do prompt do working memory, não é um teto do tamanho da requisição. Isso não é um bug, mas o nome `contextWindow` sugere mais garantia do que existe.

## Estrutura do código

- ~45k linhas de produção em 132 arquivos e ~43k linhas de teste em 107 arquivos.
- Maiores arquivos: `core/dev/projectionSmokeAutoRun.ts` 3.574 (era 3,4k), `ui/scripts/chatInputScript.ts` 2.830, `core/agent/agentRuntime.ts` 2.669 (93% coberto), `ui/styles/chatStyles.ts` 2.218 e `ui/chatViewProvider.ts` 2.085.
- **O harness de desenvolvimento continua no bundle de produção.** `extension.ts` importa `projectionSmokeAutoRun`, e `core/dev` soma 4,2k linhas. É inerte para usuários, mas cresce a cada C1.x. Era a recomendação 3 de 20/10 e não foi feita.
- `package.json` tem 17 scripts `test:agent:c1-*`, um por experimento. Os que já estão fechados podem virar flags de um script só.

## Documentação

- 73 arquivos Markdown no projeto, **0 links relativos quebrados**.
- **Incidente corrigido neste parecer.** O commit `8c3cf06` (registro do C1.20) foi corrompido pelo mesmo tipo de bug que documentava. O texto inserido continha `$&`, `` $` `` e `$'`, e a edição foi feita com substituição de string em JavaScript. Resultado: o arquivo inteiro foi duplicado dentro de `post-foundation-attack-plan.md` (+500 linhas), `docs/README.md` (+89) e `CHANGELOG.md` (+129). Os três foram restaurados a partir de `d4b03f5`, com o texto pretendido inserido literalmente. A ferramenta de edição do Claude Code foi testada e insere `$` literalmente; a origem foi outra ferramenta ou script da sessão anterior, não identificada. **Regra prática:** não editar docs com `.replace` de JS sem usar uma função como substituição.
- O cabeçalho `Updated:` de `docs/README.md` e do plano segue 2026-10-19, apesar das atualizações de 20 e 21/10.

## Dependências, git e artefatos

- `npm audit --omit=dev`: 0 vulnerabilidades. `npm audit` completo: 7 altas, todas na cadeia do `@vscode/vsce` (ferramenta de empacotamento). Eram 6 em 20/10.
- Desatualizados relevantes: `openai` 7.5.0 → 7.42.0 (o SDK que mais pesa no bundle), `@types/vscode` 1.125 → 1.140 e `eslint` 10.8 → 10.13. TypeScript 7 e vsce 4 são majors; não há urgência.
- `main` igual a `origin/main` pelo último fetch conhecido (o fetch deste parecer falhou por falta de rede).
- O branch `ui/minimal-chat` continua existindo localmente e no `origin`, já incorporado ao `main`. Era a recomendação 4 de 20/10.
- `debug.log` (log de crash do Chromium, 390 bytes, de setembro) está **versionado**; deveria ir para o `.gitignore`.
- `artifacts/`: 559 MB, sendo 491 MB de `agent-diagnostics`. Ignorado pelo git, só ocupa disco.

## Processo: estamos andando em círculo?

Não, mas estávamos perto disso. Foram 11 ciclos (C1.10 a C1.20) em 3 dias, com 38 commits: 12 de documentação e 8 de correção. Quase todo ciclo achou algo real, e os números mostram progresso monotônico. O problema é estrutural:

1. Todo relatório terminava com "próximos candidatos" e não existia regra de saída, então sempre haveria um C1.x seguinte.
2. Os critérios de aprovação do C1 no plano já foram atendidos várias vezes ("nomear um gargalo"), menos um: o de 5 classes de tarefa versionadas, porque as tarefas completas são só 3.
3. Otimizar mais em cima de 3 fixtures pequenas tende a overfitting: o próximo ganho medido ali diz pouco sobre tarefas reais.

**Feito neste parecer:** a regra de saída foi registrada no plano (item 15j). O C1.21 roda os dois provedores, nas 3 tarefas, com 5 repetições. Se cada provedor verificar ≥ 90% e não aparecer bug novo do produto, o C1 fecha nessas tarefas e o item 16 escolhe entre tarefas mais difíceis (`distant_bug`, `multi_file_change`) e voltar para release ou UX.

## Recomendações, em ordem

1. **Rodar o C1.21** com a regra de saída e aplicar a decisão sem abrir um C1.22 nas mesmas tarefas.
2. **Tirar o harness de desenvolvimento do bundle de produção** antes de ele crescer mais (import dinâmico ou entrypoint separado no esbuild).
3. **Medir a cobertura só do projeto** (excluir `node_modules` na config do `vscode-test`) e cobrir `workspaceReadTools.ts` e `contextCondenser.ts`.
4. **Normalizar nomes de ferramenta com markup DSML** no adapter do DeepSeek, se reaparecer no C1.21.
5. **Faxina:** apagar o branch `ui/minimal-chat`, ignorar e remover `debug.log`, atualizar os cabeçalhos `Updated:` e centralizar os `?? 8_192` residuais.

### Andamento (mesmo dia)

- 1: feito. C1.21 verificou 30/30 e fechou o C1; o C2 (tarefas mais difíceis) verificou 19/20 e também fechou. Ver os relatórios do [C1.21](c1-21-final-baseline-report-2026-10-22.md) e do [C2](c2-harder-task-ladder-report-2026-10-22.md).
- 2: feito. O harness é um bundle separado (`dist/devHarness.js`), gerado só no build de desenvolvimento, carregado só em `ExtensionMode.Development` e excluído do VSIX. O bundle de produção caiu de 922 KB para 861 KB, sem nenhuma string do harness.
- 3: medição feita, testes novos pendentes. `npm run test:coverage` roda a suíte com cobertura e `scripts/test/summarize-coverage.mjs` reporta só `src/`, somando como não cobertos os arquivos que nenhum teste carrega e ignorando arquivos só de tipos. Resultado: **70,5% das linhas do projeto**. O harness agora aparece com 0%, porque saiu do bundle carregado pelos testes. Os testes de `workspaceReadTools.ts` e `contextCondenser.ts` continuam pendentes.
- 4: não reapareceu no C1.21 nem no C2; nada a fazer.
- 5: feito. O branch foi apagado local e remotamente (sem commits fora do `main`), `debug.log` saiu do git e `*.log` está no `.gitignore`, os cabeçalhos foram atualizados e os seis fallbacks usam `LOCAL_DEFAULT_CONTEXT_WINDOW`; os limites de faixa `<= 8_192` ficaram como estão.

## Como repetir

```bash
npm run check-types && npm run lint && node esbuild.js --production
npm run compile-tests && npm run compile
npx vscode-test --coverage --coverage-reporter text-summary --coverage-reporter json-summary --coverage-output <dir>
npm audit --omit=dev && npm audit && npm outdated
```

A cobertura por domínio, a agregação dos 25 relatórios C1, a contagem de testes por dia e as checagens de links e contratos foram feitas com scripts Node avulsos sobre `coverage-summary.json`, `artifacts/agent-c1-full-task-pilot/*.json`, `git grep` por commit e `**/*.md`. Esses scripts não fazem parte do repositório.
