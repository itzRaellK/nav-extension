import * as vscode from "vscode";
import { SecretStorage } from "../core/secretStorage";
import {
  getSuggestedModelProfile,
  ModelCapability,
  ModelProfile,
  SUGGESTED_MODEL_PROFILES,
} from "../core/modelRegistry";
import {
  addConfiguredModelProfile,
  getConfiguredModelProfiles,
  removeConfiguredModelProfile,
  saveConfiguredModelProfiles,
  setConfiguredModelProfileStatus,
  UserModelProfile,
} from "../core/userModelSettings";
import { createAIProvider } from "../providers/providerFactory";
import {
  getProviderApiKeySecretKey,
  saveProviderApiKey,
} from "../core/providerApiKeys";
import { createNavBrainEmbeddingProvider } from "../core/navBrain/navBrainEmbeddingProfiles";
import {
  getFastProviderRequestDefaults,
  mergeRequestOptionDefaults,
} from "../core/modelRequestPolicy";

const MODEL_CAPABILITIES: ModelCapability[] = [
  "chat",
  "context",
  "coder",
  "shadow",
  "agent",
  "review",
  "reasoning",
  "tool-use",
  "vision",
  "embedding",
];

interface ModelCommandTarget {
  id?: string;
  provider?: string;
}

export function registerModelCommands(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
) {
  context.subscriptions.push(
    vscode.commands.registerCommand("nav.addModel", () =>
      addModel(secretStorage),
    ),
    vscode.commands.registerCommand("nav.editModel", (target?: ModelCommandTarget) =>
      editModel(secretStorage, target),
    ),
    vscode.commands.registerCommand(
      "nav.removeModel",
      (target?: ModelCommandTarget) => removeModel(secretStorage, target),
    ),
    vscode.commands.registerCommand(
      "nav.toggleModelStatus",
      (target?: ModelCommandTarget) => toggleModelStatus(target),
    ),
    vscode.commands.registerCommand("nav.testOllama", testOllamaConnection),
    vscode.commands.registerCommand("nav.testModels", () =>
      testConfiguredModels(secretStorage),
    ),
  );
}

async function addModel(secretStorage: SecretStorage): Promise<void> {
  const source = await vscode.window.showQuickPick(
    [
      {
        label: "Suggested Nav model",
        description: "Pick one of Nav's known model presets",
      },
      {
        label: "Installed Ollama model",
        description: "Pick a model already installed in local Ollama",
      },
      {
        label: "Custom model",
        description: "Enter a model ID manually",
      },
      {
        label: "OpenAI-compatible API",
        description: "Use a custom base URL and API key",
      },
    ],
    {
      placeHolder: "Choose how to add a model",
    },
  );

  if (!source) {
    return;
  }

  if (source.label === "Suggested Nav model") {
    await addSuggestedModel();
    return;
  }

  if (source.label === "Installed Ollama model") {
    await addInstalledOllamaModel();
    return;
  }

  if (source.label === "OpenAI-compatible API") {
    await addOpenAICompatibleModel(secretStorage);
    return;
  }

  await addCustomModel();
}

async function addSuggestedModel(): Promise<void> {
  const configuredProfiles = getConfiguredModelProfiles();
  const configuredKeys = new Set(
    configuredProfiles.map((profile) => `${profile.provider}:${profile.id}`),
  );
  const suggestedProfiles = SUGGESTED_MODEL_PROFILES.filter(
    (profile) => (profile.status ?? "available") === "available",
  );

  if (!suggestedProfiles.length) {
    vscode.window.showWarningMessage(
      "No available suggested models. Add a custom model instead.",
    );
    return;
  }

  const selected = await vscode.window.showQuickPick(
    suggestedProfiles.map((profile) => ({
      label: profile.label,
      description: profile.id,
      detail: profile.notes,
      profile,
      picked: configuredKeys.has(`${profile.provider}:${profile.id}`),
    })),
    {
      placeHolder: "Choose a suggested model",
    },
  );

  if (!selected) {
    return;
  }

  await addConfiguredModelProfile({
    ...selected.profile,
    status: "available",
  });

  vscode.window.showInformationMessage(
    `Nav model added: ${selected.profile.label}`,
  );
}

