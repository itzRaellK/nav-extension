# C1.20 Patch Replacement Bug Report — 2026-10-21

Status: accepted; product bug found by the benchmark and fixed.

Artifacts (DeepSeek `deepseek-v4-flash`, `test-fail-correction-price`, 6 repetitions each):

- before the fix: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T19-55-32-369Z.json` (error classes) and `…T20-01-23-469Z.json` (error classes and patch shapes)
- after the fix: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-10-21T20-08-03-184Z.json`

## How it was found

C1.19 left two DeepSeek correction runs failing on `test-fail-correction-price`. The harness was extended to classify tool errors without keeping messages, and to record the shape of every `workspace.applyPatch` input (edit count, edits whose `oldText` equals `newText`, repeats of an earlier patch).

- Probe 1: 3/6 verified. Every failing correction ended on `applyPatch` errors classified `no_change` (patch produced no change), never `stale_sha` or `text_not_found`.
- Probe 2: 4/6 verified. The `no_change` patches had **no identical edits** and were **not repeats**. A patch whose old and new text differ cannot be a no-op, unless the replacement itself is altered.

## Cause

`applyExactTextEdits` applied each edit with `after.replace(edit.oldText, edit.newText)`. With a string replacement, JavaScript expands `$$`, `$&`, `` $` ``, `$'` and `$1`. The price task is a template literal: the model's

```js
return `$${(cents / 100).toFixed(2)}`;
```

was written as

```js
return `${(cents / 100).toFixed(2)}`;
```

so the first patch silently lost its dollar sign and the tests failed; in correction the right patch collapsed into the current file text and was rejected as producing no change, until the correction's single recovery was spent. The same corruption explains the "GLM dropped the `$`" observation from the first C1.10 diagnostic run.

Any edit containing those sequences was affected: JavaScript and TypeScript template literals, shell scripts, PHP, regular-expression code and literal prices.

## Fix

The replacement is now a function (`() => edit.newText`), which inserts the text literally. `replaceAll` already used split/join and was unaffected. Regression tests cover every pattern, `replaceAll`, and the exact price-task sequence (`src/test/workspaceExactEdits.test.ts`).

## Result

| | Before | After |
| --- | --- | --- |
| Verified | 3/6, 4/6 | **6/6** |
| Runs needing correction | 3-4 of 6 | **0/6** |
| `applyPatch` calls per run | 2-5, with errors | **1, accepted** |
| Cell time | ~30-40s | **~17s** |

## Consequences for earlier results

Every C1 result on `test-fail-correction-price` (and any cell whose edits contained `$`-sequences) was measured with this bug. Within-run arm comparisons stay valid because both arms shared it, but absolute correctness and correction behavior on that task were understated for both providers, and some failures attributed to models (C1.10 GLM, C1.12/C1.12b and C1.19 DeepSeek corrections) were the product's. A fresh baseline of both providers on the full matrix is the next step.
