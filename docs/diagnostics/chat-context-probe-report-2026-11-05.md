# Chat Context Probe Report — 2026-11-05

Status: accepted; Chat and Shadow keep references literal since 0.1.17.

Artifacts:

- all targets: `artifacts/chat-context-probe/chat-context-probe-2026-11-05T20-50-07-536Z.json`
- local model after clipping: `artifacts/chat-context-probe/chat-context-probe-2026-11-05T21-02-42-833Z.json`
- agent streaming: `artifacts/agent-c1-full-task-pilot/c1-full-task-pilot-2026-11-05T20-31-06-243Z.json`

## Setup

A local clone of this repository provided the RepoMap and the attachments. Each question needs a literal only that context holds. Each case ran twice per arm: the old policy, which replaces references with the condensed summary, and the new one, which sends them literally. Targets were DeepSeek `deepseek-v4-flash`, GLM `glm-5.3-flash` and local `gemma4:e2b` with a 4,096-token window.

The probe calls the context and provider code directly. It does not go through the webview.

## Attachment questions

| Target | Old policy | New policy |
| --- | --- | --- |
| DeepSeek | 0/6 | 6/6 |
| GLM | 0/6 | 6/6 |
| `gemma4:e2b` | 2/12 | 6/6 |

With the old policy, models often replied that no attached file existed. The `gemma4:e2b` old count sums both runs. The first new-policy run on that model still condensed above 40% of the window and scored 0/6, so references over that limit are now clipped instead, with attachments first and a note about the missing part.

The new policy sends more input: about 6,156 tokens against 283 on the large DeepSeek case. It also saves the condenser call, about 9 to 14 seconds per turn.

## RepoMap question

No policy answered it: 0/18 for each. The 2,980-character RepoMap of this 440-file repository does not list the requested file. DeepSeek and GLM said so, and `gemma4:e2b` invented a path. This is a RepoMap coverage limit, not a condenser result. Chat does not receive the RepoMap in production; Shadow and Agent do.

## Streaming

Chat streamed on all three targets, with first text at about 1.2s on DeepSeek, 3 to 6s on GLM and 7 to 10s on `gemma4:e2b`. A streamed tool call was rebuilt correctly in 6/6 cells; `gemma4:e2b` used the plain request.

On complete agent tasks, the arm with live progress produced 7 to 65 progress events per cell and no failed provider call. It verified 3/4 against 4/4 for the arm without it. The miss was the known `revenueReport.mjs` scope edit, and the scope review is off in that benchmark.

## Limits

- Two repetitions per arm. The result is strong because the gap is large, not because the sample is.
- Clipping keeps only the start of a large attachment, so an answer later in the file is lost.
- The webview rendering of streamed text and of the progress label has not been seen working.
- The Agent progress covers OpenAI-compatible providers. Ollama agent turns do not stream.
