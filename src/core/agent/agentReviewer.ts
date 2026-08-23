import { AIMessage, AIProvider } from "../../providers/aiProvider";
import { AgentVerificationReport } from "./agentVerifier";
import { AgentDecision, AgentRunResult } from "./agentTypes";
import { getCurrentDatePrompt } from "./agentPromptTime";

const MAX_REVIEW_CONTEXT_CHARS = 22_000;
const MAX_STEP_CONTENT_CHARS = 2_000;
const MAX_FINDINGS = 8;

export type AgentReviewStatus = "clean" | "findings" | "skipped";
export type AgentReviewSeverity = "info" | "warning" | "error";

export interface AgentReviewFinding {
  severity: AgentReviewSeverity;
  title: string;
  detail: string;
  file?: string;
  line?: number;
}

export interface AgentReviewReport {
  runId: string;
  status: AgentReviewStatus;
  summary: string;
  findings: AgentReviewFinding[];
}

export interface AgentReviewRequest {
  goal: string;
  result: AgentRunResult;
  verification?: AgentVerificationReport;
  signal?: AbortSignal;
  responseLanguageInstruction?: string;
}

export async function createAgentReview(
  provider: AIProvider,
  request: AgentReviewRequest,
): Promise<AgentReviewReport> {
  const response = await provider.chat({
    messages: buildAgentReviewMessages(request),
    signal: request.signal,
  });

  return parseAgentReviewReport(request.result.runId, response.content);
}

export function shouldRunAgentReview(
  result: AgentRunResult,
  verification?: AgentVerificationReport,
): boolean {
  if (result.status !== "completed") {
    return false;
  }

  if (verification?.status === "failed") {
    return false;
  }

  return result.workingSet.files.some((file) => file.operation !== "read");
}

export function buildAgentReviewMessages(
  request: AgentReviewRequest,
): AIMessage[] {
  return [
    {
      role: "system",
      content: [
        "You are Nav's bounded reviewer/debugger pass for a repository coding agent.",
        getCurrentDatePrompt(),
        "Return only valid JSON. Do not wrap it in markdown.",
        "Review only the evidence provided. Do not invent files, tests, failures, or tool output.",
        "Look for concrete bugs, regressions, incomplete implementation, risky assumptions, and missing verification.",
        "Do not request broad refactors or nice-to-have improvements.",
        request.responseLanguageInstruction,
        "Use this JSON shape exactly: {\"summary\":\"...\",\"findings\":[{\"severity\":\"warning\",\"title\":\"...\",\"detail\":\"...\",\"file\":\"optional/path\",\"line\":123}]}",
        `Return at most ${MAX_FINDINGS} findings. Use severity info, warning, or error.`,
      ].filter(Boolean).join("\n"),
    },
    {
      role: "user",
      content: buildReviewContext(request),
    },
  ];
}

export function parseAgentReviewReport(
  runId: string,
  content: string,
): AgentReviewReport {
  const parsed = parseJsonObject(content);
  const summary = getString(parsed.summary) ?? "Review completed.";
  const findings = getFindings(parsed.findings);

  return {
    runId,
    status: findings.length ? "findings" : "clean",
    summary,
    findings,
  };
}

export function buildSkippedAgentReview(
  runId: string,
  reason: string,
): AgentReviewReport {
  return {
    runId,
    status: "skipped",
    summary: reason,
    findings: [],
  };
}

export function formatAgentResponseWithReview(
  content: string,
  review: AgentReviewReport | undefined,
): string {
  if (!review || review.status !== "findings" || !review.findings.length) {
    return content;
  }

  const findings = review.findings
    .slice(0, 4)
    .map((finding) => {
      const location = finding.file
        ? ` (${finding.file}${finding.line ? `:${finding.line}` : ""})`
        : "";

      return `- ${finding.severity}: ${finding.title}${location} - ${finding.detail}`;
    })
    .join("\n");

  return `${content}\n\nReview notes:\n${findings}`;
}

function buildReviewContext(request: AgentReviewRequest): string {
  return truncate(
    [
      "Original user goal:",
      request.goal,
      "",
      "Agent final response:",
      request.result.content,
      "",
      "Changed files:",
      formatChangedFiles(request.result),
      "",
      "Verification:",
      request.verification
        ? formatVerificationReport(request.verification)
        : "No verifier report was produced.",
      "",
      "Recent tool evidence:",
      formatRecentToolSteps(request.result),
    ].join("\n"),
    MAX_REVIEW_CONTEXT_CHARS,
  );
}

function formatChangedFiles(result: AgentRunResult): string {
  const changed = result.workingSet.files.filter(
    (file) => file.operation !== "read",
  );

  return changed.length
    ? changed
        .map((file) => `- ${file.operation}: ${file.path}`)
        .join("\n")
    : "- No changed files were recorded.";
}

function formatVerificationReport(report: AgentVerificationReport): string {
  const steps = report.steps.map((step) =>
    [
      `- ${step.tool}: ${step.status}`,
      `  input: ${JSON.stringify(step.input)}`,
      `  output: ${truncate(step.content, MAX_STEP_CONTENT_CHARS)}`,
      step.metadata ? `  metadata: ${JSON.stringify(step.metadata)}` : undefined,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  return [`status: ${report.status}`, `summary: ${report.summary}`, ...steps]
    .filter(Boolean)
    .join("\n");
}

function formatRecentToolSteps(result: AgentRunResult): string {
  const toolSteps = result.steps
    .filter((step) => step.decision.type === "tool")
    .slice(-10);

  if (!toolSteps.length) {
    return "- No tool steps were recorded.";
  }

  return toolSteps
    .map((step) => {
      const decision = step.decision as Extract<AgentDecision, { type: "tool" }>;

      return [
        `- step ${step.index}: ${decision.name}`,
        `  input: ${JSON.stringify(decision.input)}`,
        step.observation
          ? `  observation: ${truncate(
              step.observation.content,
              MAX_STEP_CONTENT_CHARS,
            )}`
          : undefined,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");
}

function parseJsonObject(content: string): Record<string, unknown> {
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Agent review output was not JSON.");
  }

  const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Agent review output must be a JSON object.");
  }

  return parsed as Record<string, unknown>;
}

function getFindings(value: unknown): AgentReviewFinding[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return [];
    }

    const record = item as Record<string, unknown>;
    const severity = getSeverity(record.severity);
    const title = getString(record.title);
    const detail = getString(record.detail);

    if (!severity || !title || !detail) {
      return [];
    }

    return [{
      severity,
      title,
      detail,
      file: getString(record.file),
      line: getPositiveInteger(record.line),
    }];
  }).slice(0, MAX_FINDINGS);
}

function getSeverity(value: unknown): AgentReviewSeverity | undefined {
  return value === "info" || value === "warning" || value === "error"
    ? value
    : undefined;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getPositiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars)}\n[Content truncated.]`;
}
