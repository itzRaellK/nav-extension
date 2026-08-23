# Archived Details

Status: archived
Updated: 2026-08-22

Sim. Para o PC de casa, remova os atuais e depois baixe só os dois novos:

ollama rm ministral-3:8b
ollama rm qwen2.5-coder:7b
ollama rm qwen3.5:2b
ollama rm qwen3.5:4b

Depois:

ollama pull qwen3.6:27b
ollama pull qwen3-coder:30b

No final, confirme com:

ollama list

A máquina de casa fica só com:

qwen3.6:27b
qwen3-coder:30b
agent-runtime-plan.md
Arquivo
architecture.md
Arquivo
context.md
Arquivo
diagnostic-agent-model-matrix.md
Arquivo
diagnostic-context-pipeline.md
Arquivo
performance-quality-plan.md
Arquivo
Esses são alguns dados que temos sobre a construção da extensão. Nós temos alguns detalhes sobre condensador, navbrain, etc. Preciso saber se estamos de acordo com os modelos. Acho que no trampo usei outros modelos para testar.

Sim. Com os documentos, eu diria que a arquitetura está de acordo com a ideia dos modelos, mas eu faria um ajuste importante no lineup.

A Nav já trata context como um papel separado: o condensador não responde ao usuário nem executa tools; ele prepara o contexto para o modelo principal. Além disso, o router trabalha por capabilities (chat, coder, agent, review, context), então a arquitetura já suporta exatamente esse esquema de poucos modelos cobrindo vários papéis.

O que vocês testaram no trabalho também é bem esclarecedor. O qwen2.5-coder:7b foi o único local que completou corretamente o ciclo agente completo; com native tool calling, caiu para cerca de 22,5 s no teste readFile → applyPatch → final. llama3.1:8b entrou em loop de patch, deepseek-r1:8b deu timeout e north-mini-code também não concluiu.

Já o gemma4:e2b foi excelente como condensador: quente, ficou em aproximadamente 1,6–1,8 s, com 3/3 JSONs válidos. Ele falhou como agente, o que reforça que deve continuar exclusivamente como context.

Então eu fecharia assim:

Setup Modelo Papel
Casa gemma4:e2b Context / condensador
qwen3.6:27b Chat / Reasoning / Review / Vision / Agent geral
qwen3-coder:30b Coder / Coding Agent / Review / Debug
Trabalho gemma4:e2b Context / condensador
qwen3.5:9b Chat / Reasoning / Vision / Agent geral
qwen2.5-coder:7b Coder / Agent / Review / Debug

Isso encaixa muito bem na arquitetura.

O qwen3.6:27b realmente existe hoje no Ollama, tem 17 GB, 256K, vision, tools e foco em agentic coding. O qwen3-coder:30b tem 19 GB, 256K e foco específico em agentic coding/repositórios. O qwen3.5:9b tem apenas 6,6 GB, 256K e suporta vision/tools/thinking, encaixando muito melhor no PC do trabalho.

Só faria uma ressalva importante para o PC de casa: não apagaria o qwen2.5-coder:7b até o qwen3-coder:30b passar no mesmo npm run test:agent:e2e. O 30B é teoricamente muito superior, mas o 7B é o modelo que vocês já provaram que funciona corretamente com o AgentRuntime real.

E há uma pequena inconsistência de hardware nos registros: o diagnóstico do trabalho foi feito numa RTX 3050 de 6 GB, enquanto você me passou agora um setup com RTX 3050 de 8 GB. Portanto, aqueles números de performance são referentes à versão de 6 GB.

Na NVIDIA também ajustaria o que falamos anteriormente: no ambiente real de vocês, o Laguna XS 2.1, Nemotron e MiniMax são escolhas mais seguras. Hoje confirmei que Laguna XS 2.1, Nemotron 3 Super 120B e MiniMax M3 continuam com Free Endpoint disponível.

Então, em resumo: sim, estamos alinhados — e o desenho ideal da Nav é 3 papéis: Condensador + Generalista + Coder/Agent. Isso está até mais coerente com o que vocês já construíram do que a ideia anterior de apenas dois modelos.

puxa acho que errei sobre a rtx mesmo, estava na duvida se era 6 e 8. No caso dos 6, quais sãos os modelos disponiveis locais:
"

Trabalho gemma4:e2b Context / condensador
qwen3.5:9b Chat / Reasoning / Vision / Agent geral
qwen2.5-coder:7b Coder / Agent / Review / Debug"<br>esses nao dariam.

Na RTX 3050 de 6 GB, eu ajustaria o trio, mas não descartaria todos esses modelos.

