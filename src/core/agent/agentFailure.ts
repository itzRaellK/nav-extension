import { AgentRunFailure } from "./agentTypes";

export function formatAgentFailureMessage(
  failure: AgentRunFailure | undefined,
  fallbackMessage: string,
): string {
  if (!failure) {
    return fallbackMessage;
  }

  if (failure.source === "provider" && failure.providerCategory === "rate_limit") {
    return joinParts([
      "Provider rate limit.",
      formatProviderIdentity(failure),
      failure.message,
      formatRetryAfter(failure.retryAfterMs, failure.message),
    ]);
  }

  if (failure.source === "provider" && failure.providerCategory === "timeout") {
    return joinParts([
      "Provider timeout.",
      formatProviderIdentity(failure),
      failure.message,
    ]);
  }

  if (failure.source === "provider" && failure.providerCategory === "auth") {
    return joinParts([
      "Provider authentication failed.",
      formatProviderIdentity(failure),
      failure.message,
    ]);
  }

  if (failure.source === "provider" && failure.providerCategory === "network") {
    return joinParts([
      "Provider network failure.",
      formatProviderIdentity(failure),
      failure.message,
    ]);
  }

  if (
    failure.source === "provider" &&
    failure.providerCategory === "overloaded"
  ) {
    return joinParts([
      "Provider temporarily overloaded.",
      formatProviderIdentity(failure),
      failure.message,
    ]);
  }

  return failure.message || fallbackMessage;
}

function formatProviderIdentity(failure: AgentRunFailure): string | undefined {
  const identity = [failure.provider, failure.model]
    .filter((value): value is string => Boolean(value))
    .join("/");

  return identity ? `Model: ${identity}.` : undefined;
}

function formatRetryAfter(
  retryAfterMs: number | undefined,
  message: string,
): string | undefined {
  if (!retryAfterMs || /retry after/i.test(message)) {
    return undefined;
  }

  return `Retry after ${Math.ceil(retryAfterMs / 1000)}s.`;
}

function joinParts(parts: Array<string | undefined>): string {
  return parts
    .filter((part): part is string => Boolean(part))
    .join(" ");
}
