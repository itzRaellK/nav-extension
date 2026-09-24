import { createAuthResult } from "./authTypes.mjs";

export function authenticate(credentials) {
  if (credentials.password !== "correct") {
    return createAuthResult("rejected", undefined, false);
  }

  return createAuthResult("accepted", credentials.userId, Boolean(credentials.mfaEnrollment));
}