O ponto importante: gemma4:e2b e qwen2.5-coder:7b já foram testados exatamente na RTX 3050 6 GB. A Gemma rodou integralmente na GPU e o Qwen 7B rodou com offload GPU/CPU; inclusive completou o AgentRuntime real.

Eu montaria o PC do trabalho assim:

Modelo Função RTX 3050 6 GB
gemma4:e2b Context / condensador ✅ Excelente
qwen3.5:4b Chat / Reasoning / Vision / Agent geral ✅ Ideal
qwen2.5-coder:7b Coder / Coding Agent / Review / Debug ✅ Roda, mas com offload

A troca seria apenas:

qwen3.5:9b ❌ → qwen3.5:4b ✅

O qwen3.5:4b ocupa cerca de 3,4 GB, tem Vision + Tools + Thinking e suporta até 256K de contexto, então é muito mais adequado para 6 GB de VRAM.

Já o qwen2.5-coder:7b ocupa 4,7 GB no Ollama. Nos testes da Nav, ele chegou a aproximadamente 6,8 GB em execução, ficando em 61% GPU / 39% CPU, mas funcionou e foi justamente o único agente local aprovado no teste original.

Então eu fecharia:

TRABALHO — RTX 3050 6 GB / 16 GB RAM

gemma4:e2b → CONTEXT
qwen3.5:4b → GENERAL / CHAT / VISION / AGENT
qwen2.5-coder:7b → CODER / AGENT / REVIEW

Esse trio faz mais sentido para o hardware real do trabalho do que o qwen3.5:9b.

Sim, minha ideia é ter meu próprio fable 5, 5.6 sol no caso um conjunto robusto pra me ajudar a desenvolver aplicações. Como o codex e fable 5 fazem hoje com agentes e etc.

Exatamente. O objetivo não seria ter “um modelo equivalente ao Sol/Fable”, e sim construir um sistema que entregue uma experiência parecida usando modelos especializados, ferramentas e loops de agente.

E isso é bem mais viável em uma GPU de 24 GB do que tentar achar uma única LLM milagrosa.

Eu faria algo assim:

                    ┌──────────────────┐

Usuário ───────────►│ Orquestrador │
└────────┬─────────┘
│
┌───────────┴───────────┐
│ │
tarefa normal tarefa código
│ │
▼ ▼
Qwen3.5-35B-A3B Qwen3-Coder-30B-A3B
Reasoning / Agent Coding / Agent
Vision / Planning Edit / Debug / Review
│ │
└───────────┬───────────┘
│
TOOL SYSTEM
│
┌────────────────────┼────────────────────┐
▼ ▼ ▼
Files Terminal Git
Search Tests Browser
Editor Build MCP
│ │ │
└────────────────────┼────────────────────┘
▼
Verificação
│
▼
resposta final

O ponto mais importante é que Codex/Claude Code não são bons apenas porque possuem uma LLM forte. O sistema em volta do modelo faz uma diferença gigantesca.

Seu agente precisa conseguir pensar algo como:

Preciso implementar autenticação.

Então ele:

1. procura os arquivos relevantes
2. lê package.json
3. entende a estrutura
4. procura implementação existente
5. cria um plano
6. edita os arquivos
7. roda TypeScript
8. recebe erro
9. lê o erro
10. corrige
11. roda testes
12. analisa git diff
13. identifica possível problema
14. corrige novamente
15. entrega o resultado

Esse loop é o que começa a transformar uma LLM em algo parecido com Codex.

Para uma GPU de 24 GB, hoje eu simplificaria nossa seleção anterior para apenas três modelos.

Papel Modelo Uso
🧠 Principal Qwen3.5-35B-A3B Q4 reasoning, planejamento, agentes, tools, visão
💻 Programador Qwen3-Coder-30B-A3B Q4 escrever código, refatorar, debug, repo
⚡ Auxiliar Qwen3.5-9B resumo, contexto, classificação, tarefas rápidas

O Qwen3.5-35B-A3B já possui multimodalidade e é explicitamente preparado para tool calling/agentes, então eu retiraria o modelo Vision separado que sugeri anteriormente.

E o Qwen3-Coder 30B-A3B é particularmente interessante porque foi treinado para agentic coding, uso de ferramentas e compreensão de repositórios, com contexto nativo de 256K.

O Qwen3.5-9B seria nosso “modelo trabalhador barato”. Ele também é multimodal, mas aqui eu usaria principalmente para coisas que não justificam carregar o modelo grande.

A arquitetura interna poderia então ter agentes lógicos diferentes sem precisar ter uma LLM diferente para cada um:

AgentManager

