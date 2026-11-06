# Condenser Long History Report — 2026-11-06

Status: `gemma4:e2b` cannot condense history alone. A cloud condenser replaced it, triggered by size.

Artifact: `artifacts/chat-context-probe/chat-context-probe-2026-11-06T13-29-06-769Z.json`

## Setup

A synthetic conversation states 12 facts in old user messages, between replies holding repository code, and ends with six recent messages. A real model then answers all 12. Histories had 8,000, 25,000, 100,000 and 190,000 characters, twice each, on DeepSeek `deepseek-v4-flash` and GLM `glm-5.3-flash`. The run used the extension host, the real condenser and `gemma4:e2b` with a 131,072-token window and 2,048 output tokens.

Arms: the whole history; the `gemma4:e2b` summary with a candidate prompt; and every reply cut to 500 characters, with user messages intact.

## Results

| Arm | All 12 facts | Summary valid | Input tokens at 190,000 chars | Time at 190,000 chars |
| --- | --- | --- | --- | --- |
| Whole history | 16/16 | n/a | about 55,000 DeepSeek, 41,000 GLM | 2 to 11s |
| Clipped replies | 16/16 | n/a | about 8,800 DeepSeek, 7,000 GLM | 2 to 7s |
| `gemma4:e2b` summary | 15/16 | 5/16 | as whole history, since it failed | 50 to 85s |

One valid summary on GLM kept 6 of 12 facts. Invalid summaries fall back to the whole history, so the failures cost time rather than facts. A valid summary replaces the old turns, so its losses are silent.

## Prompt attempts

Measured directly on the same condenser code path:

- Current prompt: 0 of 58 valid, because the model returns the empty template.
- Candidate prompt: 10 of 24 valid; 3 of those 10 lost facts. Above 25,000 characters it was almost always invalid.
- Other variants: a shorter JSON prompt, the same with clipped replies, and a line format often stayed valid while keeping 1 of 12 facts.

Ollama's `format` option did not change the failures.

## Limits

- All 12 facts come from user messages. Clipping drops reply content, which this probe does not measure.
- Two repetitions per cell, on one synthetic conversation.
- No real condenser log exists on this machine, so the failure rate in daily use is not measured.

## Cloud condensers

Artifact: `artifacts/chat-context-probe/chat-context-probe-2026-11-06T14-48-16-851Z.json`

Same histories, with 4 more facts stated at the end of old assistant replies, the production prompt, full input and 16,384 output tokens. DeepSeek `deepseek-v4-flash` answered every arm, 8 runs each.

| Arm | All 16 facts | Average facts | Summary valid | Summary time |
| --- | --- | --- | --- | --- |
| Whole history | 8/8 | 16.0 | n/a | n/a |
| `deepseek-v4-flash` summary | 6/8 | 15.6 | 8/8 | 5 to 8s |
| `deepseek-v4-pro` summary | 6/8 | 15.8 | 6/8 | 47 to 114s |
| `glm-5.3-flash` summary | 5/8 | 14.6 | 8/8 | 76 to 182s |
| Clipped replies | 2/8 | 13.0 | n/a | n/a |

Averages include the failed summaries that fell back to the whole history. At 2,048 output tokens the Pro and GLM models spent the budget reasoning and returned nothing. Clipping keeps user facts but loses what the assistant concluded.

## Rolling condensation

Artifact: `artifacts/chat-context-probe/chat-context-probe-2026-11-06T17-07-19-945Z.json`

A 700,000-character conversation arrived in 12 steps through the real configuration: `deepseek-v4-flash` as condenser and the size trigger of 80% of the answering window, capped at 60,000 tokens. Each repetition condensed 4 times.

- Valid summaries: 12 of 12, in 4 to 8s each.
- Facts: 16 of 16 in all 3 repetitions.
- Final turn: about 1,500 to 1,750 input tokens.

The first run lost the oldest fact in every repetition, because the input budget reserved space for repository references and a previous summary that did not exist. The budget now reserves only for what is present.

This still uses one synthetic conversation, and the provider prefix cache after a summary was not measured.
