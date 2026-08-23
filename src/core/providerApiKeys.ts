import { SecretStorage } from "./secretStorage";

const LEGACY_PROVIDER_SECRET_KEYS: Record<string, string[]> = {
  nvidia: ["nvidia.apiKey"],
};

export interface ResolvedProviderApiKey {
  apiKey: string;
  secretKey: string;
}

export function normalizeProviderId(provider: string): string {
  return provider.trim().toLowerCase();
}

export function getProviderApiKeySecretKey(provider: string): string {
  return `provider.${normalizeProviderId(provider)}.apiKey`;
}

export function getProviderApiKeySecretKeys(
  provider: string,
  explicitSecretKey?: string,
): string[] {
  const normalizedProvider = normalizeProviderId(provider);

  return dedupe([
    explicitSecretKey,
    getProviderApiKeySecretKey(normalizedProvider),
    ...(LEGACY_PROVIDER_SECRET_KEYS[normalizedProvider] ?? []),
  ]);
}

export async function resolveProviderApiKey(
  secretStorage: SecretStorage,
  provider: string,
  explicitSecretKey?: string,
): Promise<ResolvedProviderApiKey | undefined> {
  for (const secretKey of getProviderApiKeySecretKeys(
    provider,
    explicitSecretKey,
  )) {
    const apiKey = await secretStorage.get(secretKey);

    if (apiKey) {
      return {
        apiKey,
        secretKey,
      };
    }
  }

  return undefined;
}

export async function saveProviderApiKey(
  secretStorage: SecretStorage,
  provider: string,
  apiKey: string,
  explicitSecretKey?: string,
): Promise<string> {
  const normalizedProvider = normalizeProviderId(provider);
  const primarySecretKey =
    explicitSecretKey ?? getProviderApiKeySecretKey(normalizedProvider);

  await secretStorage.save(primarySecretKey, apiKey);

  for (const legacySecretKey of LEGACY_PROVIDER_SECRET_KEYS[
    normalizedProvider
  ] ?? []) {
    if (legacySecretKey !== primarySecretKey) {
      await secretStorage.save(legacySecretKey, apiKey);
    }
  }

  return primarySecretKey;
}

function dedupe(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter(Boolean) as string[])];
}
