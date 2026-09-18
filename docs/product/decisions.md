# Decisions

Status: active
Updated: 2026-09-18

## Purpose

Record durable project decisions in one place.

## Scope

Use this file for decisions that should survive context compaction and future refactors. Keep detailed implementation notes in the relevant architecture document.

Keep architecture decision records consolidated here. New records include a stable ID, date, status, context, decision, alternatives, consequences and evidence. Existing entries remain historical decisions; do not invent missing dates or retroactive evaluations.

## Current State

These decisions are active and should guide implementation unless a future decision explicitly replaces them.

## Decisions

### Nav Owns The Agent Runtime

Decision: Nav is the agent runtime; models are replaceable resources selected by role and capability.

Reason: This keeps the extension useful across local models, free endpoints and paid providers without coupling the system to one model family.

### Intent Is Orchestrated Before Routing

Decision: intent is resolved by `IntentOrchestrator`; `ModelRouter` only selects a model from an already resolved intent.

Reason: regex-based router intent made product behavior brittle and hid the real orchestration problem.

### Agent Tools Are The Boundary

Decision: the model can only request declared tools. Filesystem, terminal, Git, diagnostics and VS Code APIs stay behind tool implementations.

Reason: this keeps execution observable, permissioned, cancelable and testable.

### Validation Is A Runtime Concern

Decision: `AgentVerifier` owns post-edit verification using existing tools such as `git.diff`, `diagnostics.get` and `tests.run`.

Reason: validation must be consistent across models and should not depend on a model remembering to run checks.

### ProjectMemory Is Durable Context

Decision: stable project facts, conventions and completed agent run summaries are persisted per workspace.

Reason: long-running development should not depend only on the current context window.

### NavBrain Embeddings Are Capability-Based

Decision: NavBrain uses configured model profiles with capability `embedding` instead of a hardcoded embedding model setting.

Reason: embedding models are replaceable resources like chat, context and agent models; NavBrain should fail with clear onboarding when no embedding-capable model is configured.

### Broad Tasks Use Bounded Subtask Orchestration

Decision: broad Agent Mode work should be decomposed into sequential, dependency-aware subtasks with focused context packets. Each child uses the existing `AgentRuntime`, produces a compact receipt and is verified before dependent work continues.

Reason: Nav's job is to help any model focus. Small models need bounded tasks to fit in memory and avoid tool-loop drift. Larger models still benefit from explicit contracts, lower context waste, better auditability, safer undo/resume and verification boundaries.

Constraints:

- this is core orchestration, not an unrestricted multi-agent swarm or a small-model-only fallback;
- root and child work have independent budgets;
- child size is adaptive by model profile, risk, coupling and available context;
- child runs inherit the root change set and cannot mutate undeclared paths;
- runtime operation kinds stay closed; artifact `kind` and `role` labels stay open and semantic, optionally supplied by `workspace.planChanges` operation metadata;
- executable tool input shapes are reinforced through prompt shape cards and deterministic normalization before execution;
- exact file content is reread when required; child transcripts are replaced by receipts;
- execution is sequential until conflict detection and undo composition support safe parallelism.

### ADR-2026-09-18-01: Match Structured Command Evidence

Date: 2026-09-18. Status: accepted.

Context: a planned `node --check script.js` operation was not recognized because the terminal records the executable and arguments separately. The previous comparison ignored the arguments.

Decision: parse the planned literal command into executable and ordered arguments and compare them to the latest matching execution. Completion requires a confirmed zero exit code and no timeout. Reject malformed quoting and shell expressions in this comparison; preserve exact argument boundaries and case.

Alternatives: retaining string-only comparison preserves the reproduced defect. Comparing only the executable would accept different commands. Neither satisfies the evidence requirement.

Consequences: the verifier recognizes the correct execution without relaxing success criteria. This parser compares evidence; it does not execute shell syntax or change terminal permissions.

