import { AIMessage, AIProvider } from "../../providers/aiProvider";
import { AgentAutonomyPreset } from "./agentTypes";
import { getCurrentDatePrompt } from "./agentPromptTime";

const MAX_CONTEXT_CHARS = 18_000;
const MAX_PLAN_STEPS = 8;
const MAX_PLAN_ITEMS = 6;
const MAX_PLAN_PATHS = 12;

export type AgentPlanArtifactScopeMode = "single" | "multiple" | "unknown";

export interface AgentPlanArtifactScope {
  mode: AgentPlanArtifactScopeMode;
  paths: string[];
}

export interface AgentPlan {
  summary: string;
  steps: string[];
  risks: string[];
  verification: string[];
  artifactScope?: AgentPlanArtifactScope;
}

export interface AgentPlanRequest {
  goal: string;
  context?: string;
  autonomy: AgentAutonomyPreset;
  signal?: AbortSignal;
  responseLanguageInstruction?: string;
}

export async function createAgentPlan(
  provider: AIProvider,
  request: AgentPlanRequest,
): Promise<AgentPlan> {
  const response = await provider.chat({
    messages: buildAgentPlannerMessages(request),
    signal: request.signal,
  });

  return parseAgentPlan(response.content);
}

export function buildAgentPlannerMessages(
  request: AgentPlanRequest,
): AIMessage[] {
  const context = limitText(request.context ?? "", MAX_CONTEXT_CHARS);

  return [
    {
      role: "system",
      content: [
        "You are Nav's structured planner for a repository coding agent.",
        getCurrentDatePrompt(),
        "Return only valid JSON. Do not wrap it in markdown.",
        "Do not claim files were edited, commands were run, or tests passed.",
        "Create a short execution plan that the agent can follow before using write, execute, or destructive tools.",
        "Group edits by intent, not by technology: inspect relevant files, apply one coherent change set, update connected imports/usages/configuration, then verify.",
        "For multi-file work, name the expected affected files or areas when they are known from the goal/context.",
        "For new-artifact work where requested files are known from the goal, plan creation directly instead of spending the run searching for files that should not exist yet.",
        "Decide the artifact scope from user intent. Use artifactScope.mode \"single\" when the requested deliverable belongs in one file, \"multiple\" when separate file artifacts are intended, or \"unknown\" when unclear. Include only explicit concrete file paths in artifactScope.paths; do not turn slash-separated technology or UI wording into paths.",
        request.responseLanguageInstruction,
        "Use this JSON shape exactly: {\"summary\":\"...\",\"steps\":[\"...\"],\"risks\":[\"...\"],\"verification\":[\"...\"],\"artifactScope\":{\"mode\":\"single|multiple|unknown\",\"paths\":[\"...\"]}}.",
        `Keep steps between 2 and ${MAX_PLAN_STEPS}. Keep risks and verification concise.`,
      ].filter(Boolean).join("\n"),
    },
    {
      role: "user",
      content: [
        `Autonomy preset: ${request.autonomy}`,
        `Goal:\n${request.goal}`,
        context ? `Available context:\n${context}` : undefined,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

export function parseAgentPlan(content: string): AgentPlan {
  const parsed = parseJsonObject(content);
  const summary = getString(parsed.summary);
  const steps = getStringArray(parsed.steps, MAX_PLAN_STEPS);
  const risks = getStringArray(parsed.risks, MAX_PLAN_ITEMS);
  const verification = getStringArray(parsed.verification, MAX_PLAN_ITEMS);
  const artifactScope = parseArtifactScope(parsed.artifactScope);

  if (!summary) {
    throw new Error("Agent planner output omitted summary.");
  }

  if (steps.length < 1) {
    throw new Error("Agent planner output omitted steps.");
  }

  return {
    summary,
    steps,
    risks,
    verification,
    artifactScope,
  };
}

export function buildFallbackAgentPlan(
  goal: string,
  reason?: string,
): AgentPlan {
  return {
    summary: "Prepare the repository task before making changes.",
    steps: [
      "Inspect the relevant project files and existing conventions.",
      "Apply the smallest focused file changes needed for the goal.",
      "Run the configured verifier checks and correct failures once if needed.",
      "Review the final diff and summarize what changed.",
    ],
    risks: [
      reason ? `Planner fallback: ${limitText(reason, 180)}` : "Planner model output was unavailable.",
      `Original goal: ${limitText(goal, 220)}`,
    ],
    verification: [
      "Use git diff/status, diagnostics, preview, and configured tests according to policy.",
    ],
    artifactScope: {
      mode: "unknown",
      paths: [],
    },
  };
}

export function formatAgentPlanForContext(plan: AgentPlan): string {
  return [
    "Structured agent plan:",
    `Summary: ${plan.summary}`,
    plan.artifactScope
      ? `Artifact scope: ${plan.artifactScope.mode}${
        plan.artifactScope.paths.length
          ? ` (${plan.artifactScope.paths.join(", ")})`
          : ""
      }`
      : undefined,
    formatList("Steps", plan.steps),
    plan.risks.length ? formatList("Risks", plan.risks) : undefined,
    plan.verification.length
      ? formatList("Verification", plan.verification)
      : undefined,
    "Follow this plan unless tool observations prove it should be adjusted.",
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n");
}

function parseJsonObject(content: string): Record<string, unknown> {
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Agent planner output was not JSON.");
  }

  const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Agent planner output must be a JSON object.");
  }

  return parsed as Record<string, unknown>;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getStringArray(value: unknown, maxItems: number): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

function parseArtifactScope(value: unknown): AgentPlanArtifactScope | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const raw = value as Record<string, unknown>;
  const mode = raw.mode;

  if (mode !== "single" && mode !== "multiple" && mode !== "unknown") {
    return undefined;
  }

  return {
    mode,
    paths: getStringArray(raw.paths, MAX_PLAN_PATHS),
  };
}

function formatList(label: string, items: string[]): string {
  return [
    `${label}:`,
    ...items.map((item, index) => `${index + 1}. ${item}`),
  ].join("\n");
}

function limitText(value: string, maxChars: number): string {
  return value.length <= maxChars
    ? value
    : `${value.slice(0, maxChars)}\n[Content truncated.]`;
}
