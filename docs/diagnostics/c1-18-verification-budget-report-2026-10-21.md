# C1.18 Verification Budget Report — 2026-10-21

Status: C1.18 accepted diagnostic report; also the first full GLM baseline on the corrected context window.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T15-39-19-504Z.json`.

Setup: Z.AI `glm-5.3-flash`, all three full tasks, benchmark revision 3, context window resolved to 1,048,576 (`known-model`) in every cell, all current defaults, `verificationBudgetPolicy` `strict` vs `post_edit` interleaved per cell, 2 repetitions, 1800s cap. 12/12 cells, 199 calls, 0 infrastructure failures.

## Result

| Task | `strict` | `post_edit` |
| --- | --- | --- |
| local edit | 2/2 | 2/2 |
| contract/consumer | 1/2 | 2/2 |
| test-fail correction | 2/2 | 2/2 |
| **Total** | **5/6** | **6/6** |

The only failure is the targeted mode: on contract/consumer the `strict` arm applied the correct edit (independent test passed) and was then failed by `ERR_BUDGET_EXCEEDED` on verification cycles. No `post_edit` cell hit a budget limit. With 2 repetitions the arm difference is one cell; the mechanism, not the count, is the evidence, and it matches the three C1.16/C1.17 cells with the same signature.

Cost per verified task was similar on local edit, lower for `post_edit` on contract/consumer (139k vs 375k tokens, partly because the `strict` failure's cost is spread over one verified run), and higher for `post_edit` on test-fail correction, driven by one cell unrelated to the budget (below).

## GLM baseline on the corrected window

| Task | Verified | Median cell |
| --- | --- | --- |
| local edit | 4/4 | 226s |
| contract/consumer | 3/4 | 510s |
| test-fail correction | 4/4 | 355s |
| **Total** | **11/12** | |

For comparison, C1.14 (same defaults except the 8,192-token default window and the strict budget) verified 9/15, with contract/consumer 0/5.

Six `network` failures occurred across the run; every one was recovered by the backoff policy (C1.13), the second live confirmation.

## Remaining failure mode

The second `post_edit` test-fail cell verified but took 1214s: after its plan it produced 16 final answers, 15 rejected by the runtime's pending-change-set checks, before applying the edit. This is the same "answers with long final text instead of calling the edit tool" pattern seen once in C1.17. It now accounts for most of the remaining GLM time cost.

## Verdict

Keep `post_edit` as the default verification budget policy.