Evidence: [diagnosis, regression and focused live verification](../diagnostics/deepseek-2026-09-17.md#evidencia-de-comando-reproducao-e-correcao-em-1809), [implementation](../../src/core/agent/agentSubtaskCompletion.ts), [regression tests](../../src/test/agentSubtaskCompletion.test.ts).

Extension on the same date: the four-file contract migration exposed the same representation mismatch in the command scope guard before execution. Both comparisons now use the [shared literal parser](../../src/core/agent/agentCommandLine.ts). Scope matching preserves executable/argument boundaries, case and internal spaces; a bare executable does not authorize additional arguments. Explicit tool-name declarations retain their existing meaning, and terminal approval policy remains separate. [Runtime regressions](../../src/test/agentRuntime.test.ts) cover valid quoting and mismatches; the [live rerun](../diagnostics/deepseek-2026-09-17.md#mudanca-de-contrato-entre-quatro-arquivos-em-1809) executed the declared inline check successfully. This extends enforcement consistency without allowing placeholders or fuzzy matching.

The subsequent [verify.command regression](../diagnostics/deepseek-2026-09-17.md#escopo-de-verifycommand-no-terminal-em-1809) extends the scope filter consistently: both terminal and test tools consider concrete `command` and `verify` declarations. Previously, the terminal rejected a valid verification in mixed plans and ignored restrictions in verification-only plans. Structural matching and approval requirements remain unchanged. Five focused scenarios and the 330-test suite passed; the live mixed-plan check executed with exit code zero.

### ADR-2026-09-18-02: Read Companion Artifacts Within Subtask Write Boundaries

Date: 2026-09-18. Status: accepted.

Context: the CSS creation subtask could not read the HTML produced earlier. Its receipt omitted the selectors it needed. Enabling this read also exposed a merge defect: reading a previously created file could erase its mutation marker from the aggregate working set.

Decision: allow creation subtasks to read relevant workspace files and provide references to completed artifacts when reading tools are available. Keep each child's write scope enforced. When merging working sets, a later read refreshes the SHA while preserving the prior mutation operation.

Alternatives: relying only on the truncated receipt leaves exact interfaces unavailable. Expanding write permissions is unnecessary for consulting those interfaces. A richer Receipt V2 and explicit ContextEnvelope remain separate, unimplemented proposals.

Consequences: child tasks can consult current code and reuse its identifiers; cross-child reads preserve files for final verification. Reading is still model-directed and can be redundant. The change does not guarantee that the model interprets every interface correctly.

Evidence: [diagnosis, regression and live result](../diagnostics/deepseek-2026-09-17.md#integracao-htmlcss-em-1809), [subtask architecture](../architecture/subtask-orchestration.md), [scope tests](../../src/test/agentSubtasks.test.ts), [runner integration tests](../../src/test/agentConversationRunner.test.ts) and [working-set tests](../../src/test/agentCorrection.test.ts).

### ADR-2026-09-18-03: Preserve Fresh Reread Evidence

Date: 2026-09-18. Status: accepted.

Context: after executing an unchanged file read, the runtime replaced its content with a reference to a previous step. Bounded memory could omit that previous observation, leaving the model unable to recover the code through a reread.

Decision: preserve the content returned by file and range reads; apply the existing prompt limits afterwards. Keep loop guards and budgets unchanged.

Alternatives: retaining the SHA-based substitution reproduces the missing-evidence defect. Conditional deduplication would need to prove that the referenced content remains available in the actual prompt; that optimization is deferred.

Consequences: rereads can restore omitted evidence. This may send more content within the existing context limit; it does not establish fewer tool calls or lower token cost. Historical cache metrics must not be interpreted as a current redundancy measurement.

Evidence: [regressions and captured live requests](../diagnostics/deepseek-2026-09-17.md#releitura-e-memoria-limitada-em-1809), [runtime](../../src/core/agent/agentRuntime.ts), [native/JSON request regression tests](../../src/test/agentRuntime.test.ts).

### ADR-2026-09-18-04: Preserve Mutation Confirmations Across Plan Revisions

Date: 2026-09-18. Status: accepted.

Context: refining the validation commands of an already applied change set made the runtime request the same four edits again. Completion only consulted tool results after the latest plan observation.

Decision: retain confirmed workspace operations across consecutive revisions of the same change-set ID while their kind and path/rename endpoints remain in scope. Reset evidence for a different plan; discard removed operations and never restore their old confirmations merely because they are reintroduced. Failed writes and new operations remain pending. The rule applies within one runtime run.

Alternatives: counting all historical writes ignores plan boundaries; resetting on every revision reproduces unnecessary mutation requests. Matching explanatory prose would also discard confirmations when reasons are rephrased. Structural evidence remains distinct from functional verification.

Evidence: [trace, regressions and replay](../diagnostics/deepseek-2026-09-17.md#conclusao-apos-revisao-de-plano-em-1809). The 325-test suite passed. The live rerun produced correct code but failed on a separate verification path, so it is not evidence of reliable end-to-end completion.

### ADR-2026-09-18-05: Reserve Review Context For Recent Outcomes

Date: 2026-09-18. Status: accepted.

Context: unbounded tool inputs and metadata exhausted the review context before the latest successful verification. The reviewer saw earlier blocked attempts and reported that validation had never executed.

Decision: keep the 22K character limit, bound the introductory sections and individual evidence fields, and prioritize recent tool/verifier entries regardless of success or failure. Record execution outcomes before long text and preserve both ends of long observations. Mark omitted entries and truncated content explicitly; missing evidence is not a recorded failure.

Alternatives: increasing the overall limit postpones the same failure; retaining only successful evidence can conceal a later regression. Suppressing the warning without correcting its evidence would weaken review. No review bypass or new context architecture was introduced.

Consequences: recent results survive oversized plans, inputs and prose, but older or intermediate content may still be omitted. Structured status does not replace functional assertions or guarantee a complete review.

Evidence: [regressions, original-trace replay and live request](../diagnostics/deepseek-2026-09-17.md#evidencia-recente-no-contexto-do-revisor-em-1809), [implementation](../../src/core/agent/agentReviewer.ts), [tests](../../src/test/agentReviewer.test.ts). The 333-test suite passed; the live rerun completed with clean review and independent acceptance checks.

### ADR-2026-09-18-06: Ignore Negated Actions In Deterministic Fallback

Date: 2026-09-18. Status: accepted.

Context: the counter diagnostic exhausted the root planning steps without a structured change set. Deterministic inference matched `crie` inside `nao crie arquivos`, turning an edit request into creation subtasks over existing files. One attempt hit an already-exists error before overwriting the file.

Decision: infer fallback operation kinds from affirmative clause prefixes, normalizing accents and apostrophes. Ignore the remainder of a clause after a recognized negation, including coordinated verbs, while allowing subsequent sentences to express positive requests. Keep structured-plan selection, budgets and mutation approval/scope unchanged.

Alternatives: raising the planning budget does not repair classification; changing this fixture's wording hides the defect. A general natural-language intent parser is outside this correction. Conservative omission can leave ambiguous phrasing to the regular runtime instead of manufacturing a mutation request.

Evidence: [six failing regressions, 339-test suite and live rerun](../diagnostics/deepseek-2026-09-17.md#negacao-na-inferencia-de-operacoes-em-1809). The real fallback switched to `edit` with identical inputs and functional checks passed. A separate duplicated assignment remained in the generated JavaScript and was flagged by review; this decision does not claim to solve unnecessary edits or review completion policy.

### ADR-2026-09-18-07: Preserve Alternative File Scope

Date: 2026-09-18. Status: accepted.

Context: a counter fix allowed edits to `index.html e/ou src/app.js` as necessary. Deterministic fallback created both child mutations, and coverage normalization would also add the JS file to an HTML-only plan. The correct JS became a required mutation target.

Decision: recognize explicit alternative lists (`and/or`, `e/ou` with multiple file paths in the same clause). Do not infer a mandatory multi-file plan or add omitted mutations for those lists. Clarify this distinction in the root planning prompt. Keep concrete model plans, mutation evidence, approvals and existing runtime limits intact.

Alternatives: loosening completion evidence would allow an unperformed required write to pass. Blocking every review warning would also reject advisory findings and would not fix the invented obligation. A general natural-language scope parser is outside this correction.

Evidence: [four failing regressions, preserved multi-file planning and live rerun](../diagnostics/deepseek-2026-09-17.md#arquivos-alternativos-nao-sao-mutacoes-obrigatorias-em-1809); 344 tests, types, lint and build passed. The live run avoided the forced child graph and passed external acceptance, but still made and repaired an unnecessary JS mutation. This decision does not claim minimal edits or automatic handling of semantic issues mentioned only in prose.

### ADR-2026-09-18-08: Preserve Declared Subtask Issues Through Completion

Date: 2026-09-18. Status: accepted.

Context: a child introduced a duplicate assignment and acknowledged it in its final prose. Successful mutation evidence and diagnostics still produced a completed receipt with no unresolved issues; advisory review did not initiate correction.

Decision: carry `unresolvedIssues` on structured final decisions and require an explicit array for child completion. Combine declared issues with operation and verifier evidence. Missing/nonempty reports enter the existing bounded correction; reassess its final result and preserve failures in receipts instead of releasing downstream tasks. Keep the general runtime's prose compatibility and global review policy unchanged.

Alternatives: parsing arbitrary prose would make completion depend on uncertain text inference. Rejecting every review warning would conflate advice with known in-scope defects. A model declaration alone cannot replace operation evidence or independent validation.

Evidence: [eight failing regressions, 352-test suite and controlled replay](../diagnostics/deepseek-2026-09-17.md#pendencias-estruturadas-na-conclusao-de-subtarefas-em-1809). The replay entered real correction and removed the duplicate, but failed later on recovery budget after a scope violation. It remains a failed attempt; this decision establishes honest completion gating, not reliable autonomous recovery.

## Open Work

- Promote only durable decisions here.
- Keep exploratory notes in `../archive/` until they become policy.
