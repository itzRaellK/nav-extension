# C1.12 Executor Action Discipline Report — 2026-10-20

Status: C1.12 accepted diagnostic report.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-20T15-48-49-671Z.json`. Sanitized usage, latency, tool names, paths, per-file line deltas, verifier status and intervention counters only.

Setup: DeepSeek `deepseek-v4-flash`, full-task matrix, 5 repetitions. Each cell ran Arm A (`enableActionDiscipline: false`, the previous runtime) and Arm B (guards on) back to back. 30/30 cells, 310 calls, 0 infrastructure failures.

## Result

| Task | Arm A verified | Arm B verified | Guard interventions in B |
| --- | --- | --- | --- |
| local edit | 5/5 | 5/5 | none |
| test-fail correction | 1/5 | 3/5 | none |
| contract/consumer | 0/5 | 0/5 | 5 test-edit blocks, 1 premature-confirmation nudge |

Cost on local edit was unchanged (about 34k tokens, 9.5 calls and 15.5s provider time per verified task in both arms).

## What the guards did

**Unrequested test edits: works.** On contract/consumer every Arm B run planned an edit to `tests/loginFlow.test.mjs`, was blocked once, and then completed without touching the test (0/5 test edits against 2/5 in Arm A, where the edits added 5 and removed 2 assertion lines). No Arm B run resubmitted the test path, so the "insist to proceed" escape was never needed. After the block, all 5 Arm B runs passed the agent verifier and the independent test; their only blocker is the edit to `src/auth/authTypes.mjs`, which the C1.10 report already flagged as a defensible reading of an objective that says "surfaced through the service contract". Under that reading Arm B solves contract/consumer in 5/5 against Arm A's 3/5 (two Arm A runs stopped without editing, two of the three that edited also changed the test).

**Premature confirmation: too narrow.** The guard fired once in 15 Arm B cells (contract/consumer, after which that run edited and passed). The Arm B improvement on test-fail correction (3/5 against 1/5) is **not** attributable to the guard: it never fired on that task. The two Arm B failures there stopped without editing and without asking a question, so the permission-request trigger did not match. Across both arms, DeepSeek's stop-without-editing mode appears both as a permission question (3 Arm A cells) and as a plain explanation of the fix with no edit (1 Arm A and 2 Arm B cells). The test-fail difference between arms is within run-to-run variance for 5 repetitions.

## Verdict

- Keep the unrequested-test-edit guard on by default: clear effect, no cost increase, no false positives observed.
- Keep the premature-confirmation guard on (one correct intervention, no false positives), but it does not address the dominant DeepSeek failure on test-fail correction.
- Next refinement (C1.12b): trigger on "explicit change goal + final answer before any mutation attempt" regardless of whether the answer is phrased as a question, still bounded to one nudge, with guidance that lets the model state explicitly that no change is needed.

## Benchmark caveat

`contract-consumer-mfa` should allow `src/auth/authTypes.mjs` (benchmark revision 3) or reword its objective. With the current revision, a behaviorally correct run that respects the test contract scores 0/5.
