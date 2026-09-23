import {
  AgentRuntimeContextProjection,
  AgentRuntimeDecisionCheckpointProjection,
  AgentStep,
} from "./agentTypes";

const DEFAULT_CONTEXT_WINDOW = 8_192;
const DEFAULT_MAX_OUTPUT_TOKENS = 1_024;
const APPROXIMATE_CHARS_PER_TOKEN = 3;

export interface AgentPromptBudgetOptions {
  contextWindow?: number;
  maxOutputTokens?: number;
}

export interface AgentPromptBudget {
  maxPromptChars: number;
  maxInitialContextChars: number;
  maxFollowupContextChars: number;
  maxHistoryChars: number;
  maxObservationChars: number;
  maxReceiptChars: number;
}

export interface AgentWorkingMemory {
  recentSteps: AgentStep[];
  receipts?: string;
  projection?: string;
  telemetry: AgentWorkingMemoryTelemetry;
}

export interface AgentWorkingMemoryTelemetry {
  storedSteps: number;
  replayedSteps: number;
  receiptSteps: number;
  checkpointConsumedSteps: number;
  projectedChars: number;
}

export function createAgentPromptBudget(
  options: AgentPromptBudgetOptions = {},
): AgentPromptBudget {
  const contextWindow = clampInteger(
    options.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    4_096,
    1_048_576,
  );
  const requestedOutput = clampInteger(
    options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    256,
    Math.max(256, Math.floor(contextWindow / 2)),
  );
  const outputReserve = Math.min(
    requestedOutput,
    Math.max(768, Math.floor(contextWindow * 0.25)),
  );
  const inputTokens = Math.max(2_048, contextWindow - outputReserve);
  const maxPromptChars = inputTokens * APPROXIMATE_CHARS_PER_TOKEN;

  return {
    maxPromptChars,
    maxInitialContextChars: Math.min(
      10_000,
      Math.floor(maxPromptChars * 0.38),
    ),
    maxFollowupContextChars: Math.min(
      5_000,
      Math.floor(maxPromptChars * 0.22),
    ),
    maxHistoryChars: Math.min(
      18_000,
      Math.floor(maxPromptChars * 0.58),
    ),
    maxObservationChars: Math.min(
      10_000,
      Math.floor(maxPromptChars * 0.46),
    ),
    maxReceiptChars: Math.min(
      2_400,
      Math.floor(maxPromptChars * 0.12),
    ),
  };
}

export function selectAgentWorkingMemory(
  steps: AgentStep[],
  budget: AgentPromptBudget,
  availableHistoryChars = budget.maxHistoryChars,
  contextProjection?: AgentRuntimeContextProjection,
): AgentWorkingMemory {
  const projection = buildRuntimeProjection(contextProjection);
  const consumedStepIndexes = new Set(
    projection?.checkpoint.consumedStepIndexes ?? [],
  );
  const recentSteps: AgentStep[] = [];
  const omittedSteps: AgentStep[] = [];
  let skippedConsumedSteps = 0;
  let remaining = Math.max(0, Math.min(
    availableHistoryChars,
    budget.maxHistoryChars,
  )) - (projection ? projection.text.length + 160 : 0);
  remaining = Math.max(0, remaining);

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (consumedStepIndexes.has(step.index)) {
      skippedConsumedSteps += 1;
      continue;
    }
    const candidate = compactStepObservation(step, budget.maxObservationChars);
    let candidateChars = estimateStepChars(candidate);

    if (candidateChars > remaining && !recentSteps.length && remaining >= 1_200) {
      const fixedChars = estimateStepChars(compactStepObservation(step, 0));
      const observationBudget = Math.max(0, remaining - fixedChars - 120);
      const clipped = compactStepObservation(step, observationBudget);
      candidateChars = estimateStepChars(clipped);

      if (candidateChars <= remaining) {
        recentSteps.unshift(clipped);
        remaining -= candidateChars;
        continue;
      }
    }

    if (candidateChars <= remaining) {
      recentSteps.unshift(candidate);
      remaining -= candidateChars;
      continue;
    }

    // Keep a chronological suffix. Replaying an older plan after a newer large
    // write was reduced to an earlier receipt makes the plan look unexecuted.
    omittedSteps.unshift(...steps.slice(0, index + 1));
    break;
  }

  const receiptSteps = omittedSteps.length;
  return {
    recentSteps,
    projection: projection?.text,
    receipts: formatStepReceipts(omittedSteps, budget.maxReceiptChars),
    telemetry: {
      storedSteps: steps.length,
      replayedSteps: recentSteps.length,
      receiptSteps,
      checkpointConsumedSteps: skippedConsumedSteps,
      projectedChars: projection?.text.length ?? 0,
    },
  };
}