async function addCustomModel(): Promise<void> {
  const provider = await vscode.window.showQuickPick(
    [
      {
        label: "nvidia",
        description: "Cloud models through NVIDIA NIM",
      },
      {
        label: "ollama",
        description: "Local models through Ollama",
      },
    ],
    {
      placeHolder: "Choose provider",
    },
  );

  if (!provider) {
    return;
  }

  const id = await vscode.window.showInputBox({
    prompt: `Enter the ${provider.label} model ID`,
    placeHolder:
      provider.label === "ollama"
        ? "qwen2.5-coder:7b"
        : "poolside/laguna-xs-2.1",
    ignoreFocusOut: true,
  });

  if (!id?.trim()) {
    return;
  }

  const label = await vscode.window.showInputBox({
    prompt: "Enter a display name for this model",
    placeHolder: id.trim(),
    ignoreFocusOut: true,
  });

  if (label === undefined) {
    return;
  }

  const selectedCapabilities = await vscode.window.showQuickPick(
    MODEL_CAPABILITIES.map((capability) => ({
      label: capability,
      picked: provider.label === "ollama" && id.trim().includes("embed")
        ? capability === "embedding"
        : ["chat", "coder"].includes(capability),
    })),
    {
      canPickMany: true,
      placeHolder: "Select model capabilities",
    },
  );

  if (!selectedCapabilities?.length) {
    return;
  }

  const maxTokensInput = await vscode.window.showInputBox({
    prompt: "Optional max output tokens",
    placeHolder: "8192",
    ignoreFocusOut: true,
    validateInput(value) {
      if (!value.trim()) {
        return undefined;
      }

      const parsed = Number(value);

      return Number.isInteger(parsed) && parsed > 0
        ? undefined
        : "Enter a positive integer.";
    },
  });

  if (maxTokensInput === undefined) {
    return;
  }

  const timeoutInput = await vscode.window.showInputBox({
    prompt: "Request timeout in seconds",
    placeHolder: "60",
    value: provider.label === "ollama" ? "180" : "60",
    ignoreFocusOut: true,
    validateInput(value) {
      const parsed = Number(value);

      return Number.isInteger(parsed) && parsed > 0
        ? undefined
        : "Enter a positive integer.";
    },
  });

  if (timeoutInput === undefined) {
    return;
  }

  const profile: UserModelProfile = {
    id: id.trim(),
    label: label.trim() || id.trim(),
    provider: provider.label,
    capabilities: selectedCapabilities.map(
      (capability) => capability.label as ModelCapability,
    ),
    status: "available",
    timeoutMs: Number(timeoutInput) * 1000,
  };

  if (maxTokensInput.trim()) {
    profile.maxTokens = Number(maxTokensInput);
  }

  if (provider.label === "ollama") {
    profile.endpoint = "http://localhost:11434";
  }

  await addConfiguredModelProfile(profile);

  vscode.window.showInformationMessage(`Nav model added: ${profile.label}`);
}

