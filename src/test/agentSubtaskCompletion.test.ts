import * as assert from "assert";
import {
  assessAgentSubtaskCompletion,
  buildAgentSubtaskReceipt,
} from "../core/agent/agentSubtaskCompletion";
import {
  AgentSubtask,
  PlannedOperation,
} from "../core/agent/agentSubtasks";
import { AgentRunResult } from "../core/agent/agentTypes";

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
    const operation = createOperation("create", "index.html");
    const task = createTask(operation);
    const result = createResult([{
      path: "index.html",
      operation: "created",
      sha256: "next-sha",
    }]);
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
  });
});

function createOperation(
  kind: "create" | "edit",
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
      path,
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
    dependencyIds: [],
    requiredContracts: [],
    exportedContracts: ["task.01.result"],
    acceptanceCriteria: [],
    allowedTools: ["workspace.planChanges", "workspace.createFile"],
    contextBudget: {
      contextWindow: 8_192,
      maxOutputTokens: 2_048,
    },
    maxSteps: 6,
    status: "ready",
  };
}

function createResult(files: AgentRunResult["workingSet"]["files"]): AgentRunResult {
  return {
    runId: "run",
    status: "completed",
    content: "done",
    steps: [],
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
