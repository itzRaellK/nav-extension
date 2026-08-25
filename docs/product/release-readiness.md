# Release Readiness

Status: active
Updated: 2026-08-23

## Purpose

Define the concrete checklist for shipping Nav after the Codex-like foundation.

## Scope

This document owns release validation, packaging, fresh-profile smoke checks and user-facing onboarding checks. It does not define new runtime features.

## Current State

Nav has the foundation needed for daily agent use: model configuration, intent orchestration, workspace tools, terminal validation, verifier/reviewer passes, undo, NavBrain, context condensation and ProjectMemory.

The release track is about proving that the extension can be installed, configured from zero and used without relying on development-only scaffolding.

Automated preflight, production build and VSIX packaging pass. The packaged extension installs into an isolated VS Code profile as `nav.nav@0.0.1`.

## Release Checklist

- Done: run `npm run preflight`.
- Done: run `npm run package`.
- Done: build a VSIX with local `@vscode/vsce` through `npm run package:vsix`; output goes to `artifacts/vsix/`.
- Done: install the VSIX in a fresh VS Code profile.
- Done: confirm packaged extension id is `nav.nav@0.0.1`.
- Done: confirm scaffold command `nav.helloWorld` is not registered.
- Confirm `Nav: Open Chat` opens the side view.
- Confirm `Nav: Add Model` can add:
  - a suggested NVIDIA model;
  - an installed Ollama model;
  - a custom provider/model;
  - an OpenAI-compatible endpoint with a Secret Storage API key.
- Done: confirm `Nav: Set Provider API Key` exists as the generic secret-storage path for cloud/custom providers.
- Done: provider secrets use the canonical `provider.<provider>.apiKey` contract, with `apiKeySecretKey` as an explicit model override.
- Confirm `Nav: Set Provider API Key` stores the key and provider tests report clear results.
- Confirm `Nav: Test Ollama Connection` reports a clear result with Ollama running and a clear failure when it is not.
- Confirm `Nav: Add Model` can add or mark an Ollama model with capability `embedding` for NavBrain semantic search.
- Confirm `Nav: Clear NavBrain Storage` removes the current workspace index and embeddings without touching repository files.
- Confirm a fresh profile can complete a simple agent edit with approval.
- Confirm the activity receipt shows files, commands, verifier/reviewer state and undo availability.
- Confirm `Nav: Undo Last Agent Run` reverts the simple edit.
- Confirm `Nav: Inspect ProjectMemory Entry` can inspect the run memory after a useful completed agent run.

## Decisions

- The packaged extension must not expose scaffold commands such as `Hello World`.
- The VSIX should contain the bundled runtime, resources and metadata, not source, tests, docs or development output.
- Clean-profile smoke testing is the release gate; live model E2Es remain diagnostic evidence, not a replacement for install testing.

## Open Work

- Complete the interactive fresh-profile smoke test with a real configured model.
