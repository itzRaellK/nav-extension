Sim — e a autópsia trouxe um achado bem mais interessante que “B fez mais buscas”:

> Os 224.344 caracteres de B vieram principalmente da retenção e do reenvio do histórico, especialmente do raciocínio do DeepSeek. Os resultados brutos de leitura e busca foram relativamente pequenos.

## Primeiro: o que os 224.344 representam

Não é o tamanho máximo de um prompt. É a soma dos sete requests enviados ao provider:

|   Chamada | Mensagens |     Request | Resposta anterior conduziu a |
| --------: | --------: | ----------: | ---------------------------- |
|         1 |         2 |       8.454 | duas leituras                |
|         2 |         6 |      11.968 | duas leituras                |
|         3 |        10 |      15.686 | duas buscas                  |
|         4 |        14 |      30.507 | planejamento                 |
|         5 |        16 |      49.267 | aplicação do patch           |
|         6 |        18 |      53.539 | releitura final              |
|         7 |        20 |      54.923 | resposta final               |
| **Total** |           | **224.344** |                              |

Portanto, é mais correto pensar nessa métrica como uma área de contexto acumulada:

```text
tamanho da evidência
×
quantidade de chamadas em que permaneceu ativa
```

Uma evidência de 10 mil caracteres mantida por cinco inferências custa aproximadamente 50 mil “caracteres-chamada”, mesmo tendo sido recuperada uma única vez.

Os números completos estão no [resumo da tentativa B](C:/Dev/Developer/nav-extension/artifacts/selective-context/v3/main-r1-02-sc-1-B-2026-09-19T21-47-35-567Z/experiment-summary.json:492).

## De onde veio o total

Conseguimos fazer uma atribuição exata por etapa, embora ainda não uma separação exata entre texto do assistant, argumentos da ferramenta e observação:

| Componente acumulado                              |  Caracteres |  Parcela |
| ------------------------------------------------- | ----------: | -------: |
| Base inicial de 8.454 reenviada 7×                |      59.178 |    26,4% |
| Histórico introduzido pelo 1º lote de leituras    |      21.084 |     9,4% |
| Histórico introduzido pelo 2º lote de leituras    |      18.590 |     8,3% |
| Histórico introduzido pelas duas buscas           |      59.284 |    26,4% |
| Planejamento, observação e novo schema de escrita |      56.280 |    25,1% |
| Aplicação do patch                                |       8.544 |     3,8% |
| Releitura final                                   |       1.384 |     0,6% |
| **Total**                                         | **224.344** | **100%** |

A base inicial contém system prompt, objetivo, pacote focado, cinco schemas de ferramentas e envelope JSON.

Dentro dela, o pacote focado tem somente 1.002 caracteres. Mesmo reenviado sete vezes, ele responde por aproximadamente 7.014 caracteres, ou apenas 3,1% do total. Portanto:

```text
pacote seletivo de B       ≈ 3,1%
base/instruções/schemas    ≈ 23,3%
histórico acumulado        ≈ 73,6%
```

Essa é a resposta mais importante: o pacote seletivo não foi o vilão. O crescimento aconteceu depois.

## O multiplicador escondido: raciocínio do DeepSeek

B produziu:

- 27.303 caracteres de respostas;
- 6.765 tokens de saída;
- 5.326 tokens de raciocínio;
- apenas 3.150 caracteres brutos de observações de leitura/busca.

Ou seja, 78,7% dos tokens de saída foram raciocínio. Esse raciocínio precisa ser devolvido ao DeepSeek nas chamadas seguintes para preservar a conversa em thinking mode.

Há ainda um multiplicador: quando uma resposta contém duas tool calls, o runtime representa cada ferramenta como um passo separado e associa o mesmo raciocínio às duas. Isso é coberto explicitamente pelo [teste de chamadas paralelas](C:/Dev/Developer/nav-extension/src/test/agentRuntime.test.ts:1169).

O efeito aparece quase perfeitamente nos números:

```text
Resposta da chamada 3: 6.754 caracteres
Duas buscas na mesma resposta

2 × 6.754 = 13.508

Crescimento do request seguinte:
30.507 - 15.686 = 14.821
```

