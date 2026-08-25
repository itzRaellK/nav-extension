import { AgentPromptBudgetOptions } from "./agentWorkingMemory";

export function getAdaptiveChildContextBudget(
  budget: AgentPromptBudgetOptions | undefined,
): AgentPromptBudgetOptions {
  const contextWindow = budget?.contextWindow;
  const maxOutputTokens = budget?.maxOutputTokens;

  if (!contextWindow) {
    return {
      contextWindow: 8_192,
      maxOutputTokens: maxOutputTokens ?? 2_048,
    };
  }

  if (contextWindow <= 8_192) {
    return {
      contextWindow,
      maxOutputTokens: Math.min(maxOutputTokens ?? 2_048, 2_048),
    };
  }

  if (contextWindow <= 32_768) {
    return {
      contextWindow,
      maxOutputTokens: Math.min(maxOutputTokens ?? 4_096, 4_096),
    };
  }

  return {
    contextWindow,
    maxOutputTokens: maxOutputTokens ?? 8_192,
  };
}

export function getAdaptiveChildStepBudget(
  budget: AgentPromptBudgetOptions | undefined,
): number {
  const contextWindow = budget?.contextWindow ?? 8_192;

  if (contextWindow <= 8_192) {
    return 8;
  }

  if (contextWindow <= 32_768) {
    return 8;
  }

  return 10;
}

export function getAdaptiveArtifactsPerTask(
  budget: AgentPromptBudgetOptions | undefined,
): number {
  const contextWindow = budget?.contextWindow ?? 8_192;

  if (contextWindow <= 8_192) {
    return 1;
  }

  if (contextWindow <= 32_768) {
    return 2;
  }

  return 4;
}
