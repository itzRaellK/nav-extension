# C4 Prompt Cache Report — 2026-11-05

Status: diagnostic; `stablePrefix` stays off by default.

Artifacts:

- baseline, 25 cells: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-11-05T18-18-39-508Z.json`
- comparison, 50 cells: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-11-05T18-44-52-425Z.json`
- continuation smoke: `artifacts/agent-conversation-continuation-projection-smoke/conversation-continuation-projection-2026-11-05T19-15-27-437Z.json`

## Question

How much of the agent prompt does the provider cache reuse, what breaks that reuse, and does the default-off continuation projection help?

## Setup

DeepSeek `deepseek-v4-flash` on the literal context policy, five full tasks, 5 repetitions per arm. Cached tokens are now kept per call and summed into a hit rate over the calls that report them.

## Baseline

63.1% of input tokens were cached, with 24/25 cells verified: executor 66.3%, planner 79.1%, reviewer 1.6%. There were no continuations.

A temporary probe hashed the tools and each message of consecutive executor requests in two cells. Plain appends kept the prefix. It broke at three points:

- when writes unlock, the tools go from 8 to 10 and the system prompt changes, once per run;
- when runtime guidance enters the second message, for two consecutive turns;
- when the history window fills, on every following turn, because a step leaves and the second message is rewritten with receipts.

## Stable prefix comparison

`stablePrefix` moves per-turn text after the replayed steps, drops old steps in batches and keeps one context limit across turns. It does not change the write unlock.

| Arm | Verified | Calls | Input tokens | Cache hit | Uncached tokens | Median per cell |
| --- | --- | --- | --- | --- | --- | --- |
| Current | 23/25 | 314 | 1,274,387 | 63.7% | 462,867 | 31s |
| Stable prefix | 22/25 | 346 | 1,422,575 | 70.6% | 418,287 | 31s |

The hit rate rose 6.9 points and uncached tokens fell 9.6%, but calls rose 10.2% and total input rose 11.6%. The extra calls are unexplained; batched eviction removing recent steps is the likely cause, and it was not tested. The stable arm also produced the only continuation in the run.

With cached tokens billed at 10% of the uncached price, billed input would fall about 5%. At 25% it would not change. These ratios are illustrative, not current DeepSeek prices.

## Failures

All five failures were scope failures:

- `multi-file-currency`: the agent edited the distractor `src/admin/revenueReport.mjs` in two cells of each arm;
- `contract-consumer-mfa`, stable arm: the agent edited `tests/loginFlow.test.mjs`.

The second is the first such miss on another task, which meets the recurrence condition recorded in the C2 report for acting on DeepSeek scope overreach.

## Continuation projection

The smoke forces a stop and compares one continuation request. Raw used 3,118 input tokens, projection 1,881 and lifecycle projection 1,867, about 40% less. The economic-denied branch fell back to raw as designed.

This covers DeepSeek only, one call per branch. It shows the path works; it does not measure task quality. Continuations are rare on these tasks: 1 in 75 cells.

## Limits

- Repeating the same fixtures warms the provider cache, so the hit rates are higher than on a first run of new work.
- The fixtures are small, so windows fill late. The result may differ on a large repository.
- GLM was not run.

## Decision

Keep `stablePrefix` off by default. It is not worth enabling on this evidence. The next step is a scope guard, not more prefix work.
