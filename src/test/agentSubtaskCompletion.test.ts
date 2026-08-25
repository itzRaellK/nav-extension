import * as assert from "assert";
import {
  assessAgentSubtaskCompletion,
  buildAgentSubtaskReceipt,
} from "../core/agent/agentSubtaskCompletion";
import {
  AgentSubtask,
  PlannedOperation,
} from "../core/agent/agentSubtasks";
import { AgentRunResult, AgentStep } from "../core/agent/agentTypes";

suite("agentSubtaskCompletion", () => {
  test("fails a completed child result when the expected write never happened", () => {
    const operation = createOperation("create", "index.html");
    const task = createTask(operation);
    const result = createResult([]);
    const assessment = assessAgentSubtaskCompletion({
      task,
      operationsById: new Map([[operation.id, operation]]),
      result,
    });

    assert.strictEqual(assessment.status, "failed");
    assert.match(assessment.summary, /Expected created evidence for index\.html/);
  });

  test("completes and exports contracts when the expected write is present", () => {
    const operation = createOperation("edit", "index.html");
    const task = createTask(operation);
    const result = createResult(
      [{
        path: "index.html",
        operation: "modified",
        sha256: "next-sha",
      }],
      [createReadStep("index.html", "before-sha"), createPatchStep("index.html")],
    );
    const assessment = assessAgentSubtaskCompletion({
      task,
      operationsById: new Map([[operation.id, operation]]),
      result,
    });
    const receipt = buildAgentSubtaskReceipt({
      task,
      result,
      assessment,
    });

    assert.strictEqual(assessment.status, "completed");
    assert.deepStrictEqual(receipt.exportedContracts, task.exportedContracts);
    assert.deepStrictEqual(receipt.resultingSha256, {
      "index.html": "next-sha",
    });
    assert.deepStrictEqual(receipt.fileShas, {
      "index.html": {
        before: "before-sha",
        after: "next-sha",
      },
    });
    assert.deepStrictEqual(receipt.acceptance, [{
      criterion: "The operation is completed.",
      status: "passed",
      evidence: "Confirmed by child run evidence and subtask verification rules.",
    }]);
  });

  test("fails a verify subtask when no verification tool ran", () => {
    const operation = createOperation("verify", "verify");
    const task = createTask(operation);
    const assessment = assessAgentSubtaskCompletion({
      task,
      operationsById: new Map([[operation.id, operation]]),
      result: createResult([]),
    });

    assert.strictEqual(assessment.status, "failed");
    assert.match(assessment.summary, /Expected verification evidence/);
    assert.deepStrictEqual(assessment.acceptance[0], {
      criterion: "The operation is completed.",
      status: "failed",
      evidence: assessment.summary,
    });
  });

  test("completes a verify subtask when verification evidence is present", () => {
    const operation = createOperation("verify", "verify");
    const task = createTask(operation);
    const result = createResult([], [createToolStep("git.diff", {
      diffRead: true,
    })]);
    result.workingSet.git.diffRead = true;
    const assessment = assessAgentSubtaskCompletion({
      task,
      operationsById: new Map([[operation.id, operation]]),
      result,
    });

    assert.strictEqual(assessment.status, "completed");
    assert.deepStrictEqual(assessment.issues, []);
  });
});

function createOperation(
  kind: "create" | "edit" | "verify",
  path: string,
): PlannedOperation {
  return {
    id: `op.01.${kind}`,
    kind,
    target: {
      path,
    },
    reason: `Test ${kind}`,
    source: {
      kind,
      path: kind === "verify" ? undefined : path,
      reason: `Test ${kind}`,
    },
  };
}

function createTask(operation: PlannedOperation): AgentSubtask {
  return {
    id: "task.01",
    title: "Create index.html",
    goal: "Create index.html",
    operationIds: [operation.id],
    primaryArtifacts: operation.target ? [operation.target] : [],
    writeSet: operation.target ? [operation.target.path] : [],
    dependencyIds: [],
    requiredContracts: [],
    exportedContracts: ["task.01.result"],
    acceptanceCriteria: ["The operation is completed."],
    allowedTools: ["workspace.planChanges", "workspace.createFile"],
    contextBudget: {
      contextWindow: 8_192,
      maxOutputTokens: 2_048,
    },
    maxSteps: 6,
    runtimeBudget: {
      maxModelTurns: 6,
      maxReadOps: 12,
      maxMutations: 3,
      maxVerificationCycles: 2,
      maxRecoveries: 1,
      maxRepeatedEquivalentActions: 2,
    },
    status: "ready",
  };
}

function createResult(
  files: AgentRunResult["workingSet"]["files"],
  steps: AgentStep[] = [],
): AgentRunResult {
  return {
    runId: "run",
    status: "completed",
    content: "done",
    steps,
    workingSet: {
      files,
      navBrainQueries: [],
      git: {
        statusRead: false,
        diffRead: false,
      },
      diagnostics: {
        read: false,
        count: 0,
      },
      commands: [],
    },
    undoPlan: [],
  };
}

function createReadStep(path: string, sha256: string): AgentStep {
  return createToolStep("workspace.readFile", {
    path,
    sha256,
  });
}

function createPatchStep(path: string): AgentStep {
  return createToolStep("workspace.applyPatch", {
    files: [path],
  }, {
    changes: [{
      path,
      expectedSha256: "before-sha",
      edits: [],
    }],
  });
}

function createToolStep(
  name: string,
  metadata: Record<string, unknown>,
  input: unknown = {},
): AgentStep {
  return {
    index: 1,
    decision: {
      type: "tool",
      name,
      input,
    },
    observation: {
      content: "ok",
      metadata,
    },
    startedAt: new Date(0).toISOString(),
    completedAt: new Date(0).toISOString(),
  };
}
