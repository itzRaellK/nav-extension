import {
  AgentAutonomyPreset,
  AgentDecision,
  AgentStep,
  AgentToolResult,
} from "./agentTypes";

export const ERR_UNREQUESTED_TEST_MUTATION = "ERR_UNREQUESTED_TEST_MUTATION";
export const ERR_SCOPE_REVIEW = "ERR_SCOPE_REVIEW";

const SCOPE_REVIEW_MIN_FILES = 4;

const TEST_PATH_PATTERN = /(^|\/)(tests?|__tests__|specs?)\/|\.(test|spec)\.[^/]+$/i;
const GOAL_REQUESTS_TEST_CHANGES_PATTERN = new RegExp(
  [
    "\\b(add|write|update|fix|change|create|adjust|remove|delete|edit|modify",
    "|rewrite|extend|cover|adicion\\w*|escrev\\w*|atualiz\\w*|corrij\\w*",
    "|corrig\\w*|ajust\\w*|cri[ae]\\w*|remov\\w*|alter(?:e|a|ar|em)|edit\\w*)",
    "\\b[^.?!]{0,40}\\b(tests?|specs?|coverage|testes?|cobertura)\\b",
  ].join(""),
  "i",
);
const TEST_CONSTRAINT_CLAUSE_PATTERN = new RegExp(
  [
    "\\b(without (?:breaking|changing|touching)|keep(?:ing)?|maintain(?:ing)?",
    "|sem (?:quebrar|alterar|mexer)|mantendo|mantenha|manter)",
    "\\b[^.?!]{0,40}\\b(tests?|specs?|testes?)\\b[^.?!]*",
  ].join(""),
  "gi",
);
const MUTATION_GOAL_PATTERN = new RegExp(
  [
    "\\b(fix|update|make|change|add|implement|refactor|rename|remove|delete",
    "|create|replace|edit|modify|rewrite|move|extract|convert|migrate",
    "|corrij\\w*|corrig\\w*|atualiz\\w*|alter(?:e|a|ar|em)|adicion\\w*|implement\\w*",
    "|refator\\w*|renome\\w*|remov\\w*|exclu\\w*|cri[ae]\\w*|substitu\\w*",
    "|edit\\w*|modifi\\w*|mud[ae]\\w*|troc\\w*|fa[cç]a)\\b",
  ].join(""),
  "i",
);
const PERMISSION_REQUEST_PATTERN = new RegExp(
  [
    "\\b(should i|shall i|do you want|would you like|want me to|may i",
    "|can i proceed|let me know if|(?:please|can you|could you) confirm",
    "|quer que eu|deseja que",
    "|posso (aplicar|prosseguir|seguir|fazer|implementar|editar)",
    "|devo (aplicar|prosseguir|seguir|fazer)|me avise)",
  ].join(""),
  "i",
);
const MUTATING_OPERATION_KINDS = new Set(["create", "edit", "rename", "delete"]);

export function isTestFilePath(filePath: string): boolean {
  return TEST_PATH_PATTERN.test(filePath.replace(/\\/g, "/"));
}

/**
 * Mentioning tests as a constraint ("keep the tests passing") is a reason not
 * to edit them; only a change verb aimed at tests, or a test path named in
 * the goal, counts as asking for test changes.
 */
