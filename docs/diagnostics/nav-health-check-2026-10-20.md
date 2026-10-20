# Nav Health Check — 2026-10-20

Status: accepted repository health check, taken after C1.14b on `main` (`1f1ae3b`).

Scope: build gates, tests, contracts between `package.json` and code, domain sizes and coverage, documentation consistency, dependencies, git state and the functional state of the agent from the C1 benchmark. Commands used are listed at the end so the check can be repeated.

## Summary

The mechanical gates are green: type checks, lint, production build and 718 tests pass, contracts between the manifest and code are consistent, and no documentation link is broken. The weak points are uneven test coverage outside the agent core, development code shipped in the production bundle, a few oversized files, and one unsolved agent behavior on GLM. The check also found and fixed a regression introduced the same day (see [Regression found during the check](#regression-found-during-the-check)).

## Build gates

| Gate | Result |
| --- | --- |
| `npm run check-types` | pass |
| `npm run lint` | pass |
| `node esbuild.js --production` | pass; `dist/extension.js` 913 KB |
| `npm test` | **718 passing**, 0 failing |
| `.only` in tests | none |
| skipped tests | one conditional `this.skip()` in `src/test/agentAbilitySmoke.smoke.ts` (no live profile) |
| `TODO`/`FIXME`/`HACK` in `src` (non-test) | none |

Known benign test-output noise: a `DEP0169 url.parse()` deprecation warning from the VS Code host (no `url.parse` in `src`), and `NavBrain source-change publisher failed: Error: consumer failed`, which is the expected log of a test that injects a failing publisher.

## Contracts

- **Commands:** all 24 commands declared in `package.json` are registered in code. Code also registers `nav.setNvidiaApiKey` (not declared, so not in the Command Palette) and four `nav.internal.agentE2E*` commands that are registered only in `ExtensionMode.Test` or when `NAV_AGENT_E2E_PROVIDER` is set.
- **Settings:** all 35 declared settings are read by code; no setting is read that is not declared.
- **Tool approvals:** every tool that writes or executes (`workspaceWriteTools`, `terminalTools`, `testTools`, `mcpToolAdapter`, `vscodeLanguageModelToolAdapter`) marks a user denial with `metadata.denied: true`. `webTools` asks for approval but does not mutate. The action-discipline guards rely on this marker.

## Domains and coverage

Line coverage from `npx vscode-test --coverage`. Files that no test loads are **not counted** by the tool, so the overall 75.5% (branches 79.9%, functions 38.6%) overstates coverage.

| Domain | Non-test lines | Line coverage |
| --- | --- | --- |
| `core/agent` (excluding tools) | 13.6k | 90.1% |
| `core/agent/tools` | 5.4k | 66.5% |
| `core/navBrain` | 2.4k | 76.8% |
| `core/context` | 0.8k | 67.6% |
| `core/shadow` | 1.1k | 79.2% |
| `core/projectMemory` | 0.5k | 92.8% |
| `providers/*` | 1.6k | 66-85% |
| `ui/*` | 9.6k | not meaningful: webview scripts and styles are string templates (reported 100%), and `chatViewProvider.ts` / `settingsPanel.ts` are not loaded by any test |
| `commands/*` | 2.0k | not loaded by any test |

Lowest-covered files over 80 lines that tests do load:

| File | Coverage |
| --- | --- |
| `core/navBrain/navBrainEmbeddings.ts` | 13.9% |
| `core/navBrain/navBrainSemanticSearch.ts` | 20.0% |
| `core/context/contextCondenser.ts` | 25.5% |
| `core/navBrain/navBrainContext.ts` | 26.7% |
| `core/shadow/shadowDocumentProvider.ts` | 26.9% |
| `core/agent/tools/workspaceReadTools.ts` | 30.8% (the agent's most used tool; mostly VS Code file-system paths) |
| `core/userModelSettings.ts` | 33.3% |
| `core/agent/agentExplorer.ts` | 34.1% |
| `core/workspaceAttachments.ts` | 37.6% |

## Structural findings

- **Development harness in the production bundle.** `src/core/dev/projectionSmokeAutoRun.ts` (3.4k lines, the benchmark and smoke runner) is imported by `extension.ts` and bundled into `dist/extension.js`. It runs only in `ExtensionMode.Development` and only when the workspace holds its config file, so it is inert for users, but it adds size and ships `git`/`npm` process execution code. Candidate: load it through a dynamic import or exclude it from the production build.
- **Oversized files.** `core/dev/projectionSmokeAutoRun.ts` 3.4k lines, `ui/scripts/chatInputScript.ts` 2.8k, `core/agent/agentRuntime.ts` 2.5k, `ui/styles/chatStyles.ts` 2.2k, `ui/chatViewProvider.ts` 2.1k. None is broken; all are harder to review and test than their siblings.
- **Mixed line endings.** Several source files are checked out with CRLF (`core.autocrlf`); tooling edits that insert LF-only lines produce mixed endings in the working copy. Git normalizes them on commit, so this affects local diffs only.

## Documentation

- 62 Markdown files checked; **0 broken relative links**.
- Fixed in this check: the plan's Open Work section still stated 640 tests (now 718), and `CHANGELOG.md` did not record the agent behavior changes from C1.12-C1.14 (an `Unreleased` section now does). Test counts elsewhere in the plan are historical snapshots per gate and are correct as such.

## Dependencies

- `npm audit --omit=dev`: 0 vulnerabilities.
- `npm audit` (all): 6 high, all through `braces` → `micromatch` → `fast-glob` → `globby` → `secretlint` → `@vscode/vsce`, the packaging tool. Not shipped to users.

## Git and artifacts

- `main` was 22 commits ahead of `origin/main` at check time; pushed after this report.
- `ui/minimal-chat` is fully contained in `main` and can be deleted locally and on `origin`.
- `artifacts/` is git-ignored and holds 555 MB locally (benchmark artifacts, smoke workspaces and isolated VS Code profiles); C1 full-task reports are 4 MB of it.
- Uncommitted local noise: `.vscode/launch.json`, `.vscode/settings.json` and `.vscode/c_cpp_properties.json`, written by the C/C++ Runner extension, not by the project.

## Regression found during the check

The C1.14 fix made the premature-stop guard count only non-error mutation steps. A user denial is an error observation, so after the user denied an edit in `ask` mode, the guard would have told the agent to apply the change anyway. Fixed in `1f1ae3b`: a step with `metadata.denied === true` suppresses the nudge. A regression test covers the denied-write-then-finish sequence.

## Functional state of the agent

From the C1 full-task benchmark (revision 3, all current defaults):

| Provider | Verified correct | Notes |
| --- | --- | --- |
| DeepSeek `deepseek-v4-flash` | 28/30 (C1.12b) | remaining losses are failed corrections |
| Z.AI `glm-5.3-flash` | 9/15 (C1.14) | local edit 5/5, test-fail correction 4/5, contract/consumer 0/5 |

GLM does not solve `contract-consumer-mfa` even with a 30-minute cap (C1.14b: 0/5, up to 71 file reads and several accepted but never applied change sets per run). That is the next gate (C1.15), starting with a sanitized step trajectory in the harness before any runtime change.

## Recommended follow-ups

1. C1.15: trajectory capture and the GLM contract/consumer loop.
2. Unit coverage for `workspaceReadTools.ts` path handling and `contextCondenser.ts`.
3. Keep the development harness out of the production bundle.
4. Delete the merged `ui/minimal-chat` branch.

## How to repeat

```bash
npm run check-types && npm run lint && node esbuild.js --production
npm test
npx vscode-test --coverage --coverage-reporter text-summary --coverage-reporter json-summary --coverage-output <dir>
npm audit --omit=dev && npm audit
```

Contract and link checks were ad hoc Node scripts over `package.json`, `src/**/*.ts` and `**/*.md`; they are not part of the repository.
