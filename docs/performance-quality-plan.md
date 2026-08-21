# Plano vivo de desempenho, produtividade e qualidade

Data de abertura: 2026-08-21.

## Objetivo

A Nav deve responder rapidamente sem sacrificar contexto, qualidade ou segurança. O caminho crítico de cada mensagem contém somente o trabalho necessário para produzir a resposta atual. Indexação, aquecimento, condensação antecipada e manutenção de caches devem ocorrer fora desse caminho sempre que for seguro.

O desenho é **provider-agnostic**. Nenhum componente de conversa, contexto, agente ou UI pode depender de NVIDIA, Nemotron, Ollama ou de um modelo específico. O usuário pode operar somente com modelos locais, somente com providers remotos ou com uma combinação dos dois.

## Princípios

1. Histórico literal primeiro; condensação apenas quando existir algo material a comprimir ou traduzir.
2. Retrieval apenas para intenção de repo ou anexos explícitos.
3. Resposta ativa tem prioridade sobre indexação, embeddings e aquecimento.
4. Recursos são escolhidos por capacidades normalizadas, nunca pelo nome do provider.
5. Cold start e execução quente são métricas diferentes.
6. Streaming melhora tempo até o primeiro conteúdo, mas deve ter fallback não-streaming.
7. Cache nunca pode esconder mudança de arquivo, mensagem ou configuração.
8. Qualidade precisa de cenários reproduzíveis, não apenas percepção manual.

## Fluxos-alvo

### Conversa curta

```text
mensagem
  -> roteamento determinístico
  -> provider principal
  -> resposta/stream
```

Não consulta NavBrain e não chama condensador enquanto todo o histórico necessário couber literalmente.

### Pergunta sobre o repositório

```text
mensagem
  -> roteamento
  -> cache/retrieval NavBrain quando aplicável
  -> contexto literal, referências diretas ou condensação conforme orçamento
  -> provider principal
  -> resposta/stream
```

Se embeddings estiverem frios ou stale, a busca lexical atual pode responder imediatamente. O rebuild semântico não deve bloquear a conversa.

### Agente

```text
objetivo
  -> contexto disponível
  -> decisão do modelo
  -> tool
  -> observação
  -> próximas decisões
  -> validação
  -> resposta final
```

O runtime mede separadamente tempo de modelo, tools, aprovação e validação. Providers com native tools usam o protocolo nativo; os demais podem usar o fallback normalizado.

## Capacidades normalizadas de provider

O contrato `AIProvider` já anuncia capacidades em runtime:

```text
streaming
nativeTools
structuredOutput
usageMetrics
warmup
cancellation
```

`providerSupports` é o ponto comum de consulta e preserva compatibilidade temporária com a flag antiga de native tools. O orquestrador consulta essas capacidades:

- com streaming, consome eventos normalizados;
- sem streaming, aguarda a resposta completa pelo mesmo contrato de alto nível;
- com warmup, agenda aquecimento conforme recursos e probabilidade de uso;
- sem warmup, continua normalmente;
- com native tools, usa schemas formais;
- sem native tools, usa o fallback existente.

Cloud e local são atributos de implantação, não modos de conversa. Um provider local pode oferecer streaming e tools; um remoto pode oferecer apenas resposta completa.

## Política do condensador

### Corte implementado

O condensador é ignorado quando:

- não existe contexto traduzido anterior;
- não existem referências do repositório;
- todas as mensagens ainda cabem em `recentMessageCount`.

Ele permanece no fluxo quando há histórico excedente, contexto traduzido a atualizar ou evidência do repo a traduzir. O motivo da decisão é registrado como métrica.

### Evolução implementada e planejada

- [x] Produzir um rollup em background depois da resposta quando o histórico se aproxima do limite;
- [x] Identificar entradas por SHA-256 de mensagens, referências, contexto, modelo e opções;
- [x] Reutilizar o resultado em cache LRU enquanto as entradas não mudarem;
- [x] Cancelar imediatamente o rollup se uma nova mensagem iniciar e aceitar o contexto literal disponível;
- validar referências produzidas contra IDs realmente fornecidos;
- evitar condensação novamente quando não houve mudança material.

## Aquecimento e recursos locais

O aquecimento será coordenado por capacidade e orçamento de recurso:

- iniciar somente quando a view estiver em uso ou houver alta probabilidade de chamada;
- quando o modelo principal for remoto, um condensador local pode aquecer em paralelo;
- não carregar simultaneamente dois modelos locais pesados em hardware limitado;
- manter TTL adaptativo e permitir que o runtime local faça eviction;
- embeddings e rebuilds cedem prioridade a chat/agente;
- um provider sem suporte a warmup simplesmente não participa dessa etapa.

