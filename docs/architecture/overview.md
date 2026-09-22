# Nav Architecture

Status: active
Updated: 2026-09-19

## Purpose

Describe the current architecture of Nav at a high level. This file is the map of the system, not a changelog and not a backlog.

## Scope

This document owns the stable boundaries between UI, orchestration, providers, context, NavBrain and the agent runtime.

Detailed agent behavior belongs in [`agent-runtime.md`](agent-runtime.md). Implemented multi-file decomposition and its remaining validation belong in [`subtask-orchestration.md`](subtask-orchestration.md). Context continuity belongs in [`context-pipeline.md`](context-pipeline.md). Benchmarks and investigations belong in [`../diagnostics/`](../diagnostics/).

The functional cognitive architecture belongs in [`epistemic-memory.md`](epistemic-memory.md). It separates recoverable memory, epistemic activation, decision-scoped attention, prompt projection, executive policy, action and consolidation. Biological systems are used there only to derive falsifiable engineering hypotheses; they are not component names or evidence that a mechanism works.

## Current State

Nav is a VS Code extension that can chat with configured AI models and run an agent workflow against the current workspace.

The product direction is provider-agnostic: local Ollama models, NVIDIA models and OpenAI-compatible endpoints are resources behind the same internal contracts. The model is not the application. Nav owns orchestration, context, tools, permissions, validation and memory.

Current major capabilities:

- Chat inside the VS Code Secondary Sidebar.
- Model profiles configured by the user in `nav.models`.
- Providers for NVIDIA, Ollama and generic OpenAI-compatible endpoints.
- Intent orchestration before model routing.
- Composer modes: `Auto`, `Chat`, `Agent` and `Shadow`.
- Runtime preference: `Any`, `Cloud` and `Local`.
- NavBrain workspace references with lexical search, embedding-capable model profiles, automatic bootstrap and live indexing.
- Context condenser using a dedicated model with capability `context`.
- Agent runtime with workspace tools, terminal, tests, diagnostics, Git, undo, working set, metrics and ProjectMemory.
- Settings Hub for models, providers, context, NavBrain and advanced controls, including context window, output token limit and raw provider request options.

## System Shape

```text
VS Code Extension Host
  -> ChatViewProvider / Webview UI
  -> IntentOrchestrator
  -> Conversation workflow resolver
  -> Context pipeline
       -> recent literal messages
       -> ProjectMemory
       -> workspace attachments
       -> NavBrain references
       -> ContextCondenser when useful
  -> ModelRouter
  -> ProviderFactory
  -> AIProvider
       -> NVIDIA
       -> Ollama
       -> OpenAI-compatible endpoint
  -> AgentRuntime when workflow is agent
       -> AgentTurnDriver
       -> AgentToolRegistry
       -> bounded working memory
       -> verifier
       -> undo plan
```

The implemented orchestration layer sits above `AgentRuntime`:

```text
AgentConversationRunner
  -> SubtaskOrchestrator for broad multi-file work
       -> AgentTaskGraph
       -> bounded per-file AgentRuntime child runs
       -> SubtaskReceipt aggregation
  -> AgentRuntime directly for focused work
```

`AgentRuntime` remains the only execution loop. The orchestrator decomposes and coordinates work; it does not bypass tools, approvals, change sets, verification or undo.

`agentTaskController.ts` coordinates bounded automatic continuations after recoverable runtime stops, preserving previous files, commands and observations. Provider timeout is a separate failure category, not a request to continue a step-limited task. Agent tools also include opt-in `web.search`/`web.fetch`; Shadow can receive external documentation context.

## Main Directories

```text
src/
  extension.ts
  commands/
  core/
    agent/
    context/
    navBrain/
    projectMemory/
    intentOrchestrator.ts
    modelRegistry.ts
    modelRouter.ts
    conversationWorkflow.ts
  providers/
    nvidia/
    ollama/
    openaiCompatible/
    providerFactory.ts
  ui/
    chatViewProvider.ts
    components/
    scripts/
    styles/
```

## Component Boundaries

`extension.ts` registers commands, views and lifecycle hooks. It should stay small.

`commands/` receives VS Code commands and delegates work to core services or UI providers.

