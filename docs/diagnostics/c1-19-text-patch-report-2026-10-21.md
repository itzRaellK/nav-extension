# C1.19 Edits-Written-As-Text Report — 2026-10-21

Status: C1.19 accepted diagnostic report.

Artifacts:

- diagnostic: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T17-23-34-392Z.json` (GLM, no arms)
- GLM A/B: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T18-17-21-968Z.json`
- DeepSeek A/B: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T19-44-05-391Z.json`

All runs: benchmark revision 3, every current default, context window resolved, full-task matrix. Final answers were classified structurally (tool-call tags, GLM `arg_key` markup, tool names, code fences, diff lines, trailing question) without storing their text.

## Diagnosis

GLM, 9 cells, 8/9 verified: 21 executor final answers, **0 with tool-call markup**, 21 with diff lines, 19 with a code block, 4 ending in a question; 12 rejected by the runtime. The hypothesis of an unrecognized GLM tool-call dialect is refuted. GLM writes the proposed change as a diff in its answer and applies it after a rejection, sometimes only after many (15 in one C1.18 cell).

## Intervention

`enableTextPatchGuidance` (default on): a prompt rule in the native and JSON drivers, when write tools are available, not to propose changes as diffs or code in the answer; and, when a rejected final answer looks like a text patch, rejection guidance that says so and asks to apply that exact change with `workspace.applyPatch`.

## Result

| Provider | Arm | Verified | Final answers | Rejected | Median cell | Max cell |
| --- | --- | --- | --- | --- | --- | --- |
| GLM | off | 9/9 | 22 | 13 | 295s | 559s |
| GLM | on | 9/9 | 17 | **8** | 316s | **397s** |
| DeepSeek | off | 6/6 | 12 | 6 | 30s | 43s |
| DeepSeek | on | 4/6 | 6 | **0** | 22s | 36s |

- GLM: rejected final answers fell by 38% and the slowest cell dropped from 559s to 397s; median time and correctness unchanged. With every current default GLM verified **18/18** cells, its best result so far.
- DeepSeek: rejected final answers fell to zero and cells got faster, but both `test-fail-correction-price` cells in the on arm failed. In both, the first patch was incomplete, verification failed, and the correction run looped on erroring `workspace.applyPatch` calls until its recovery budget (1) was exceeded. The off arm hit the same correction loop in one cell and escaped it; C1.12b, without this rule, lost two DeepSeek correction runs the same way. The failures are attributed to correction-phase fragility, not to the rule, but with two repetitions a contribution of the rule to a weaker first patch cannot be excluded.

## Verdict

Keep `enableTextPatchGuidance` on: fewer wasted final answers on both providers and a shorter GLM tail, no correctness loss on GLM.

## Next candidates

1. **Correction-phase applyPatch loops.** Correction runs get `maxRecoveries: 1`; repeated failing patches there end otherwise recoverable runs (DeepSeek C1.12b x2, C1.19 x2). Needs the failing patches' error codes before any change.
2. **DeepSeek DSML tool-call leakage.** One DeepSeek decision produced tool names containing its own markup (`nav_workspace_readFile_…</｜DSML｜parameter>`); the runtime recovered, but the provider adapter should normalize or reject such names.
