export interface AuthSession {
  sessionId: string;
  userId: string;
  expiresAt: number;
}

export function isSessionExpired(session: AuthSession, now: number): boolean {
  return now >= session.expiresAt;
}