├── PlannerAgent
│ Qwen3.5-35B
│
├── CodingAgent
│ Qwen3-Coder-30B
│
├── ReviewAgent
│ Qwen3.5-35B
│
├── DebugAgent
│ Qwen3-Coder-30B
│
├── VisionAgent
│ Qwen3.5-35B
│
├── ContextAgent
│ Qwen3.5-9B
│
└── ToolExecutor
sem LLM

Isso é importante: 7 agentes não significam 7 modelos.

Um mesmo Qwen pode assumir papéis diferentes dependendo do system prompt, ferramentas e contexto.

E eu nem deixaria o modelo decidir absolutamente tudo. O software deveria fazer deterministicamente algumas coisas:

LLM:
"rode npm test"

        ↓

Agent Runtime

        ↓

valida permissão

        ↓

TerminalTool.execute("npm test")

        ↓

stdout/stderr

        ↓

LLM analisa resultado

Ou:

LLM:
"preciso encontrar onde UserService é utilizado"

        ↓

SearchTool

        ↓

rg "UserService" src/

        ↓

arquivos encontrados

        ↓

LLM escolhe quais precisa ler

É isso que faz o sistema ficar robusto.

Na GPU de 24 GB, eu usaria model swapping:

SSD
├─ Qwen3.5-35B
├─ Qwen3-Coder-30B
└─ Qwen3.5-9B

GPU 24 GB
└─ modelo atualmente necessário

Não tentaria manter os dois modelos grandes carregados juntos.

Quando estiver planejando:

GPU → Qwen3.5

Quando entrar em uma grande implementação:

descarrega Qwen3.5
carrega Qwen-Coder

Quando precisar condensar 30 arquivos:

descarrega
carrega Qwen3.5-9B

Tem um detalhe ainda mais interessante: o agente não precisa trocar de modelo a cada ação.

Uma execução poderia ser:

Qwen3.5
↓
planeja
↓
gera plano estruturado
↓
Qwen-Coder
↓
lê arquivos
↓
edita
↓
executa
↓
testa
↓
corrige
↓
termina implementação
↓
Qwen3.5
↓
review independente

Ou seja, talvez só 2 ou 3 trocas de modelo durante uma tarefa inteira.

E eu adicionaria uma peça extremamente importante para chegar mais perto de Codex/Fable:

estado persistente do projeto.

Não depender somente do context window.

Algo como:

Project Memory
│
├── architecture
├── dependencies
├── conventions
├── files index
├── symbols
├── previous decisions
├── known problems
├── tasks
└── summaries

Quando o agente começa:

User:
"adicione login com Google"

        ↓

Project Context Manager

        ↓

recupera:

- Next.js
- Supabase
- estrutura auth
- padrões do projeto
- arquivos relacionados
- decisões anteriores

        ↓

Planner

Isso economiza tokens e faz o agente parecer muito mais inteligente.

Então eu colocaria o nosso objetivo assim:

          NOSSO "CODEX PARTICULAR"

Modelos
├── Qwen3.5-35B
├── Qwen3-Coder-30B
└── Qwen3.5-9B

Runtime
├── Agent Loop
├── Model Router
├── Context Manager
├── Memory
└── Permissions

Tools
├── read_file
├── write_file
├── edit_file
├── search
├── terminal
├── tests
├── git
├── browser
├── MCP
└── vision

Agents
├── Planner
├── Coder
├── Debugger
├── Reviewer
└── Context

Infra
└── Docker + GPU 24 GB

Aí sim eu diria que você está construindo seu próprio sistema no estilo Codex/Claude Code, e não simplesmente hospedando um chatbot.

Uma GPU de 24 GB provavelmente não vai fazer esses modelos pequenos superarem Sol/Fable/Codex nas tarefas mais difíceis. Mas a diferença entre “Qwen aberto em um chat” e “Qwen dentro de um runtime agentic bem construído, com terminal, testes, contexto, memória, planning, review e loops de correção” é enorme.

E é justamente nessa segunda opção que eu acho que a ideia começa a ficar muito interessante.

Entendo, mas voltando pra extensão. Ela vai funcionar como um agente. É isso que estou mirando. Não corte meu barato kk, é possível com os modelos locais que mencionamos para o pc do trabalho e de casa? O que eu quero é ter disponível quando precisar minha extensão like codex, com meus modelos disponíveis. E contínuar desenvolvimendo minhas aplicações. Sendo limitado apenas pelo meu hardware local ou free endpoint limitado.

Sim. E aqui eu não quero esfriar a ideia porque, nesse caso, ela é tecnicamente viável. 😄

