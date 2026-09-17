# Changelog

## 0.1.2

- Retry malformed native tool arguments once with corrective feedback, activity reporting and cancellation support.
- Identify output-limit truncation and report original tool names without logging file contents; rejected responses never execute tools.
- Add an empty-workspace landing-page scenario to the configured DeepSeek diagnostic.
- Preserve history order when large file writes are summarized, preventing older plans from appearing after newer write receipts.

## 0.1.1

- Encode native tool names for OpenAI-compatible endpoints, including DeepSeek, and restore Nav names in responses.
- Preserve file mutation evidence after rereads so verifier and reviewer still run.
- Accept Explorer resource/editor drag payloads across the conversation area.
- Add a configured DeepSeek diagnostic with saved credentials, bounded stages and independent outcome/undo checks.

## 0.0.1

Initial Nav foundation release.

- Added provider-agnostic model profiles for NVIDIA, Ollama and OpenAI-compatible endpoints.
- Added intent orchestration, Auto/Chat/Agent workflow selection and explicit model selection.
- Added agent runtime with workspace reads/writes, terminal commands, package validation, Git, diagnostics, browser preview and NavBrain tools.
- Added approval policy for file edits, destructive actions, unlisted commands and package installs.
- Added verifier, one correction pass, reviewer, run history, activity receipt and undo for agent runs.
- Added NavBrain indexing, semantic search, automatic bootstrap, live indexing and context retrieval.
- Added context condensation with dedicated context-capable models.
- Added ProjectMemory for durable workspace facts and useful completed agent run summaries.
- Added local and cloud live E2E coverage plus deterministic regression tests for runtime behavior.