export function isCommitOnlyDecisionTurn(
  contextProjection?: AgentRuntimeContextProjection,
): boolean {
  const checkpoint = contextProjection?.checkpoint;
  const turn = contextProjection?.decisionTurn;
  if (!contextProjection?.enabled || !checkpoint || !turn) {
    return false;
  }

  return isProjectionCheckpointAdmissible(checkpoint) &&
    turn.phase === "commit" &&
    Boolean(turn.objective.trim()) &&
    turn.epistemicState.sufficiency === "sufficient" &&
    turn.epistemicState.freshness === "fresh" &&
    turn.epistemicState.openMaterialGaps === 0 &&
    turn.epistemicState.criticalConflicts === 0 &&
    turn.epistemicState.requiredContracts === "satisfied" &&
    turn.allowedActions.length === 1 &&
    turn.allowedActions[0] === "final" &&
    turn.stopCondition === "grounded_decision_emitted" &&
    turn.outputContract === "concise_grounded_decision";
}

export function estimateAgentPromptChars(
  messages: Array<{
    content: string;
    reasoningContent?: string;
    toolCalls?: unknown;
  }>,
  tools: unknown[] = [],
): number {
  return messages.reduce(
    (total, message) =>
      total + message.content.length +
      (message.reasoningContent?.length ?? 0) +
      (message.toolCalls ? JSON.stringify(message.toolCalls).length : 0),
    JSON.stringify(tools).length,
  );
}

function compactStepObservation(
  step: AgentStep,
  maxObservationChars: number,
): AgentStep {
  if (!step.observation) {
    return step;
  }

  const content = clipText(step.observation.content, maxObservationChars);

  return {
    ...step,
    observation: {
      ...step.observation,
      content,
      metadata: content.length < step.observation.content.length
        ? {
            ...(step.observation.metadata ?? {}),
            workingMemoryTruncated: true,
          }
        : step.observation.metadata,
    },
  };
}

function estimateStepChars(step: AgentStep): number {
  return JSON.stringify({
    index: step.index,
    decision: step.decision,
    observation: step.observation,
  }).length + 160;
}

function formatStepReceipts(
  steps: AgentStep[],
  maxChars: number,
): string | undefined {
  if (!steps.length || maxChars <= 0) {
    return undefined;
  }

  const lines: string[] = [];
  let usedChars = 0;

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const line = formatStepReceipt(steps[index]);

    if (lines.length && usedChars + line.length + 1 > maxChars) {
      break;
    }

    lines.unshift(line.slice(0, Math.max(0, maxChars - usedChars)));
    usedChars += line.length + 1;
  }

  if (!lines.length) {
    return undefined;
  }

  return [
    "Earlier tool receipts (compact state; request fresh data when details are needed):",
    ...lines,
  ].join("\n");
}