Os aproximadamente 1.313 caracteres restantes são tool calls, observações das buscas e envelope. Portanto, o salto de 15,7 mil para 30,5 mil não foi causado principalmente pelo conteúdo encontrado nas buscas: foi causado pelo raciocínio associado a elas sendo incorporado duas vezes ao histórico.

Depois veio uma resposta de planejamento com 13.256 caracteres. Retida nas três chamadas restantes, ela sozinha explica grande parte dos 56.280 caracteres atribuídos à etapa de planejamento.

## Há uma lacuna concreta no budget de memória

O replay nativo guarda `assistantContent` e `reasoningContent` como metadados não enumeráveis em [nativeAgentTurnDriver.ts](C:/Dev/Developer/nav-extension/src/core/agent/nativeAgentTurnDriver.ts:130).

A seleção da memória, porém, estima cada passo usando `JSON.stringify` em [agentWorkingMemory.ts](C:/Dev/Developer/nav-extension/src/core/agent/agentWorkingMemory.ts:161). Como os metadados são não enumeráveis, eles não entram nessa estimativa.

A sequência atual é:

```text
1. calcula quais steps cabem no limite de histórico
   └─ reasoning/content invisíveis ao cálculo

2. seleciona os steps

3. appendNativeStep reinsere reasoning/content
   └─ prompt real cresce depois da seleção
```

O contador final de prompt consegue enxergar o raciocínio, mas nesse momento a seleção já aconteceu. Isso significa que o limite de 18 mil caracteres de histórico pode ser ultrapassado pelo replay transitório.

Na tentativa B, a última chamada tinha 20 mensagens:

```text
2 mensagens fixas
+
9 pares assistant/tool
```

Isso mostra que os nove passos ainda estavam ativos. Não houve compactação de passos antigos em receipts.

Portanto, temos uma lacuna arquitetural objetiva: a memória limitada considera ferramentas e observações enumeráveis, mas não considera integralmente o conteúdo nativo que será reanexado depois.

## Receipts não foram responsáveis

Nesta SC-1 existe somente um child raiz:

- não havia receipt de dependência entrando no child;
- o receipt presente no resumo foi produzido depois da execução;
- nenhum passo foi omitido para gerar receipt compacto de working memory;
- não houve `context_gap` nem expansão.

A contribuição de receipts e expansões para esses 224 mil foi, na prática, zero.

## A investigação de B também teve redundância semântica

O pacote focado já continha o `index.html` completo e uma referência a `src/app.js`, como mostra o [contexto inicial preservado](C:/Dev/Developer/nav-extension/artifacts/selective-context/v3/main-r1-02-sc-1-B-2026-09-19T21-47-35-567Z/initial-context/edit-counter-markup.txt:1).

Mesmo assim, B:

1. leu `index.html`;
2. leu `src/app.js`;
3. leu o teste;
4. leu `package.json`;
5. buscou `carrinho`;
6. buscou `cart-count`;
7. planejou;
8. alterou;
9. releu `index.html`.

A releitura inicial do `index.html` é parcialmente induzida pela regra do runtime de confirmar arquivos reais antes de tratá-los como evidência atual. Portanto, ela não é simplesmente um erro do modelo.

Mas a métrica atual deu eficiência 100 porque não houve uma chamada de ferramenta exatamente repetida. Ela não detecta que uma leitura reproduziu evidência já presente no pacote inicial. Temos, então, outra distinção útil:

```text
redundância operacional
= mesma ferramenta/mesmo SHA repetido

redundância semântica
= recuperar novamente informação já disponível
  por outro canal
```

O Nav mede bem a primeira, mas ainda não a segunda.

## O que podemos concluir sobre A/B/C

B e C receberam os mesmos 1.002 caracteres iniciais. C não usou `context_gap`. Mesmo assim:

| Variante | Entrada |        Saída | Raciocínio | Observações recuperadas |
| -------- | ------: | -----------: | ---------: | ----------------------: |
| A        |  93.690 | 1.247 tokens |        270 |             2.747 chars |
| B        | 224.344 | 6.765 tokens |      5.326 |             3.150 chars |
| C        | 113.086 | 1.887 tokens |        746 |             2.179 chars |

Logo, a diferença B×C nessa calibração parece vir muito mais da trajetória estocástica — B raciocinou e investigou muito mais — do que de uma grande diferença no conteúdo inicialmente entregue.

