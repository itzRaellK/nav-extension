import { retentionConsumerKey } from "./navBrainRetentionLeaseHarness";
import {
  NavBrainAttentionLayers,
  NavBrainWorkingSet,
  describeNavBrainAttentionLayers,
} from "./navBrainWorkingSetHarness";

const DEFAULT_MAX_PROMPT_CHARS = 8_000;
const MAX_CLAIM_CHARS = 600;
const MAX_SUPPORT_SUMMARY_CHARS = 240;
const MAX_GAP_FIELD_CHARS = 400;
const MAX_LITERAL_EVIDENCE_CHARS = 2_000;

export type NavBrainPromptProjectionPurpose =
  | "assess"
  | "acquire"
  | "act"
  | "verify";

export interface NavBrainPromptProjectionTransientState {
  rawReasoning?: string;
  consumedLocator?: string;
  obsoleteToolTurns?: string[];
}

export interface NavBrainPromptProjectionClaim {
  id: string;
  kind: "claim";
  text: string;
  authority: "derived-from-current-source";
  validity: "valid" | "stale" | "needs_revalidation";
  supportIds: string[];
  transient?: NavBrainPromptProjectionTransientState;
}

export interface NavBrainPromptProjectionObservation {
  id: string;
  kind: "observation";
  path: string;
  startLine: number;
  endLine: number;
  sourceVersion: string;
  supportSummary: string;
  validity: "valid" | "stale";
  recoveryReference: string;
  literalEvidence?: string;
  transient?: NavBrainPromptProjectionTransientState;
}

export type NavBrainPromptProjectionNode =
  | NavBrainPromptProjectionClaim
  | NavBrainPromptProjectionObservation;

export interface NavBrainPromptProjectionGap {
  id: string;
  description: string;
  evidenceNeeded: string;
  materiality: "mandatory" | "optional";
  status: "open" | "satisfied";
}

export interface NavBrainPromptProjectionRequest {
  consumer: {
    type: "decision" | "verification" | "subtask" | "receipt";
    id: string;
  };
  purpose: NavBrainPromptProjectionPurpose;
  objective: string;
  gaps?: NavBrainPromptProjectionGap[];
  literalEvidenceNodeIds?: string[];
  maxPromptChars?: number;
}

export type NavBrainPromptProjectionRepresentation =
  | "supported-claim"
  | "support-summary"
  | "recovery-reference"
  | "literal-evidence";

export interface NavBrainPromptProjectionFragment {
  identity: string;
  content: string;
  serialized: string;
  chars: number;
}

export interface NavBrainPromptProjectionExclusions {
  rawReasoningChars: number;
  consumedLocatorChars: number;
  obsoleteToolTurnChars: number;
  unneededLiteralEvidenceChars: number;
}

export interface NavBrainPromptProjection {
  consumerKey: string;
  purpose: NavBrainPromptProjectionPurpose;
  prompt: string;
  projectedNodeIds: string[];
  representations: Record<string, NavBrainPromptProjectionRepresentation>;
  attention: NavBrainAttentionLayers;
  fragments: NavBrainPromptProjectionFragment[];
  chars: {
    serialized: number;
    literalEvidence: number;
  };
  exclusions: NavBrainPromptProjectionExclusions;
}

export interface NavBrainPromptProjectionReplayMetrics {
  projectionCount: number;
  totalSerializedChars: number;
  uniqueChars: number;
  replayedChars: number;
  uniqueFragmentCount: number;
  replayedFragmentCount: number;
}

