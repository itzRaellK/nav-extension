# NextDev — Architecture

## Objetivo

NextDev é uma extensão para Visual Studio Code voltada ao uso de modelos de IA como assistentes de programação.

O projeto deverá suportar modelos locais, inicialmente através do Ollama, e posteriormente modelos em cloud como Kimi, GLM e outros providers.

## Estrutura atual

```text
nextdev/
├── docs/
│   ├── context.md
│   └── architecture.md
│
├── src/
│   ├── extension.ts
│   ├── commands/
│   ├── core/
│   ├── providers/
│   └── ui/
│
├── package.json
└── ...
```

## `src/extension.ts`

Ponto de entrada da extensão.

Responsável por iniciar a NextDev quando o VS Code ativar a extensão e conectar os módulos principais do projeto.

Deve permanecer pequeno, evitando concentrar nele a lógica da aplicação.

## `src/commands/`

Contém os comandos disponibilizados pela extensão ao VS Code.

Exemplos futuros:

- Abrir o chat da NextDev.
- Explicar código selecionado.
- Enviar código para um modelo.
- Executar uma ação da IA.

Cada comando deverá apenas receber a ação do VS Code e encaminhá-la para a parte responsável pela lógica.

## `src/core/`

Contém a lógica central da NextDev.

Aqui ficarão funcionalidades que não pertencem diretamente à interface nem a um provider específico.

Exemplos futuros:

- Controle do agente.
- Gerenciamento de contexto.
- Coordenação de requisições.
- Controle de ferramentas disponíveis para a IA.
- Regras internas da aplicação.

Este diretório deverá ser independente do modelo utilizado sempre que possível.

## `src/providers/`

Contém as integrações com os modelos de IA.

Cada provider será responsável por saber como conversar com determinado serviço ou runtime.

Exemplos futuros:

```text
providers/
├── ollama/
├── kimi/
├── glm/
└── ...
```

O restante da NextDev não deverá precisar conhecer detalhes específicos da API de cada modelo.

## `src/ui/`

Contém tudo relacionado à interface visual da NextDev dentro do VS Code.

Exemplos futuros:

- Sidebar.
- Chat.
- Seletores de modelos.
- Botões.
- Exibição de respostas.
- Visualização de alterações propostas pela IA.

A interface não deverá concentrar regras de negócio ou comunicação direta com modelos.

## `docs/`

Documentação interna do projeto.

### `context.md`

Mantém contexto geral, decisões importantes e informações necessárias para continuar o desenvolvimento do projeto.

### `architecture.md`

Documenta a arquitetura técnica atual da NextDev, incluindo diretórios, responsabilidades e decisões estruturais.

Este arquivo deve ser atualizado sempre que uma mudança relevante na arquitetura for realizada.

## Princípio atual

A NextDev será construída incrementalmente.

Primeiro será criada uma base simples e funcional; novas camadas serão adicionadas apenas quando existir necessidade real.

A prioridade é manter cada parte com uma responsabilidade clara e evitar complexidade prematura.

## Estado atual

- Projeto TypeScript criado.
- Build utilizando esbuild.
- Extensão executada com sucesso no Extension Development Host.
- Comando inicial `Hello World` funcionando.
- Estrutura inicial de diretórios sendo definida.
- Nenhuma integração com IA implementada ainda.
