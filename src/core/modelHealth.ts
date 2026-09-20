import type { ModelProfile } from "./modelRegistry";
import type { AIProviderErrorCategory } from "../providers/aiProvider";

export type ModelHealthStatus =
  | "available"
  | "setup_required"
  | "failed";

export interface ModelHealthResult {
  profile: Pick<ModelProfile, "id" | "label" | "provider">;
  status: ModelHealthStatus;
  message: string;
  category?: AIProviderErrorCategory;
}

export interface ModelHealthSummary {
  available: number;
  setupRequired: number;
  failed: number;
  message: string;
}

export interface ModelHealthCheckOptions {
  test(profile: ModelProfile): Promise<void>;
  onStart?(profile: ModelProfile): void;
}

export interface ModelHealthTarget {
  id: string;
  provider: string;
}

const PROVIDER_ERROR_CATEGORIES = new Set<AIProviderErrorCategory>([
  "rate_limit",
  "timeout",
  "auth",
  "network",
  "overloaded",
  "unsupported_tools",
  "empty_response",
  "invalid_tool_arguments",
  "canceled",
  "unknown",
]);

export function buildAvailableModelHealthResult(
  profile: Pick<ModelProfile, "id" | "label" | "provider">,
): ModelHealthResult {
  return {
    profile,
    status: "available",
    message: "Connection test passed.",
  };
}

export async function runModelHealthChecks(
  profiles: ModelProfile[],
  options: ModelHealthCheckOptions,
): Promise<ModelHealthResult[]> {
  const results: ModelHealthResult[] = [];

  for (const profile of profiles) {
    options.onStart?.(profile);

    try {
      await options.test(profile);
      results.push(buildAvailableModelHealthResult(profile));
    } catch (error) {
      results.push(classifyModelHealthError(profile, error));
    }
  }

  return results;
}

export function selectModelHealthProfiles(
  profiles: ModelProfile[],
  target?: ModelHealthTarget,
): ModelProfile[] {
  return target
    ? profiles.filter((profile) =>
        profile.id === target.id && profile.provider === target.provider
      )
    : profiles.filter(
      (profile) => (profile.status ?? "available") === "available",
    );
}

export function classifyModelHealthError(
  profile: Pick<ModelProfile, "id" | "label" | "provider">,
  error: unknown,
): ModelHealthResult {
  const message = getErrorMessage(error);
  const category = getProviderErrorCategory(error);
  const setupRequired =
    category === "auth" ||
    /API key not found|authentication failed/i.test(message) ||
    (profile.provider === "ollama" &&
      /not reachable|ECONNREFUSED|fetch failed/i.test(message));

  return {
    profile,
    status: setupRequired ? "setup_required" : "failed",
    message,
    category,
  };
}

export function summarizeModelHealthResults(
  results: ModelHealthResult[],
): ModelHealthSummary {
  const available = results.filter((result) =>
    result.status === "available"
  ).length;
  const setupRequired = results.filter((result) =>
    result.status === "setup_required"
  ).length;
  const failed = results.filter((result) =>
    result.status === "failed"
  ).length;

  return {
    available,
    setupRequired,
    failed,
    message: [
      `${available} available`,
      `${setupRequired} setup required`,
      `${failed} failed`,
    ].join(", "),
  };
}

export function formatModelHealthResult(result: ModelHealthResult): string {
  const status = result.status === "available"
    ? "AVAILABLE"
    : result.status === "setup_required"
    ? "SETUP REQUIRED"
    : result.category
    ? `FAILED: ${result.category.replace(/_/g, " ").toUpperCase()}`
    : "FAILED";

  return [
    `[${status}] ${result.profile.label}`,
    `${result.profile.provider}/${result.profile.id}`,
    result.message,
  ].join("\n");
}

function getProviderErrorCategory(
  error: unknown,
): AIProviderErrorCategory | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const category = (error as { category?: unknown }).category;
  return typeof category === "string" &&
      PROVIDER_ERROR_CATEGORIES.has(category as AIProviderErrorCategory)
    ? category as AIProviderErrorCategory
    : undefined;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (
    error &&
    typeof error === "object" &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }

  return typeof error === "string" && error
    ? error
    : "Unknown provider error.";
}
