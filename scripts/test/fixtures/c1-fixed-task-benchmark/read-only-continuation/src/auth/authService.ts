export interface AuthResult {
  status: "accepted" | "rejected";
  userId?: string;
  requiresMfa: boolean;
}

export function requiresSecondFactor(result: AuthResult): boolean {
  return result.status === "accepted" && result.requiresMfa;
}

export function describeAuthResult(result: AuthResult): string {
  if (requiresSecondFactor(result)) {
    return "accepted with second factor required";
  }
  if (result.status === "accepted") {
    return "accepted without second factor";
  }
  return "rejected without second factor";
}
