export function createAuthResult(status, userId, requiresMfa = false) {
  return {
    status,
    userId,
    requiresMfa,
  };
}
