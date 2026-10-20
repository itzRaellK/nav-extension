# C1.14 GLM Confirmation Report — 2026-10-20

Status: C1.14 accepted diagnostic report.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-20T17-37-09-637Z.json`. Sanitized usage, latency, tool names, paths, per-file deltas, verifier status and intervention counters only.

Setup: Z.AI `glm-5.3-flash`, provider-default reasoning, benchmark revision 3, action discipline on (`before_mutation` premature-stop trigger, test-edit guard), `backoff` network retry, 600s per cell, 5 repetitions. 15/15 cells, 277 calls, 0 infrastructure failures.

## Result

| Task | Verified | Median cell | Notes |
| --- | --- | --- | --- |
| local edit | 5/5 | 185s | 57k tokens, 13.6 calls per verified task |
| test-fail correction | 4/5 | 324s | one 600s timeout |
| contract/consumer | 0/5 | 600s | 3 timeouts, 2 runs finished without any edit |

## Findings

**Network retry was not exercised.** No `network` error occurred on real traffic during the run (4 failed calls, all cancellations at cell timeout). C1.13's policy is therefore neither confirmed nor contradicted on live Z.AI traffic; it stays validated only by fault injection.

**Guard interaction bug (fixed).** In both contract/consumer runs that finished without editing, the test-edit guard rejected a change set that included `tests/loginFlow.test.mjs`, GLM then ended without any edit, and the premature-stop guard did not fire. Cause: `hasAttemptedMutation` counted the rejected `workspace.planChanges` as a mutation attempt. Fix: only steps with a non-error observation count, so a rejected plan or a failed write no longer suppresses the premature-stop nudge. A regression test reproduces the exact sequence.

**GLM latency tail on contract/consumer persists.** The three timeouts read files 19-49 times on a four-file fixture with median call latency around 8s and calls up to 203s. This matches C1.10 and C1.11 (Arm A 1/5, 4 timeouts) and is independent of the guard bug.

## Next

C1.14b reruns `contract-consumer-mfa` on GLM with the fix, 5 repetitions, and a 1800s cell cap so the time GLM actually needs is observed; verified-within-600s is derived from elapsed time for comparison with earlier runs.
