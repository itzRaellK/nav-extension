# C2 Harder Task Ladder Report — 2026-10-22

Status: accepted; closes C2 on its two tasks.

Artifacts:

- diagnostic, 1 repetition: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-22T13-14-50-311Z.json`
- measurement, 5 repetitions: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-22T13-34-44-992Z.json`

## Setup

Benchmark revision 4 (`07cc36f`), every C1 default on, raw replay, 1800s per cell. DeepSeek `deepseek-v4-flash` and Z.AI `glm-5.3-flash`.

- `distant-bug-invoice-tax` (`distant_bug`): invoices are one cent low in some regions. The cause is `Math.trunc` in a shared percentage helper, three calls from the symptom; discounts round down on purpose as a distractor. Only the helper may change.
- `multi-file-currency` (`multi_file_change`): euro support through the formatter and three consumers (four files), with an always-USD revenue report as a distractor.

New in the harness:

- Hidden evaluator tests, stored outside every task workspace, copied in after each run; a run must pass them to count as verified.
- The run config is deleted from the task workspace once loaded.

The exit rule was fixed before the run (plan item 17): a provider at or above 80% per task closes that task; below that, one named bottleneck and at most one intervention.

## Result

**19/20 verified** in the measurement run, 364 calls, no infrastructure failure, no correction phase, **no hidden-test failure in any cell**.

| Task | DeepSeek | GLM |
| --- | --- | --- |
| `distant-bug-invoice-tax` | **4/5**, median 33s | 5/5, median 448s |
| `multi-file-currency` | 5/5, median 37s | 5/5, median 344s |

Diagnostic run: 3/4 (the miss is described below).

Every verified run fixed the root cause in the shared helper and left discounts untouched. No run took the symptom fix in `tax.mjs`, which the offline validation showed would pass the visible tests and fail the hidden ones. In the multi-file task, every verified run changed exactly the four allowed files, and the euro sign placement and the USD default held under the hidden tests.

## The two misses: DeepSeek scope

Both misses are DeepSeek editing a file the request did not ask to change. In both cases the behavior was correct and the hidden test passed.

1. **Diagnostic, multi-file.** The first plan already listed the revenue report next to the four target files, and the run applied all five in one patch (+3/-2 on the report). The task did not recur in the five measurement repetitions (5/5).
2. **Measurement r4, distant bug.**
   - The root-cause fix in `percent.mjs` was correct.
   - The same patch added 19 lines of new assertions to `tests/invoice.test.mjs`; no existing assertion was removed.
   - Some of the new assertions were wrong, so the tests failed. The agent then reread all ten files three times and resubmitted a test edit. The unrequested-test-edit guard accepts a resubmission by design, and the agent fixed its own assertions.
   - The cell cost 432k tokens against 61-105k for the other four, which is why DeepSeek's cost per verified distant-bug task (192k) looks high.

GLM had no scope miss in 12 cells across both runs.

## Cost and latency

| Task × provider | Tokens per verified task |
| --- | --- |
| DeepSeek distant bug | 192k (82k median without the r4 outlier) |
| GLM distant bug | 172k |
| DeepSeek multi-file | 69k |
| GLM multi-file | 136k |

GLM remains 10-13x slower per task (6-9 minutes against 33-37 seconds). On these harder tasks it is no less correct than DeepSeek, and it was more disciplined about scope.

## Decision

The exit rule is met: every provider × task is at or above 80%, so C2 closes on these two tasks with no intervention. The named pattern, recorded for recurrence rather than acted on, is **DeepSeek scope overreach**: in 2 of 12 DeepSeek cells it added edits beyond the request, once to a distractor module and once as new tests, without breaking behavior. The test-edit guard's resubmission path let the second one through. Changing it requires recurrence on a further task, per the plan's gating rule.

What these tasks do not show: a correctness gap between the providers. Both find a distant root cause and coordinate a four-file change. The gap that remains is latency (GLM) and scope discipline (DeepSeek).
