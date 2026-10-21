# Changelog

## Unreleased

- Fix: `workspace.applyPatch` wrote `$`, `## Unreleased

`, `# Changelog

`, `- Models: a model without a configured context window no longer falls back to 8,192 tokens when it is a cloud model. Known families use their published limit (GLM-5.3: 1,048,576), other cloud models 131,072, local endpoints keep 8,192. The settings list marks estimated windows. This restores step history, repository evidence and exploration for such models.
- Agent: retry model decisions that fail with a provider network error up to four times with exponential backoff (1s, 2s, 4s, 8s) instead of once after 250ms, so short connectivity drops no longer end the run.
- Agent: reject once a change set that edits test files the request did not ask to change; resubmitting it is accepted when a test is genuinely wrong. Tests named as a constraint ("keep the tests passing") are a reason not to edit them.
- Agent: when a request asks for a change and the agent finishes before applying any edit, nudge it once to apply the change or state explicitly that none is needed. Never after the user denies an edit, and never in subtasks or plan-only mode.
- Agent: a change set is a plan, not an edit; once three tool calls follow an accepted change set without a write, each turn names the pending operations and asks to apply or revise them.
- Agent: status, diff and diagnostics calls before the first edit count as exploration, not verification; running out of verification checks after an edit is applied lets the agent finish instead of failing the run.
- Agent: the prompt tells the model not to propose changes as diffs or code in its answer, and a rejected answer that carries one is told to apply that change with the edit tool.
- Benchmark: full-task pilot with interleaved arms, fault injection, partial reports and resume; fixed-task benchmark revision 3.

## 0.1.14 - 2026-10-19 (UI experiment)

- Remove the composer ellipsis menu and place NavBrain index/embedding actions directly beside the other input controls.
- Use one shared popup and selector renderer for mode, model, runtime and permissions, with matching trigger styling and keyboard behavior.
- Preserve selected values, per-mode models, live option refresh and focus; keep controls in one row at narrow widths.

## 0.1.13 - 2026-10-19 (UI experiment)

- Add runtime and permission shortcuts to the composer footer while retaining access through the options menu.
- Keep both entry points synchronized, anchor each popup to its trigger and preserve keyboard navigation and explicit selection.
- Use compact icon controls with descriptive tooltips in narrow sidebars and show short labels when space permits.

## 0.1.12 - 2026-10-19 (UI experiment)

- Unify composer control heights, corner radii, focus states and dropdown surfaces; replace the circular send button with the shared rounded rectangle.
- Replace click-to-cycle mode, runtime and permission controls with explicit choices. Secondary choices stay inside the options panel with back navigation.
- Add keyboard navigation, preserve per-mode model choices and retain explicit permissions when model controls refresh.
- Keep long model names within their available space in narrow sidebars; retain inline, collapsed activity in the conversation.

## 0.1.11 - 2026-10-19 (UI experiment)

- Anchor model and options popovers to the buttons that open them, with viewport bounds and vertical flipping when needed.
- Reposition open popovers when the sidebar resizes, model controls change width or the composer grows.
- Add geometry and production-script regression coverage for trigger alignment, clipping and limited vertical space.

## 0.1.10 - 2026-10-19 (UI experiment)

- Move live activity into the conversation as a compact disclosure, preserving inspectable steps and elapsed time after completion or cancellation.
- Keep approval actions visible when needed and flag verification/review findings in collapsed outcomes.
- Simplify the composer by moving runtime, autonomy and NavBrain maintenance into an options menu while retaining model, mode, attachments and stop controls.
- Follow VS Code light/dark colors and use its native toolbar for new conversations, history and settings.

## 0.1.9 - 2026-10-19

- Teach Shadow code through adjacent comments/docstrings explaining responsibilities, inputs/outputs, decisions and connections across technologies.
- Remove automatic study-guide documents, mandatory lesson sections and coverage worksheets. Keep only necessary artifacts and brief integration notes in chat, including configuration snippets.
- Limit structural correction to malformed delivery or missing requested code, retaining companion files, bounded retries, cancellation and explicit partial drafts.
- Preserve explicitly requested Markdown artifacts and valid syntax for formats that do not support comments.

## 0.1.8 - 2026-10-19

- Separate Shadow behavior coverage from manual setup and explicitly unrequested extensions, avoiding correction calls caused only by auxiliary checklist items.
- Show correction progress and classified failure reasons while preserving usable drafts and ordinary cancellation.
- Require tutorial explanations and validation expectations to agree with delivered code rather than inventing logs, cameras, editor settings or native guarantees.
- Expose safe context-condenser fallback categories in activity and context diagnostics. Local Gemma and Nomic probes passed; the original fallback exception remains unconfirmed.

## 0.1.7 - 2026-10-19

- Deliver coherent Shadow study units with up to eight necessary companion files and a separate read-only Markdown guide.
- Add essential/guided/deep tutoring contracts covering concepts, walkthrough, integration, validation, pitfalls, coverage and optional exercises.
- Preserve full explanations and multiline guidance; reject oversized, duplicate, unsafe or unfinished output without silent clipping.
- Add structural completeness assessment, one bounded correction and explicit partial delivery; retain usable work if correction fails and propagate cancellation.
- Expand version-aware documentation discovery and fetch candidate pages through existing network approvals and host policy.
- Keep generated code visibly uncompiled/unexecuted; structural tests do not establish API compatibility or teaching quality.

## 0.1.6 - 2026-09-20

- Expose versioned NavBrain source-change events only after a reconciliation is successfully committed for the observed workspace revision.
- Publish deterministic `added`, `updated` and `removed` deltas with source versions, scope/current revision metadata and no file contents; rename remains remove plus add.
- Emit no event for unchanged, failed, dirty or superseded attempts, and isolate listener/publisher failures from the committed reconciliation.
- Export the event through the versioned extension API for future consumers without implementing NavNeuron or epistemic invalidation.
- Validate the implementation with 465 passing tests, type checks, lint and the production build.

## 0.1.5 - 2026-09-20

- Reuse compatible NavBrain vectors by the SHA-256 of the exact embedding input and generate only missing or changed rows.
- Persist a versioned vector manifest with aligned input hashes and an explicit embedding-template version, while keeping legacy manifests readable for one-time migration.
- Treat provider, model, endpoint, template and source-index identity as part of vector currentness; stale vectors remain cacheable but cannot be used for semantic retrieval.
- Rebuild provisional cache hits safely if a provider changes vector dimensions under the same configured identity.
- Extend the installed-extension smoke to count embedding inputs, verify the v2 manifest and prove one-input regeneration after an offline single-file edit.
- Validate the deterministic implementation with 458 passing tests, type checks, lint and the production build.

## 0.1.4 — 2026-09-20

- Show a live task timer in the activity header, including while waiting for a model, tool or approval.
- Format task durations as minutes and seconds (and hours when needed), preserving millisecond metrics internally.
- Freeze the duration in the final receipt on completion, failure or cancellation; stop timers when the conversation is replaced.
- Add deterministic timing and webview lifecycle tests, including the minified production script. Provider streaming behavior is unchanged.
- Validate with 443 passing tests (25 new), type checks, lint and the production build.

## 0.1.3 — 2026-09-20

- Package the current private checkout with per-model connection checks and updated model/provider settings.
- Include the current subtask completion, receipts, resume selection and native reasoning replay improvements.
- Reconcile persisted NavBrain indexes against versioned workspace sources on bootstrap and live changes, with explicit validity states and concurrency guards.
- Preserve compatible NavBrain vectors on unchanged reopening; incremental embedding generation remains future work.
- Validate the reconciliation increment with 26 new deterministic cases and 418 passing tests in the full suite.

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
` and `$1` in replacement text as JavaScript replacement patterns, silently corrupting edits to template literals, shell, PHP or regex code (for example `` `${x}` `` became `` `${x}` ``). Replacement text is now inserted literally.
- Models: a model without a configured context window no longer falls back to 8,192 tokens when it is a cloud model. Known families use their published limit (GLM-5.3: 1,048,576), other cloud models 131,072, local endpoints keep 8,192. The settings list marks estimated windows. This restores step history, repository evidence and exploration for such models.
- Agent: retry model decisions that fail with a provider network error up to four times with exponential backoff (1s, 2s, 4s, 8s) instead of once after 250ms, so short connectivity drops no longer end the run.
- Agent: reject once a change set that edits test files the request did not ask to change; resubmitting it is accepted when a test is genuinely wrong. Tests named as a constraint ("keep the tests passing") are a reason not to edit them.
- Agent: when a request asks for a change and the agent finishes before applying any edit, nudge it once to apply the change or state explicitly that none is needed. Never after the user denies an edit, and never in subtasks or plan-only mode.
- Agent: a change set is a plan, not an edit; once three tool calls follow an accepted change set without a write, each turn names the pending operations and asks to apply or revise them.
- Agent: status, diff and diagnostics calls before the first edit count as exploration, not verification; running out of verification checks after an edit is applied lets the agent finish instead of failing the run.
- Agent: the prompt tells the model not to propose changes as diffs or code in its answer, and a rejected answer that carries one is told to apply that change with the edit tool.
- Benchmark: full-task pilot with interleaved arms, fault injection, partial reports and resume; fixed-task benchmark revision 3.