async function addOpenAICompatibleModel(
  secretStorage: SecretStorage,
): Promise<void> {
  const providerName = await vscode.window.showInputBox({
    prompt: "Provider name",
    placeHolder: "openai, gemini, deepseek, openrouter, groq",
    ignoreFocusOut: true,
    validateInput(value) {
      return /^[a-z0-9][a-z0-9-_.]*$/i.test(value.trim())
        ? undefined
        : "Use letters, numbers, dash, underscore or dot.";
    },
  });

  if (!providerName?.trim()) {
    return;
  }

  const endpoint = await vscode.window.showInputBox({
    prompt: "OpenAI-compatible base URL",
    placeHolder: "https://api.openai.com/v1",
    ignoreFocusOut: true,
    validateInput(value) {
      try {
        const url = new URL(value.trim());

        return url.protocol === "http:" || url.protocol === "https:"
          ? undefined
          : "Use an http or https URL.";
      } catch {
        return "Enter a valid URL.";
      }
    },
  });

  if (!endpoint?.trim()) {
    return;
  }

  const apiKey = await vscode.window.showInputBox({
    prompt: `${providerName.trim()} API key`,
    password: true,
    ignoreFocusOut: true,
  });

  if (!apiKey?.trim()) {
    return;
  }

  const id = await vscode.window.showInputBox({
    prompt: "Model ID",
    placeHolder: "gpt-4o-mini, deepseek-chat, openrouter/model-id",
    ignoreFocusOut: true,
  });

  if (!id?.trim()) {
    return;
  }

  const label = await vscode.window.showInputBox({
    prompt: "Display name",
    placeHolder: id.trim(),
    ignoreFocusOut: true,
  });

  if (label === undefined) {
    return;
  }

  const selectedCapabilities = await vscode.window.showQuickPick(
    MODEL_CAPABILITIES.map((capability) => ({
      label: capability,
      picked: ["chat", "coder"].includes(capability),
    })),
    {
      canPickMany: true,
      placeHolder: "Select model capabilities",
    },
  );

  if (!selectedCapabilities?.length) {
    return;
  }

  const maxTokensInput = await vscode.window.showInputBox({
    prompt: "Optional max output tokens",
    placeHolder: "8192",
    ignoreFocusOut: true,
    validateInput(value) {
      if (!value.trim()) {
        return undefined;
      }

      const parsed = Number(value);

      return Number.isInteger(parsed) && parsed > 0
        ? undefined
        : "Enter a positive integer.";
    },
  });

  if (maxTokensInput === undefined) {
    return;
  }

  const timeoutInput = await vscode.window.showInputBox({
    prompt: "Request timeout in seconds",
    placeHolder: "60",
    value: "60",
    ignoreFocusOut: true,
    validateInput(value) {
      const parsed = Number(value);

      return Number.isInteger(parsed) && parsed > 0
        ? undefined
        : "Enter a positive integer.";
    },
  });

  if (timeoutInput === undefined) {
    return;
  }

  const provider = providerName.trim().toLowerCase();
  const secretKey = getProviderApiKeySecretKey(provider);
  const profile: UserModelProfile = {
    id: id.trim(),
    label: label.trim() || id.trim(),
    provider,
    capabilities: selectedCapabilities.map(
      (capability) => capability.label as ModelCapability,
    ),
    status: "available",
    endpoint: endpoint.trim().replace(/\/$/, ""),
    apiKeySecretKey: secretKey,
    timeoutMs: Number(timeoutInput) * 1000,
    requestOptions: mergeRequestOptionDefaults(
      undefined,
      getFastProviderRequestDefaults(provider, id.trim()),
    ),
  };

  if (maxTokensInput.trim()) {
    profile.maxTokens = Number(maxTokensInput);
  }

  await saveProviderApiKey(secretStorage, provider, apiKey.trim(), secretKey);
  await addConfiguredModelProfile(profile);

  vscode.window.showInformationMessage(
    `Nav provider model added: ${profile.label}`,
  );
}

async function addInstalledOllamaModel(): Promise<void> {
  let models: string[];

  try {
    models = await listInstalledOllamaModels();
  } catch (error) {
    vscode.window.showErrorMessage(
      error instanceof Error ? error.message : "Unable to list Ollama models.",
    );
    return;
  }

  if (!models.length) {
    vscode.window.showWarningMessage(
      "No local Ollama models found. Run ollama pull first.",
    );
    return;
  }

  const selected = await vscode.window.showQuickPick(
    models.map((model) => ({
      label: model,
      description: "ollama",
    })),
    {
      placeHolder: "Choose an installed Ollama model",
    },
  );

  if (!selected) {
    return;
  }

  const suggestedProfile = getInstalledOllamaSuggestedProfile(selected.label);
  const selectedCapabilities = await vscode.window.showQuickPick(
    MODEL_CAPABILITIES.map((capability) => ({
      label: capability,
      picked: suggestedProfile
        ? suggestedProfile.capabilities.includes(capability)
        : selected.label.includes("embed")
        ? capability === "embedding"
        : ["chat", "coder"].includes(capability),
    })),
    {
      canPickMany: true,
      placeHolder: "Select model capabilities",
    },
  );

  if (!selectedCapabilities?.length) {
    return;
  }

  const capabilities = selectedCapabilities.map(
    (capability) => capability.label as ModelCapability,
  );
  const profile = buildInstalledOllamaModelProfile(
    selected.label,
    capabilities,
    suggestedProfile,
  );

  await addConfiguredModelProfile({
    ...profile,
    capabilities,
  });

  vscode.window.showInformationMessage(
    `Nav Ollama model added: ${selected.label}`,
  );
}

