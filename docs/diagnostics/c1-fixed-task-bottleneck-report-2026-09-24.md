# C1 Fixed Task Bottleneck Report — 2026-09-24

Status: C1.8 accepted diagnostic report.

This report analyzes the C1.6 and C1.7 fixed-task diagnostic artifacts. It does not use raw prompts, raw responses, reasoning text or credentials. No new provider/model calls were made for this report. The primary artifacts are `artifacts/agent-fixed-task-diagnostic-pilot/c1-fixed-task-diagnostic-pilot-2026-09-24T19-58-57-656Z.json` and `artifacts/agent-fixed-task-diagnostic-pilot/c1-fixed-task-diagnostic-pilot-2026-09-24T20-11-31-567Z.json`.

## Executive diagnosis

C1.7 did not expose a correctness, provenance or safety bottleneck in the current fixed diagnostic matrix. The repeated run passed 120/120 cells with 0 failed diagnostics. All cells preserved the public marker, task identity and required provenance checks. The projection branch also preserved the intended visibility boundary: the projected checkpoint was visible and raw fixture evidence was not visible in the B1 lifecycle projection cell.

The strongest measured bottleneck is not input context in this diagnostic slice. Input tokens and request characters were deterministic across repetitions because the runner sends the same frozen public cells. C1.7 input tokens were exactly C1.6 multiplied by ten: `4511 * 10 = 45110`. Request characters were also exactly tenfold: `19848 * 10 = 198480`. That means the remaining variance in this run is mostly completion-side: output, reasoning and latency.

The narrow B1 lifecycle projection signal remains positive. On the only raw/projection pair currently in scope, `read-only-continuation-auth`, DeepSeek median input fell from `363` to `317` tokens, median output from `105` to `82.5`, median elapsed time from `1202.5 ms` to `1059.5 ms`, and median known model tokens from `468` to `399.5`. GLM/Z.AI median input fell from `367` to `329`, median output from `122` to `108.5`, median elapsed time from `3700 ms` to `2560 ms`, and median known model tokens from `495` to `437.5`.

The important caution is that this is still a very narrow projection comparison. Arm B exists only for the local read-only continuation task. The other four task classes in C1.7 are raw baseline only. Therefore, C1.7 supports the claim that lifecycle projection helps this one continuation shape, but it does not yet prove broad Agent mutation, verification, stale revalidation, near-duplicate or subtask benefits.

The largest concrete waste is GLM/Z.AI output/reasoning/latency variance. Across 60 DeepSeek calls, the run used `22410` input tokens, `5755` output tokens and `74137 ms` elapsed provider time. Across 60 GLM/Z.AI calls, the run used a similar `22700` input tokens, but `7537` output tokens, `842` reported reasoning tokens and `238017 ms` elapsed provider time. In this matrix, GLM/Z.AI consumed roughly the same input but took about 3.21x the elapsed provider time and produced more completion-side work.

The GLM/Z.AI variance is concentrated in specific cells rather than uniformly distributed. The worst elapsed outlier was `distractor-user-service-active` raw replay on repetition 7, with `15205 ms`, `274` output tokens and `142` reasoning tokens. Another `distractor-user-service-active` raw replay on repetition 8 reached `12501 ms`. The projection-specific outlier was `read-only-continuation-auth` lifecycle projection on repetition 9, with `6714 ms`, `300` output tokens and `231` reasoning tokens. This matters because projection improved the GLM median, but did not eliminate occasional completion blow-ups.

DeepSeek was comparatively stable. Its reasoning tokens were unavailable in these artifacts, so the report cannot claim DeepSeek had no reasoning cost. What the report can say is that DeepSeek exposed much smaller output and latency spread in this matrix. Its projection cell had median elapsed `1059.5 ms`, max `1288 ms`, output median `82.5` and output max `90`. The raw continuation cell had median elapsed `1202.5 ms`, max `1891 ms`, output median `105` and output max `109`.

The C1.6 single run remains useful as debugging evidence, but C1.7 is the stronger basis for interpretation. Comparing C1.7 to C1.6 multiplied by ten, input and request characters were unchanged, output rose by `372` tokens (`+2.9%`), response characters rose by `1960` (`+3.4%`), known model tokens rose by `974` (`+1.7%`) and elapsed provider time rose by `34714 ms` (`+12.5%`). This reinforces that repeated runs are necessary: the prompt side stayed fixed, while provider completion and latency changed materially.

## What C1.8 rules out for now

