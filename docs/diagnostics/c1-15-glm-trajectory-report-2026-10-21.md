# C1.15 GLM Trajectory Report — 2026-10-21

Status: C1.15 accepted diagnostic report.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T11-04-37-936Z.json`, the first run with per-cell sanitized trajectories (model tool choices or final-answer length, executed tools with path, planned operations, error code and denial, runtime activity labels; no prompts, file contents or model text).

Setup: Z.AI `glm-5.3-flash`, `contract-consumer-mfa`, all current defaults, 1800s cap, 2 repetitions. 2/2 cells, 49 calls.

## Result

1/2 verified.

**Run 2 (verified, 374s) is the intended path.** Read the four files once, planned an edit that included `tests/loginFlow.test.mjs`, was blocked by the test-edit guard, re-planned `edit:src/ui/LoginForm.mjs` + `verify:npm test`, applied the patch, ran the tests and finished.

**Run 1 (no edit, 1271s) shows the loop.**

1. Read the four files, then read them all again (60-79s).
2. Planned with the test file; blocked (281s). Re-planned without it; **accepted** (329s): edits to `authTypes`, `authService` and `LoginForm` plus a test command.
3. Never called `workspace.applyPatch`. Read `authTypes`, `authService` and `LoginForm` again in rotating order, **11-12 times each**, with calls of 5-130s.
4. Submitted the same plan again (556s, accepted) and went back to reading.
5. Exhausted the step budget; the automatic continuation started with empty steps, so the pending change set was no longer in its working state.
6. Finished at 1179s without editing. No guard fired: the accepted `planChanges` counted as a mutation attempt for the premature-stop guard, and the runtime's loop detector only catches identical **consecutive** calls, while GLM interleaved its reads.

**Live network evidence for C1.13.** Run 1 hit three consecutive `network` failures at 351-364s and recovered under the backoff policy. This is the first confirmation of C1.13 on real Z.AI traffic.

## Diagnosis

The failure is not missing information or time. GLM reaches a correct, accepted plan and then does not commit to applying it, rereading unchanged files instead. Two runtime gaps let that end silently:

- a plan counts as an edit for the premature-stop guard;
- nothing points the agent back to pending operations while it keeps reading.

## Next (C1.16)

1. `hasAttemptedMutation` counts only accepted writes, never `workspace.planChanges`, so ending with only a plan, including in a continuation, triggers the premature-stop nudge.
2. Stalled change-set guidance: when an accepted change set has pending edits and three or more tool calls have happened since without a write, every following turn carries guidance naming the pending operations, stating that rereading unchanged files adds nothing, and asking to apply now or revise the plan. Behind `enableStalledChangeSetGuidance` (default on).

Measured on GLM `contract-consumer-mfa` with the stall guidance off and on, interleaved; change 1 is a rule correction present in both arms.

Harness note: the trajectory summary counted planner answers as final answers; only executor and correction finals are counted now.
