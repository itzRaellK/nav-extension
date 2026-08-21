# Diagnóstico de desempenho do pipeline de contexto

Data da medição: 2026-08-21.

Este documento registra medições locais e o ciclo de vida observado do pipeline `mensagem -> NavBrain -> condensador -> modelo principal`. Ele é um diagnóstico pontual do ambiente medido, não um benchmark universal dos modelos.

## Ambiente

- GPU: NVIDIA GeForce RTX 3050 com 6 GB de VRAM.
- Runtime local: Ollama.
- Embedding: `nomic-embed-text`.
- Condensador configurado durante o diagnóstico: `qwen2.5-coder:7b`.
- Requisição comparativa: aproximadamente 200 tokens de entrada, temperatura `0.3`, `think: false`, sem streaming e saída limitada a 512 tokens.
- O contrato exigiu JSON estruturado com `currentGoal` preenchido.

## Resultados

| Modelo ou etapa    | Primeira execução | Execução quente |        Throughput observado | Validação estrutural                                  |
| ------------------ | ----------------: | --------------: | --------------------------: | ----------------------------------------------------- |
| `nomic-embed-text` |            8,82 s |       73-106 ms |                         n/a | vetor 768d                                            |
| `gemma4:e2b`       |           16,37 s |     1,61-1,76 s |    aproximadamente 70 tok/s | 3/3 JSONs válidos com objetivo                        |
| `qwen2.5-coder:7b` |           32,53 s |     23,8-29,1 s | aproximadamente 12-13 tok/s | 2/2 JSONs válidos com objetivo                        |
| `llama3.1:8b`      |           77,63 s |         49,86 s |   aproximadamente 6,3 tok/s | não avaliado                                          |
| `deepseek-r1:8b`   |      inconclusivo |    inconclusivo |                         n/a | duas rodadas interrompidas após aproximadamente 3 min |

Durante a medição, `gemma4:e2b` ocupou aproximadamente 1,8 GB e executou integralmente na GPU. `qwen2.5-coder:7b` ocupou aproximadamente 6,8 GB e foi dividido em 61% GPU e 39% CPU, pois ultrapassou a VRAM disponível. Essa diferença explica grande parte da latência observada neste hardware.

## Leitura do pipeline atual

Cada mensagem do usuário percorre hoje, de forma sequencial:

```text
mensagem
  -> roteamento
  -> carregamento do índice e vetores do NavBrain
  -> embedding da consulta
  -> busca semântica
  -> inferência do condensador
  -> inferência do modelo principal
  -> resposta completa no webview
```

Com o condensador ativo, existem duas inferências de LLM antes de a resposta aparecer. Como os providers atuais usam `stream: false`, o usuário não recebe tokens progressivamente.

O cold start do embedding medido foi relevante, mas as consultas quentes ficaram abaixo de 110 ms. O maior gargalo reproduzido foi o Qwen 7B como condensador. A Gemma E2B apresentou o melhor equilíbrio local entre latência, ocupação de memória e consistência do JSON.

### Diagnóstico da primeira saudação

Uma saudação `Eae`, sem anexos e sem intenção de repo, confirmou que o gate do NavBrain funciona. Antes do corte de performance, porém, o condensador ainda era chamado serialmente antes do modelo principal. Com a Gemma já carregada, a reprodução exata levou aproximadamente 1,3 segundo; o cold start medido anteriormente foi de 16,37 segundos. A saída quente ainda produziu campos `N/A` e uma referência inexistente mesmo sem evidência do repo, mostrando custo sem ganho de contexto.

O primeiro corte implementado agora preserva o histórico literalmente e ignora o condensador enquanto não houver contexto anterior, referências do repo ou mais mensagens do que `recentMessageCount`. A decisão e a duração de cada estágio são registradas em `[Nav performance]` no console do Extension Host.

Depois desse corte, a Nav passou a criar um rollup quando o chat fica ocioso e o histórico se aproxima do limite. A tarefa aguarda 1,2 segundo, não altera o estado busy da UI e é abortada quando outra mensagem começa. Resultados são identificados por fingerprint SHA-256 e mantidos em um cache LRU de até oito entradas. O contexto registra quantas mensagens já cobre; mensagens posteriores permanecem literais até o próximo rollup.

## Decisão sobre o condensador

`gemma4:e2b` passa a ser o preset local recomendado para o papel `context`, com:

- capability exclusiva `context` no preset, evitando roteamento acidental como modelo principal;
- `maxTokens: 512`;
- `temperature: 0.2`;
- `think: false`;
- `keep_alive: 10m`.

O resultado é dependente do hardware. A seleção continua configurável e deve ser reavaliada em outras GPUs, CPUs e runtimes.

## Ciclo de vida implementado depois do diagnóstico

O diagnóstico encontrou inicialmente um snapshot manual e risco de desalinhamento. O ciclo foi evoluído para:

- bootstrap automático do snapshot ausente ao abrir um workspace elegível;
- `Index Workspace` e `Build Embeddings` preservados como ações manuais no composer e na Command Palette;
- `FileSystemWatcher` para create/change/delete/rename;
- atualização somente dos chunks afetados, agrupada por debounce;
- invalidação e remoção imediata do manifesto/binário vetorial quando o lexical muda;
- fallback lexical atualizado enquanto embeddings estão ausentes;
- retorno automático ao modo semântico depois de `NavBrain: Build Embeddings`;
- fallback lexical se o Ollama falhar durante a consulta semântica;
- gate determinístico para não consultar o NavBrain em mensagens sem relação com o repo.
- rebuild vetorial completo agendado após 30 segundos ociosos quando uma mudança lexical invalida os embeddings.

Arquivos e pastas anexados explicitamente pelo usuário constituem uma exceção intencional ao gate: o anexo já expressa relação com o repo. A URI é revalidada no Extension Host, o conteúdo/listagem recebe limites e a evidência segue junto das referências do NavBrain para o condensador.

## Cache temporário avaliado

Os artefatos encontrados durante o diagnóstico ocuparam aproximadamente:

- 0,11 MB nos workspaces menores;
- 1,63 MB no maior workspace medido.

Manter o índice e o `Float32Array` em memória com TTL ocioso de 10 minutos é viável para esses tamanhos. O desenho implementado é:

```text
primeira consulta de repo
  -> carrega snapshot por workspace
  -> reutiliza em consultas seguintes
  -> renova expiração a cada acesso
  -> invalida imediatamente ao reindexar ou reconstruir embeddings
  -> libera após 10 min sem uso ou no encerramento do Extension Host
```

Esse cache evita I/O e parsing repetidos, mas não evita a inferência de embedding. O ciclo de vida do modelo `nomic-embed-text` pertence ao Ollama e precisa de `keep_alive` próprio caso seja necessário garantir uma janela quente maior.

## Ações arquiteturais recomendadas

1. Consultar o NavBrain somente quando a mensagem tiver intenção relacionada ao repositório.
2. Não usar outra LLM apenas para decidir esse gatilho; aproveitar o roteamento e sinais determinísticos de arquivos, símbolos, código, implementação e debugging.
3. Adotar atualização incremental com debounce para create/change/delete/rename.
4. Invalidar os vetores imediatamente quando o índice lexical mudar e marcar o estado semântico como stale até os embeddings correspondentes serem atualizados.
5. Adicionar cache por workspace com invalidação explícita e TTL ocioso de 10 minutos.
6. Medir separadamente `retrieval`, `condensation`, `main model` e tempo até o primeiro token.
7. Evitar condensar todo turno; usar limite de mensagens/tokens ou mudança material de objetivo.
8. Implementar streaming da resposta principal.

## Estado das recomendações

- Preset Gemma E2B para `context`: implementado.
- Seleção ativa do condensador: configurável no Settings Hub.
- Gatilho de intenção do NavBrain: implementado.
- Cache de índice/vetores com TTL: implementado.
- Atualização incremental e watchers: implementados.
- Invalidação automática de embeddings: implementada por remoção dos artefatos derivados.
- Rebuild vetorial completo em background após debounce: implementado; embeddings realmente incrementais por arquivo ainda estão pendentes.
- Bootstrap do primeiro índice sem depender do usuário: implementado.
- Anexos explícitos do repo como chips e evidência do condensador: implementado.
- Gate para evitar condensação sem ganho em conversas curtas: implementado.
- Rollup ocioso/cancelável e cache por fingerprint: implementados.
- Métricas locais de roteamento, retrieval, anexos, contexto e inferência/agente: implementadas; agregação p50/p95 e TTFT ainda estão pendentes.
- Streaming normalizado entre providers: pendente.

O plano completo, incluindo capacidades provider-agnostic, aquecimento, qualidade e feedback visual, está em [`performance-quality-plan.md`](performance-quality-plan.md).