export function projectNavBrainPrompt(options: {
  workingSet: NavBrainWorkingSet;
  nodes: NavBrainPromptProjectionNode[];
  request: NavBrainPromptProjectionRequest;
}): NavBrainPromptProjection {
  const nodePayloads = indexProjectionNodes(options.nodes);
  const consumerKey = retentionConsumerKey(
    options.request.consumer.type,
    options.request.consumer.id,
  );
  const selectedNodeIds = selectConsumerNodes(
    options.workingSet,
    nodePayloads,
    consumerKey,
  );
  validateSelectedPayloads(
    options.workingSet,
    nodePayloads,
    selectedNodeIds,
  );
  const literalIds = new Set(options.request.literalEvidenceNodeIds ?? []);
  validateLiteralNeeds(
    options.workingSet,
    nodePayloads,
    selectedNodeIds,
    literalIds,
    options.request.purpose,
    consumerKey,
  );

  const representations: Record<
    string,
    NavBrainPromptProjectionRepresentation
  > = {};
  const blocks: Array<{ identity: string; content: string }> = [
    {
      identity: "projection-instructions:v1",
      content: [
        "Use only the supported state projected below.",
        "Treat source-bound summaries as derived evidence, not literal source.",
        "Recover exact source when the current decision requires details not shown.",
      ].join("\n"),
    },
    {
      identity: `objective:${consumerKey}:${options.request.purpose}`,
      content: [
        `Current consumer: ${consumerKey}`,
        `Purpose: ${options.request.purpose}`,
        `Objective: ${compact(options.request.objective, MAX_GAP_FIELD_CHARS)}`,
      ].join("\n"),
    },
  ];

  const openGaps = (options.request.gaps ?? []).filter(
    (gap) => gap.status === "open",
  );
  for (const gap of openGaps) {
    blocks.push({
      identity: `gap:${gap.id}`,
      content: [
        `Open ${gap.materiality} gap [${gap.id}]`,
        `Need: ${compact(gap.description, MAX_GAP_FIELD_CHARS)}`,
        `Evidence needed: ${compact(gap.evidenceNeeded, MAX_GAP_FIELD_CHARS)}`,
      ].join("\n"),
    });
  }

  for (const nodeId of selectedNodeIds) {
    const node = nodePayloads[nodeId];
    if (node.kind === "claim") {
      representations[nodeId] = "supported-claim";
      blocks.push({
        identity: `claim:${node.id}:${node.validity}:${node.text}`,
        content: [
          `Supported claim [${node.id}]`,
          compact(node.text, MAX_CLAIM_CHARS),
          `Authority: ${node.authority}`,
          `Validity: ${node.validity}`,
          `Support: ${node.supportIds.join(", ")}`,
        ].join("\n"),
      });
      continue;
    }

    const representation = chooseObservationRepresentation(
      options.request.purpose,
      literalIds.has(node.id),
    );
    representations[nodeId] = representation;
    blocks.push({
      identity: observationFragmentIdentity(node, representation),
      content: formatObservation(node, representation),
    });
  }

  const fragments = serializeFragments(blocks);
  const prompt = fragments.map((fragment) => fragment.serialized).join("");
  const maxPromptChars = options.request.maxPromptChars ??
    DEFAULT_MAX_PROMPT_CHARS;
  if (!Number.isInteger(maxPromptChars) || maxPromptChars <= 0) {
    throw new Error("PromptProjection maxPromptChars must be a positive integer.");
  }
  if (prompt.length > maxPromptChars) {
    throw new Error(
      `PromptProjection exceeds its character budget (${prompt.length}/${maxPromptChars}).`,
    );
  }

  return {
    consumerKey,
    purpose: options.request.purpose,
    prompt,
    projectedNodeIds: selectedNodeIds,
    representations,
    attention: describeNavBrainAttentionLayers(
      options.workingSet,
      selectedNodeIds,
    ),
    fragments,
    chars: {
      serialized: prompt.length,
      literalEvidence: selectedNodeIds.reduce((total, nodeId) => {
        const node = nodePayloads[nodeId];
        return total + (
          node.kind === "observation" && literalIds.has(node.id)
            ? boundedLiteral(node.literalEvidence ?? "").length
            : 0
        );
      }, 0),
    },
    exclusions: measureExclusions(
      selectedNodeIds.map((nodeId) => nodePayloads[nodeId]),
      literalIds,
    ),
  };
}

