# C1.11 GLM Reasoning-Effort Report — 2026-10-20

Status: C1.11 accepted diagnostic report.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-20T13-10-09-523Z.json`. Sanitized usage, latency, tool names, paths, verifier status and provider error messages only; no prompts, responses or reasoning text.

Setup: Z.AI `glm-5.3-flash`, full-task matrix (`local-edit-cart-count`, `contract-consumer-mfa`, `test-fail-correction-price`), 5 repetitions. Each cell ran both arms back to back so network and provider conditions were shared: **Arm A** is the configured profile (`requestOptions: {}`, provider-default reasoning) and **Arm B** adds `reasoning_effort: "low"`. One variable: request options. 30/30 cells, 597 calls, 0 infrastructure failures, no call-cap breach.

## Result

| Task | Arm A verified | Arm A median cell | Arm B verified | Arm B median cell |
| --- | --- | --- | --- | --- |
| local edit | **5/5** | 215s | 1/5 | 92s |
| test-fail correction | **5/5** | 423s | 0/5 | 155s |
| contract/consumer | 1/5 | 600s (4 timeouts) | 0/5 | 397s (3 max-steps) |
| **Total** | **11/15** | | **1/15** | |

| Arm | Provider time | Known tokens | Reasoning tokens | Provider time per verified task | Tokens per verified task |
| --- | --- | --- | --- | --- | --- |
| A default | 5,649s | 1.65M | 172k | **514s** | **150k** |
| B low | 2,875s | 1.16M | 7.9k | 2,875s | 1.16M |

## Verdict

The C1.11 hypothesis is **refuted**. `reasoning_effort: "low"` cuts GLM reasoning by 95% and provider time per cell by about half, but verified correctness collapses from 11/15 to 1/15. Cost per verified correct task becomes **5.6x worse in provider time and 7.7x worse in tokens**. On this agent and these tasks, GLM's long reasoning is mostly the price of being right, not waste.

How Arm B fails is specific: it skips evidence. In 4/5 test-fail runs it never read `tests/priceFormat.refunds.test.mjs`, the file that holds the negative-amount contract, and shipped the naive fix. In 3/5 local-edit runs the edit and tests passed but it never read `tests/cartCount.test.mjs`, failing the provenance rule. On contract/consumer it used more turns at low effort and hit the runtime step limit in 3/5 runs. Lower reasoning did not make it faster at the same work; it made it do less of the work.

Reasoning effort is rejected as a cost lever for GLM. The profile stays at provider default.

## Correction to the C1.10 picture

Arm A scored 11/15 here against 3/15 for the same GLM configuration in C1.10. The material difference was provider reliability: C1.10 had 23 failed GLM calls (mostly `network`) that ended 5 runs, while Arm A here had 10 failed calls and no run ended by a network failure. Two conclusions follow:

- C1.10 understated GLM correctness; with a stable connection GLM default solves the local edit and the test-fail correction task in 5/5.
- The single-retry, 250ms provider network policy is a correctness lever, not just a latency one. The reliability candidate (bounded retries with backoff for `network` errors) moves up in priority.

`contract-consumer-mfa` remains unsolved for GLM in both arms: Arm A timed out at 600s in 4/5 runs. That task is where GLM's latency tail still binds.

## Next

- C1.12 (executor action discipline, measured on DeepSeek) proceeds as planned; it targets a different provider and failure mode.
- The provider network retry candidate should follow C1.12 and be measured on GLM, where it plausibly changes verified correctness, not only time.
- No runtime or profile change is authorized by C1.11.
