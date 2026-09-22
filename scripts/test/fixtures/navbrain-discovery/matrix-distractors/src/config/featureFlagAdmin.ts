export interface FeatureFlagAuditEntry {
  name: string;
  changedBy: string;
  changedAt: string;
}

export function describeFlagChange(entry: FeatureFlagAuditEntry): string {
  return `${entry.name} changed by ${entry.changedBy}`;
}
