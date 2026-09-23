export type ModelLatencyPreference = "fast" | "balanced" | "quality";

export interface ProviderRequestPolicyInput {
  provider?: string;
  model: string;
  requestOptions: Record<string, unknown>;
  latencyPreference?: ModelLatencyPreference;
}

export function applyProviderRequestPolicy(
  input: ProviderRequestPolicyInput,
): Record<string, unknown> {
  if (input.latencyPreference !== "fast") {
    return input.requestOptions;
  }

  const defaults = getFastProviderRequestDefaults(input.provider, input.model);

  return mergeRequestOptionDefaults(input.requestOptions, defaults) ??
    input.requestOptions;
}

export function getFastProviderRequestDefaults(
  provider: string | undefined,
  model: string,
): Record<string, unknown> {
  const normalizedProvider = provider?.toLowerCase() ?? "";
  const modelId = model.toLowerCase();

  if (normalizedProvider === "ollama") {
    return {};
  }

  if (
    normalizedProvider.includes("deepseek") ||
    modelId.includes("deepseek")
  ) {
    return {
      thinking: {
        type: "disabled",
      },
    };
  }

  if (
    normalizedProvider.includes("zai") ||
    normalizedProvider.includes("z.ai") ||
    normalizedProvider.includes("zhipu") ||
    modelId.includes("glm-5.3")
  ) {
    return {
      reasoning_effort: "low",
    };
  }

  if (
    normalizedProvider.includes("dashscope") ||
    normalizedProvider.includes("qwen") ||
    normalizedProvider.includes("alibaba") ||
    modelId.includes("qwen")
  ) {
    return {
      enable_thinking: false,
    };
  }

  if (normalizedProvider.includes("openrouter")) {
    return {
      reasoning: {
        effort: "none",
      },
    };
  }

  return {};
}

export function mergeRequestOptionDefaults(
  requestOptions: Record<string, unknown> | undefined,
  defaults: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const entries = Object.entries(defaults).filter(
    ([key]) => !Object.hasOwn(requestOptions ?? {}, key),
  );

  if (!entries.length) {
    return requestOptions;
  }

  return {
    ...(requestOptions ?? {}),
    ...Object.fromEntries(entries),
  };
}
