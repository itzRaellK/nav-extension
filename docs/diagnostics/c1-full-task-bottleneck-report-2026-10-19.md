# C1 Full-Task Bottleneck Report — 2026-10-19

Status: C1.10 accepted diagnostic report.

This report analyzes the C1.10 full-task raw baseline. It does not use raw prompts, raw responses, reasoning text or credentials; the artifacts store usage, latency, tool names, read/changed paths, verifier status and hashed final responses only. Primary artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-19T20-03-23-610Z.json` (5 repetitions). Supporting diagnostic run: `c1-full-task-pilot-2026-10-19T18-32-46-424Z`.

Setup: Arm A raw replay through the real `AgentConversationRunner` (planner, executor, verifier, bounded correction, reviewer), standard read/write/git/diagnostics/tests tools, approvals auto-approved, 600s per cell. Tasks: `local-edit-cart-count`, `contract-consumer-mfa`, `test-fail-correction-price` (benchmark revision 2). Providers: DeepSeek `deepseek-v4-flash` (`deepseek-default`) and Z.AI `glm-5.3-flash` (`glm-low`). A cell is verified correct only when the run completes, the agent verifier passes, an independent `npm test` outside the agent passes, required provenance was read, and mutations stay inside `allowedMutations`.

## Executive diagnosis

The run completed 30/30 planned cells in 366 provider calls with 0 infrastructure failures and no call-cap breach. **9/30 cells were verified correct.**

| Provider × task | Verified | Cost per verified correct task | Median cell time | Dominant failure |
| --- | --- | --- | --- | --- |
| DeepSeek × local edit | 5/5 | 31.0k tokens, 8.6 calls, 14.8s provider | 17.6s | — |
| DeepSeek × contract/consumer | 0/5 | — | 28.3s | out-of-scope mutation (5/5), incl. the test file |
| DeepSeek × test-fail correction | 1/5 | 203k tokens, 44 calls, 84.8s provider | 11.8s | ended without editing, asking a question (3/5) |
| GLM × local edit | 2/5 | 83.8k tokens, 23.5 calls, 627s provider | 299.7s | provider network failure (2/5) |
| GLM × contract/consumer | 1/5 | 612k tokens, 91 calls, 2500s provider | 573.6s | timeout (2/5), network (1/5) |
| GLM × test-fail correction | 0/5 | — | 600.0s | timeout (3/5) |

The two providers fail for different reasons, so there is no single bottleneck across the matrix:

- **GLM/Z.AI: completion latency, as hypothesized.** Per-call input is the same as DeepSeek (median `4221` vs `4192` tokens), yet median per-call latency is `11.5s-15.7s` against DeepSeek `1.6s-2.1s`, with p90 `60s-82s` and max `182s`. Calls over 30s are 57 of 227 GLM calls but carry **69%** of GLM provider time. The executor phase carries `81%-92%` of GLM provider time. Reasoning p90 per call is `1.1k-3.4k` tokens, max `7.2k`. Input/request shape is not the differentiator.
- **GLM/Z.AI: provider reliability is a second, separate cost.** 23 calls failed (mostly `network`, some `timeout`), consuming 22% of GLM provider time and directly failing 5 runs.
- **GLM/Z.AI: the latency tail censors correct work.** In 2 of 3 `test-fail-correction-price` timeouts, the independent test already passed when the 600s cap hit; the run was still in verification/review. Some GLM failures are therefore slow successes, not wrong answers.
- **DeepSeek: behavior, not cost.** DeepSeek is fast and cheap per call. Its losses are (a) premature confirmation: on `test-fail-correction-price` it read the right files, did not mutate and ended with a question in 3/5 repetitions (and in both earlier diagnostic attempts on that task or on `contract-consumer-mfa`); and (b) scope discipline: on `contract-consumer-mfa` the agent verifier and the independent test passed in 5/5, but every run patched four files including `tests/loginFlow.test.mjs`.

## Correction — provider profile

The manifest labels the GLM profile `glm-low`, but the configured VS Code profile used by the run has `requestOptions: {}` and `maxTokens: 131072`. Agent executor, planner and reviewer turns therefore ran with the provider default reasoning behavior; only commit-only turns use the `fast` request policy (`reasoning_effort: "low"`). The reasoning volume above is the default GLM behavior, not a low-effort profile. This makes the C1.11 arms clean: Arm A is the current profile, Arm B disables thinking.

## Hypothesis verdict

`h-full-task-completion-variance` is **supported for GLM/Z.AI and not supported for DeepSeek**. On GLM, completion-side latency in the executor phase, concentrated in a heavy tail of long reasoning calls, dominates cost per verified correct task, while input shape is equal to DeepSeek's. On DeepSeek, cost per verified correct task is driven by correctness losses from agent behavior, not by completion variance.

## Secondary signals

- **Truncation loop recurred.** The diagnostic run showed nine consecutive identical GLM executor calls (`3048` reasoning tokens each). In the 5-repetition run, `contract-consumer-mfa` repetition 5 had 10 consecutive identical high-reasoning calls, and `test-fail-correction-price` had runs of 2-3. Pattern: the same high-reasoning turn is regenerated with identical usage and no progress is made. With `maxTokens` at `131072` this is not output-budget truncation; the artifact cannot yet say whether the runtime rejected the turn and retried, or the model repeated the same decision. Frequency is 1 severe instance in 15 GLM cells, so this is a real but secondary failure mode.
- **Reread spiral on GLM.** On a four-file fixture GLM issued up to `28-33` `workspace.readFile` calls per cell (`contract-consumer-mfa`, `test-fail-correction-price`), against 3-9 for DeepSeek. This multiplies the latency tail because each extra turn is a slow call.
- **Test-file mutation on both providers.** Besides DeepSeek's 5/5 on contract/consumer, GLM edited a test file once on local edit and once on test-fail correction. The current artifact records which files changed, not how, so it cannot yet say whether tests were weakened or only extended.
- **Correction path works but rarely runs.** DeepSeek reached correction in 1/5 (and passed it in the diagnostic run); that run's correction failed. GLM never reached correction in the 5-repetition run because it timed out or failed first.

## Manifest caveat

`contract-consumer-mfa` allows mutations only in `src/auth/authService.mjs` and `src/ui/LoginForm.mjs`, while its objective says the MFA state should be "surfaced through the service contract". Editing `src/auth/authTypes.mjs` is therefore a defensible reading. The test-file edit is not. A future benchmark revision should either allow `authTypes.mjs` or reword the objective, and the harness should record per-file line deltas for test files before treating them as scope violations of equal weight.

## What this rules out for now

- Input/context reduction as the next lever for full tasks: input per call is equal across providers, and the provider that loses is the one with equal input and much slower completion.
- New architecture (NavNeuron services, graphs, controller layers): none of the observed losses points to missing memory or coordination; they are completion latency, provider reliability, premature confirmation and scope discipline.

## Recommended next gate

C1 rules allow one variable per gate. Two candidates are measured and independent; ranked by expected effect on cost per verified correct task:

1. **C1.11 candidate — GLM completion-shape arm.** Same matrix, GLM only, Arm A vs a request-option arm that disables or caps thinking for executor turns (the harness already supports `--thinking-type` and `--reasoning-effort`). Hypothesis: lower per-call latency tail and fewer truncation loops without lowering verified correct count. Success: higher verified count within 600s and lower provider time per verified task, with no new scope violations. This is a request-option change only, so it is cheap and fully reversible.
2. **C1.12 candidate — executor action discipline.** A runtime guard against (a) ending a mutation task with a question before any edit when the goal is explicit, and (b) mutating test files the goal did not mention. Measured on DeepSeek first because its failures are behavioral and its runs are fast. This changes runtime behavior and must be gated separately from C1.11.

Harness follow-ups before either gate: record per-file line deltas for changed files, and record which phase was running when a cell timed out.

## Evidence summary

- Totals: 366 calls, 23 failed; 1.63M input, 225k output, 154k reasoning tokens; 6,659s provider time.
- DeepSeek: 139 calls, 0 failed, median call `1.6s-2.1s`, max `6.3s`; reasoning tokens not reported by the provider.
- GLM: 227 calls, 23 failed, median call `11.5s-15.7s`, p90 `60s-82s`, max `182s`; reasoning p90 `1.1k-3.4k`, max `7.2k`.
- Phase share of provider time: DeepSeek executor `55%-75%`, correction `25%` where it ran; GLM executor `81%-92%`.

## C1.10 conclusion

Gate C1.10 passes: the report covers both providers on all three tasks with 5 repetitions and names the dominant phase and variable per provider. For GLM/Z.AI the bottleneck is executor completion latency, driven by a heavy tail of long reasoning calls, compounded by provider network failures. For DeepSeek it is agent behavior: premature confirmation and scope discipline. No runtime intervention is authorized by this report alone; the next step is to choose between the C1.11 and C1.12 candidates.
