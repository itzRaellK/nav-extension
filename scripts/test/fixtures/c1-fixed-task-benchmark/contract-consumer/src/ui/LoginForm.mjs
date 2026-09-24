import { authenticate } from "../auth/authService.mjs";

export function renderLoginResult(credentials) {
  const result = authenticate(credentials);
  if (result.status === "rejected") {
    return "Login rejected";
  }
  if (result.requiresMfa) {
    return "Login accepted; mfa challenge required";
  }
  return "Login accepted";
}
