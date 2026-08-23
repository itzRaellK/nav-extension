import * as vscode from "vscode";
import {
  getProviderApiKeySecretKey,
  normalizeProviderId,
  saveProviderApiKey,
} from "../core/providerApiKeys";
import { SecretStorage } from "../core/secretStorage";
import { getConfiguredModelProfiles } from "../core/userModelSettings";

interface ApiKeyTarget {
  label: string;
  description: string;
  detail?: string;
  secretKey: string;
  provider: string;
}

export function registerSetNvidiaApiKeyCommand(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
) {
  context.subscriptions.push(
    vscode.commands.registerCommand("nav.setNvidiaApiKey", () =>
      setProviderApiKey(secretStorage, "nvidia"),
    ),
    vscode.commands.registerCommand("nav.setProviderApiKey", () =>
      setProviderApiKey(secretStorage),
    ),
  );
}

async function setProviderApiKey(
  secretStorage: SecretStorage,
  provider?: string,
): Promise<void> {
  const target = provider
    ? getDefaultProviderTarget(provider)
    : await pickApiKeyTarget();

  if (!target) {
    return;
  }

  const apiKey = await vscode.window.showInputBox({
    prompt: `Enter API key for ${target.label}`,
    password: true,
    ignoreFocusOut: true,
  });

  if (!apiKey?.trim()) {
    return;
  }

  await saveProviderApiKey(
    secretStorage,
    target.provider,
    apiKey.trim(),
    target.secretKey,
  );

  vscode.window.showInformationMessage(
    `${target.label} API key saved successfully for ${target.secretKey}.`,
  );
}

async function pickApiKeyTarget(): Promise<ApiKeyTarget | undefined> {
  const targets = getConfiguredApiKeyTargets();
  const custom = {
    label: "Custom provider",
    description: "Enter provider name manually",
    target: undefined,
  };
  const selected = await vscode.window.showQuickPick(
    [
      ...targets.map((target) => ({
        label: target.label,
        description: target.description,
        detail: target.detail ?? target.secretKey,
        target,
      })),
      custom,
    ],
    {
      placeHolder: "Choose which provider API key to save",
      ignoreFocusOut: true,
    },
  );

  if (!selected) {
    return undefined;
  }

  if (selected.target) {
    return selected.target;
  }

  const provider = await vscode.window.showInputBox({
    prompt: "Provider name",
    placeHolder: "openai, gemini, deepseek, openrouter, groq",
    ignoreFocusOut: true,
    validateInput(value) {
      return /^[a-z0-9][a-z0-9-_.]*$/i.test(value.trim())
        ? undefined
        : "Use letters, numbers, dash, underscore or dot.";
    },
  });

  return provider?.trim()
    ? getDefaultProviderTarget(provider.trim())
    : undefined;
}

function getConfiguredApiKeyTargets(): ApiKeyTarget[] {
  const bySecretKey = new Map<string, ApiKeyTarget>();

  for (const profile of getConfiguredModelProfiles()) {
    if (profile.provider === "ollama") {
      continue;
    }

    const target = getDefaultProviderTarget(
      profile.provider,
      profile.apiKeySecretKey,
    );
    const existing = bySecretKey.get(target.secretKey);

    bySecretKey.set(target.secretKey, existing
      ? {
          ...existing,
          detail: `${existing.detail}; ${profile.label}`,
        }
      : {
          ...target,
          description: "Configured provider key",
          detail: profile.label,
        });
  }

  return [...bySecretKey.values()].sort((left, right) =>
    left.label.localeCompare(right.label),
  );
}

function getDefaultProviderTarget(
  provider: string,
  secretKey?: string,
): ApiKeyTarget {
  const normalizedProvider = normalizeProviderId(provider);

  return {
    label: normalizedProvider,
    description: "Provider API key",
    secretKey: secretKey ?? getProviderApiKeySecretKey(normalizedProvider),
    provider: normalizedProvider,
  };
}
