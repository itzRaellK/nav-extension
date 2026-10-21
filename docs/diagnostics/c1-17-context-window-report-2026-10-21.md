# C1.17 Context Window Report — 2026-10-21

Status: C1.17 accepted diagnostic report; also records the C1.16 measurement under the corrected context window.

Artifacts:

- C1.17: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T13-16-00-549Z.json`
- C1.16 rerun: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T11-38-55-516Z.json`

Both runs: Z.AI `glm-5.3-flash`, `contract-consumer-mfa`, benchmark revision 3, all current defaults, 1800s cap, arms interleaved per cell, 3 repetitions.

## C1.17: forced 8,192 vs resolved window

| Arm | Window (source) | Verified | Median cell | Reads of one file (max) | Outcome of failures |
| --- | --- | --- | --- | --- | --- |
| A | 8,192 (forced) | **0/3** | 1685s | 15-19 | 2 runtime `ERR_BUDGET_EXCEEDED` (verification cycles), 1 step budget exhausted |
| B | 1,048,576 (`known-model`) | **2/3** | 390s | 2-4 | 1 finished without editing |

Verified cells in Arm B cost 263k known tokens, 29.5 provider calls and 765s provider time each. The hypothesis holds: with the window resolved, GLM reads each file a few times, applies the plan and finishes in about six minutes; at 8,192 tokens it rereads 15-19 times and fails after about 28 minutes.

## C1.16 under the corrected window

The C1.16 run was interrupted after two 8k cells. Its VS Code development window stayed open; when C1.17 was launched it reloaded that window with the new build, which restarted C1.16 from scratch with the resolved window (every cell records `contextWindow: 1048576, source: known-model`). The two 8k cells were overwritten. The result is therefore C1.16 measured on the corrected window:

| Arm | Verified |
| --- | --- |
| stall guidance off | 1/3 |
| stall guidance on | **3/3** |

Both failures in the off arm made the correct edit (the independent test passed) and then ended in a runtime `ERR_BUDGET_EXCEEDED` on verification cycles (limit 3); one of them also edited `tests/loginFlow.test.mjs` after insisting past the test-edit guard. Three repetitions are too few to attribute the gap to the guidance alone. The guidance stays on by default: no regressions or false positives observed.

## GLM on contract/consumer across corrected-window cells

6/9 verified (C1.16 both arms 4/6, C1.17 Arm B 2/3), against 0/5 in C1.14b and 1/2 in C1.15 under the 8,192 default.

## Remaining failure modes (candidates)

1. **Verification-cycle budget ends correct runs.** Three cells across both runs had a correct edit and a passing independent test, but the runtime stopped at `maxVerificationCycles: 3` and reported failure.
2. **Edits written as final text.** The failed Arm B cell in C1.17 accepted a plan, then produced 11 final answers of 2-3k characters, 10 of them rejected by the runtime's pending-change-set checks, without ever calling `workspace.applyPatch`. Content is not stored, so whether those answers contain the patch in prose is inferred from their size and position, not observed.

## Harness lesson

Stopping the Node launcher does not close the VS Code development window, and launching another run reuses that window. The launcher must detect an open development window for the same extension and refuse to start, and interrupting a run must close its window.