## 0.1.14 - 2026-10-19 (UI experiment)

- Remove the composer ellipsis menu and place NavBrain index/embedding actions directly beside the other input controls.
- Use one shared popup and selector renderer for mode, model, runtime and permissions, with matching trigger styling and keyboard behavior.
- Preserve selected values, per-mode models, live option refresh and focus; keep controls in one row at narrow widths.

## 0.1.13 - 2026-10-19 (UI experiment)

- Add runtime and permission shortcuts to the composer footer while retaining access through the options menu.
- Keep both entry points synchronized, anchor each popup to its trigger and preserve keyboard navigation and explicit selection.
- Use compact icon controls with descriptive tooltips in narrow sidebars and show short labels when space permits.

## 0.1.12 - 2026-10-19 (UI experiment)

- Unify composer control heights, corner radii, focus states and dropdown surfaces; replace the circular send button with the shared rounded rectangle.
- Replace click-to-cycle mode, runtime and permission controls with explicit choices. Secondary choices stay inside the options panel with back navigation.
- Add keyboard navigation, preserve per-mode model choices and retain explicit permissions when model controls refresh.
- Keep long model names within their available space in narrow sidebars; retain inline, collapsed activity in the conversation.

## 0.1.11 - 2026-10-19 (UI experiment)

- Anchor model and options popovers to the buttons that open them, with viewport bounds and vertical flipping when needed.
- Reposition open popovers when the sidebar resizes, model controls change width or the composer grows.
- Add geometry and production-script regression coverage for trigger alignment, clipping and limited vertical space.

