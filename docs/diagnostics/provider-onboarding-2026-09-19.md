# Private Provider Onboarding Check

Status: complete
Updated: 2026-09-19

## Scope

This check covers only providers available on the home PC:

- local Ollama;
- the configured DeepSeek V4 Flash OpenAI-compatible profile.

NVIDIA and other providers without credentials or access are out of scope, not failed gates. This is private daily-use validation and does not imply public release.

## Defect Found

`Nav: Test Models` previously removed every profile whose test threw a non-setup error. If that profile was the only consumer of its `apiKeySecretKey`, the command also deleted the Secret Storage entry. A transient DeepSeek rate limit, overload, timeout or endpoint failure could therefore destroy a valid configuration during a diagnostic action.

The command is now non-destructive. Results are classified as:

- `available`;
- `setup required`, including a missing/rejected key or local Ollama not running;
- `failed`, retaining typed provider categories such as rate limit, timeout, network or overload.

Profiles and keys are preserved in every outcome. The Settings Hub and chat settings model cards now expose an individual pulse action, so the user can test only DeepSeek or only one Ollama model without calling unrelated providers. `Test all` remains available for an intentional batch check.

## Evidence

- Deterministic suite: 375 tests, types, lint and build passed.
- Seven model-onboarding regressions cover Ollama availability, missing/rejected DeepSeek keys, transient DeepSeek failure classification, mixed summaries, non-mutation of configured profiles and targeted selection without unrelated providers.
- UI script coverage confirms the individual model connection action in both settings surfaces.
- Real Ollama tags check returned two models: `gemma4:e2b` and `nomic-embed-text:latest`.
- Real Ollama chat check: `gemma4:e2b` returned `OK` with `done=true`.
- The enabled DeepSeek profile metadata was found with endpoint `https://api.deepseek.com` and Secret Storage reference `provider.deepseek.apiKey`; the key value was never read or printed.

## DeepSeek Interactive Result

The new `configuredProviderHealth.live.ts` runner performs one short DeepSeek request through the extension's existing Secret Storage bridge and writes only safe metadata. The CLI did not produce a report because the default VS Code profile was already active and would not start an extension-test host. No running window was closed, no user-data directory was copied and no credential was exported.

After loading the updated extension UI, the operator used the individual pulse action on **DeepSeek V4 Flash** and reported that the check succeeded. No visual capture or machine-readable UI result was retained, so this is operator confirmation rather than independent artifact evidence. The deterministic suite separately proves that success is summarized as available and that any failure preserves the profile and Secret Storage key.

## Conclusion

Private provider onboarding is complete for the two usable paths on this PC: Ollama and DeepSeek. NVIDIA and other unavailable providers remain outside scope. Optional stopped-service and NavBrain-clearing checks are maintenance follow-ups, not blockers for private use.
