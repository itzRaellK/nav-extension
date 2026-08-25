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
- Receipt salva arquivos tocados, SHA final quando disponivel, contratos exportados e issues.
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

3. Receipt ainda precisa ficar mais forte.

Falta:

- SHA antes/depois explicito;
- acceptance criteria aceitos/falhados em estrutura propria;
- receipt mais forte por criterio de aceite, nao apenas por evidencia de write.

4. Verify task ainda precisa fechar como subtask propria.

- Existe verificacao por child.
- Ainda falta endurecer `verify` como operacao/subtask com regra propria.

5. Steps por subtask ainda nao estao no formato ideal.

Meta:

- root planner: 3-4 steps;
- child: 4-6 steps;
- verifier: 2-4 steps;
- retry limitado por child.

Hoje ainda esta mais largo, por exemplo child 8 em contexto 8K.

6. Falta provar com E2E alvo.

Rodar e fazer passar:

- multifile HTML/CSS/JS;
- landing page com 3 arquivos.

7. Boilerplate maior ainda nao foi testado.

- So testar depois dos dois E2Es alvo passarem.

## Resumo

A arquitetura esta na direcao certa e a falha mais perigosa foi corrigida. Ainda falta finalizar componentizacao, fortalecer receipts/verificacao e provar no E2E real antes de chamar essa estrutura de final.
