# C3 Condenser Context Report — 2026-11-05

Status: diagnostic; the branch is not merged.

Artifact: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-11-05T16-40-13-065Z.json`, resumed from the interrupted run `c1-full-task-pilot-2026-10-22T18-12-55-844Z` (5 cells). Both ran on commit `9c94819`.

## Setup

- Question: on agent turns, does passing the RepoMap and ProjectMemory literally and condensing history only cost quality, compared with condensing the repository context?
- Arms: `arm-a-condensed-repomap` (old policy) and `arm-b-raw-repomap` (new policy).
- Provider: DeepSeek `deepseek-v4-flash` only. Condenser: `ollama/gemma4:e2b` at a 4,096-token window.
- Tasks: the five full tasks, 5 repetitions, 50 cells.

## Result

50/50 cells ran, 46 verified, 678 provider calls, no infrastructure failure.

| Arm | Verified | Mean per cell | Input tokens |
| --- | --- | --- | --- |
| Old policy (condensed) | 24/25 | 45s | 1,479,997 |
| New policy (literal) | 22/25 | 31s | 1,355,190 |

| Task | Old | New |
| --- | --- | --- |
| `local-edit-cart-count` | 5/5 | 5/5 |
| `contract-consumer-mfa` | 5/5 | 5/5 |
| `test-fail-correction-price` | 5/5 | 5/5 |
| `distant-bug-invoice-tax` | 5/5 | 4/5 |
| `multi-file-currency` | 4/5 | 3/5 |

The new policy saves the condenser call, about 13s per cell, and 8% of input tokens.

## Failures

- `multi-file-currency`, three cells (one old, two new): the agent also edited the distractor `src/admin/revenueReport.mjs`. This is the DeepSeek scope overreach already recorded in the [C2 report](c2-harder-task-ladder-report-2026-10-22.md), and it occurred under both policies.
- `distant-bug-invoice-tax`, one cell (new): the agent read the right files, made no write and ended on a question after one rejected final answer. The cause is unknown, and one cell cannot tie it to the policy or rule the policy out.

## Limits

- Two cells in 25 is too small a gap to call a quality difference in either direction.
- The fixture RepoMaps are 245-439 characters. The problem behind this change was a 120-file RepoMap reduced to one sentence, which these tasks do not reproduce. This run shows no clear regression on small repositories; it does not measure the benefit on large ones.
- GLM was not run.

## Decision

Keep the change on `context/condenser-history-only`. Merging was left open by the operator.