function buildInstalledOllamaModelProfile(
  modelId: string,
  capabilities: ModelCapability[],
  suggestedProfile: ModelProfile | undefined,
): UserModelProfile {
  if (suggestedProfile?.provider === "ollama") {
    return {
      ...suggestedProfile,
      id: modelId,
      label: suggestedProfile.label,
      capabilities,
      status: "available",
    };
  }

  return {
    id: modelId,
    label: modelId,
    provider: "ollama",
    capabilities,
    status: "available",
    timeoutMs: 180_000,
    endpoint: "http://localhost:11434",
    requestOptions: capabilities.includes("embedding")
      ? undefined
      : {
          temperature: 0.3,
          think: false,
          num_ctx: 8192,
          keep_alive: "5m",
        },
  };
}

function getInstalledOllamaSuggestedProfile(
  modelId: string,
): ModelProfile | undefined {
  return getSuggestedModelProfile(modelId) ??
    (modelId.endsWith(":latest")
      ? getSuggestedModelProfile(modelId.slice(0, -":latest".length))
      : undefined);
}

async function editModel(
  secretStorage: SecretStorage,
  target?: ModelCommandTarget,
): Promise<void> {
  const profiles = getConfiguredModelProfiles();

  if (!profiles.length) {
    vscode.window.showInformationMessage("No Nav models configured.");
    return;
  }

  const selected =
    getTargetConfiguredModel(profiles, target) ??
    (await pickConfiguredModel(profiles, "Choose a model to edit"));

  if (!selected) {
    return;
  }

  const action = await vscode.window.showQuickPick(
    [
      {
        label: "Status",
        description:
          (selected.profile.status ?? "available") === "available"
            ? "Enabled for routing"
            : "Disabled and kept configured",
      },
      {
        label: "Endpoint",
        description: selected.profile.endpoint || "No endpoint configured",
      },
      {
        label: "API key",
        description: selected.profile.provider !== "ollama"
          ? `Update ${selected.profile.apiKeySecretKey ?? getProviderApiKeySecretKey(selected.profile.provider)}`
          : "Local Ollama models do not use stored API keys",
      },
      {
        label: "Model ID",
        description: selected.profile.id,
      },
      {
        label: "Display name",
        description: selected.profile.label,
      },
      {
        label: "Capabilities",
        description: selected.profile.capabilities.join(", "),
      },
      {
        label: "Timeout",
        description: `${Math.round((selected.profile.timeoutMs ?? 60_000) / 1000)}s`,
      },
      {
        label: "Max output tokens",
        description: selected.profile.maxTokens
          ? String(selected.profile.maxTokens)
          : "Not configured",
      },
    ],
    {
      placeHolder: "Choose what to edit",
    },
  );

  if (!action) {
    return;
  }

  const updatedProfile = { ...selected.profile };

  if (action.label === "Status") {
    const enabled =
      (updatedProfile.status ?? "available") === "available";
    const next = await vscode.window.showQuickPick(
      [
        {
          label: "Enabled",
          description: "Use this model for matching Nav routes",
          status: "available" as const,
          picked: enabled,
        },
        {
          label: "Disabled",
          description: "Keep this model configured but skip it in routing",
          status: "unavailable" as const,
          picked: !enabled,
        },
      ],
      {
        placeHolder: "Choose model status",
      },
    );

    if (!next) {
      return;
    }

    updatedProfile.status = next.status;
  }

  if (action.label === "Endpoint") {
    const endpoint = await vscode.window.showInputBox({
      prompt: "Provider endpoint / base URL",
      value: updatedProfile.endpoint ?? "",
      placeHolder:
        updatedProfile.provider === "ollama"
          ? "http://localhost:11434"
          : "https://api.provider.com/v1",
      ignoreFocusOut: true,
      validateInput(value) {
        if (!value.trim()) {
          return undefined;
        }

        return isValidHttpUrl(value.trim()) ? undefined : "Enter a valid URL.";
      },
    });

    if (endpoint === undefined) {
      return;
    }

    updatedProfile.endpoint = endpoint.trim()
      ? endpoint.trim().replace(/\/$/, "")
      : undefined;
  }

  if (action.label === "API key") {
    if (updatedProfile.provider === "ollama") {
      vscode.window.showWarningMessage(
        `${updatedProfile.label} does not use a provider API key.`,
      );
      return;
    }

    const secretKey =
      updatedProfile.apiKeySecretKey ??
      getProviderApiKeySecretKey(updatedProfile.provider);

    const apiKey = await vscode.window.showInputBox({
      prompt: `${updatedProfile.provider} API key`,
      password: true,
      ignoreFocusOut: true,
    });

    if (!apiKey?.trim()) {
      return;
    }

    await saveProviderApiKey(
      secretStorage,
      updatedProfile.provider,
      apiKey.trim(),
      secretKey,
    );
    updatedProfile.apiKeySecretKey = secretKey;
  }

  if (action.label === "Model ID") {
    const id = await vscode.window.showInputBox({
      prompt: "Model ID",
      value: updatedProfile.id,
      ignoreFocusOut: true,
    });

    if (!id?.trim()) {
      return;
    }

    updatedProfile.id = id.trim();
  }

  if (action.label === "Display name") {
    const label = await vscode.window.showInputBox({
      prompt: "Display name",
      value: updatedProfile.label,
      ignoreFocusOut: true,
    });

    if (label === undefined) {
      return;
    }

    updatedProfile.label = label.trim() || updatedProfile.id;
  }

  if (action.label === "Capabilities") {
    const selectedCapabilities = await vscode.window.showQuickPick(
      MODEL_CAPABILITIES.map((capability) => ({
        label: capability,
        picked: updatedProfile.capabilities.includes(capability),
      })),
      {
        canPickMany: true,
        placeHolder: "Select model capabilities",
      },
    );

    if (!selectedCapabilities?.length) {
      return;
    }

    updatedProfile.capabilities = selectedCapabilities.map(
      (capability) => capability.label as ModelCapability,
    );
  }

  if (action.label === "Timeout") {
    const timeoutInput = await vscode.window.showInputBox({
      prompt: "Request timeout in seconds",
      value: String(Math.round((updatedProfile.timeoutMs ?? 60_000) / 1000)),
      ignoreFocusOut: true,
      validateInput(value) {
        const parsed = Number(value);

        return Number.isInteger(parsed) && parsed > 0
          ? undefined
          : "Enter a positive integer.";
      },
    });

    if (timeoutInput === undefined) {
      return;
    }

    updatedProfile.timeoutMs = Number(timeoutInput) * 1000;
  }

  if (action.label === "Max output tokens") {
    const maxTokensInput = await vscode.window.showInputBox({
      prompt: "Optional max output tokens",
      value: updatedProfile.maxTokens ? String(updatedProfile.maxTokens) : "",
      ignoreFocusOut: true,
      validateInput(value) {
        if (!value.trim()) {
          return undefined;
        }

        const parsed = Number(value);

        return Number.isInteger(parsed) && parsed > 0
          ? undefined
          : "Enter a positive integer.";
      },
    });

    if (maxTokensInput === undefined) {
      return;
    }

    updatedProfile.maxTokens = maxTokensInput.trim()
      ? Number(maxTokensInput)
      : undefined;
  }

  await replaceConfiguredModelProfile(selected.profile, updatedProfile);
  vscode.window.showInformationMessage(`Nav model updated: ${updatedProfile.label}`);
}

