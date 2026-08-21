# Diagnóstico da matriz de modelos agentes

Atualizado em: 2026-08-21.

## Escopo

Este diagnóstico mede uma tarefa agente curta e determinística. Não é um benchmark geral de qualidade dos modelos.

Cada modelo recebeu o mesmo objetivo e o mesmo protocolo:

```text
ler fixture real no workspace
  -> obter SHA-256 da observação
  -> propor workspace.applyPatch
  -> receber autorização
  -> confirmar gravação
  -> responder final
```

O ensaio original usou `OllamaProvider`, `JsonAgentTurnDriver`, `AgentRuntime` e as tools de produção. O fixture tem nome único e é removido ao final. A versão medida do Ollama foi `0.32.15`.

## Modelos locais gerais

| Modelo | Situação no Nav | Resultado agente | Tempo | Diagnóstico |
| --- | --- | --- | ---: | --- |
| `qwen2.5-coder:7b` | Configurado com `agent` | Passou | 31,2–43,6 s | Executou `readFile`, usou o SHA, pediu uma autorização, aplicou o patch e finalizou. |
| `deepseek-r1:8b` | Configurado para review/reasoning | Falhou | 180,1 s | Timeout antes da primeira tool. |
| `llama3.1:8b` | Configurado para chat/review/reasoning | Falhou | 121,1 s | Leu e aplicou o patch, mas repetiu `applyPatch`; o runtime conteve o loop e não aceitou uma conclusão falsa. |
| `gemma4:e2b` | Configurado para contexto | Falhou como agente | 15,9 s | Finalizou sem executar tools e alegou leitura inexistente. Continua adequado ao papel separado de condensador. |
| `north-mini-code-1.0:latest` | Instalado, não configurado no Nav | Falhou | 180,1 s | Timeout antes da primeira tool neste hardware/runtime. |

`nomic-embed-text` foi excluído porque é modelo de embeddings. `deepseek-ocr:3b` e `deepseek-ocr:latest` foram excluídos porque são modelos OCR, não LLMs gerais para o loop agente.

## Modelos remotos

| Modelo | Transporte/configuração | Resultado | Tempo | Diagnóstico |
| --- | --- | --- | ---: | --- |
| `deepseek-v4-flash:cloud` | Ollama Cloud, instalado como tag | Indisponível | 1,7 s | O serviço informou que o modelo exige assinatura. |
| `deepseek-v4-pro:cloud` | Ollama Cloud, instalado como tag | Indisponível | 0,2 s | O serviço informou que o modelo exige assinatura. |
| `nvidia/nemotron-3-ultra-550b-a55b` | NVIDIA, configurado com `agent`/`tool-use` | Passou read-only | Não medido | Pelo chat da extensão, chamou `workspace.readFile` nativamente, leu `package.json` e respondeu com nome e scripts corretos. |

## Conclusões

1. `qwen2.5-coder:7b` é o único agente local aprovado nesta matriz e deve continuar como opção local principal.
2. Capability deve continuar controlando a seleção: rapidez de resposta não equivale a capacidade agente.
3. A contenção de loop funcionou no Llama e evitou chamadas indefinidas.
4. O timeout de DeepSeek R1 e North precisa aparecer como timeout, não como cancelamento do usuário; o provider foi corrigido depois da medição.
5. Os modelos Ollama Cloud não podem ser tratados como fallback enquanto a conta não tiver acesso.
6. O Nemotron foi validado no ambiente correto: um Extension Host recebeu a chave legitimamente pelo `ExtensionContext`, sem exportá-la para scripts ou arquivos.

Depois da implementação de capabilities/native tools, do roteamento automático de workflow, da política/cache do condensador e dos testes adicionais de provider/driver/performance, a suíte automatizada permaneceu verde com 59 testes. O Nemotron 3 Ultra também concluiu pela extensão uma rodada remota read-only real (`workspace.readFile` sobre o `package.json`).

## Reteste com native tool calling

Depois da matriz original, `NativeAgentTurnDriver` substituiu o JSON textual como primeira opção. O Qwen 2.5 Coder recebeu schemas formais pelo Ollama e completou a mesma rodada em 22,5 segundos, contra 31,2–43,6 segundos nas rodadas anteriores. O template local imprimiu a primeira chamada como `{ name, arguments }` em vez de preencher `message.tool_calls`; a Nav normalizou esse envelope, preservou o resultado como mensagem de tool e concluiu `readFile -> applyPatch -> final` com uma aprovação.

## Reprodução

Rodada padrão com o Qwen:

```powershell
npm run test:agent:e2e
```

Matriz escolhida explicitamente:

```powershell
$env:NEXTDEV_AGENT_E2E_MODELS='qwen2.5-coder:7b,llama3.1:8b'; npm run test:agent:e2e
```

Falhas de um modelo fazem o comando retornar código diferente de zero, mas não impedem os demais casos da matriz de executar.
