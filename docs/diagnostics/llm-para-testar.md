# LLMs Para Testar

Status: notes
Updated: 2026-08-25

## Contexto

Depois do smoke local, `qwen3:4b` foi o melhor candidato leve observado: rodou com contexto 8192, ficou 100% GPU, usou cerca de 3.9 GB carregado e completou o fluxo `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` em uma edicao simples de um arquivo.

O objetivo dos proximos testes e encontrar modelos que mantenham boa disciplina de ferramenta, caibam 100% na GPU e funcionem bem dentro da arquitetura de subtarefas da Nav.

## Resultado Novo: xLAM-2-3B-fc-r

`hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M` foi baixado e testado em 2026-08-25.

- Peso local: 1.9 GB.
- Smoke manual: respondeu em formato parecido com function call em vez de texto puro.
- E2E live: 0/3.
- Falha: Ollama retornou HTTP 500 antes de qualquer ferramenta da Nav: `The model produced output that does not match the expected peg-native format`.
- Leitura: o modelo continua interessante como diagnostico de function calling, mas nao serve hoje no fluxo Ollama/native-tools da Nav sem uma rota propria de template/driver ou fallback JSON para esse erro.

## Resultado Novo: Granite 4 / 4.1 3B

`granite4:3b` e `ibm/granite4.1:3b` foram baixados e testados em 2026-08-25.

`granite4:3b`:

- Peso local: 2.1 GB.
- Smoke manual: `GRANITE4 OK`.
- E2E live: 0/3.
- Falha: runtime funcionou, mas o modelo repetiu `workspace.applyPatch`, fechou 0/3 subtasks no multifile e 1/4 na landing antes do limite de passos.
- Leitura: `FAIL_AGENT`, nao `FAIL_RUNTIME`.

`ibm/granite4.1:3b`:

- Peso local: 2.1 GB.
- Smoke manual: `GRANITE41 OK`.
- E2E live: 1/3.
- Passou edicao simples em 14.9s com `workspace.readFile -> workspace.planChanges -> workspace.applyPatch`.
- Falhou multifile com caminho errado (`index.html` na raiz do repo) e 0/3 subtasks.
- Falhou landing com 2/4 subtasks; verification rejeitou falta de evidencia de criacao do `script.js`.
- Leitura: melhor que Granite 4.0 e promissor para edicao focada, mas ainda nao aprovado para subtarefas.

## Resultado Novo: Ministral 3 3B

`ministral-3:3b` foi baixado e testado em 2026-08-25.

- Peso local: 3.0 GB.
- Smoke manual: `MINISTRAL3 OK`.
- E2E live: 1/3.
- Passou edicao simples em 18.6s com `workspace.readFile -> workspace.planChanges -> workspace.applyPatch`.
- Falhou multifile com 0/3 subtasks; parou no limite de 4 steps.
- Falhou landing com 2/4 subtasks; tentou chamar `workspace.createFile`, que nao existe no contrato atual.
- Leitura: runtime compativel e bom candidato de edicao focada, mas ainda nao aprovado para subtarefas.

## Resultado Novo: Qwen 3.5 4B

`qwen3.5:4b` foi baixado e testado em 2026-08-25.

- Peso local: 3.4 GB.
- Smoke manual: parcial; terminou com `QWEN35 OK`, mas antes vazou um bloco "Thinking Process".
- E2E live: 1/3.
- Passou edicao simples em 26.0s com `workspace.readFile -> workspace.planChanges -> workspace.applyPatch`.
- Falhou multifile com 0/3 subtasks; `workspace.applyPatch` ficou fora do change set declarado e parou depois de 3 erros consecutivos.
- Landing: runtime completou 4 bounded subtasks e verification passou em 347.8s, mas o teste falhou porque houve chamadas extras/repetidas de `workspace.planChanges` e `workspace.createFile` fora da sequencia canonica esperada.
- Leitura: melhor resultado leve ate agora para landing, mas ainda nao aprovado para subtarefas estritas.

## Resultado Novo: Granite Code 3B

`granite-code:3b` foi baixado e testado em 2026-08-25.

- Smoke local: `chat` passou em 10.7s.
- `agent-edit`: falhou em 9.8s.
- Ferramentas usadas: apenas `workspace.readFile`.
- Falha: a resposta final disse qual seria a proxima acao em vez de chamar `workspace.planChanges` e `workspace.applyPatch`.
- Leitura: serve no maximo para experimentos de `chat`/`coder`/`shadow`; nao marcar como `agent` ou `tool-use`.

## Shadow Tutor Manual

Rodadas manuais com prompt humano curto mostraram uma diferenca importante entre "entender o modo" e "gerar codigo correto".

- `ministral-3:3b`: confundiu "modo shadow" com Shadow DOM antes de ser explicitamente corrigido. Mesmo depois, gerou rascunhos verbosos e tecnicamente frageis.
- `granite-code:3b`: falhou pior no botao; chegou a gerar teste para um componente inexistente.
- `qwen3:4b-instruct`: entendeu Shadow Mode e abriu um unico arquivo, mas falhou varias vezes no componente Button ao misturar CSS livre, classes Tailwind e `style` de React. No teste SQL/Supabase, acertou a forma principal com unique partial index.