O resultado de B é real: foi esse o custo operacional da execução. Mas ainda não podemos dizer que “a política B causa 224 mil caracteres”. As repetições balanceadas existem justamente para separar política de variação da trajetória.

Também vale notar que 74,4% dos tokens de entrada de B foram cache hits. Isso reduz parte do custo monetário, mas não remove o contexto da atenção do modelo. Portanto precisamos separar:

```text
custo de cobrança
custo computacional
volume de atenção
risco de context rot
```

## Como as referências externas se encaixam

A análise sobre o Cursor confere. Eles movem resultados extensos para arquivos recuperáveis e reportam 46,9% de redução nos tokens totais especificamente nas execuções que utilizaram MCP, com alta variação. Não é uma redução geral de 46,9% em todo o agente. [Cursor — Dynamic Context Discovery](https://prod.cursor.com/blog/dynamic-context-discovery)

A orientação da Anthropic também é diretamente aplicável: referências leves, carregamento just-in-time, ferramentas enxutas e contexto informativo, mas apertado. Eles mencionam explicitamente paths, queries armazenadas e links como identificadores recuperáveis. [Anthropic — Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

Há uma correção importante sobre o FastContext: o artigo foi retirado do arXiv por questões de propriedade intelectual. O resumo ainda declara até 60% de redução e melhora de até 5,5%, mas não há PDF disponível na versão atual. Eu não o trataria nem mesmo como preprint ativo; no máximo, como uma hipótese arquitetural divulgada pelos autores. [arXiv — FastContext, withdrawn](https://arxiv.org/abs/2606.14066)

O Paritok-4B está ativo, mas é um preprint muito recente. Seus números — compressão para 25,7% e retenção de 86,5% da qualidade single-shot — conferem. É relevante porque mira exatamente o reenvio de leituras e outputs em trajetórias de coding agents, mas os 13,5% de qualidade não preservada também são um alerta contra compressão automática indiscriminada. [arXiv — Paritok-4B](https://arxiv.org/abs/2608.24188)

O _Lost in the Middle_ foi aceito na TACL e sustenta bem o princípio geral: informação no meio de contextos extensos pode ser usada pior que informação no início ou no fim. Não demonstra especificamente qual estratégia de retenção o Nav deve adotar. [arXiv — Lost in the Middle](https://arxiv.org/abs/2307.03172)

A alegação sobre o Codex também confere: a OpenAI reporta 13,3%→38,3% no ARC-AGI-3 com retenção de raciocínio e compactação, reduzindo a saída para um sexto. É forte evidência de que o harness importa, embora não seja um benchmark de coding agents. [OpenAI Developers — Codex como plataforma](https://developers.openai.com/pt-BR/blog/codex-as-a-platform)

Usei a skill OpenAI Docs para validar especificamente essa última afirmação na fonte oficial.

## Minha leitura para o plano

Eu manteria as 27 tentativas v3 congeladas, como vocês propuseram. Mas interpretaria o resultado como:

> comparação entre A/B/C dentro da atual política de replay e retenção do Nav

e não como uma comparação pura do seletor de contexto.

Depois do lote, eu colocaria a v4 nesta ordem:

1. Contabilizar `assistant content` e `reasoning content` antes da seleção da working memory.
2. Preservar uma resposta com tool calls paralelas como um único turno assistant, evitando duplicar raciocínio por ferramenta.
3. Medir separadamente caracteres únicos e caracteres reenviados.
4. Medir redundância entre pacote inicial e conteúdo recuperado.
5. Introduzir lifetime de evidência: por quantas chamadas cada trecho ficou ativo.
6. Só então experimentar outputs grandes por referência/artifact.
7. Avaliar explorador especializado apenas se exploração continuar sendo a fonte dominante depois do replay ser corrigido.

A ideia central que emerge é exatamente a que você levantou:

```text
Não basta selecionar o que entra.

Precisamos decidir:
- quando entra;
- por que entra;
- em quantas decisões continua relevante;
- quando sai;
- e como pode ser recuperado novamente.
```

Hoje, a autópsia sugere que o maior imposto de B não foi “achar contexto”. Foi deixar o raciocínio da busca permanecer e se multiplicar no contexto ativo. Nenhum arquivo foi alterado nesta análise.
