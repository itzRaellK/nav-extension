# Installed VSIX Private Smoke - 2026-09-19

Status: passed with noted limitations
Updated: 2026-09-20

## Scope

Validate the current checkout as a privately installed extension, independently of the older extension in the normal home-PC profile. This is not a public-release gate or publication plan.

## Package And Isolation

- `npm run package:vsix` completed after production type checks and lint.
- The package is `artifacts/vsix/nav-0.1.2.vsix`, SHA-256 `dc3e61939b9af5f186bdae35e24024313ece2f8d3137fa20c55d4d5fe943af49`.
- The VSIX contains 11 runtime/metadata/resource files and excludes source, tests, docs, scripts and development output.
- It was installed with `--force` into `artifacts/vsix-smoke/2026-09-18T23-05-37/extensions` and identified as `nav.nav@0.1.2`.
- Installed and freshly built `dist/extension.js` hashes match: `fec44f8fe4a020c221e6ae88d951089bd4aca0871aea46057f6ddd5d63f0b24b`.
- The isolated `user-data` directory began without user settings. The installed extension was launched without `--extensionDevelopmentPath`, so the normal installed copy did not participate.

## Interactive Result

The operator used `Nav: Add Model` in the isolated profile to add local Ollama models. `gemma4:e2b` was saved with `chat`, `context`, `coder`, `agent` and `tool-use`; `nomic-embed-text:latest` was saved for embeddings. A separate ability smoke had already confirmed Gemma could complete the required native `read -> plan -> patch` loop in 13.448 seconds.

Through `Nav: Open Chat`, Agent/Local/Ask mode changed only `src/status.js` from `pending` to `ready`. The independent fixture check passed 1/1. Persisted ProjectMemory records the changed file, change set, `tests.run:passed`, verifier `passed`, autonomy `ask` and an advisory review finding after a recovered stale-SHA attempt.

The operator then invoked `Nav: Undo Last Agent Run` and confirmed `Undo Changes`. The file returned byte-for-byte to SHA-256 `ea3f62c27344bad90b146e4f7be2c4c06ea0e7019813720f65a253e331020827`. The smoke test returned to its intentional red baseline (`pending !== ready`, exit 1), and `package.json` plus all three test files remained unchanged.

## Conclusion And Limit

The private installed-VSIX gate passes for one fresh-profile local-provider flow: install, configure, open chat, approve a real edit, persist run memory and undo exactly. The receipt card itself was inspected interactively but no screenshot or DOM capture was retained; persisted run/memory evidence and independent file/test checks corroborate the underlying result. This does not validate every onboarding variant, guarantee larger-task reliability or imply a public release.

## NavBrain Bootstrap Reopening — 20/09

An automated follow-up exercised the packaged `nav.nav@0.1.4` (VSIX SHA-256 `fd24739052b8b66088d38fb20d0e44f744217defadb87e12aee1776d4f4f7790`) as an installed extension. The Nav bundle was loaded from an isolated extensions directory; only the test driver was a development extension. The normal home-PC profile and workspace were not used.

The fixture used a separate user-data directory, a three-file workspace and local Ollama `nomic-embed-text:latest`. A local proxy counted embedding requests without recording vector content. No paid/cloud provider was called. `Nav: NavBrain Status` was registered and invoked successfully in all three processes.

| Phase | Workspace state before opening | Result | Local embedding calls |
| --- | --- | --- | ---: |
| 1 | No persisted NavBrain state | Index, source manifest and compatible vectors created | 1 |
| 2 | `src/a.ts` changed while the first host was closed | New source version and logical index observed; vectors rebuilt against the new index | 1 |
| 3 | No changes after phase 2 | Existing index and vectors reused | 0 |

On phase 3, SHA-256 and filesystem `mtime` remained identical to phase 2 for all four persisted artifacts: `navbrain-index.json`, `navbrain-sources.json`, `navbrain-vectors.json` and `navbrain-vectors.bin`. This is direct evidence that an unchanged reopening did not rewrite the index/manifest, invalidate vectors or ask the embedding provider for new vectors.