`ui/` owns the webview, rendering, composer controls, Settings Hub and user-facing activity feed. It should not contain provider-specific logic.

`core/` owns product behavior: intent, routing, context, NavBrain, agent runtime, command policy, memory and verification.

`providers/` owns transport details. Providers implement the common `AIProvider` contract and normalize chat, native tool calling, cancellation and usage capability when available.

## Conversation Flow

```text
user message
  -> webview postMessage
  -> ChatViewProvider
  -> IntentOrchestrator
  -> workflow: chat or agent
  -> context package
  -> model selection
  -> provider call or AgentRuntime loop
  -> activity feed + final response
```

In `Auto`, intent decides the workflow. `Chat` and `Agent` are explicit overrides. The `ModelRouter` no longer owns intent detection; it selects a configured model after the intent is known.

## Provider Contract

`AIProvider` is the boundary between Nav and model runtimes. It normalizes:

- chat requests and responses;
- native tool calls when supported;
- JSON fallback when native tools are unavailable;
- cancellation;
- timeout behavior;
- optional usage metrics;
- provider capabilities such as streaming, warmup and structured output.

The UI and agent runtime should not branch on model names.

Model profiles remain provider-agnostic. A profile may point to a local Ollama model, NVIDIA model or any OpenAI-compatible endpoint by setting `provider`, `endpoint`, `apiKeySecretKey`, `model id`, capabilities and limits. The Settings Hub exposes the common limits directly:

- `contextWindow`: Nav's prompt and working-memory budget for the model.
- `maxTokens`: output token limit sent to the provider.
- `timeoutMs`: request timeout, edited in the UI as seconds.
- `agentSubtaskBudget`: optional child-agent overrides for context, output, steps and artifacts per task; omitted fields keep adaptive defaults and cannot exceed the executor profile.
- `requestOptions`: raw JSON merged into provider-specific request options, such as Ollama `num_ctx`/`keep_alive`/`think` or OpenAI-compatible `temperature`/`top_p`.

This keeps Bring Your Own Key cloud providers such as DeepSeek, Qwen/DashScope and OpenAI-compatible gateways on the same route as other model resources. Secrets stay in VS Code Secret Storage; endpoint and routing metadata stay in `nav.models`.

## Documentation Map

- [`agent-runtime.md`](agent-runtime.md): concrete agent loop, tools, safety and validation.
- [`subtask-orchestration.md`](subtask-orchestration.md): graph decomposition, child execution, receipt aggregation and pending validation.
- [`context-pipeline.md`](context-pipeline.md): context condensation, NavBrain references and continuity.
- [`epistemic-memory.md`](epistemic-memory.md): accepted conceptual architecture for NavNeuron, provenance, validity, evidence lifetime, WorkingSet, PromptProjection and executive control. DecisionState, RetentionLease, WorkingSet, PromptProjection, lifecycle-driven DecisionCheckpoint, run-scoped ActivationSession and the minimum Executive Controller have test-only experimental slices; production NavNeuron is not implemented.
- [`../product/vision.md`](../product/vision.md): product direction.
- [`../product/decisions.md`](../product/decisions.md): durable decisions.
- [`../product/roadmap-to-codex-like.md`](../product/roadmap-to-codex-like.md): closed checklist to finish the foundation.

## Decisions

- Nav is the orchestrator; models are replaceable execution resources.
- Intent is resolved before routing.
- Tools are registered and executed inside the Extension Host, never directly by the model.
- NavBrain provides verifiable workspace references, not universal truth.
- NavNeuron is the accepted future activation/validity/lifetime boundary inside the NavBrain subsystem; it is not an oracle, executor or implemented capability yet.
- Context condensation is optional, role-based and skipped when it has no value.
- Agent validation is a runtime concern, not a prompt convention.
- Broad work is decomposed by Nav; compact models are not expected to plan, retain and execute an entire repository change in one inference loop.

## Open Work

The architecture is functional but still has three consolidation targets:

- Extract more conversation/context orchestration out of `ChatViewProvider`.
- Validate and tune the implemented file-subtask orchestration and automatic continuations on current live models.
- Complete the interactive installed-VSIX smoke test.