export function measureNavBrainPromptProjectionReplay(
  projections: NavBrainPromptProjection[],
): NavBrainPromptProjectionReplayMetrics {
  const seen = new Set<string>();
  let uniqueChars = 0;
  let replayedChars = 0;
  let uniqueFragmentCount = 0;
  let replayedFragmentCount = 0;

  for (const projection of projections) {
    for (const fragment of projection.fragments) {
      const fingerprint = `${fragment.identity}\u0000${fragment.content}`;
      if (seen.has(fingerprint)) {
        replayedChars += fragment.chars;
        replayedFragmentCount += 1;
      } else {
        seen.add(fingerprint);
        uniqueChars += fragment.chars;
        uniqueFragmentCount += 1;
      }
    }
  }

  return {
    projectionCount: projections.length,
    totalSerializedChars: projections.reduce(
      (total, projection) => total + projection.chars.serialized,
      0,
    ),
    uniqueChars,
    replayedChars,
    uniqueFragmentCount,
    replayedFragmentCount,
  };
}

function indexProjectionNodes(
  nodes: NavBrainPromptProjectionNode[],
): Record<string, NavBrainPromptProjectionNode> {
  const indexed: Record<string, NavBrainPromptProjectionNode> = {};
  for (const node of nodes) {
    if (!node.id.trim()) {
      throw new Error("PromptProjection node id is required.");
    }
    if (indexed[node.id]) {
      throw new Error(`Duplicate PromptProjection node ${node.id}.`);
    }
    indexed[node.id] = { ...node };
  }
  return indexed;
}

function validateSelectedPayloads(
  workingSet: NavBrainWorkingSet,
  payloads: Record<string, NavBrainPromptProjectionNode>,
  selectedNodeIds: string[],
): void {
  for (const nodeId of selectedNodeIds) {
    const payload = payloads[nodeId];
    if (!payload) {
      throw new Error(`WorkingSet node ${nodeId} has no projection payload.`);
    }
    if (payload.kind !== workingSet.nodes[nodeId].node.kind) {
      throw new Error(`Projection payload kind mismatch for ${nodeId}.`);
    }
    if (payload.validity !== "valid") {
      throw new Error(`PromptProjection cannot render non-current node ${nodeId}.`);
    }
    if (payload.kind === "claim" && !payload.text.trim()) {
      throw new Error(`PromptProjection claim ${nodeId} has no text.`);
    }
    if (payload.kind === "observation") {
      if (
        !payload.path.trim() ||
        !payload.sourceVersion.trim() ||
        !payload.recoveryReference.trim() ||
        payload.startLine < 1 ||
        payload.endLine < payload.startLine
      ) {
        throw new Error(`PromptProjection observation ${nodeId} is malformed.`);
      }
    }
  }
}

function selectConsumerNodes(
  workingSet: NavBrainWorkingSet,
  payloads: Record<string, NavBrainPromptProjectionNode>,
  consumerKey: string,
): string[] {
  const selected = new Set(
    workingSet.workingNodeIds.filter((nodeId) =>
      workingSet.nodes[nodeId].consumerKeys.includes(consumerKey)
    ),
  );
  if (selected.size === 0) {
    throw new Error(`No active WorkingSet nodes for consumer ${consumerKey}.`);
  }

  for (const nodeId of [...selected]) {
    const node = payloads[nodeId];
    if (!node) {
      throw new Error(`WorkingSet node ${nodeId} has no projection payload.`);
    }
    if (node.kind !== "claim") {
      continue;
    }
    if (node.supportIds.length === 0) {
      throw new Error(`Supported claim ${node.id} has no support.`);
    }
    for (const supportId of node.supportIds) {
      const support = payloads[supportId];
      if (!support || support.kind !== "observation") {
        throw new Error(`Claim ${node.id} names invalid support ${supportId}.`);
      }
      if (!workingSet.workingNodeIds.includes(supportId)) {
        throw new Error(`Claim ${node.id} support ${supportId} is not active.`);
      }
      selected.add(supportId);
    }
  }

  return workingSet.workingNodeIds.filter((nodeId) => selected.has(nodeId));
}

