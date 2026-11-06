import * as vscode from "vscode";
import { AIMessage } from "../../providers/aiProvider";
import { createAIProvider } from "../../providers/providerFactory";
import { ModelProfile } from "../modelRegistry";
import { SecretStorage } from "../secretStorage";
import { getConfiguredModelProfiles } from "../userModelSettings";
import {
  buildContextCondenserMessages,
  parseTranslatedContext,
  selectRecentMessages,
  selectUncoveredMessages,
} from "./contextCondenserText";
import {
  ContextPreparationResult,
  ContextCondenserInput,
  ContextCondenserModelSelection,
  ContextCondenserOptions,
  PreparedContext,
} from "./contextTypes";
import { decideContextCondensation } from "./contextCondenserPolicy";
import { createContextCondenserFingerprint } from "./contextCondenserCache";
import {
  getRepositoryReferenceProvenanceIds,
  validateTranslatedContextReferences,
} from "./contextSources";
import {
  isLocalModelProfile,
  resolveModelContextWindow,
} from "../modelContextWindow";
import { classifyContextCondenserFailure } from "./contextCondenserFailure";
import { ContextCondenserAttemptSink } from "./contextCondenserLog";

const DEFAULT_CONDENSER_MAX_TOKENS = 2_048;
const DEFAULT_CONDENSER_TEMPERATURE = 0.2;
const DEFAULT_OLLAMA_KEEP_ALIVE = "0";
/**
 * Condenser payloads are JSON with escaped newlines, file paths and
 * Portuguese text; a probe on gemma4:e2b measured ~1.7 characters per token.
 * 1.6 keeps a margin.
 */
const CONDENSER_CHARS_PER_TOKEN = 1.6;
/** Live DeepSeek runs measured about 3.3 on the same payload. */
const CLOUD_CONDENSER_CHARS_PER_TOKEN = 3;
/** The system prompt and message framing, in tokens. */
const CONDENSER_PROMPT_OVERHEAD_TOKENS = 400;
/** The payload floor that buildContextCondenserMessages applies. */
const MIN_CONDENSER_INPUT_CHARS = 4_000;

export class ContextCondenser {
  private readonly cache = new Map<string, PreparedContext>();

  constructor(
    private readonly secretStorage: SecretStorage,
    private readonly recordAttempt?: ContextCondenserAttemptSink,
  ) {}

