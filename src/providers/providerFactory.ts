import { SecretStorage } from "../core/secretStorage";
import { ModelProfile } from "../core/modelRegistry";
import {
  getProviderApiKeySecretKey,
  resolveProviderApiKey,
} from "../core/providerApiKeys";
import { AIProvider } from "./aiProvider";
import { NvidiaProvider } from "./nvidia/nvidiaProvider";
import { OllamaProvider } from "./ollama/ollamaProvider";
import { OpenAICompatibleProvider } from "./openaiCompatible/openaiCompatibleProvider";

export async function createAIProvider(
  profile: ModelProfile,
  secretStorage: SecretStorage,
): Promise<AIProvider> {
  if (profile.provider === "nvidia") {
    const resolvedApiKey = await resolveProviderApiKey(
      secretStorage,
      profile.provider,
      profile.apiKeySecretKey,
    );

    if (!resolvedApiKey) {
      throw new Error(
        `NVIDIA API key not found. Run Nav: Set Provider API Key or set secret ${getProviderApiKeySecretKey(profile.provider)}.`,
      );
    }

    return new NvidiaProvider(resolvedApiKey.apiKey, profile);
  }

  if (profile.provider === "ollama") {
    return new OllamaProvider(profile);
  }

  if (profile.endpoint) {
    const secretKey = getProviderApiKeySecretKey(profile.provider);
    const resolvedApiKey = await resolveProviderApiKey(
      secretStorage,
      profile.provider,
      profile.apiKeySecretKey,
    );

    if (!resolvedApiKey) {
      throw new Error(
        `${profile.provider} API key not found. Run Nav: Set Provider API Key or set secret ${secretKey}.`,
      );
    }

    return new OpenAICompatibleProvider(resolvedApiKey.apiKey, profile);
  }

  throw new Error(
    `Unsupported model provider: ${profile.provider}. Add an endpoint for OpenAI-compatible providers.`,
  );
}
