# Release Readiness

Status: active
Updated: 2026-09-19

## Purpose

Define the concrete checklist for private installation and daily use after the Codex-like foundation.

## Scope

This document owns release validation, packaging, fresh-profile smoke checks and user-facing onboarding checks. It does not define new runtime features.

## Current State

Nav has the foundation needed for daily agent use: model configuration, intent orchestration, workspace tools, terminal validation, verifier/reviewer passes, undo, NavBrain, context condensation and ProjectMemory.

The release track is about proving that the extension can be installed, configured from zero and used privately without relying on development-only scaffolding. Public distribution is not planned.

The earlier release record reports passing preflight, production build, packaging and isolated installation as `nav.nav@0.0.1`. The current manifest is `0.1.2`; `0.1.1` evidence is historical. On September 17, type checks, lint, 285 deterministic tests and production VSIX packaging passed. Open windows need Reload Window to activate an installed update.

The [DeepSeek live report](../diagnostics/deepseek-2026-09-17.md) records successful real-provider edits, followup and exact undo. Explorer payload handling has automated coverage; physical drag/drop into the chat still needs interactive confirmation.

Current follow-up package `0.1.2`: the latest onboarding preflight passes **375 tests**, types, lint and build. A new production VSIX was installed into a genuinely isolated user-data/extensions pair and its bundle hash matched the checkout used for that smoke. The [private installed-VSIX smoke](../diagnostics/installed-vsix-smoke-2026-09-19.md) configured local Ollama from the fresh profile, completed and independently verified a simple approved agent edit, persisted ProjectMemory, and restored the exact original file through the Nav undo command. The current checkout also gives every model card an individual, non-destructive connection test: failures preserve both profile and API key and are classified as available, setup required or failed. This validates the private daily-use gate with one local provider; it does not imply public distribution.

## Release Checklist

- Done: run `npm run preflight`.
- Done: run `npm run package`.
- Done: build a VSIX with local `@vscode/vsce` through `npm run package:vsix`; output goes to `artifacts/vsix/`.
- Done: install the VSIX in a fresh VS Code profile.
- Done: packaged and installed extension id is `nav.nav@0.1.2`; earlier `0.0.1` and `0.1.1` evidence is historical.
- Done: confirm scaffold command `nav.helloWorld` is not registered.
- Done: confirm `Nav: Open Chat` opens the side view in the isolated installed VSIX.
- Confirm `Nav: Add Model` can add:
  - Done: an installed Ollama model;
  - Done in code and existing profile: DeepSeek as a custom OpenAI-compatible provider/model;
  - Out of scope on this machine: NVIDIA and other providers without credentials or access.
- Done: confirm `Nav: Set Provider API Key` exists as the generic secret-storage path for cloud/custom providers.
- Done: provider secrets use the canonical `provider.<provider>.apiKey` contract, with `apiKeySecretKey` as an explicit model override.
- Done deterministically: provider tests report available, setup-required and failed results without deleting profiles or secrets.
- Done: each model card can test only that profile, avoiding unrelated provider calls.
- Done for the running path: Ollama listed two installed models and `gemma4:e2b` returned `OK` through `/api/chat`.
- Done by operator confirmation: the configured DeepSeek V4 Flash profile passed the individual model test in the updated extension UI. No visual capture was retained.
- Confirm interactively when convenient: `Nav: Test Ollama Connection` reports a clear failure while Ollama is stopped. Do not stop a service in active use solely for this check.
- Done: confirm `Nav: Add Model` can add or mark an Ollama model with capability `embedding` for NavBrain semantic search.
- Confirm `Nav: Clear NavBrain Storage` removes the current workspace index and embeddings without touching repository files.
- Done: confirm a fresh profile can complete a simple agent edit with approval.
- Done: inspect the activity receipt for the run; persisted evidence independently confirms changed files, verifier/reviewer state and undo availability. No visual capture was retained.
- Done: confirm `Nav: Undo Last Agent Run` restores the exact original file.
- Done: confirm ProjectMemory persists and can inspect the useful completed run.

## Decisions

- The packaged extension must not expose scaffold commands such as `Hello World`.
- The VSIX should contain the bundled runtime, resources and metadata, not source, tests, docs or development output.
- Clean-profile smoke testing is the private-installation gate; live model E2Es remain diagnostic evidence, not a replacement for install testing.
- Connection tests are diagnostic and must never remove a configured profile or its Secret Storage key.

## Open Work

- Private provider onboarding is complete for local Ollama and the configured DeepSeek V4 Flash profile. The DeepSeek result is operator-confirmed without a retained visual capture; deterministic coverage protects the result classification and non-destructive behavior. NVIDIA and other unavailable providers are out of scope rather than blockers. NavBrain clearing and an intentional stopped-Ollama failure check remain optional maintenance checks.