## 0.1.10 - 2026-10-19 (UI experiment)

- Move live activity into the conversation as a compact disclosure, preserving inspectable steps and elapsed time after completion or cancellation.
- Keep approval actions visible when needed and flag verification/review findings in collapsed outcomes.
- Simplify the composer by moving runtime, autonomy and NavBrain maintenance into an options menu while retaining model, mode, attachments and stop controls.
- Follow VS Code light/dark colors and use its native toolbar for new conversations, history and settings.

## 0.1.9 - 2026-10-19

- Teach Shadow code through adjacent comments/docstrings explaining responsibilities, inputs/outputs, decisions and connections across technologies.
- Remove automatic study-guide documents, mandatory lesson sections and coverage worksheets. Keep only necessary artifacts and brief integration notes in chat, including configuration snippets.
- Limit structural correction to malformed delivery or missing requested code, retaining companion files, bounded retries, cancellation and explicit partial drafts.
- Preserve explicitly requested Markdown artifacts and valid syntax for formats that do not support comments.

## 0.1.8 - 2026-10-19

- Separate Shadow behavior coverage from manual setup and explicitly unrequested extensions, avoiding correction calls caused only by auxiliary checklist items.
- Show correction progress and classified failure reasons while preserving usable drafts and ordinary cancellation.
- Require tutorial explanations and validation expectations to agree with delivered code rather than inventing logs, cameras, editor settings or native guarantees.
- Expose safe context-condenser fallback categories in activity and context diagnostics. Local Gemma and Nomic probes passed; the original fallback exception remains unconfirmed.

