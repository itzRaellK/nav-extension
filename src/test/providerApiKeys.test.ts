import * as assert from "assert";
import * as vscode from "vscode";
import {
  getProviderApiKeySecretKey,
  getProviderApiKeySecretKeys,
  normalizeProviderId,
  resolveProviderApiKey,
  saveProviderApiKey,
} from "../core/providerApiKeys";
import { SecretStorage } from "../core/secretStorage";

suite("Provider API keys", () => {
  test("derives canonical secret keys from provider ids", () => {
    assert.strictEqual(normalizeProviderId(" Gemini "), "gemini");
    assert.strictEqual(
      getProviderApiKeySecretKey("Gemini"),
      "provider.gemini.apiKey",
    );
    assert.strictEqual(
      getProviderApiKeySecretKey("nvidia"),
      "provider.nvidia.apiKey",
    );
  });

  test("keeps NVIDIA legacy key as fallback after the canonical key", () => {
    assert.deepStrictEqual(getProviderApiKeySecretKeys("nvidia"), [
      "provider.nvidia.apiKey",
      "nvidia.apiKey",
    ]);
  });

  test("prefers explicit model secret keys", async () => {
    const secrets = createSecretStorage({
      "provider.gemini.apiKey": "provider-key",
      "custom.secret": "custom-key",
    });

    const resolved = await resolveProviderApiKey(
      secrets,
      "gemini",
      "custom.secret",
    );

    assert.deepStrictEqual(resolved, {
      apiKey: "custom-key",
      secretKey: "custom.secret",
    });
  });

  test("saves provider keys by canonical provider id", async () => {
    const backingStore = new Map<string, string>();
    const secrets = createSecretStorage(backingStore);

    const secretKey = await saveProviderApiKey(secrets, "Gemini", "secret");

    assert.strictEqual(secretKey, "provider.gemini.apiKey");
    assert.strictEqual(backingStore.get("provider.gemini.apiKey"), "secret");
  });

  test("mirrors NVIDIA saves to the legacy key for existing flows", async () => {
    const backingStore = new Map<string, string>();
    const secrets = createSecretStorage(backingStore);

    const secretKey = await saveProviderApiKey(secrets, "nvidia", "secret");

    assert.strictEqual(secretKey, "provider.nvidia.apiKey");
    assert.strictEqual(backingStore.get("provider.nvidia.apiKey"), "secret");
    assert.strictEqual(backingStore.get("nvidia.apiKey"), "secret");
  });
});

function createSecretStorage(
  initialValues?: Record<string, string> | Map<string, string>,
): SecretStorage {
  const backingStore =
    initialValues instanceof Map
      ? initialValues
      : new Map(Object.entries(initialValues ?? {}));

  return new SecretStorage({
    get: async (key: string) => backingStore.get(key),
    store: async (key: string, value: string) => {
      backingStore.set(key, value);
    },
    delete: async (key: string) => {
      backingStore.delete(key);
    },
    onDidChange: () => ({
      dispose() {},
    }),
  } as unknown as vscode.SecretStorage);
}