function formatStepReceipt(step: AgentStep): string {
  if (step.decision.type !== "tool") {
    return `- step ${step.index}: final decision recorded`;
  }

  const status = step.observation?.isError ? "error" : "ok";
  const input = clipText(JSON.stringify(step.decision.input), 260);
  const metadata = step.observation?.metadata
    ? clipText(JSON.stringify(step.observation.metadata), 520)
    : undefined;
  const errorHint = step.observation?.isError
    ? clipText(step.observation.content.replace(/\s+/g, " "), 240)
    : undefined;

  return [
    `- step ${step.index}: ${step.decision.name} ${status}`,
    input && input !== "{}" ? `input=${input}` : undefined,
    metadata ? `metadata=${metadata}` : undefined,
    errorHint ? `error=${errorHint}` : undefined,
  ].filter(Boolean).join(" ");
}

function buildRuntimeProjection(
  contextProjection?: AgentRuntimeContextProjection,
): {
  checkpoint: AgentRuntimeDecisionCheckpointProjection;
  text: string;
} | undefined {
  if (!contextProjection?.enabled || !contextProjection.checkpoint) {
    return undefined;
  }

  const checkpoint = contextProjection.checkpoint;
  if (!isProjectionCheckpointAdmissible(checkpoint)) {
    return undefined;
  }

  const commitTurn = isCommitOnlyDecisionTurn(contextProjection);
  const lines = [
    "Experimental runtime checkpoint projection (current confirmed evidence; not a new task):",
    `- checkpoint: ${checkpoint.id}`,
    "- state: sufficient, fresh, no material gaps",
    `- claim: ${checkpoint.summary}`,
    "- support:",
    ...checkpoint.provenance.map((reference) =>
      [
        `  - ${reference.path}`,
        reference.range ? `:${reference.range}` : "",
        ` @ ${reference.sourceVersion}`,
        reference.summary ? ` - ${reference.summary}` : "",
      ].join("")
    ),
    "- use this checkpoint as confirmed support; do not reacquire or re-explain covered evidence solely for reassurance.",
    "- if the remaining decision is answered by this checkpoint plus retained observations, return the final answer directly and concisely.",
    commitTurn ? [
      "",
      "BoundedDecisionTurn:",
      "- phase: COMMIT",
      `- objective: ${contextProjection.decisionTurn?.objective}`,
      "- runtime state: investigation complete; evidence sufficient; sources fresh; open material gaps: 0; critical conflicts: 0; required contracts: satisfied",
      "- allowed action: FINAL only",
      "- stop condition: emit the grounded decision and stop",
      "- do not search, read, recover, request files, reopen resolved requirements, reconsider whether more evidence is necessary, or restate the investigation history.",
    ].join("\n") : undefined,
  ];
  const text = lines.filter(Boolean).join("\n");
  const maxProjectionChars = contextProjection.maxProjectionChars ?? 2_400;
  if (maxProjectionChars <= 0) {
    return undefined;
  }

  return {
    checkpoint,
    text: clipText(text, maxProjectionChars),
  };
}

function isProjectionCheckpointAdmissible(
  checkpoint: AgentRuntimeDecisionCheckpointProjection,
): boolean {
  if (
    checkpoint.status !== "sufficient" ||
    checkpoint.freshness !== "fresh" ||
    checkpoint.materialGaps?.length
  ) {
    return false;
  }
  return Boolean(checkpoint.id.trim()) &&
    Boolean(checkpoint.summary.trim()) &&
    Boolean(checkpoint.provenance.length) &&
    Boolean(checkpoint.consumedStepIndexes.length) &&
    checkpoint.consumedStepIndexes.every((index) =>
      Number.isInteger(index) && index >= 0
    ) &&
    checkpoint.provenance.every((reference) =>
      Boolean(reference.path.trim()) && Boolean(reference.sourceVersion.trim())
    );
}

function clipText(value: string, maxChars: number): string {
  if (maxChars <= 0) {
    return "";
  }

  if (value.length <= maxChars) {
    return value;
  }

  const marker = "\n[Working memory truncated.]";

  if (maxChars <= marker.length) {
    return value.slice(0, maxChars);
  }

  return `${value.slice(0, maxChars - marker.length)}${marker}`;
}

function clampInteger(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.floor(value)));
}
