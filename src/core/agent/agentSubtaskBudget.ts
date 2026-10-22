import { AgentPromptBudgetOptions } from "./agentWorkingMemory";
import { ModelAgentSubtaskBudget } from "../modelRegistry";
import { LOCAL_DEFAULT_CONTEXT_WINDOW } from "../modelContextWindow";

export interface ResolvedAgentSubtaskBudget {
  contextBudget: AgentPromptBudgetOptions;
  maxSteps: number;
  maxArtifactsPerTask: number;
}

const MIN_CHILD_CONTEXT_WINDOW = 2_048;
const MAX_CHILD_CONTEXT_WINDOW = 1_048_576;
const MIN_CHILD_OUTPUT_TOKENS = 256;
const MAX_CHILD_OUTPUT_TOKENS = 65_536;
const MAX_CHILD_STEPS = 64;
const MAX_ARTIFACTS_PER_TASK = 12;

export function resolveAgentSubtaskBudget(
  budget: AgentPromptBudgetOptions | undefined,
  settings: ModelAgentSubtaskBudget | undefined,
): ResolvedAgentSubtaskBudget {
  const parentContextWindow = getPositiveInteger(budget?.contextWindow);
  const configuredContextWindow = getBoundedInteger(
    settings?.contextWindow,
    MIN_CHILD_CONTEXT_WINDOW,
    Math.min(
      parentContextWindow ?? MAX_CHILD_CONTEXT_WINDOW,
      MAX_CHILD_CONTEXT_WINDOW,
    ),
  );
  const effectiveContextWindow = configuredContextWindow ??
    parentContextWindow;
  const parentOutputTokens = getPositiveInteger(budget?.maxOutputTokens);
  const configuredOutputTokens = getBoundedInteger(
    settings?.maxOutputTokens,
    MIN_CHILD_OUTPUT_TOKENS,
    Math.min(
      parentOutputTokens ?? MAX_CHILD_OUTPUT_TOKENS,
      effectiveContextWindow
        ? Math.max(MIN_CHILD_OUTPUT_TOKENS, Math.floor(effectiveContextWindow / 2))
        : MAX_CHILD_OUTPUT_TOKENS,
    ),
  );
  const effectiveBudget = {
    ...budget,
    contextWindow: effectiveContextWindow,
    maxOutputTokens: configuredOutputTokens ?? parentOutputTokens,
  };
  const contextBudget = getAdaptiveChildContextBudget(effectiveBudget);

  return {
    contextBudget,
    maxSteps: getBoundedInteger(settings?.maxSteps, 1, MAX_CHILD_STEPS) ??
      getAdaptiveChildStepBudget(contextBudget),
    maxArtifactsPerTask: getBoundedInteger(
      settings?.maxArtifactsPerTask,
      1,
      MAX_ARTIFACTS_PER_TASK,
    ) ?? getAdaptiveArtifactsPerTask(contextBudget),
  };
}

export function getAdaptiveChildContextBudget(
  budget: AgentPromptBudgetOptions | undefined,
): AgentPromptBudgetOptions {
  const contextWindow = budget?.contextWindow;
  const maxOutputTokens = budget?.maxOutputTokens;

  if (!contextWindow) {
    return {
      contextWindow: LOCAL_DEFAULT_CONTEXT_WINDOW,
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
  const contextWindow = budget?.contextWindow ??
    LOCAL_DEFAULT_CONTEXT_WINDOW;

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
  const contextWindow = budget?.contextWindow ??
    LOCAL_DEFAULT_CONTEXT_WINDOW;

  if (contextWindow <= 8_192) {
    return 1;
  }

  if (contextWindow <= 32_768) {
    return 2;
  }

  return 4;
}

function getPositiveInteger(value: number | undefined): number | undefined {
  return typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0
    ? Math.floor(value)
    : undefined;
}

function getBoundedInteger(
  value: number | undefined,
  minimum: number,
  maximum: number,
): number | undefined {
  const integer = getPositiveInteger(value);

  if (integer === undefined || integer < minimum) {
    return undefined;
  }

  return Math.min(integer, maximum);
}
