# C1.21 Final Baseline Report — 2026-10-22

Status: accepted; closes C1 on the three current full tasks.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-22T11-30-56-379Z.json` (`test:agent:c1-21-final-baseline`). An earlier launch the same morning (`…T11-29-39-605Z`) failed before any provider call: `--allow-unavailable-profile=false` rejects profiles whose configured status is `unavailable`, which is how the working DeepSeek profile is labeled. The flag was removed (`af0f99b`).

## Setup

- DeepSeek `deepseek-v4-flash` (profile window 64,000) and Z.AI `glm-5.3-flash` (known-model window 1,048,576).
- Tasks `local-edit-cart-count`, `contract-consumer-mfa`, `test-fail-correction-price`, benchmark revision 3, raw replay arm, 5 repetitions, 1800s per cell, 1200-call cap.
- Every C1 change applied with its default: action-discipline guards, premature-stop guard, network backoff, resolved context window, stalled change-set guidance, post-edit verification budget, text-patch guidance and the literal patch replacement fix.
- The exit rule was fixed before the run (plan item 15j): at least 90% verified per provider and no new product bug closes C1 on these tasks.

## Result

**30/30 verified correct**, 357 provider calls, no call-cap or infrastructure failure, no correction phase triggered in any cell.

| Task | DeepSeek | GLM |
| --- | --- | --- |
| `local-edit-cart-count` | 5/5, median 19s, 31k tokens/verified | 5/5, median 199s, 69k |
| `contract-consumer-mfa` | 5/5, median 27s, 61k | 5/5, median 432s (max 748s), 179k |
| `test-fail-correction-price` | 5/5, median 20s, 34k | 5/5, median 207s, 67k |

Against the C1.10 baseline (same tasks, 5 repetitions):

| | C1.10 (2026-10-19) | C1.21 |
| --- | --- | --- |
| Verified | 9/30 | **30/30** |
| DeepSeek | 6/15 | 15/15 |
| GLM | 3/15 | 15/15 |
| GLM contract/consumer, tokens per verified | 612k (1/5) | 179k (5/5) |
| DeepSeek price, tokens per verified | 203k (1/5) | 34k (5/5) |

This is the first GLM measurement of the price task with the C1.20 patch fix; it verified 5/5 with no correction.

## Residual behavior (not failures)

- **Latency.** GLM spent 78 minutes of cell time against 6.4 for DeepSeek, 10-20x per task. Correctness no longer separates the providers; latency does.
- **Rejected final answers.** GLM 24 over 15 cells (0-6 per cell), DeepSeek 6. None carried tool-call markup. All runs applied their edits afterwards.
- **Rereads.** GLM read each contract/consumer file 13 times over five cells (DeepSeek 5-6); the maximum for one path in one cell was 25.
- **Network.** 14 calls failed with `endpoint is not reachable` (GLM 11, DeepSeek 3); backoff recovered every run.
- **DSML markup in tool names** (C1.19 candidate): not observed. Every tool name was well formed.
- **Test-edit guard.** "Preserving tests the request did not mention" fired in all ten contract/consumer cells; each run then completed within scope.

## Harness note

The run configuration `.nav-projection-smoke.json` is written into the task workspace, and agents read it in 5 cells. It holds run metadata (targets, task ids, caps, paths), not evaluator material, so scores are unaffected, but task ids such as `test-fail-correction-price` are a mild hint and the reads are noise in trajectories. Moving the file outside the workspace is a candidate before any harder-task ladder.

## Decision

The exit rule is met: both providers verify 100% and no product bug appeared. C1 closes on these three tasks, and no further C1.x intervention is made on them. Plan item 16 chooses the next track: extend the ladder to harder tasks (`distant_bug`, `multi_file_change`), where GLM latency and rereads would be measured as the named bottleneck, or return to release/UX work.
