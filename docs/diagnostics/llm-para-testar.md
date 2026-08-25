# LLMs Para Testar

Status: notes
Updated: 2026-08-25

## Contexto

Depois do smoke local, `qwen3:4b` foi o melhor candidato leve observado: rodou com contexto 8192, ficou 100% GPU, usou cerca de 3.9 GB carregado e completou o fluxo `workspace.readFile -> workspace.planChanges -> workspace.applyPatch` em uma edicao simples de um arquivo.

O objetivo dos proximos testes e encontrar modelos que mantenham boa disciplina de ferramenta, caibam 100% na GPU e funcionem bem dentro da arquitetura de subtarefas da Nav.

## Ordem Recomendada

1. `qwen3:4b-instruct`
   - Mesmo peso base do `qwen3:4b`: 2.5 GB.
   - Pode ser mais obediente que a versao thinking.
   - Melhor proximo teste.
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
   - Nao esperar milagre de agent/tool-use, mas e leve e vale teste.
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

- `deepseek-coder:6.7b`: 3.8 GB, mas antigo e ja temos sinais fracos para tool-use.
- `qwen2.5-coder:3b`: leve, mas anotacoes antigas indicam falha no contrato de agente.
- `mistral-small`, `magistral`, `devstral`: bons/agentic, mas grandes demais para a meta de 100% GPU nessa maquina.

## Resumo

O proximo teste mais inteligente e uma variacao do proprio vencedor:

1. `qwen3:4b-instruct`
2. `qwen3:4b-q8_0`
3. `qwen3:8b`

Fontes consultadas: Ollama `qwen3` tags, `granite-code`, `starcoder2`, `codegemma`, `deepseek-coder`.
