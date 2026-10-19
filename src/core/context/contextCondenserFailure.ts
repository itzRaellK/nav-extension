import { isAIProviderError } from "../../providers/aiProvider";

export type ContextCondenserFailure = "invalid_output" | "timeout" | "network" | "auth" | "rate_limit" | "empty_response" | "unknown";

export function classifyContextCondenserFailure(error: unknown): ContextCondenserFailure {
  if (error instanceof SyntaxError || (error instanceof Error && /^Context condenser /.test(error.message))) {
    return "invalid_output";
  }
  if (isAIProviderError(error)) {
    const known: ContextCondenserFailure[] = ["timeout", "network", "auth", "rate_limit", "empty_response"];
    return known.includes(error.category as ContextCondenserFailure) ? error.category as ContextCondenserFailure : "unknown";
  }
  return "unknown";
}

export function formatContextCondenserFailure(failure?: ContextCondenserFailure): string {
  const reasons: Record<ContextCondenserFailure, string> = {
    invalid_output: "resposta fora do formato esperado",
    timeout: "tempo limite do modelo",
    network: "falha de conexão com o modelo",
    auth: "falha de autenticação",
    rate_limit: "limite de chamadas do provedor",
    empty_response: "modelo retornou resposta vazia",
    unknown: "causa não classificada",
  };
  return `Falha no condensador: ${reasons[failure ?? "unknown"]}; usando fallback literal`;
}
