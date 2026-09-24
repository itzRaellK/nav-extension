import { describeAuthResult, type AuthResult } from "../auth/authService";

export function LoginFormStatus(props: { result: AuthResult }): string {
  return describeAuthResult(props.result);
}