Não haverá chamadas diretas ao Ollama ou a qualquer cloud dentro da UI. Um coordenador solicitará `warmup` ao provider selecionado quando a capacidade existir.

## Métricas

Cada rodada gera um registro estruturado sem prompt, resposta ou segredo:

```text
runId
status
totalMs
stages.routing
stages.retrieval
stages.attachments
stages.context
stages.inference ou stages.agent
mode e workflow
provider e model
contextStrategy e contextReason
navBrainRequested
attachmentCount e messageCount
```

Próximas extensões: tempo até primeiro token, tokens de entrada/saída, quantidade e duração das tools, espera por aprovação, cache hit/miss, cold/warm e motivo de fallback.

Metas iniciais, dependentes do ambiente:

- overhead interno de uma conversa curta antes do provider: abaixo de 150 ms;
- retrieval quente: abaixo de 250 ms;
- condensador fora do caminho crítico na maioria dos turnos curtos;
- primeiro conteúdo remoto ou local quente: idealmente entre 1 e 3 segundos quando o provider suportar streaming;
- nenhuma manutenção de background competindo com uma resposta ativa.

## Qualidade

A matriz mínima de avaliação contém:

- saudação e conversa curta;
- pergunta geral sem repo;
- pergunta sobre arquivo/símbolo;
- conversa longa com correção de instrução;
- leitura por Agent;
- edição com autorização;
- validação pós-edição;
- provider local frio e quente;
- provider remoto;
- falha e timeout do condensador;
- fallback sem streaming e sem native tools.

As verificações devem medir factualidade, obediência às instruções mais recentes, referências válidas, conclusão real das tools, latência e taxa de fallback.

## Feedback visual proposto

O activity feed grande deixou de ocupar o histórico comum. Durante o trabalho, uma barra transitória fica ancorada acima do composer:

```text
┌──────────────────────────────────────────────┐
│ ◉ Buscando referências…              2 de 4 │
│ ━━━━━━━━━━━━━━━━━━━━━━━───────────────────── │
└──────────────────────────────────────────────┘
┌──────────────────────────────────────────────┐
│ Navegue com o Nav…                           │
└──────────────────────────────────────────────┘
```

Ao expandir, ela mostra as etapas no próprio dock. Autorizações abrem o dock automaticamente. Ao concluir, anima para `Concluído · 4,2 s`, desaparece depois de um intervalo curto e deixa sob a resposta apenas `4 etapas · 4,2 s · Ver detalhes`.

Autorizações, erros, diffs e resultados relevantes de teste permanecem visíveis. Etapas rotineiras somem do histórico. O primeiro corte está implementado e agora precisa de validação visual no Extension Development Host.

## Fases

### Fase 1 — caminho crítico e observabilidade

- [x] Medir o comportamento frio/quente do condensador local.
- [x] Impedir condensação sem ganho enquanto todo o histórico cabe literalmente.
- [x] Registrar tempos de roteamento, retrieval, anexos, contexto e inferência/agente.
- [ ] Expor diagnóstico agregado de p50/p95 e cold/warm.
- [ ] Medir tempo até o primeiro token quando disponível.

### Fase 2 — contexto antecipado

- [x] Criar rollup de contexto em background, ocioso e cancelável.
- [x] Adicionar fingerprint e cache LRU da condensação.
- [ ] Validar IDs/proveniência das referências condensadas.
- [ ] Reusar leituras de tools por SHA enquanto o arquivo não mudar.

### Fase 3 — coordenação de recursos

- [x] Criar capacidades normalizadas de streaming, native tools, structured output, usage, warmup e cancelamento no contrato `AIProvider`.
- [ ] Implementar warmup opcional nos providers compatíveis.
- [ ] Priorizar conversa ativa e pausar manutenção pesada do NavBrain.
- [ ] Adotar TTL adaptativo para recursos locais.

### Fase 4 — streaming normalizado

- [ ] Definir eventos comuns de delta textual, tool call, usage, conclusão e erro.
- [ ] Implementar streaming nos providers que o suportam.
- [ ] Preservar fallback de resposta completa.
- [ ] Integrar cancelamento e AgentRuntime sem perder pares de tool messages.

### Fase 5 — UI e avaliação contínua

- [x] Aprovar o novo conceito de feedback visual.
- [x] Implementar status transitório fora do histórico.
- [x] Manter recibo compacto e detalhes acessíveis sob a resposta.
- [ ] Validar acabamento visual no Extension Development Host.
- [ ] Automatizar a matriz de qualidade e desempenho.