O que você está mirando com a extensão é justamente isto:

ter seu próprio “Codex” dentro do VS Code, usando os modelos que você tiver disponíveis naquele momento.

O agente não precisa ser GPT-5.6 Sol ou Fable 5 para ser um agente. O que define isso é principalmente o runtime da extensão: ferramentas, loop de execução, contexto, permissões, edição de arquivos, terminal, testes etc. O modelo é o cérebro que dirige esse sistema.

Inclusive, no PC de 6 GB de VRAM que já testamos, o qwen2.5-coder:7b conseguiu completar um fluxo agentic real de readFile → applyPatch → final. Ele não cabe totalmente na GPU — parte fica na RAM/CPU — então perde velocidade, mas funciona. Já o gemma4:e2b ficou totalmente na GPU e faz muito mais sentido como modelo rápido de contexto/condensação.

Então imagino a Nav dessa forma:

NAV
│
├── Agent Runtime
│ ├── planejamento
│ ├── loop de ferramentas
│ ├── contexto
│ ├── memória da tarefa
│ ├── permissões
│ └── verificação
│
├── Tools
│ ├── readFile
│ ├── searchFiles
│ ├── applyPatch
│ ├── createFile
│ ├── terminal
│ ├── tests
│ ├── git
│ └── ...
│
└── Model Router
│
├── Ollama Local
│ ├── Qwen Coder
│ ├── Gemma
│ └── outros modelos locais
│
├── NVIDIA endpoint
├── outros endpoints gratuitos
└── APIs pagas, se algum dia quiser

A parte que eu acho mais legal da sua ideia é justamente a independência do modelo.

Você chega no trabalho:

Nav
↓
Ollama localhost
↓
modelo adequado à máquina do trabalho

Chega em casa:

Nav
↓
Ollama localhost
↓
modelo melhor permitido pelo hardware de casa

E se naquele momento quiser mais inteligência:

Nav
↓
NVIDIA / endpoint gratuito
↓
modelo grande remoto

A extensão continua sendo a mesma. O agente continua sendo o mesmo. As ferramentas continuam sendo as mesmas.

Você só troca o cérebro.

E isso é exatamente por que aquela arquitetura genérica de providers que você começou na Nav é importante.

O modelo deveria ser quase uma configuração:

agent: {
provider: "ollama",
model: "qwen2.5-coder:7b"
}

ou:

agent: {
provider: "nvidia",
model: "nemotron..."
}

E futuramente:

agent: {
provider: "my-server",
model: "qwen3-coder-30b"
}

Sem reescrever o agente.

A diferença para Codex seria principalmente qualidade e velocidade do cérebro disponível.

Se você colocar:

modelo local 7B

ele vai cometer mais erros, precisar de mais ciclos, entender pior arquiteturas gigantes e talvez precisar que o runtime o ajude mais.

Se colocar:

modelo local 30B

a qualidade sobe.

Se colocar:

modelo gigantesco via endpoint

sobe novamente.

Mas:

read file
write file
search
terminal
npm test
git diff
corrigir erro
continuar tarefa

não depende de ter um modelo de US$20 milhões por trás.

Esse é justamente o trabalho da Nav.

E tem uma consequência muito boa: conforme os modelos open-source forem melhorando, sua extensão melhora praticamente de graça.

Hoje:

Qwen 7B

amanhã aparece um modelo 7B muito melhor:

NovoCoder 7B

Você baixa:

ollama pull novo-modelo

seleciona na Nav e pronto.

O runtime, ferramentas, UI, contexto, sistema de agentes, segurança e integração com VS Code que você desenvolveu continuam todos lá.

Então sua limitação acaba ficando muito próxima do que você descreveu:

hardware disponível + qualidade dos modelos locais + limites dos endpoints gratuitos que decidir usar.

E não uma limitação artificial do tipo:

“acabaram meus créditos do Codex, então meu agente parou de existir.”

Você sempre teria pelo menos o agente local.

No PC mais fraco ele pode ser um “Codex mais lento e menos inteligente”.

Na sua máquina melhor ele vira um agente consideravelmente mais competente.

Com uma futura GPU cloud de 24 GB:

Qwen 30B

ele sobe outro degrau.

E usando ocasionalmente um endpoint enorme:

Nemotron / modelos gratuitos disponíveis

outro degrau.

Mas é sempre a mesma Nav.

Na verdade, eu acho que essa deveria ser uma das ideias fundamentais do projeto:

Nav não é um modelo. Nav é o agente.

Os modelos são recursos que o agente utiliza.

Isso deixa o projeto muito mais interessante do que simplesmente criar uma interface para Ollama.