The reusable command is `npm run test:navbrain:installed-smoke`. The successful ignored artifact is `artifacts/navbrain-reopen-smoke/2026-09-20T20-29-40-964Z/report.json`; because `artifacts/` is local and ignored, the table above is the durable result record.

Limit of this 0.1.4 checkpoint: the fixture is deliberately small and validates correctness/idempotence, not startup I/O or latency on a large repository. At this checkpoint a real source change still rebuilt the complete vector set; the 0.1.5 follow-up below closes that specific limitation.

## NavBrain Incremental Embeddings - 20/09

The final packaged `nav.nav@0.1.5` (VSIX SHA-256 `71246cc6da9abf81753966628c98f9aca1c241db698c9a847510e82558ec6e90`) repeated the three-process installed-extension flow after the incremental vector builder was implemented. It used a fresh isolated extensions directory, user-data directory and three-file workspace. Only local Ollama `nomic-embed-text:latest` was called through the counting proxy; no paid or cloud model was used.

The proxy now records the number of inputs in each `/api/embed` request, while the driver validates vector-manifest schema v2, aligned input hashes and artifact stability.

| Phase | Workspace state | Calls | Inputs | Request bytes | Result |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | Fresh three-file workspace | 1 | 3 | 177 | Three current vector rows created. |
| 2 | Only `src/a.ts` edited while the host was closed | 1 | 1 | 89 | Changed row generated; two exact-input rows reused. |
| 3 | Unchanged after phase 2 | 0 | 0 | 0 | No generation and no persisted-artifact rewrite. |

The phase-2 v2 manifest retained two hashes from phase 1 and introduced exactly one new hash. Phase 3 preserved identical SHA-256 and `mtime` for `navbrain-index.json`, `navbrain-sources.json`, `navbrain-vectors.json` and `navbrain-vectors.bin`. This distinguishes provider-call batching from actual work: both phase 1 and phase 2 used one HTTP request, but their input counts were 3 and 1 respectively.

The reusable command remains `npm run test:navbrain:installed-smoke`; it now derives the expected extension version and VSIX path from `package.json`. The successful ignored report is `artifacts/navbrain-reopen-smoke/2026-09-20T21-05-31-710Z/report.json`.

The deterministic preflight passed 458 tests, type checks, lint and the production build before the final package was created. The fixture proves exact-input reuse for one small offline edit and idempotence for one unchanged reopen. It does not benchmark large repositories, assess semantic retrieval quality or validate future source-event/NavNeuron behavior.

## NavBrain Versioned Source Events - 20/09

The packaged `nav.nav@0.1.6` (VSIX SHA-256 `b76f2ff8702a24e77446cc71de39fe1aeaabac0d630814d282b48ba39a4ad811`) extended the same isolated three-host fixture. The driver now activates the installed extension, validates `NavExtensionApi.schemaVersion = 1` and subscribes to `navBrain.onDidReconcileSources` before the delayed bootstrap.

| Phase | Event count | Event content | Embedding inputs |
| --- | ---: | --- | ---: |
| 1 — fresh workspace | 1 | `baseline: true`; 3 × `added` | 3 |
| 2 — `src/a.ts` edited offline | 1 | `baseline: false`; 1 × `updated` | 1 |
| 3 — unchanged reopen | 0 | no event | 0 |

The phase-2 event named only the versioned `src/a.ts` source delta and carried no file contents. Phase 3 simultaneously proved event no-op, zero embedding work and unchanged SHA-256/`mtime` for all persisted NavBrain artifacts.

The ignored report is `artifacts/navbrain-reopen-smoke/2026-09-21T01-56-58-963Z/report.json`. The complete deterministic preflight passed 465 tests, type checks, lint and production build. Only local Ollama `nomic-embed-text:latest` was called. This proves the installed API/event sequencing for the small fixture; it does not implement or validate NavNeuron, claim invalidation, structural relations or large-repository behavior.