async function removeModel(
  secretStorage: SecretStorage,
  target?: ModelCommandTarget,
): Promise<void> {
  const profiles = getConfiguredModelProfiles();

  if (!profiles.length) {
    vscode.window.showInformationMessage("No Nav models configured.");
    return;
  }

  const selected =
    getTargetConfiguredModel(profiles, target) ??
    (await pickConfiguredModel(profiles, "Choose a model to remove"));

  if (!selected) {
    return;
  }

  await removeConfiguredModelAndSecret(secretStorage, selected.profile);
  vscode.window.showInformationMessage(`Nav model removed: ${selected.label}`);
}

async function toggleModelStatus(target?: ModelCommandTarget): Promise<void> {
  const profiles = getConfiguredModelProfiles();

  if (!profiles.length) {
    vscode.window.showInformationMessage("No Nav models configured.");
    return;
  }

  const selected =
    getTargetConfiguredModel(profiles, target) ??
    (await pickConfiguredModel(profiles, "Choose a model to enable or disable"));

  if (!selected) {
    return;
  }

  const currentStatus = selected.profile.status ?? "available";
  const nextStatus = currentStatus === "available"
    ? "unavailable"
    : "available";
  const updated = await setConfiguredModelProfileStatus(
    selected.profile,
    nextStatus,
  );

  if (!updated) {
    vscode.window.showWarningMessage("Nav model was not found.");
    return;
  }

  vscode.window.showInformationMessage(
    nextStatus === "available"
      ? `Nav model enabled: ${updated.label}`
      : `Nav model disabled: ${updated.label}`,
  );
}