## 0.1.7 - 2026-10-19

- Deliver coherent Shadow study units with up to eight necessary companion files and a separate read-only Markdown guide.
- Add essential/guided/deep tutoring contracts covering concepts, walkthrough, integration, validation, pitfalls, coverage and optional exercises.
- Preserve full explanations and multiline guidance; reject oversized, duplicate, unsafe or unfinished output without silent clipping.
- Add structural completeness assessment, one bounded correction and explicit partial delivery; retain usable work if correction fails and propagate cancellation.
- Expand version-aware documentation discovery and fetch candidate pages through existing network approvals and host policy.
- Keep generated code visibly uncompiled/unexecuted; structural tests do not establish API compatibility or teaching quality.

## 0.1.6 - 2026-09-20

- Expose versioned NavBrain source-change events only after a reconciliation is successfully committed for the observed workspace revision.
- Publish deterministic `added`, `updated` and `removed` deltas with source versions, scope/current revision metadata and no file contents; rename remains remove plus add.
- Emit no event for unchanged, failed, dirty or superseded attempts, and isolate listener/publisher failures from the committed reconciliation.
- Export the event through the versioned extension API for future consumers without implementing NavNeuron or epistemic invalidation.
- Validate the implementation with 465 passing tests, type checks, lint and the production build.

## 0.1.5 - 2026-09-20

- Reuse compatible NavBrain vectors by the SHA-256 of the exact embedding input and generate only missing or changed rows.
- Persist a versioned vector manifest with aligned input hashes and an explicit embedding-template version, while keeping legacy manifests readable for one-time migration.
- Treat provider, model, endpoint, template and source-index identity as part of vector currentness; stale vectors remain cacheable but cannot be used for semantic retrieval.
- Rebuild provisional cache hits safely if a provider changes vector dimensions under the same configured identity.
- Extend the installed-extension smoke to count embedding inputs, verify the v2 manifest and prove one-input regeneration after an offline single-file edit.
- Validate the deterministic implementation with 458 passing tests, type checks, lint and the production build.

## 0.1.4 — 2026-09-20

- Show a live task timer in the activity header, including while waiting for a model, tool or approval.
- Format task durations as minutes and seconds (and hours when needed), preserving millisecond metrics internally.
- Freeze the duration in the final receipt on completion, failure or cancellation; stop timers when the conversation is replaced.
- Add deterministic timing and webview lifecycle tests, including the minified production script. Provider streaming behavior is unchanged.
- Validate with 443 passing tests (25 new), type checks, lint and the production build.

## 0.1.3 — 2026-09-20

- Package the current private checkout with per-model connection checks and updated model/provider settings.
- Include the current subtask completion, receipts, resume selection and native reasoning replay improvements.
- Reconcile persisted NavBrain indexes against versioned workspace sources on bootstrap and live changes, with explicit validity states and concurrency guards.
- Preserve compatible NavBrain vectors on unchanged reopening; incremental embedding generation remains future work.
- Validate the reconciliation increment with 26 new deterministic cases and 418 passing tests in the full suite.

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
