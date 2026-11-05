# Scope Review Report — 2026-11-05

Status: accepted; on in the real conversation flow since 0.1.16, off in the runtime and benchmark defaults.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-11-05T19-55-11-516Z.json`

## Why

14 of the last 15 benchmark misses were scope misses. The change-set guard compares edits with the plan, so a file the agent wrongly plans passes it. In `multi-file-currency` the request says internal revenue reports stay in USD, and the agent still edited `src/admin/revenueReport.mjs`.

## Change

A `workspace.planChanges` with four or more non-test files, at least one not named by the request, is rejected once per run. The rejection asks the agent to check each file against the request and resubmit.

## Result

DeepSeek `deepseek-v4-flash`, `multi-file-currency` only, 10 repetitions per arm, no infrastructure failure.

| Arm | Verified | Distractor edits | Calls per cell | Input per cell |
| --- | --- | --- | --- | --- |
| Without review | 8/10 | 2 | 12.3 | 55,588 |
| With review | 10/10 | 0 | 13.3 | 65,616 |

The review fired in all 10 cells of its arm, and every plan that reached a write had four files. The two plans of five files were both in the arm without review.

## Limits

- One task and one provider. Ten repetitions per arm is a small sample.
- The review costs one extra call and about 18% more input on this task, and it also fires on broad plans that were already correct.
- It does not cover the other scope miss, a test edit accepted through the test guard's resubmission path.