async function testConfiguredModels(
  secretStorage: SecretStorage,
): Promise<void> {
  const profiles = getConfiguredModelProfiles().filter(
    (profile) => (profile.status ?? "available") === "available",
  );

  if (!profiles.length) {
    vscode.window.showWarningMessage(
      "No available Nav models configured. Run Nav: Add Model.",
    );
    return;
  }

  const failedProfiles: UserModelProfile[] = [];
  const failedMessages: string[] = [];
  const skippedMessages: string[] = [];

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "Nav: Testing configured models...",
      cancellable: false,
    },
    async (progress) => {
      for (const profile of profiles) {
        progress.report({ message: profile.label });

        try {
          await testSingleModel(secretStorage, profile);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Unknown error.";

          if (isProviderSetupError(message)) {
            skippedMessages.push(`${profile.label}: ${message}`);
            continue;
          }

          failedProfiles.push(profile);
          failedMessages.push(`${profile.label}: ${message}`);
        }
      }
    },
  );

  if (!failedProfiles.length) {
    const suffix = skippedMessages.length
      ? ` ${skippedMessages.length} model(s) were skipped because their provider is not ready.`
      : "";

    vscode.window.showInformationMessage(
      `Nav: ${profiles.length - skippedMessages.length} model(s) available.${suffix}`,
    );

    if (skippedMessages.length) {
      await showModelTestDetails(skippedMessages);
    }

    return;
  }

  for (const profile of failedProfiles) {
    await removeConfiguredModelAndSecret(secretStorage, profile);
  }

  const action = await vscode.window.showWarningMessage(
    `Nav removed ${failedProfiles.length} unavailable model(s): ${failedProfiles
      .map((profile) => profile.label)
      .join(", ")}.`,
    "Show Details",
    "Open Settings",
  );

  if (action === "Show Details") {
    await showModelTestDetails([...failedMessages, ...skippedMessages]);
    return;
  }

  if (action === "Open Settings") {
    await vscode.commands.executeCommand(
      "workbench.action.openSettings",
      "nav.models",
    );
  }
}

