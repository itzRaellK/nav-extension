import {
  AgentRunResult,
  AgentWorkingSetCommand,
  AgentWorkingSetFile,
} from "./agentTypes";

const MAX_AGENT_OBSERVATION_CHARS = 8_000;

export function formatAgentObservationContext(
  goal: string,
  result: AgentRunResult,
  maxChars = MAX_AGENT_OBSERVATION_CHARS,
): string | undefined {
  if (result.status !== "completed") {
    return undefined;
  }

  const sections = [
    `Agent observation ${result.runId}:`,
    `Goal: ${goal}`,
    `Final response: ${result.content}`,
    formatFiles(result.workingSet.files),
    formatChangeSet(result),
    formatCommands(result.workingSet.commands),
    formatRepositorySignals(result),
    formatToolSummary(result),
  ].filter((value): value is string => Boolean(value));

  const context = sections.join("\n");
  return context.length > maxChars
    ? `${context.slice(0, maxChars)}\n[Agent observation truncated.]`
    : context;
}

function formatChangeSet(result: AgentRunResult): string | undefined {
  const changeSet = result.changeSet ?? result.workingSet.changeSet;

  if (!changeSet) {
    return undefined;
  }

  return [
    `Change set: ${changeSet.summary}`,
    ...changeSet.operations
      .slice(0, 12)
      .map((operation) => `- ${operation.kind}: ${[
        operation.path,
        operation.from && operation.to
          ? `${operation.from} -> ${operation.to}`
          : undefined,
        operation.command,
      ].filter(Boolean).join(" ") || operation.reason}`),
  ].join("\n");
}

function formatFiles(files: AgentWorkingSetFile[]): string | undefined {
  if (!files.length) {
    return undefined;
  }

  return `Files touched/read:\n${files
    .slice(0, 24)
    .map((file) => `- ${formatFile(file)}`)
    .join("\n")}`;
}

function formatCommands(commands: AgentWorkingSetCommand[]): string | undefined {
  if (!commands.length) {
    return undefined;
  }

  return `Commands and validation:\n${commands
    .slice(0, 12)
    .map((command) => `- ${formatCommand(command)}`)
    .join("\n")}`;
}

function formatRepositorySignals(result: AgentRunResult): string | undefined {
  const signals = [
    result.workingSet.git.statusRead ? "git.status read" : undefined,
    result.workingSet.git.diffRead ? "git.diff read" : undefined,
    result.workingSet.diagnostics.read
      ? `diagnostics read: ${result.workingSet.diagnostics.count}`
      : undefined,
    result.workingSet.navBrainQueries.length
      ? `NavBrain queries: ${result.workingSet.navBrainQueries.join("; ")}`
      : undefined,
    result.undoPlan.length
      ? `undo available: ${result.undoPlan.length} action(s)`
      : undefined,
  ].filter((value): value is string => Boolean(value));

  return signals.length ? `Repository signals:\n${signals.join("\n")}` : undefined;
}

function formatToolSummary(result: AgentRunResult): string | undefined {
  const tools = result.steps
    .filter((step) => step.decision.type === "tool")
    .map((step) =>
      `${step.decision.type === "tool" ? step.decision.name : "final"}${
        step.provenanceId ? ` [${step.provenanceId}]` : ""
      }`
    );

  return tools.length
    ? `Tool sequence: ${tools.join(" -> ")}`
    : undefined;
}

function formatFile(file: AgentWorkingSetFile): string {
  if (file.operation === "renamed") {
    return `${file.operation}: ${file.from ?? "?"} -> ${file.to ?? file.path}`;
  }

  return `${file.operation}: ${file.path}${file.sha256 ? ` (${file.sha256})` : ""}`;
}

function formatCommand(command: AgentWorkingSetCommand): string {
  if (command.tool === "tests.run") {
    return `${command.tool}: ${command.script ?? "default"} exit=${String(command.exitCode)} timedOut=${String(Boolean(command.timedOut))}`;
  }

  return `${command.tool}: ${[
    command.command,
    ...(command.args ?? []),
  ].filter(Boolean).join(" ")} exit=${String(command.exitCode)} timedOut=${String(Boolean(command.timedOut))}`;
}
