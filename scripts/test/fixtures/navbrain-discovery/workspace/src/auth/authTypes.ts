export interface UserCredentials {
  email: string;
  password: string;
}

export interface AuthenticatedUser {
  id: string;
  displayName: string;
  roles: string[];
}

export type AuthResult =
  | {
      status: "authenticated";
      user: AuthenticatedUser;
      requiresMfa: false;
    }
  | {
      status: "mfa-required";
      challengeId: string;
      requiresMfa: true;
    }
  | {
      status: "rejected";
      reason: "invalid-credentials" | "locked";
      requiresMfa: false;
    };

export interface AuthGateway {
  authenticate(credentials: UserCredentials): Promise<AuthResult>;
}