function isProviderSetupError(message: string): boolean {
  return (
    message.includes("NVIDIA API key not found") ||
    message.includes("API key not found") ||
    message.includes("Ollama is not reachable")
  );
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

async function pickConfiguredModel(
  profiles: UserModelProfile[],
  placeHolder: string,
): Promise<
  | {
      label: string;
      profile: UserModelProfile;
    }
  | undefined
> {
  return vscode.window.showQuickPick(
    profiles.map((profile) => ({
      label: profile.label,
      description: profile.id,
      detail: [
        profile.provider,
        (profile.status ?? "available") === "available"
          ? "enabled"
          : "disabled",
        profile.endpoint,
        profile.capabilities.join(", "),
      ]
        .filter(Boolean)
        .join(" - "),
      profile,
    })),
    {
      placeHolder,
    },
  );
}

function getTargetConfiguredModel(
  profiles: UserModelProfile[],
  target: ModelCommandTarget | undefined,
):
  | {
      label: string;
      profile: UserModelProfile;
    }
  | undefined {
  if (!target?.id || !target.provider) {
    return undefined;
  }

  const profile = profiles.find(
    (candidate) =>
      candidate.id === target.id && candidate.provider === target.provider,
  );

  return profile
    ? {
        label: profile.label,
        profile,
      }
    : undefined;
}

async function replaceConfiguredModelProfile(
  originalProfile: UserModelProfile,
  updatedProfile: UserModelProfile,
): Promise<void> {
  const profiles = getConfiguredModelProfiles();
  const nextProfiles = profiles.map((profile) =>
    profile.provider === originalProfile.provider &&
    profile.id === originalProfile.id
      ? updatedProfile
      : profile,
  );

  await saveConfiguredModelProfiles(nextProfiles);
}

async function removeConfiguredModelAndSecret(
  secretStorage: SecretStorage,
  profile: UserModelProfile,
): Promise<void> {
  await removeConfiguredModelProfile(profile);

  if (!profile.apiKeySecretKey) {
    return;
  }

  const remainingProfiles = getConfiguredModelProfiles();
  const secretStillInUse = remainingProfiles.some(
    (candidate) => candidate.apiKeySecretKey === profile.apiKeySecretKey,
  );

  if (!secretStillInUse) {
    await secretStorage.delete(profile.apiKeySecretKey);
  }
}

async function showModelTestDetails(messages: string[]): Promise<void> {
  await vscode.workspace
    .openTextDocument({
      language: "text",
      content: messages.join("\n\n"),
    })
    .then((document) => vscode.window.showTextDocument(document));
}

async function testSingleModel(
  secretStorage: SecretStorage,
  profile: ModelProfile,
): Promise<void> {
  if (isEmbeddingOnlyProfile(profile)) {
    const provider = createNavBrainEmbeddingProvider(profile);
    await provider.embed(["Nav embedding model health check."]);
    return;
  }

  const provider = await createAIProvider(
    {
      ...profile,
      maxTokens: 16,
      timeoutMs: profile.provider === "ollama" ? 180_000 : 20_000,
      requestOptions: {
        ...(profile.requestOptions ?? {}),
        temperature: 0,
        ...(profile.provider === "ollama"
          ? {
              think: false,
              keep_alive: "10m",
              num_predict: 16,
            }
          : {}),
      },
    },
    secretStorage,
  );

  await provider.chat({
    messages: [
      {
        role: "user",
        content: "Reply only with: OK",
      },
    ],
    latencyPreference: "fast",
    allowEmptyResponse: true,
  });
}

function isEmbeddingOnlyProfile(profile: ModelProfile): boolean {
  return (
    profile.capabilities.includes("embedding") &&
    !profile.capabilities.some((capability) =>
      ["chat", "context", "coder", "agent", "review"].includes(capability),
    )
  );
}

async function listInstalledOllamaModels(): Promise<string[]> {
  let response: Response;

  try {
    response = await fetch("http://localhost:11434/api/tags");
  } catch {
    throw new Error("Ollama is not reachable at http://localhost:11434.");
  }

  if (!response.ok) {
    throw new Error(`Ollama returned HTTP ${response.status}.`);
  }

  const payload = (await response.json()) as {
    models?: Array<{ name?: string; model?: string }>;
  };

  return (payload.models ?? [])
    .map((model) => model.name ?? model.model)
    .filter((model): model is string => Boolean(model));
}

async function testOllamaConnection(): Promise<void> {
  try {
    const models = await listInstalledOllamaModels();
    vscode.window.showInformationMessage(
      `Nav: Ollama is available with ${models.length} installed model(s).`,
    );
  } catch (error) {
    vscode.window.showErrorMessage(
      error instanceof Error ? error.message : "Unable to reach Ollama.",
    );
  }
}
