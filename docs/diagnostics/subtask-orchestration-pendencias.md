# Subtask Orchestration Pendencias

Status: handoff
Updated: 2026-08-25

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
- Testes unitarios passaram com `npm test`.

## O Que Ainda Falta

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

4. Steps por subtask ainda nao estao no formato ideal.

Meta:

- root planner: 3-4 steps;
- child: 4-6 steps;
- verifier: 2-4 steps;
- retry limitado por child.

Hoje ainda esta mais largo, por exemplo child 8 em contexto 8K.

5. E2E alvo ainda nao passa com os Qwen locais instalados.

Rodada de 2026-08-25:

- `qwen2.5-coder:7b`: passou edicao simples, falhou multi-file edit com 0/3 subtasks completas e falhou landing creation com 2/4 subtasks completas.
- `qwen2.5-coder:3b`: falhou edicao simples, multi-file edit e landing creation.
- `hf.co/Salesforce/xLAM-2-3b-fc-r-gguf:Q4_K_M`: falhou os 3 cenarios antes de tool use; Ollama retornou 500 porque a saida nao bateu com o formato `peg-native` esperado. Isso aponta incompatibilidade de driver/template, nao uma falha observada de execucao de subtarefas.
- `granite4:3b`: falhou os 3 cenarios depois de entrar no runtime; repetiu `workspace.applyPatch`, completou 0/3 no multifile e 1/4 na landing.
- `ibm/granite4.1:3b`: passou edicao simples, falhou multifile com caminho errado (`index.html` na raiz) e falhou landing com 2/4 subtasks por falta de evidencia de criacao do `script.js`.
- `ministral-3:3b`: passou edicao simples, falhou multifile com 0/3 subtasks depois do limite de 4 steps e falhou landing com 2/4 subtasks ao tentar `workspace.createFile`, que nao existe no contrato atual.
- `qwen3.5:4b`: passou edicao simples, falhou multifile com 0/3 subtasks por `applyPatch` fora do change set declarado, e na landing completou 4 bounded subtasks com verification passada, mas falhou o E2E por chamadas extras/repetidas fora da sequencia canonica.

Ainda precisa fazer passar:

- multifile HTML/CSS/JS;
- landing page com 3 arquivos.

6. Boilerplate maior ainda nao foi testado.

- So testar depois dos dois E2Es alvo passarem.

## Resumo

A arquitetura esta na direcao certa e as falhas perigosas do contrato foram corrigidas: mutacao exige evidencia real, verify exige evidencia propria e receipts carregam SHA before/after com acceptance estruturado. As rodadas live com `qwen2.5-coder:7b`, `qwen2.5-coder:3b`, `xLAM-2-3B-fc-r`, `granite4:3b`, `ibm/granite4.1:3b`, `ministral-3:3b` e `qwen3.5:4b` ainda nao passaram nos cenarios de subtarefas. `qwen3.5:4b` chegou mais perto na landing, com verification passada, mas falhou na disciplina estrita de tools. Ainda falta finalizar componentizacao, reduzir budgets/tunar prompts, testar um modelo melhor ou criar uma rota compativel para modelos function-calling especializados antes de chamar essa estrutura de final.
