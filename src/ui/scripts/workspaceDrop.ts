export interface WorkspaceDropData {
  types?: readonly string[];
  getData(type: string): string;
  files?: ArrayLike<{ path?: string }>;
}

// Self-contained because the same function is embedded in the webview script.
export function extractWorkspaceDropValues(dataTransfer: WorkspaceDropData | null): string[] {
  const values = new Set<string>();
  if (!dataTransfer) { return []; }
  function collect(value: unknown, depth = 0): void {
    if (depth > 10 || values.size >= 12) { return; }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (/^(file:|vscode-remote:|[a-zA-Z]:[\\/]|\/|\\\\)/.test(trimmed)) {
        values.add(trimmed);
      }
      return;
    }
    if (Array.isArray(value)) { value.forEach((item) => collect(item, depth + 1)); return; }
    if (!value || typeof value !== "object") { return; }
    const record = value as Record<string, unknown>;
    if ((record.scheme === "file" || record.scheme === "vscode-remote") && typeof record.path === "string") {
      const resourcePath = record.path.startsWith("/") ? record.path : "/" + record.path;
      values.add(record.scheme + "://" + (typeof record.authority === "string" ? record.authority : "") +
        resourcePath.split("/").map(encodeURIComponent).join("/"));
      return;
    }
    for (const key of ["resource", "uri", "external", "path", "fsPath", "resources", "editors"]) {
      if (key in record) { collect(record[key], depth + 1); }
    }
  }
  for (const type of Array.from(dataTransfer.types ?? [])) {
    let payload: string;
    try { payload = dataTransfer.getData(type); } catch { continue; }
    if (!payload || payload.length > 100_000) { continue; }
    try { collect(JSON.parse(payload)); }
    catch { payload.split(/\r?\n/).filter((line) => !line.startsWith("#")).forEach((line) => collect(line)); }
  }
  for (const file of Array.from(dataTransfer.files ?? [])) { collect(file.path); }
  return Array.from(values);
}
