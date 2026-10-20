# C1.14b GLM Contract/Consumer Report — 2026-10-20

Status: C1.14b accepted diagnostic report.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-20T19-20-51-596Z.json`.

Setup: Z.AI `glm-5.3-flash`, `contract-consumer-mfa` only, benchmark revision 3, all C1 defaults plus the C1.14 guard fix, 5 repetitions, **1800s** cell cap. 5/5 cells, 181 calls, 0 infrastructure failures, 0 network errors.

## Result

**0/5 verified, within 600s and within 1800s.** Cells took 647-1129s (median 848s). Time is not the constraint on this task.

| Run | Time | `readFile` | `planChanges` | Outcome |
| --- | --- | --- | --- | --- |
| 1 | 848s | 71 | 4 | step budget exhausted, no edit |
| 2 | 891s | 29 | 3 | completed, no edit |
| 3 | 1129s | 35 | 2 | completed, no edit |
| 4 | 647s | 34 | 5 | correct `LoginForm.mjs` edit (independent test passed), run ended in a runtime failure |
| 5 | 784s | 58 | 4 | runtime failure, no edit |

Every run had its test-file plan blocked once by the test-edit guard. The premature-stop guard fired in none: GLM also produced accepted change sets that it never applied, and an accepted `workspace.planChanges` still counts as a mutation attempt.

## Limits of this artifact

The harness records tool counts, paths read and changed, but not the step sequence or the runtime failure message. It cannot show why run 4 failed after a correct edit, or the exact read/plan loop. No runtime change is justified until that is visible.

## Next

C1.15: record a sanitized step trajectory per cell (tool name, path, error code, runtime failure message; no file content or model text), rerun this task on GLM with 2 repetitions, then design the fix. Likely candidates: an accepted-but-unapplied change set should not count as a mutation attempt, and the reread spiral.
