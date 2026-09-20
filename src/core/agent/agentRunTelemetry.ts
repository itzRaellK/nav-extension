import { AgentStep } from "./agentTypes";

export interface AgentReadTelemetry {
  fileReadCalls: number;
  successfulFileReadCalls: number;
  failedFileReadCalls: number;
  fullFileReadCalls: number;
  rangeReadCalls: number;
  uniqueFilesRead: number;
  uniqueFileVersionsRead: number;
  sameVersionRereads: number;
  exactRepeatedReads: number;
  listFileCalls: number;
  textSearchCalls: number;
  navBrainSearchCalls: number;
  retrievalObservationChars: number;
}

const RETRIEVAL_TOOLS = new Set([
  "workspace.listFiles",
  "workspace.searchText",
  "workspace.readFile",
  "workspace.readRange",
  "navbrain.search",
]);

export function summarizeAgentReadTelemetry(
  steps: AgentStep[],
): AgentReadTelemetry {
  const summary: AgentReadTelemetry = {
    fileReadCalls: 0,
    successfulFileReadCalls: 0,
    failedFileReadCalls: 0,
    fullFileReadCalls: 0,
    rangeReadCalls: 0,
    uniqueFilesRead: 0,
    uniqueFileVersionsRead: 0,
    sameVersionRereads: 0,
    exactRepeatedReads: 0,
    listFileCalls: 0,
    textSearchCalls: 0,
    navBrainSearchCalls: 0,
    retrievalObservationChars: 0,
  };
  const files = new Set<string>();
  const versions = new Set<string>();
  const exactReads = new Set<string>();

  for (const step of steps) {
    if (step.decision.type !== "tool") {
      continue;
    }

    const tool = step.decision.name;

    if (RETRIEVAL_TOOLS.has(tool)) {
      summary.retrievalObservationChars += step.observation?.content.length ?? 0;
    }

    switch (tool) {
      case "workspace.listFiles":
        summary.listFileCalls += 1;
        break;
      case "workspace.searchText":
        summary.textSearchCalls += 1;
        break;
      case "navbrain.search":
        summary.navBrainSearchCalls += 1;
        break;
      case "workspace.readFile":
      case "workspace.readRange":
        recordFileRead(step, summary, files, versions, exactReads);
        break;
    }
  }

  summary.uniqueFilesRead = files.size;
  summary.uniqueFileVersionsRead = versions.size;
  return summary;
}

function recordFileRead(
  step: AgentStep,
  summary: AgentReadTelemetry,
  files: Set<string>,
  versions: Set<string>,
  exactReads: Set<string>,
): void {
  if (step.decision.type !== "tool") {
    return;
  }

  summary.fileReadCalls += 1;

  if (step.decision.name === "workspace.readFile") {
    summary.fullFileReadCalls += 1;
  } else {
    summary.rangeReadCalls += 1;
  }

  if (!step.observation || step.observation.isError) {
    summary.failedFileReadCalls += 1;
    return;
  }

  summary.successfulFileReadCalls += 1;
  const metadata = step.observation.metadata;
  const input = getRecord(step.decision.input);
  const path = normalizePath(getString(metadata?.path) ?? getString(input?.path));
  const sha256 = getString(metadata?.sha256);

  if (!path) {
    return;
  }

  files.add(path);

  if (!sha256) {
    return;
  }

  const versionKey = `${path}\u0000${sha256}`;

  if (versions.has(versionKey)) {
    summary.sameVersionRereads += 1;
  } else {
    versions.add(versionKey);
  }

  const exactKey = [
    step.decision.name,
    path,
    sha256,
    getFiniteNumber(metadata?.startLine) ?? getFiniteNumber(input?.startLine),
    getFiniteNumber(metadata?.endLine) ?? getFiniteNumber(input?.endLine),
  ].join("\u0000");

  if (exactReads.has(exactKey)) {
    summary.exactRepeatedReads += 1;
  } else {
    exactReads.add(exactKey);
  }
}

function getRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : undefined;
}

function getFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function normalizePath(value: string | undefined): string | undefined {
  return value?.replace(/\\/g, "/");
}
