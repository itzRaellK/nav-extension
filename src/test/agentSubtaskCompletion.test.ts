import * as assert from "assert";
import {
  assessAgentSubtaskCompletion,
  buildAgentSubtaskReceipt,
} from "../core/agent/agentSubtaskCompletion";
import {
  AgentSubtask,
  PlannedOperation,
} from "../core/agent/agentSubtasks";
import { AgentRunResult, AgentStep, AgentWorkingSetCommand } from "../core/agent/agentTypes";

suite("agentSubtaskCompletion", () => {
  test("keeps declared subtask issues despite successful writes and verification", () => {
    const operation = createOperation("edit", "src/app.js");
    const task = createTask(operation);
    const result = createResult([{ path: "src/app.js", operation: "modified" }]);
    const declaration = { type: "final" as const, content: "The edit duplicated textContent.", unresolvedIssues: ["Remove the duplicate textContent assignment."] };
    result.steps.at(-1)!.decision = declaration;
    const assessment = assessAgentSubtaskCompletion({
      task, operationsById: new Map([[operation.id, operation]]), result,
      verification: { runId: "run", status: "passed", steps: [], summary: "Diagnostics passed." },
    });
    const receipt = buildAgentSubtaskReceipt({ task, result, assessment });
    assert.strictEqual(receipt.status, "failed");
    assert.deepStrictEqual(receipt.unresolvedIssues, declaration.unresolvedIssues);
    assert.deepStrictEqual(receipt.exportedContracts, []);
    assert.ok(receipt.acceptance.every(item => item.status === "failed"));
    assert.strictEqual(receipt.changedFiles[0].path, "src/app.js");
  });

  test("requires an explicit subtask issue report instead of treating prose as no issues", () => {
    const operation = createOperation("edit", "src/app.js");
    const result = createResult([{ path: "src/app.js", operation: "modified" }]);
    result.steps.at(-1)!.decision = { type: "final", content: "Unresolved issues: the applied edit did not achieve the goal; it duplicated the assignment." };
    const assessment = assessAgentSubtaskCompletion({ task: createTask(operation), operationsById: new Map([[operation.id, operation]]), result });
    assert.strictEqual(assessment.status, "failed");
    assert.match(assessment.summary, /unresolvedIssues/);
  });

  test("only a valid latest subtask report can clear earlier declared issues", () => {
    const operation = createOperation("edit", "src/app.js");
    const result = createResult([{ path: "src/app.js", operation: "modified" }]);
    const pending = { type: "final" as const, content: "Still duplicated.", unresolvedIssues: ["Duplicate assignment remains."] };
    result.steps.unshift({ ...result.steps[0], decision: pending });
    const assess = () => assessAgentSubtaskCompletion({ task: createTask(operation), operationsById: new Map([[operation.id, operation]]), result });
    assert.strictEqual(assess().status, "completed");
    result.steps.at(-1)!.decision = { type: "final", content: "Correction finished." };
    assert.strictEqual(assess().status, "failed");
    assert.ok(assess().issues.includes("Duplicate assignment remains."));
  });

  test("recognizes the landing syntax check stored as executable and arguments", () => {
    const assessment = assessCommand("node --check script.js", [{
      tool: "terminal.run",
      command: "node",
      args: ["--check", "script.js"],
      exitCode: 0,
      timedOut: false,
    }]);

    assert.strictEqual(assessment.status, "completed", assessment.summary);
  });

  test("normalizes plan whitespace and quotes while preserving argument boundaries", () => {
    for (const planned of ['  node   --check "my script.js"  ', "node --check 'my script.js'"]) {
      const assessment = assessCommand(planned, [{
        tool: "terminal.run", command: "node", args: ["--check", "my script.js"], exitCode: 0,
      }]);
      assert.strictEqual(assessment.status, "completed", assessment.summary);
    }

    const assessment = assessCommand('node --check "my script.js"', [{
      tool: "terminal.run", command: "node", args: ["--check", "my", "script.js"], exitCode: 0,
    }]);
    assert.strictEqual(assessment.status, "failed");
  });

  test("preserves literal paths, escaped quotes and empty arguments", () => {
    const cases = [
      { planned: 'node --check "C:\\My Files\\script.js"', command: "node", args: ["--check", "C:\\My Files\\script.js"] },
      { planned: '"C:\\Program Files\\nodejs\\node.exe" --check script.js', command: "C:\\Program Files\\nodejs\\node.exe", args: ["--check", "script.js"] },
      { planned: 'node -e "console.log(\\"ok\\")"', command: "node", args: ["-e", 'console.log("ok")'] },
      { planned: 'node script.js ""', command: "node", args: ["script.js", ""] },
    ];
    for (const { planned, command, args } of cases) {
      const assessment = assessCommand(planned, [{ tool: "terminal.run", command, args, exitCode: 0 }]);
      assert.strictEqual(assessment.status, "completed", assessment.summary);
    }
    assert.strictEqual(assessCommand('node script.js ""', [{
      tool: "terminal.run", command: "node", args: ["script.js"], exitCode: 0,
    }]).status, "failed");
  });

  test("rejects missing commands and different executables, arguments or argument case", () => {
    const mismatches: AgentWorkingSetCommand[][] = [
      [],
      [{ tool: "terminal.run", command: "other-node", args: ["--check", "script.js"], exitCode: 0 }],
      [{ tool: "terminal.run", command: "node", args: ["--check", "other.js"], exitCode: 0 }],
      [{ tool: "terminal.run", command: "node", args: ["--check", "SCRIPT.js"], exitCode: 0 }],
      [{ tool: "terminal.run", command: "node", args: ["script.js"], exitCode: 0 }],
      [{ tool: "terminal.run", command: "node", args: ["script.js", "--check"], exitCode: 0 }],
      [{ tool: "terminal.run", command: "node", args: ["--check", "script.js", "extra"], exitCode: 0 }],
      [{ tool: "terminal.run", command: "node", exitCode: 0 }],
    ];
    for (const commands of mismatches) {
      assert.strictEqual(assessCommand("node --check script.js", commands).status, "failed", JSON.stringify(commands));
    }
  });

  test("rejects malformed plans and shell expressions instead of partially matching", () => {
    for (const planned of ['node --check "script.js', 'node --check script.js && echo ok', 'node --check script.js | other']) {
      assert.strictEqual(assessCommand(planned, [{
        tool: "terminal.run", command: "node", args: ["--check", "script.js"], exitCode: 0,
      }]).status, "failed");
    }
  });

  test("requires an explicit successful exit and rejects timeouts even with exit zero", () => {
    for (const outcome of [
      { exitCode: 1, timedOut: false },
      { exitCode: null, timedOut: false },
      { exitCode: undefined, timedOut: false },
      { exitCode: 0, timedOut: true },
    ]) {
      const assessment = assessCommand("node", [{ tool: "terminal.run", command: "node", ...outcome }]);
      assert.strictEqual(assessment.status, "failed", JSON.stringify(outcome));
    }
  });

  test("uses the latest matching attempt after corrections without hiding a later failure", () => {
    const failed: AgentWorkingSetCommand = { tool: "terminal.run", command: "node", args: ["--check", "script.js"], exitCode: 1 };
    const succeeded = { ...failed, exitCode: 0 };
    const unrelated = { ...succeeded, args: ["--check", "other.js"] };
    assert.strictEqual(assessCommand("node --check script.js", [failed, succeeded, unrelated]).status, "completed");
    assert.strictEqual(assessCommand("node --check script.js", [succeeded, failed, unrelated]).status, "failed");
  });

  test("preserves tests.run script evidence and requires successful execution", () => {
    assert.strictEqual(assessCommand("test:smoke", [{
      tool: "tests.run", script: "test:smoke", exitCode: 0,
    }]).status, "completed");
    for (const command of [
      { tool: "tests.run" as const, script: "test:other", exitCode: 0 },
      { tool: "tests.run" as const, script: "test:smoke", exitCode: 1 },
      { tool: "tests.run" as const, script: "test:smoke", exitCode: null },
      { tool: "tests.run" as const, script: "test:smoke", exitCode: 0, timedOut: true },
    ]) {
      assert.strictEqual(assessCommand("test:smoke", [command]).status, "failed");
    }
  });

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

function assessCommand(command: string, commands: AgentWorkingSetCommand[]) {
  const operation: PlannedOperation = {
    id: "op.command", kind: "command", command, reason: "Validate syntax",
    source: { kind: "command", command, reason: "Validate syntax" },
  };
  const result = createResult([]);
  result.workingSet.commands = commands;
  return assessAgentSubtaskCompletion({
    task: { ...createTask(operation), allowedTools: ["terminal.run"] },
    operationsById: new Map([[operation.id, operation]]),
    result,
  });
}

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
  const final = { type: "final" as const, content: "done", unresolvedIssues: [] };
  return {
    runId: "run",
    status: "completed",
    content: "done",
    steps: [...steps, { index: steps.length, decision: final, startedAt: new Date(0).toISOString(), completedAt: new Date(0).toISOString() }],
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