function validateLiteralNeeds(
  workingSet: NavBrainWorkingSet,
  payloads: Record<string, NavBrainPromptProjectionNode>,
  selectedNodeIds: string[],
  literalIds: Set<string>,
  purpose: NavBrainPromptProjectionPurpose,
  consumerKey: string,
): void {
  if (literalIds.size > 0 && purpose !== "act" && purpose !== "verify") {
    throw new Error("Literal evidence requires an act or verify projection.");
  }
  for (const nodeId of literalIds) {
    const node = payloads[nodeId];
    if (!selectedNodeIds.includes(nodeId) || node?.kind !== "observation") {
      throw new Error(`Literal evidence node ${nodeId} is not selected evidence.`);
    }
    const hasScopedNeed = workingSet.nodes[nodeId].leases.some((lease) =>
      retentionConsumerKey(lease.consumerType, lease.consumerId) ===
        consumerKey &&
      (lease.reason === "exact_edit" ||
        lease.reason === "pending_verification")
    );
    if (!hasScopedNeed) {
      throw new Error(`Literal evidence node ${nodeId} lacks a current need.`);
    }
    if (!node.literalEvidence?.trim()) {
      throw new Error(`Literal evidence node ${nodeId} has no literal source.`);
    }
    if (node.literalEvidence.length > MAX_LITERAL_EVIDENCE_CHARS) {
      throw new Error(
        `Literal evidence node ${nodeId} exceeds its character bound.`,
      );
    }
  }
}

function chooseObservationRepresentation(
  purpose: NavBrainPromptProjectionPurpose,
  literal: boolean,
): NavBrainPromptProjectionRepresentation {
  if (literal) {
    return "literal-evidence";
  }
  return purpose === "acquire" ? "recovery-reference" : "support-summary";
}

function observationFragmentIdentity(
  node: NavBrainPromptProjectionObservation,
  representation: NavBrainPromptProjectionRepresentation,
): string {
  return [
    "observation",
    node.id,
    node.sourceVersion,
    representation,
  ].join(":");
}

function formatObservation(
  node: NavBrainPromptProjectionObservation,
  representation: NavBrainPromptProjectionRepresentation,
): string {
  const provenance = [
    `${node.path}:${node.startLine}-${node.endLine}`,
    `sourceVersion=${node.sourceVersion}`,
  ].join(" @ ");
  if (representation === "recovery-reference") {
    return [
      `Recoverable evidence [${node.id}]`,
      `Source: ${provenance}`,
      `Recovery reference: ${node.recoveryReference}`,
    ].join("\n");
  }
  if (representation === "literal-evidence") {
    return [
      `Current literal evidence [${node.id}]`,
      `Source: ${provenance}`,
      boundedLiteral(node.literalEvidence ?? ""),
    ].join("\n");
  }
  return [
    `Derived support [${node.id}]`,
    compact(node.supportSummary, MAX_SUPPORT_SUMMARY_CHARS),
    `Source: ${provenance}`,
    `Recovery reference: ${node.recoveryReference}`,
  ].join("\n");
}

function serializeFragments(
  blocks: Array<{ identity: string; content: string }>,
): NavBrainPromptProjectionFragment[] {
  return blocks.map((block, index) => {
    const serialized = `${index === 0 ? "" : "\n\n"}${block.content}`;
    return {
      identity: block.identity,
      content: block.content,
      serialized,
      chars: serialized.length,
    };
  });
}

function measureExclusions(
  nodes: NavBrainPromptProjectionNode[],
  literalIds: Set<string>,
): NavBrainPromptProjectionExclusions {
  return nodes.reduce<NavBrainPromptProjectionExclusions>((totals, node) => {
    totals.rawReasoningChars += node.transient?.rawReasoning?.length ?? 0;
    totals.consumedLocatorChars += node.transient?.consumedLocator?.length ?? 0;
    totals.obsoleteToolTurnChars += (node.transient?.obsoleteToolTurns ?? [])
      .reduce((sum, turn) => sum + turn.length, 0);
    if (
      node.kind === "observation" &&
      !literalIds.has(node.id)
    ) {
      totals.unneededLiteralEvidenceChars += node.literalEvidence?.length ?? 0;
    }
    return totals;
  }, {
    rawReasoningChars: 0,
    consumedLocatorChars: 0,
    obsoleteToolTurnChars: 0,
    unneededLiteralEvidenceChars: 0,
  });
}

function compact(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) {
    return normalized;
  }
  return `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

function boundedLiteral(value: string): string {
  return value;
}