export function goalRequestsTestChanges(goal: string): boolean {
  const withoutConstraints = goal.replace(TEST_CONSTRAINT_CLAUSE_PATTERN, " ");
  return GOAL_REQUESTS_TEST_CHANGES_PATTERN.test(withoutConstraints) ||
    goal.split(/\s+/).some((word) =>
      isTestFilePath(word.replace(/^[`'"(]+|[`'",.;:)]+$/g, ""))
    );
}

export function isExplicitMutationGoal(goal: string): boolean {
  const trimmed = goal.trim();
  return Boolean(trimmed) && !trimmed.endsWith("?") &&
    MUTATION_GOAL_PATTERN.test(trimmed);
}

export function asksForPermission(content: string): boolean {
  const trimmed = content.trim();
  return trimmed.endsWith("?") || PERMISSION_REQUEST_PATTERN.test(trimmed);
}

/**
 * Which final answers count as a premature stop on an explicit change goal
 * before any mutation attempt: only permission requests (C1.12), or any
 * final answer, including one that explains the fix without applying it.
 */
export type PrematureStopTrigger = "permission_request" | "before_mutation";

export const DEFAULT_PREMATURE_STOP_TRIGGER: PrematureStopTrigger =
  "before_mutation";

/**
 * Ending before any mutation attempt on a goal that already asked for a
 * change is a premature stop: tool approvals are handled by the runtime, not
 * by prose, and describing a fix does not apply it.
 */
export function getPrematureStopGuidance(options: {
  goal: string;
  autonomy: AgentAutonomyPreset;
  steps: AgentStep[];
  finalContent: string;
  trigger?: PrematureStopTrigger;
  isMutatingTool?: (name: string) => boolean;
}): string | undefined {
  const trigger = options.trigger ?? DEFAULT_PREMATURE_STOP_TRIGGER;
  const asked = asksForPermission(options.finalContent);
  if (
    options.autonomy === "planOnly" ||
    !isExplicitMutationGoal(options.goal) ||
    (trigger === "permission_request" && !asked) ||
    hasAttemptedMutation(options.steps, options.isMutatingTool) ||
    userDeclinedChange(options.steps)
  ) {
    return undefined;
  }

  return [
    asked
      ? "You stopped to ask for permission, but the user already asked for this change and no file has been modified yet."
      : "You are finishing without modifying any file, but the user asked for a change; describing a fix does not apply it.",
    "Edit approval is handled by the tool flow; do not ask for it in prose.",
    "Plan the change with workspace.planChanges, apply it with the write tools, then verify.",
    "If after inspecting the code no change is needed, finish by stating explicitly that no change is needed and why. If the goal is genuinely ambiguous, name the specific ambiguity.",
  ].join(" ");
}

/**
 * Tests describe the expected behavior. A change set that edits test files
 * when the goal never mentions tests is rejected once; resubmitting the same
 * test paths is accepted so a genuinely wrong test can still be fixed.
 */
export function getUnrequestedTestMutationObservation(
  decision: Extract<AgentDecision, { type: "tool" }>,
  steps: AgentStep[],
  goal: string,
): AgentToolResult | undefined {
  if (
    decision.name !== "workspace.planChanges" ||
    goalRequestsTestChanges(goal)
  ) {
    return undefined;
  }

  const testPaths = getPlannedTestMutationPaths(decision.input);
  if (!testPaths.length) {
    return undefined;
  }

  const alreadyRejected = new Set(
    steps.flatMap((step) => {
      const metadata = step.observation?.metadata;
      return metadata?.code === ERR_UNREQUESTED_TEST_MUTATION &&
          Array.isArray(metadata.testPaths)
        ? metadata.testPaths.filter((entry): entry is string =>
          typeof entry === "string"
        )
        : [];
    }),
  );
  if (testPaths.every((testPath) => alreadyRejected.has(testPath))) {
    return undefined;
  }

  return {
    content: [
      `${ERR_UNREQUESTED_TEST_MUTATION}: the goal does not ask to change tests, but this change set modifies ${testPaths.join(", ")}.`,
      "Tests describe the expected behavior; make the implementation satisfy them instead of changing them.",
      "If a test is genuinely wrong or the goal requires changing it, resubmit the change set with the same test paths and state why in each operation reason.",
    ].join(" "),
    isError: true,
    metadata: {
      code: ERR_UNREQUESTED_TEST_MUTATION,
      testPaths,
    },
  };
}

/**
 * The change-set guard only compares edits with the plan, so a file the agent
 * wrongly planned passes it. A broad plan is rejected once per run and has to
 * be justified against the request, which also catches files the request
 * explicitly says to leave as they are.
 */
export function getScopeReviewObservation(
  decision: Extract<AgentDecision, { type: "tool" }>,
  steps: AgentStep[],
  goal: string,
): AgentToolResult | undefined {
  if (decision.name !== "workspace.planChanges") {
    return undefined;
  }
  const paths = getPlannedMutationPaths(decision.input)
    .filter((path) => !isTestFilePath(path));
  const normalizedGoal = goal.toLowerCase();
  const unnamed = paths.filter((path) =>
    !normalizedGoal.includes(path.split("/").pop()!.toLowerCase())
  );
  if (
    paths.length < SCOPE_REVIEW_MIN_FILES ||
    !unnamed.length ||
    steps.some((step) => step.observation?.metadata?.code === ERR_SCOPE_REVIEW)
  ) {
    return undefined;
  }

  return {
    content: [
      `${ERR_SCOPE_REVIEW}: this change set touches ${paths.length} files, and the request does not name these: ${unnamed.join(", ")}.`,
      "Reread the request and check each file against it. Keep a file only if the request requires its behavior to change.",
      "Remove any file the request says must stay as it is, and any file that only uses the same code or looks related.",
      "Resubmit workspace.planChanges with the files that remain; the next change set is accepted.",
    ].join(" "),
    isError: true,
    metadata: { code: ERR_SCOPE_REVIEW, paths },
  };
}

function getPlannedTestMutationPaths(input: unknown): string[] {
  return getPlannedMutationPaths(input).filter(isTestFilePath);
}

function getPlannedMutationPaths(input: unknown): string[] {
  const operations = (input as { operations?: unknown } | undefined)
    ?.operations;
  if (!Array.isArray(operations)) {
    return [];
  }

  const paths = new Set<string>();
  for (const operation of operations) {
    if (!operation || typeof operation !== "object") {
      continue;
    }
    const record = operation as Record<string, unknown>;
    if (!MUTATING_OPERATION_KINDS.has(String(record.kind))) {
      continue;
    }
    for (const key of ["path", "from", "to"]) {
      const value = record[key];
      if (typeof value === "string") {
        paths.add(value.replace(/\\/g, "/"));
      }
    }
  }
  return Array.from(paths).sort();
}

/** A denied approval is the user's decision, never a premature stop. */
function userDeclinedChange(steps: AgentStep[]): boolean {
  return steps.some((step) => step.observation?.metadata?.denied === true);
}

const DEFAULT_MUTATING_TOOL_NAMES = new Set([
  "workspace.applyPatch",
  "workspace.createFile",
  "workspace.renameFile",
  "workspace.deleteFile",
]);

/**
 * Only accepted writes count. A change set is a plan, not an edit (C1.15:
 * GLM accepted a plan, never applied it and finished unnoticed); a change
 * set rejected by a guard or a write that failed changed nothing (C1.14).
 */
export function hasAttemptedMutation(
  steps: AgentStep[],
  isMutatingTool: (name: string) => boolean = (name) =>
    DEFAULT_MUTATING_TOOL_NAMES.has(name),
): boolean {
  return steps.some((step) =>
    step.decision.type === "tool" &&
    !step.observation?.isError &&
    step.decision.name !== "workspace.planChanges" &&
    isMutatingTool(step.decision.name)
  );
}

const DIFF_LINE_PATTERN = /^(?:\+(?!\+\+)|-(?!--)).*\S/gm;

/**
 * A final answer that carries a diff or a code block is a change written as
 * text (C1.19: every rejected GLM final answer held diff lines, most in a
 * code block). Text does not edit files.
 */
export function looksLikeTextPatch(content: string): boolean {
  const diffLines = content.match(DIFF_LINE_PATTERN)?.length ?? 0;
  return content.includes("```") || diffLines >= 2;
}

export const TEXT_PATCH_PROMPT_RULE =
  "Never put a diff, patch or edited code in your answer text to propose a change: text does not modify files. To change a file, call workspace.applyPatch (after workspace.planChanges); answer in text only once the write tools have confirmed the change.";

export function withTextPatchCorrection(
  guidance: string,
  finalContent: string,
  enabled: boolean,
): string {
  if (!enabled || !looksLikeTextPatch(finalContent)) {
    return guidance;
  }
  return [
    "Your answer contained a diff or code block as text; text does not edit files and the change is not applied.",
    "Apply that exact change now with workspace.applyPatch instead of writing it in your answer.",
    guidance,
  ].join(" ");
}