This report does not identify rereads as the next bottleneck, because the C1.7 diagnostic runner does not execute a multi-tool Agent trajectory with repeated reads. It also does not identify recovery as the next bottleneck, because the C1.7 matrix is a one-call diagnostic prompt suite rather than the earlier acquisition/recovery harness. It does not identify post-sufficiency calls, because these cells do not model a multi-call decision lifecycle after sufficiency. It does not identify mutation verifier cost, because the current live diagnostic execution validates prompt-level task responses, not full mutation plus verifier equivalence. It does not identify subtask handoff cost, because C1.7 has no subtask execution.

This negative framing is important. C1 was created specifically to stop the project from adding architecture based on intuition. The only bottleneck directly visible in the repeated artifacts is completion-side variance, especially GLM/Z.AI output/reasoning/latency. The second limitation is benchmark coverage: the projection comparison is too narrow to justify broad runtime changes.

## Current bottleneck

The next measured bottleneck is completion-side control: GLM/Z.AI can spend substantially more output, reasoning and latency even when the input/request shape is fixed, bounded and already using the fast/low-effort path. The current system has good control over what evidence is sent in this diagnostic slice, but weaker control over how much the provider spends while transforming that evidence into a final answer.

The practical interpretation is that the Nav has already reduced the memory-side problem for this narrow continuation projection. The next waste appears after the prompt is assembled. For DeepSeek, the reduced prompt translates cleanly into lower median total known model tokens and slightly lower latency. For GLM/Z.AI, the reduced prompt also improves the median, but the model can still occasionally turn a small sufficient state into a long completion/reasoning event.

The benchmark coverage bottleneck is separate. Since only one task has both Arm A and Arm B, the current data cannot tell us whether lifecycle projection helps or hurts local edits, contract/consumer changes, distractor separation or stale invalidation in full Agent trajectories. C1.8 therefore names two constraints for the next gate: the targeted waste is GLM/Z.AI completion variance, and any production-facing intervention must wait until the benchmark can observe complete task trajectories where the same work is verified under raw and optimized arms.

## Recommended next gate

C1.9 should define a targeted intervention from this report rather than adding new architecture. The safest next target is an outlier-control or completion-shape gate for the fixed benchmark. That gate should preserve the same frozen tasks and providers, keep raw/projection attribution intact and test whether a stricter final-answer contract, bounded completion profile or provider-specific completion policy reduces GLM/Z.AI output/reasoning/latency outliers without reducing correctness or provenance.

If C1.9 does not choose completion-side control, the alternative should be explicit benchmark expansion rather than architecture. The expansion would add comparable raw/projection or lifecycle-aware arms for at least one mutation/verification task, one contract/consumer task and one stale/revalidation task, so that future bottleneck reports can measure task-level cost per verified correct task instead of prompt-level response diagnostics.

The report does not authorize a `NavNeuronService`, persistent multi-hop graph, broad projection enablement, subtask handoff rewrite or new controller layer. Those may become justified later, but C1.8 does not provide evidence for them. The evidence points first to measured completion variance and second to benchmark coverage.

## Evidence summary

C1.6 run `c1-fixed-task-diagnostic-pilot-2026-09-24T19-58-57-656Z` passed 12/12 diagnostic cells in 12 calls, with `4511` input tokens, `1292` output tokens, `19848` request chars, `5730` response chars, `27744 ms` elapsed provider time and `5827` known model tokens.

C1.7 run `c1-fixed-task-diagnostic-pilot-2026-09-24T20-11-31-567Z` passed 120/120 diagnostic cells in 120 calls, with `45110` input tokens, `13292` output tokens, `198480` request chars, `59260` response chars, `312154 ms` elapsed provider time and `59244` known model tokens.

For DeepSeek on the continuation comparison, projection changed median input/output/elapsed/known tokens from `363 / 105 / 1202.5 ms / 468` to `317 / 82.5 / 1059.5 ms / 399.5`. That is `-12.7%` input, `-21.4%` output, `-11.9%` elapsed and `-14.6%` known model tokens.

For GLM/Z.AI on the continuation comparison, projection changed median input/output/elapsed/known tokens from `367 / 122 / 3700 ms / 495` to `329 / 108.5 / 2560 ms / 437.5`. That is `-10.4%` input, `-11.1%` output, `-30.8%` elapsed and `-11.6%` known model tokens. The same projection cell still had a max outlier of `300` output tokens, `231` reasoning tokens and `6714 ms`.

The biggest GLM/Z.AI raw outlier was `distractor-user-service-active`, repetition 7, at `15205 ms`, `274` output tokens and `142` reasoning tokens. This means the completion-side bottleneck is not exclusive to projection; it is a provider/runtime interaction visible in raw baseline cells too.

## C1.8 conclusion

C1.8 is complete. The report names GLM/Z.AI completion-side variance as the next observed cost bottleneck and benchmark coverage as the main attribution limitation. The next plan step is C1.9: define one targeted intervention or benchmark expansion from this bottleneck report before implementing anything new.
