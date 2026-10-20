# C1.13 Provider Network Retry Report — 2026-10-20

Status: C1.13 accepted diagnostic report.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-20T16-58-26-077Z.json`. Sanitized usage, latency, tool names, paths, per-file deltas, verifier status, retry counters and injected-failure counts only.

Setup: DeepSeek `deepseek-v4-flash`, benchmark revision 3, guards on, 5 repetitions. Real connectivity drops cannot be scheduled, so the harness injected deterministic outages: every 5th executor or correction decision opened a 3s window in which decision calls failed fast with a `network` error without reaching the provider. Arm A used the previous policy (`single`: one retry after 250ms); Arm B used `backoff` (up to 4 retries at 1s, 2s, 4s, 8s). Same injection schedule in both arms, interleaved per cell. 30/30 cells, 257 real provider calls, 0 infrastructure failures.

## Result

| Arm | Verified | Runs ended by a network error | Injected failures | Retries | Wall time (all 15 cells) |
| --- | --- | --- | --- | --- | --- |
| A `single` | 0/15 | 15/15 | 30 | 15 | 2.4 min |
| B `backoff` | **13/15** | **0/15** | 52 | 53 | 8.2 min |

Arm B per task: local edit 5/5, contract/consumer 5/5, test-fail correction 3/5. Its two failures are task behavior, not connectivity: one failed correction, and one run that edited `package.json` outside the allowed scope.

## Interpretation

- The injected outage (3s) is longer than the old policy's total retry budget (250ms), so Arm A failing every run is the expected consequence of the design, not a surprise. What the run establishes is the other side: under the same outages the backoff policy **recovered every time** (0 network-ended runs over 52 injected failures) and its correctness matched the outage-free C1.12b run on the same tasks (local edit and contract/consumer 5/5 in both).
- Cost of recovery is time only: each outage adds roughly its own duration plus backoff slack (Arm B cells took about 10-30s longer than outage-free C1.12b cells). Real provider calls and tokens per verified task are in line with C1.12b.
- The live evidence that motivated this gate stands: C1.10 lost 5 GLM runs to real `network` errors that lasted longer than 250ms.

## New observation

One Arm B test-fail run edited `package.json`. That file controls which tests run, so changing it can weaken verification without touching a test file; the C1.12 test-edit guard does not cover it. This is a candidate for the next discipline refinement, to be confirmed by recurrence before any change.

## Verdict

Keep `backoff` as the default network retry policy for model decisions. Validate on real traffic by watching `network`-ended runs on GLM in the next live runs; C1.10 had 5 in 15 GLM cells under the old policy.