  async prepare(
    input: ContextCondenserInput,
    request: {
      force?: boolean;
      ignoreRepositoryEvidence?: boolean;
    } = {},
  ): Promise<ContextPreparationResult> {
    const options = getContextCondenserOptions();
    const startedAt = Date.now();

    if (!options.enabled) {
      this.recordAttempt?.({
        at: new Date().toISOString(),
        outcome: "skipped",
        reason: "disabled",
      });
      return {
        recentMessages: input.messages,
        strategy: "literal",
        reason: "disabled",
      };
    }

    const decision = request.force
      ? {
          shouldCondense: true,
          reason: "background-rollup" as const,
        }
      : decideContextCondensation(input, options.recentMessageCount, {
          ignoreRepositoryEvidence: request.ignoreRepositoryEvidence,
        });

    if (!decision.shouldCondense) {
      this.recordAttempt?.({
        at: new Date().toISOString(),
        outcome: "skipped",
        reason: decision.reason,
      });
      return {
        recentMessages: input.previousContext
          ? selectUncoveredMessages(
            input.messages,
            input.previousContextMessageCount ?? 0,
            options.recentMessageCount,
          )
          : input.messages,
        strategy: "literal",
        reason: decision.reason,
      };
    }

    const profile = getContextCondenserProfile(
      getConfiguredModelProfiles(),
      options.model,
    );

    if (!profile) {
      this.recordAttempt?.({
        at: new Date().toISOString(),
        outcome: "skipped",
        reason: "model-unavailable",
      });
      return {
        recentMessages: input.messages,
        strategy: "literal",
        reason: "model-unavailable",
      };
    }

    const condenserProfile = buildContextCondenserProfile(profile, options);
    const contextWindow = resolveModelContextWindow(condenserProfile)
      .contextWindow;
    const inputBudgetChars = getContextCondenserInputBudget(
      contextWindow,
      condenserProfile.maxTokens ?? options.maxOutputTokens,
      options.maxInputChars,
      isLocalModelProfile(condenserProfile)
        ? CONDENSER_CHARS_PER_TOKEN
        : CLOUD_CONDENSER_CHARS_PER_TOKEN,
    );
    const fingerprint = createContextCondenserFingerprint(
      input,
      condenserProfile,
      options,
    );
    const cached = this.cache.get(fingerprint);
    const attempt = {
      model: `${condenserProfile.provider}/${condenserProfile.id}`,
      contextWindow,
      maxOutputTokens: condenserProfile.maxTokens,
      inputBudgetChars,
    };

    if (cached) {
      this.cache.delete(fingerprint);
      this.cache.set(fingerprint, cached);
      this.recordAttempt?.({
        at: new Date().toISOString(),
        outcome: "cache_hit",
        reason: decision.reason,
        ...attempt,
      });
      return {
        preparedContext: cached,
        recentMessages: cached.recentMessages,
        strategy: "condensed",
        reason: decision.reason,
        cacheHit: true,
      };
    }

    const messages = buildContextCondenserMessages(
      input.messages,
      input.repositoryReferences,
      input.previousContext,
      inputBudgetChars,
    );
    const inputChars = messages.reduce(
      (total, message) => total + message.content.length,
      0,
    );
    const sized = {
      ...attempt,
      inputChars,
      estimatedInputTokens: Math.ceil(inputChars / CONDENSER_CHARS_PER_TOKEN),
    };
    let responseContent: string | undefined;
    let usage: { inputTokens?: number; outputTokens?: number } | undefined;
    let translatedContext: PreparedContext["translatedContext"];

    try {
      const provider = await createAIProvider(
        condenserProfile,
        this.secretStorage,
      );
      const response = await provider.chat({
        messages,
        signal: input.signal,
      });
      responseContent = response.content;
      usage = response.usage;
      translatedContext = sanitizeTranslatedContextReferences(
        parseTranslatedContext(response.content),
        input.repositoryReferences,
      );
    } catch (error) {
      this.recordAttempt?.({
        at: new Date().toISOString(),
        outcome: "failed",
        reason: decision.reason,
        ...sized,
        inputTokens: usage?.inputTokens,
        outputTokens: usage?.outputTokens,
        durationMs: Date.now() - startedAt,
        failure: classifyContextCondenserFailure(error),
        failureMessage: error instanceof Error ? error.message : undefined,
        output: responseContent,
      });
      throw error;
    }

    this.recordAttempt?.({
      at: new Date().toISOString(),
      outcome: "condensed",
      reason: decision.reason,
      ...sized,
      inputTokens: usage?.inputTokens,
      outputTokens: usage?.outputTokens,
      durationMs: Date.now() - startedAt,
      referencesKept: translatedContext.references.length,
      output: JSON.stringify(translatedContext),
    });
    const preparedContext: PreparedContext = {
      translatedContext,
      recentMessages: selectRecentMessages(
        input.messages,
        options.recentMessageCount,
      ),
      condenserProfile: profile,
    };
    this.cache.set(fingerprint, preparedContext);

    while (this.cache.size > 8) {
      const oldestKey = this.cache.keys().next().value as string | undefined;

      if (!oldestKey) {
        break;
      }

      this.cache.delete(oldestKey);
    }

    return {
      strategy: "condensed",
      reason: decision.reason,
      preparedContext,
      recentMessages: preparedContext.recentMessages,
    };
  }
}

/**
 * Characters of payload that fit the condenser's window after its output
 * reserve and prompt framing. Without it Nav sent up to `maxInputChars`
 * (30,000) to a 4,096-token window; Ollama cut the prompt, the system
 * instructions with it, and the model answered in prose.
 */
export function getContextCondenserInputBudget(
  contextWindow: number,
  maxOutputTokens: number,
  maxInputChars: number,
  charsPerToken = CONDENSER_CHARS_PER_TOKEN,
): number {
  const inputTokens = contextWindow - maxOutputTokens -
    CONDENSER_PROMPT_OVERHEAD_TOKENS;
  return Math.min(
    maxInputChars,
    Math.max(
      MIN_CONDENSER_INPUT_CHARS,
      Math.floor(inputTokens * charsPerToken),
    ),
  );
}

export function getContextCondenserProfile(
  profiles: ModelProfile[],
  selection?: ContextCondenserModelSelection,
): ModelProfile | undefined {
  if (selection) {
    return profiles.find(
      (profile) =>
        profile.id === selection.id &&
        profile.provider === selection.provider &&
        (profile.status ?? "available") === "available" &&
        profile.capabilities.includes("context"),
    );
  }

  return profiles.find(
    (profile) =>
      (profile.status ?? "available") === "available" &&
      profile.capabilities.includes("context"),
  );
}

