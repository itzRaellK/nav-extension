export function summarizeRoles(roles) {
  return roles.map((role) => role.toUpperCase()).join(", ");
}
