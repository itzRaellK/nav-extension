# Nav

Nav is a model-agnostic coding-agent harness for VS Code: it manages the context, tools and execution loop around configured language models to perform workspace tasks.

It is provider-agnostic: local Ollama models, NVIDIA models and OpenAI-compatible endpoints are configured as model profiles. Nav owns orchestration, context, workspace tools, permissions, verification, review, undo and ProjectMemory.

## Engineering Status

Nav is under active development. Multi-file execution has deterministic regression coverage and live diagnostics; repeatable reliability across tasks and models is still being evaluated.

The [Aurora Coffee case study](docs/diagnostics/deepseek-2026-09-17.md#estudo-de-caso-aurora-coffee) documents reproduced defects in command evidence matching, access to artifacts from previous subtasks, stale missing-file evidence after creation and rereads after context compaction. It connects failures to their causes, corrections, regression coverage and live verification. Per-run results include external browser checks and residual output defects. This is evidence for specific fixes, not a general success-rate or cost benchmark.

## What It Can Do

- Chat with configured local or cloud models.
- Route repository work into an agent loop.
- Read, create, edit, rename and delete workspace files with approval policy.
- Run allowlisted terminal commands and package validation scripts.
- Inspect `git.status`, `git.diff` and VS Code diagnostics.
- Preview changed HTML files during verifier runs.
- Review completed edits and surface findings in the activity receipt.
- Undo the last agent run when an undo plan is available.
- Use NavBrain, workspace attachments, context condensation and ProjectMemory for continuity.

## Getting Started

1. Run `Nav: Add Model` from the command palette.
2. Choose an installed Ollama model, a custom model, or an OpenAI-compatible endpoint such as the configured DeepSeek provider.
3. For cloud providers, run `Nav: Set Provider API Key` before testing models.
   Provider keys are stored as `provider.<provider>.apiKey`, for example
   `provider.deepseek.apiKey` or `provider.gemini.apiKey`. A model reuses the
   key that matches its `provider`, unless its profile sets `apiKeySecretKey`.
4. For Ollama, keep Ollama running at `http://localhost:11434` or update the model endpoint.
5. Open `Nav: Open Chat` and choose Auto, Chat or Agent mode.

Use the pulse button on a model card to test only that profile. Connection
tests preserve model configuration and Secret Storage keys even when a
provider is unavailable, rate-limited or misconfigured.

The Settings Hub model editor also supports optional child-agent limits per
profile: context window, output tokens, steps and artifacts grouped into one
subtask. Leave them blank to keep Nav's adaptive defaults. Explicit child limits
are always capped by the executor model's own context and output limits.

## Shadow Tutor

Shadow is the read-only tutor workflow: it opens only the necessary artifacts, with explanations beside the code they teach. Comments explain module and function responsibilities, inputs/outputs, important types and parameters, decisions, lifecycle, failure cases and how the pieces connect. This applies across languages, APIs, frameworks and databases. No study guide, exercise sheet or additional Markdown file is generated automatically.

Ask for **"essencial"**, **"guiado"** or **"aprofundado / a fundo"** to adjust comment detail; guided is the default. Brief setup, dependency and integration notes stay in chat. Formats without comment syntax, such as strict JSON, remain valid; necessary explanations go in chat. Explicitly requested documentation artifacts are still supported.

Shadow does not write project files, compile or execute the drafts. Version-sensitive documentation lookup uses the existing `nav.agent.web.enabled` opt-in and network approvals; unavailable evidence is not treated as verified compatibility.

## Useful Commands

- `Nav: Open Chat`
- `Nav: Add Model`
- `Nav: Test Models`
- `Nav: Test Ollama Connection`
- `Nav: Set Provider API Key`
- `Nav: Index Workspace With NavBrain`
- `Nav: NavBrain Status`
- `Nav: Inspect ProjectMemory Entry`

## Development

```powershell
npm install
npm run check-types
npm run lint
npm test
npm run package
```

To build a VSIX:

```powershell
npm run package:vsix
```

The generated package is written to `artifacts/vsix/`.

## Documentation

- [Documentation index and current handoff](docs/README.md)
- [Architecture and proposed evolution (Portuguese)](docs/arquitetura-e-evolucao.md)
- [Runtime architecture](docs/architecture/agent-runtime.md) and [subtask orchestration](docs/architecture/subtask-orchestration.md)
- [Architecture decisions](docs/product/decisions.md)
- [Evaluation protocol](docs/diagnostics/performance-quality.md#evaluation-protocol) and [live diagnostic evidence](docs/diagnostics/deepseek-2026-09-17.md)
