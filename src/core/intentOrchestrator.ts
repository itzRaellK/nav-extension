import { AIProvider } from "../providers/aiProvider";
import { ModelCapability, ModelProfile } from "./modelRegistry";
import {
  getModelRuntimeKind,
  ModelIntent,
  ModelRuntimePreference,
} from "./modelRouter";

export interface IntentOrchestrationResult {
  intent: ModelIntent;
  confidence: number;
  reason: string;
}

const INTENT_ORCHESTRATOR_CAPABILITY_PRIORITY: ModelCapability[] = [
  "context",
  "reasoning",
  "chat",
  "coder",
  "review",
  "agent",
  "tool-use",
];

const VALID_INTENTS = new Set<ModelIntent>([
  "chat",
  "coder",
  "review",
  "agent",
]);

const SYSTEM_PROMPT = [
  "You are Nav's intent orchestrator inside VS Code.",
  "Classify the user's message and return only strict JSON.",
  'Schema: {"intent":"chat|coder|review|agent","confidence":0.0,"reason":"short reason"}.',
  "",
  "Intent definitions:",
  "- chat: ordinary conversation, clarification, or non-code discussion.",
  "- coder: code explanation, snippets, architecture, or planning that does not require workspace actions.",
  "- review: code review, audit, bug/risk/regression analysis.",
  "- agent: the user wants Nav to act in the workspace: inspect files, edit/create files, implement a feature, build a page/app/site, run tools, run terminal commands, or validate changes.",
  "",
  "Choose agent for requests that ask Nav to build, develop, create, mount, implement, fix, refactor, or modify a concrete project artifact.",
  "Do not include markdown, prose, or extra keys.",
].join("\n");

export class IntentOrchestrator {
  constructor(private readonly provider: AIProvider) {}

  async classify(
    message: string,
    signal?: AbortSignal,
  ): Promise<IntentOrchestrationResult> {
    const response = await this.provider.chat({
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: `User message:\n${message}`,
        },
      ],
      signal,
    });

    return parseIntentOrchestrationResult(response.content);
  }
}

export function getIntentOrchestratorProfiles(
  profiles: ModelProfile[],
  runtimePreference: ModelRuntimePreference,
): ModelProfile[] {
  return profiles
    .filter(
      (profile) =>
        (profile.status ?? "available") === "available" &&
        (runtimePreference === "any" ||
          getModelRuntimeKind(profile) === runtimePreference) &&
        profile.capabilities.some((capability) =>
          INTENT_ORCHESTRATOR_CAPABILITY_PRIORITY.includes(capability),
        ),
    )
    .sort(
      (left, right) =>
        getBestCapabilityRank(left.capabilities) -
        getBestCapabilityRank(right.capabilities),
    );
}

export function parseIntentOrchestrationResult(
  content: string,
): IntentOrchestrationResult {
  const json = extractJsonObject(content);
  const parsed = JSON.parse(json) as Partial<IntentOrchestrationResult>;

  if (!parsed.intent || !VALID_INTENTS.has(parsed.intent)) {
    throw new Error("Intent orchestrator returned an invalid intent.");
  }

  if (typeof parsed.confidence !== "number" || !Number.isFinite(parsed.confidence)) {
    throw new Error("Intent orchestrator returned an invalid confidence.");
  }

  if (typeof parsed.reason !== "string" || !parsed.reason.trim()) {
    throw new Error("Intent orchestrator returned an invalid reason.");
  }

  return {
    intent: parsed.intent,
    confidence: Math.min(1, Math.max(0, parsed.confidence)),
    reason: parsed.reason.trim().slice(0, 240),
  };
}

function getBestCapabilityRank(capabilities: ModelCapability[]): number {
  const ranks = capabilities
    .map((capability) =>
      INTENT_ORCHESTRATOR_CAPABILITY_PRIORITY.indexOf(capability),
    )
    .filter((rank) => rank >= 0);

  return ranks.length ? Math.min(...ranks) : Number.MAX_SAFE_INTEGER;
}

function extractJsonObject(content: string): string {
  const match = content.match(/\{[\s\S]*\}/);

  if (!match) {
    throw new Error("Intent orchestrator did not return JSON.");
  }

  return match[0];
}