export function getContextCondenserOptions(): ContextCondenserOptions {
  const config = vscode.workspace.getConfiguration("nav.context");
  const model = normalizeModelSelection(
    config.get<ContextCondenserModelSelection>("model"),
  );

  return {
    enabled: config.get("enabled", true),
    model,
    recentMessageCount: normalizePositiveInteger(
      config.get("recentMessageCount", 6),
      6,
    ),
    maxInputChars: normalizePositiveInteger(
      config.get("maxInputChars", 30_000),
      30_000,
    ),
    maxOutputTokens: normalizePositiveInteger(
      config.get("maxOutputTokens", DEFAULT_CONDENSER_MAX_TOKENS),
      DEFAULT_CONDENSER_MAX_TOKENS,
    ),
    temperature: normalizeTemperature(
      config.get("temperature", DEFAULT_CONDENSER_TEMPERATURE),
    ),
    keepAlive: normalizeKeepAlive(
      config.get("keepAlive", DEFAULT_OLLAMA_KEEP_ALIVE),
    ),
  };
}

export async function saveContextCondenserOptions(
  options: ContextCondenserOptions,
): Promise<void> {
  const config = vscode.workspace.getConfiguration("nav.context");
  const target = vscode.ConfigurationTarget.Global;
  const normalized = normalizeContextCondenserOptions(options);

  await config.update("enabled", normalized.enabled, target);
  await config.update("model", normalized.model, target);
  await config.update(
    "recentMessageCount",
    normalized.recentMessageCount,
    target,
  );
  await config.update("maxInputChars", normalized.maxInputChars, target);
  await config.update("maxOutputTokens", normalized.maxOutputTokens, target);
  await config.update("temperature", normalized.temperature, target);
  await config.update("keepAlive", normalized.keepAlive, target);
}

export function buildContextCondenserProfile(
  profile: ModelProfile,
  options: ContextCondenserOptions,
): ModelProfile {
  const requestOptions: Record<string, unknown> = {
    ...(profile.requestOptions ?? {}),
    temperature: options.temperature,
  };

  if (profile.provider === "ollama") {
    requestOptions.think = false;
    requestOptions.keep_alive = options.keepAlive;
  }

  return {
    ...profile,
    maxTokens: Math.min(
      profile.maxTokens ?? options.maxOutputTokens,
      options.maxOutputTokens,
    ),
    requestOptions,
  };
}

export function formatTranslatedContext(
  context: PreparedContext["translatedContext"],
): string {
  return [
    "Nav translated context (derived, not a source of truth):",
    JSON.stringify(context, null, 2),
    "Use recent literal messages as the authority for user instructions. Use repository reference ids to verify details when tools become available.",
  ].join("\n");
}

function sanitizeTranslatedContextReferences(
  context: PreparedContext["translatedContext"],
  repositoryReferences: string | undefined,
): PreparedContext["translatedContext"] {
  const knownProvenanceIds = getRepositoryReferenceProvenanceIds(repositoryReferences);
  const validation = validateTranslatedContextReferences(
    context.references,
    knownProvenanceIds,
  );

  if (validation.valid) {
    return context;
  }

  const unknownIds = new Set(validation.unknownIds);

  return {
    ...context,
    references: context.references.filter(
      (reference) => !unknownIds.has(reference.sourceId),
    ),
    openQuestions: [
      ...context.openQuestions,
      `Dropped unsupported context reference id(s): ${validation.unknownIds.join(", ")}.`,
    ],
  };
}

function normalizePositiveInteger(value: number, fallback: number): number {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function normalizeContextCondenserOptions(
  options: ContextCondenserOptions,
): ContextCondenserOptions {
  return {
    enabled: Boolean(options.enabled),
    model: normalizeModelSelection(options.model),
    recentMessageCount: normalizePositiveInteger(options.recentMessageCount, 6),
    maxInputChars: Math.max(
      4_000,
      normalizePositiveInteger(options.maxInputChars, 30_000),
    ),
    maxOutputTokens: normalizePositiveInteger(
      options.maxOutputTokens,
      DEFAULT_CONDENSER_MAX_TOKENS,
    ),
    temperature: normalizeTemperature(options.temperature),
    keepAlive: normalizeKeepAlive(options.keepAlive),
  };
}

function normalizeModelSelection(
  value: ContextCondenserModelSelection | undefined,
): ContextCondenserModelSelection | undefined {
  if (!value || typeof value.id !== "string" || typeof value.provider !== "string") {
    return undefined;
  }

  const id = value.id.trim();
  const provider = value.provider.trim();

  return id && provider ? { id, provider } : undefined;
}

function normalizeTemperature(value: number): number {
  return Number.isFinite(value) && value >= 0 && value <= 2
    ? value
    : DEFAULT_CONDENSER_TEMPERATURE;
}

function normalizeKeepAlive(value: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  return /^(?:-1|0|\d+(?:ms|s|m|h))$/.test(normalized)
    ? normalized
    : DEFAULT_OLLAMA_KEEP_ALIVE;
}
