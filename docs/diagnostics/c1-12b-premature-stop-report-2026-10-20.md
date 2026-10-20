# C1.12b Premature-Stop Trigger Report — 2026-10-20

Status: C1.12b accepted diagnostic report.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-20T16-37-04-004Z.json`. Sanitized usage, latency, tool names, paths, per-file deltas, verifier status and intervention counters only.

Setup: DeepSeek `deepseek-v4-flash`, benchmark revision 3 (`contract-consumer-mfa` now allows `src/auth/authTypes.mjs`), 5 repetitions. Both arms run with action discipline on; Arm A keeps the C1.12 trigger (`permission_request`), Arm B uses the broadened trigger (`before_mutation`). 30/30 cells, 395 calls, 0 infrastructure failures.

## Result

| Task | Arm A `permission_request` | Arm B `before_mutation` |
| --- | --- | --- |
| local edit | 5/5, 32k tokens per verified | 5/5, 31k tokens per verified |
| contract/consumer | 5/5, 63k tokens per verified | 5/5, 56k tokens per verified |
| test-fail correction | 3/5, 179k tokens per verified | 5/5, 115k tokens per verified |
| **Total** | **13/15** | **15/15** |

## Attribution

- **The broadened trigger cannot be credited with the test-fail difference.** The stop-without-editing mode did not occur in this run: every cell in both arms edited `src/priceFormat.mjs`. Arm B nudged once in 15 cells (contract/consumer, which then passed). Arm A's two test-fail failures were corrections that failed verification, not premature stops. The 5/5 vs 3/5 gap is correction-outcome variance.
- **No regression from the broadened trigger.** No false-positive nudges, equal or lower cost per verified task on every task, no scope violations.
- **Contract/consumer is now solved 10/10.** Two contributions, both outside the trigger: benchmark revision 3 stopped scoring the defensible `authTypes.mjs` edit as a violation, and the unrequested-test-edit guard (C1.12) blocked the test edit in every one of the 10 cells, after which every run kept the test intact and passed.

## Verdict

Keep `before_mutation` as the default trigger: it is a superset of the C1.12 trigger, showed no cost or false positives, and covers the explain-without-applying stops observed in C1.10 and C1.12, even though that mode did not recur in this run. Its direct effect on that mode remains unmeasured; if it reappears in later runs, the intervention counters will show whether the nudge recovers it.

## DeepSeek trajectory across C1

| Run | Verified (DeepSeek) | Main blockers |
| --- | --- | --- |
| C1.10 (no guards, revision 2) | 6/15 | premature stops, test-file edits, `authTypes` scope |
| C1.12 Arm B (guards on, revision 2) | 8/15 | `authTypes` scope, premature stops |
| C1.12b (guards on, revision 3) | 28/30 | two failed corrections |

The step from 6/15 to 28/30 combines a benchmark scope correction with a real runtime change; the runtime part that is clearly attributable is the unrequested-test-edit guard.