Conclusao atual: `qwen3:4b-instruct` continua melhor que `ministral-3:3b` e `granite-code:3b` para Shadow Mode, mas nao esta aprovado como "muleta de estudo" confiavel para componentes React flexiveis. Proximos testes devem sair da bolha ja medida e comparar modelos de instruction/code mais fortes ou cloud BYOK.

## Atualizacao de Produto

Shadow Mode foi ajustado para a experiencia de estudo:

- um arquivo por geracao;
- aba virtual estavel em `nav-shadow://draft/current/01-shadow-draft`;
- comentarios explicativos quando ajudam a estudar uma decisao do codigo;
- menos incentivo a comentarios educativos/obvios.

O painel de modelos agora deve expor configuracao avancada por perfil:

- `contextWindow`;
- `maxTokens`;
- timeout em segundos;
- `requestOptions` como JSON livre.

Isso permite cadastrar DeepSeek, Qwen/DashScope, OpenAI ou outro endpoint OpenAI-compatible sem editar `settings.json` manualmente, mantendo a API key no Secret Storage.

## Ordem Recomendada

1. `qwen3:4b-instruct`
   - Mesmo peso base do `qwen3:4b`: 2.5 GB.
   - Pode ser mais obediente que a versao thinking.
   - Comando: `ollama pull qwen3:4b-instruct`

2. `qwen3:4b-q8_0`
   - 4.4 GB, quantizacao melhor que Q4.
   - Pode ficar mais inteligente mantendo 100% GPU.
   - Comando: `ollama pull qwen3:4b-q8_0`

3. `qwen3:8b`
   - 5.2 GB.
   - Deve ser o limite interessante, porque `qwen2.5-coder:7b` rodou em 5.1 GB 100% GPU com contexto 8192.
   - Pode ou nao caber estavel dependendo do contexto.
   - Comando: `ollama pull qwen3:8b`

4. `granite-code:3b`
   - 2.0 GB, modelo de codigo.
   - Testado depois desta lista: passou chat, mas falhou `agent-edit`. Baixa prioridade para Shadow/agent.
   - Comando: `ollama pull granite-code:3b`

5. `starcoder2:7b`
   - 4.0 GB, codigo puro.
   - Pode ser bom para subtarefa focada em codigo, talvez ruim para tool schema.
   - Comando: `ollama pull starcoder2:7b`

6. `codegemma:instruct`
   - 5.0 GB, contexto 8K.
   - Antigo, mas instruction/code. Curioso.
   - Comando: `ollama pull codegemma:instruct`

## Baixa Prioridade Agora

- `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M`: interessante no papel para multi-turn/function-calling, mas falhou por incompatibilidade de formato com o parser native tools do Ollama antes de usar ferramentas. Retestar so se criarmos rota compativel com xLAM.
- `granite4:3b`: runtime compativel, mas falhou como agente/subtask no E2E atual.
- `ibm/granite4.1:3b`: manter como candidato de edicao focada; nao aprovado para subtarefas.
- `ministral-3:3b`: manter como candidato de edicao focada; nao aprovado para subtarefas porque falhou multifile e landing.
- `qwen3.5:4b`: manter como melhor candidato leve observado para landing; nao aprovado para subtarefas estritas por excesso/repeticao de tools e falha no multifile.
- `phi4-mini:3.8b`: smoke antigo passou chat, mas nao fez tool call util no `agent-edit`; retestar so se a tag/driver mudar de forma relevante.
- `deepseek-coder:6.7b`: 3.8 GB, mas antigo e ja temos sinais fracos para tool-use.
- `qwen2.5-coder:3b`: leve, mas anotacoes antigas indicam falha no contrato de agente.
- `qwen2.5-coder:7b`: passa edicoes focadas, mas a rodada live de 2026-08-25 falhou nos dois cenarios atuais de subtarefas (`multi-file edit` e `LAN creation`). Manter como baseline focado, nao como modelo aprovado para subtarefas.
- `mistral-small`, `magistral`, `devstral`: bons/agentic, mas grandes demais para a meta de 100% GPU nessa maquina.
- `granite-code:3b`: chat OK, mas falhou `agent-edit` e rascunhos Shadow de Button ficaram ruins; nao insistir como proximo candidato principal.

## Candidatos Fora da Bolha Local

Para sair dos mesmos modelos ja testados, a proxima frente e BYOK/OpenAI-compatible:

1. DeepSeek direto
   - Candidato barato e rapido para `shadow`, `coder` e possivelmente `agent`.
   - Usar endpoint OpenAI-compatible com provider proprio, por exemplo `deepseek`.

2. Qwen/DashScope
   - Candidato cloud focado em codigo, especialmente variantes Qwen Coder.
   - Usar endpoint compatible-mode `/v1`.

3. OpenAI
   - Fallback premium para tarefas que exigem maior confiabilidade.

O objetivo nao e criar agentes separados por fornecedor. O `AgentRuntime` continua igual; apenas o `AIProvider` muda.

## Resumo

Depois de xLAM, Granite, Ministral e Qwen 3.5 4B, o proximo teste mais inteligente e validar se uma variante Qwen menor/mais obediente fecha o contrato com menos pensamento visivel:

1. `qwen3:4b-instruct`
2. `qwen3:4b-q8_0`
3. `qwen3:8b`

Fontes consultadas: Ollama `ministral-3`, `qwen3` tags, `granite-code`, `starcoder2`, `codegemma`, `deepseek-coder` e fichas locais de smoke `phi4-mini`.
