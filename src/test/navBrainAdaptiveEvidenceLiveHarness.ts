import {
  NavBrainAdaptiveProviderEconomicProfile,
  NavBrainAdaptiveRecoveryCostEstimate,
  NavBrainAdaptiveEvidencePolicyInput,
  selectNavBrainAdaptiveEvidencePolicy,
} from "./navBrainAdaptiveEvidencePolicyHarness";
import {
  NavBrainEvidenceRecoveryControlDecision,
  NavBrainEvidenceRecoveryControlRequest,
} from "./navBrainEvidenceLifetimeHarness";

export const NAVBRAIN_ADAPTIVE_EVIDENCE_POLICY_REVISION = 3 as const;

export interface NavBrainAdaptiveEvidenceLiveConfig {
  policyRevision: typeof NAVBRAIN_ADAPTIVE_EVIDENCE_POLICY_REVISION;
  profile: NavBrainAdaptiveProviderEconomicProfile;
  recoveryEstimate: NavBrainAdaptiveRecoveryCostEstimate;
  locatorChars: number;
  estimatedSnippetChars: number;
  maximumRecoveries: number;
}

export function createNavBrainAdaptiveEvidenceRecoveryController(
  config: NavBrainAdaptiveEvidenceLiveConfig,
): (
  request: NavBrainEvidenceRecoveryControlRequest,
) => NavBrainEvidenceRecoveryControlDecision {
  if (config.policyRevision !== NAVBRAIN_ADAPTIVE_EVIDENCE_POLICY_REVISION) {
    throw new Error("Unsupported live adaptive evidence policy revision.");
  }
  return (request) => {
    const input = buildLivePolicyInput(config, request);
    const recommendation = selectNavBrainAdaptiveEvidencePolicy(input);
    return Object.freeze({
      disposition: recommendation.disposition,
      selectedPaths: [...recommendation.selectedReferenceIds],
      reasonCodes: [...recommendation.reasonCodes],
      profileId: recommendation.economics.profileId,
      profileRevision: recommendation.economics.profileRevision,
    });
  };
}

export function buildLivePolicyInput(
  config: NavBrainAdaptiveEvidenceLiveConfig,
  request: NavBrainEvidenceRecoveryControlRequest,
): NavBrainAdaptiveEvidencePolicyInput {
  const requestedReferenceIds = requestedPaths(request.call.input.paths);
  const activeGap = request.uncoveredIdentifiers[0];
  const target = activeGap
    ? { kind: "gap" as const, id: gapId(activeGap) }
    : {
      kind: "support" as const,
      id: request.checkpoint.claim.id,
    };
  const authorizedByPath = new Map(
    request.checkpoint.observations.map((observation) => [
      normalizePath(observation.path),
      observation,
    ]),
  );
  const candidateByPath = new Map(
    request.prepared.candidates.map((candidate) => [
      normalizePath(candidate.relativePath),
      candidate,
    ]),
  );
  const references = requestedReferenceIds.map((id) => {
    const observation = authorizedByPath.get(normalizePath(id));
    const candidate = candidateByPath.get(normalizePath(id));
    return {
      id,
      path: observation?.path,
      sourceVersion: observation?.sourceVersion,
      authorized: Boolean(observation),
      current: Boolean(
        observation && candidate && observation.validity === "valid" &&
          observation.sourceVersion === candidate.sourceVersion,
      ),
    };
  });
  const recoveryOptions = activeGap
    ? requestedReferenceIds.flatMap((id, index) => {
      const candidate = candidateByPath.get(normalizePath(id));
      if (!candidate || !containsIdentifier(candidate.content, activeGap)) {
        return [];
      }
      return [{
        id: `exact-gap-source-${index + 1}`,
        target,
        referenceIds: [id],
        coverage: "complete" as const,
        estimatedProjectedChars: candidate.content.length,
      }];
    })
    : [];
  const openMandatoryGapIds = activeGap ? [target.id] : [];

  return {
    schemaVersion: 3,
    decision: {
      id: `follow-up-${request.prepared.caseId}`,
      status: "assessing",
      sufficiency: {
        result: activeGap ? "insufficient" : "sufficient",
        satisfiedRequirementIds: [request.checkpoint.claim.id],
        missingRequirementIds: [],
        openMandatoryGapIds,
        unresolvedCriticalConflictIds: [],
        staleSupportIds: request.checkpoint.observations
          .filter((observation) => observation.validity !== "valid")
          .map((observation) => observation.id),
        reasons: activeGap
          ? [`Checkpoint support does not cover identifier ${activeGap}.`]
          : [],
      },
      checkpointFreshness: request.checkpoint.claim.validity === "valid"
        ? "fresh"
        : "needs_revalidation",
    },
    proposal: {
      id: `live-recovery-${request.completedRecoveryCount + 1}`,
      representation: "literal_recovery",
      target,
      referenceIds: requestedReferenceIds,
      expectedImpact: activeGap ? "required" : "material",
    },
    recoveryOptions,
    references,
    retrieval: {
      candidateCount: request.prepared.candidates.length,
      locatorChars: config.locatorChars,
      estimatedSnippetChars: config.estimatedSnippetChars,
      relevanceConcentration: "sparse",
    },
    task: {
      taskKind: "answer",
      risk: "low",
      reversibility: "reversible",
      literalNeed: "none",
    },
    recovery: {
      completedCount: request.completedRecoveryCount,
      maximumCount: config.maximumRecoveries,
    },
    budget: {
      remainingDecisionTransitions: 8,
      remainingProjections: 2,
      remainingProjectedChars: 12_000,
    },
    providerEconomics: {
      profile: structuredClone(config.profile),
      estimate: structuredClone(config.recoveryEstimate),
    },
  };
}

function requestedPaths(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (typeof item !== "string" || !item.trim()) {
      return [];
    }
    const path = item.trim();
    const normalized = normalizePath(path);
    if (seen.has(normalized)) {
      return [];
    }
    seen.add(normalized);
    return [path];
  }).slice(0, 3);
}

function containsIdentifier(content: string, identifier: string): boolean {
  return content.toLocaleLowerCase().includes(identifier.toLocaleLowerCase());
}

function gapId(identifier: string): string {
  return `gap-${identifier.replace(/[^a-z0-9]+/gi, "-").toLocaleLowerCase()}`;
}

function normalizePath(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\//, "").toLocaleLowerCase();
}
