import {
  AuthGateway,
  AuthResult,
  UserCredentials,
} from "./authTypes";

export interface AuthAudit {
  record(event: {
    email: string;
    outcome: AuthResult["status"];
  }): Promise<void>;
}

export class AuthService {
  constructor(
    private readonly gateway: AuthGateway,
    private readonly audit: AuthAudit,
  ) {}

  async authenticate(credentials: UserCredentials): Promise<AuthResult> {
    const normalized = {
      email: credentials.email.trim().toLowerCase(),
      password: credentials.password,
    };
    const result = await this.gateway.authenticate(normalized);

    await this.audit.record({
      email: normalized.email,
      outcome: result.status,
    });

    return result;
  }

  async requiresSecondFactor(
    credentials: UserCredentials,
  ): Promise<boolean> {
    const result = await this.authenticate(credentials);
    return result.requiresMfa;
  }
}
