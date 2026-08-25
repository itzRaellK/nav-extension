# Nav

Nav is a VS Code coding assistant that runs chat and agent workflows against the current workspace.

It is provider-agnostic: local Ollama models, NVIDIA models and OpenAI-compatible endpoints are configured as model profiles. Nav owns orchestration, context, workspace tools, permissions, verification, review, undo and ProjectMemory.

## What It Can Do

- Chat with configured local or cloud models.
- Route repository work into an agent loop.
- Read, create, edit, rename and delete workspace files with approval policy.
- Run allowlisted terminal commands and package validation scripts.
- Inspect `git.status`, `git.diff` and VS Code diagnostics.
- Preview changed HTML files during verifier runs.
- Review completed edits and surface findings in the activity receipt.
- Undo the last agent run when an undo plan is available.
- Use NavBrain, workspace attachments, context condensation and ProjectMemory for continuity.

## Getting Started

1. Run `Nav: Add Model` from the command palette.
2. Choose a suggested NVIDIA model, an installed Ollama model, a custom model, or an OpenAI-compatible endpoint.
3. For cloud providers, run `Nav: Set Provider API Key` before testing models.
   Provider keys are stored as `provider.<provider>.apiKey`, for example
   `provider.nvidia.apiKey` or `provider.gemini.apiKey`. A model reuses the
   key that matches its `provider`, unless its profile sets `apiKeySecretKey`.
4. For Ollama, keep Ollama running at `http://localhost:11434` or update the model endpoint.
5. Open `Nav: Open Chat` and choose Auto, Chat or Agent mode.

## Useful Commands

- `Nav: Open Chat`
- `Nav: Add Model`
- `Nav: Test Models`
- `Nav: Test Ollama Connection`
- `Nav: Set Provider API Key`
- `Nav: Index Workspace With NavBrain`
- `Nav: NavBrain Status`
- `Nav: Inspect ProjectMemory Entry`

## Development

```powershell
npm install
npm run check-types
npm run lint
npm test
npm run package
```

To build a VSIX:

```powershell
npm run package:vsix
```

The generated package is written to `artifacts/vsix/`.

## Documentation

Project documentation lives in the source checkout under `docs/README.md`.
