import { FormEvent, useState } from "react";
import { AuthService } from "../auth/authService";
import { UserCredentials } from "../auth/authTypes";

interface LoginFormProps {
  authService: AuthService;
  onAuthenticated(userId: string): void;
  onMfaRequired(challengeId: string): void;
}

export function LoginForm({
  authService,
  onAuthenticated,
  onMfaRequired,
}: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const credentials: UserCredentials = { email, password };
    const result = await authService.authenticate(credentials);

    if (result.requiresMfa) {
      onMfaRequired(result.challengeId);
      return;
    }

    if (result.status === "authenticated") {
      onAuthenticated(result.user.id);
      return;
    }

    setError("Não foi possível entrar.");
  }

  return (
    <form onSubmit={submit}>
      <input value={email} onChange={(event) => setEmail(event.target.value)} />
      <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
      <button type="submit">Entrar</button>
      {error ? <p role="alert">{error}</p> : null}
    </form>
  );
}
