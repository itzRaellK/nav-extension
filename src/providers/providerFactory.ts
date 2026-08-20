import { SecretStorage } from "../core/secretStorage";
import { ModelProfile } from "../core/modelRegistry";
import { AIProvider } from "./aiProvider";
import { NvidiaProvider } from "./nvidia/nvidiaProvider";
import { OllamaProvider } from "./ollama/ollamaProvider";
import { OpenAICompatibleProvider } from "./openaiCompatible/openaiCompatibleProvider";

export async function createAIProvider(
  profile: ModelProfile,
  secretStorage: SecretStorage,
): Promise<AIProvider> {
  if (profile.provider === "nvidia") {
    const apiKey = await secretStorage.get("nvidia.apiKey");

    if (!apiKey) {
      throw new Error("NVIDIA API key not found. Run Set NVIDIA API Key.");
    }

    return new NvidiaProvider(apiKey, profile);
  }

  if (profile.provider === "ollama") {
    return new OllamaProvider(profile);
  }

  if (profile.endpoint) {
    const secretKey =
      profile.apiKeySecretKey ?? `provider.${profile.provider}.apiKey`;
    const apiKey = await secretStorage.get(secretKey);

    if (!apiKey) {
      throw new Error(
        `${profile.provider} API key not found. Run Nav: Add Model again or set secret ${secretKey}.`,
      );
    }

    return new OpenAICompatibleProvider(apiKey, profile);
  }

  throw new Error(
    `Unsupported model provider: ${profile.provider}. Add an endpoint for OpenAI-compatible providers.`,
  );
}
