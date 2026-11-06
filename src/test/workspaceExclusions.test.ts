import * as assert from "assert";
import { AgentTurnRequest } from "../core/agent/agentTypes";
import { buildAgentDecisionMessages } from "../core/agent/jsonAgentTurnDriver";
import { buildNativeAgentMessages } from "../core/agent/nativeAgentTurnDriver";
import { validateWorkspaceRelativePath } from "../core/agent/tools/workspaceReadTools";
import { createTerminalTools } from "../core/agent/tools/terminalTools";
import { AgentTool, AgentToolContext } from "../core/agent/agentTypes";
import {
  isNavBrainIndexablePath,
  NAV_BRAIN_EXCLUDE_PATTERN,
} from "../core/navBrain/navBrainIndexer";
import {
  isNavPrivatePath,
  mentionsNavPrivateDirectory,
  NAV_PRIVATE_DIRECTORY,
  NAV_PRIVATE_FOLDER_GUIDANCE,
  WORKSPACE_EXCLUDE_PATTERN,
} from "../core/workspaceExclusions";

suite("Nav private folder", () => {
  test("is excluded from every workspace scan", () => {
    assert.ok(WORKSPACE_EXCLUDE_PATTERN.includes(NAV_PRIVATE_DIRECTORY));
    assert.ok(NAV_BRAIN_EXCLUDE_PATTERN.includes(NAV_PRIVATE_DIRECTORY));
    assert.strictEqual(isNavBrainIndexablePath("nav.tmp/a.jsonl"), false);
  });

  test("recognizes the folder at any depth and on any path style", () => {
    assert.ok(isNavPrivatePath("nav.tmp/a.jsonl"));
    assert.ok(isNavPrivatePath("project/NAV.TMP/a.jsonl"));
    assert.ok(isNavPrivatePath("project\\nav.tmp\\a.jsonl"));
    assert.strictEqual(isNavPrivatePath("src/nav.tmp.ts"), false);
  });

  test("agent paths cannot reach it", () => {
    assert.throws(
      () => validateWorkspaceRelativePath("nav.tmp/a.jsonl"),
      /private/,
    );
    assert.strictEqual(validateWorkspaceRelativePath("src/a.ts"), "src/a.ts");
  });

  test("finds the folder inside a command without matching similar names", () => {
    assert.ok(mentionsNavPrivateDirectory("cat ./nav.tmp/a.jsonl"));
    assert.ok(mentionsNavPrivateDirectory('type "NAV.TMP\\a"'));
    assert.strictEqual(mentionsNavPrivateDirectory("cat my-nav.tmp.log"), false);
  });

  test("every agent prompt with tools explains the folder", () => {
    const request = {
      runId: "run",
      goal: "Fix the invoice",
      tools: [],
      steps: [],
    } as unknown as AgentTurnRequest;

    for (const messages of [
      buildNativeAgentMessages(request),
      buildAgentDecisionMessages(request),
    ]) {
      assert.ok(messages[0].content.includes(NAV_PRIVATE_FOLDER_GUIDANCE));
    }
    assert.match(NAV_PRIVATE_FOLDER_GUIDANCE, /nav.tmp/);
    assert.match(NAV_PRIVATE_FOLDER_GUIDANCE, /grep or cat/);
  });

  test("the terminal refuses a command that names it", async () => {
    let ran = false;
    const [tool] = createTerminalTools(
      {
        run: async () => {
          ran = true;
          return {} as never;
        },
      } as never,
      {
        autoApproveTerminalCommands: ["cat"],
        requireApprovalForUnlistedCommands: false,
      } as never,
    ) as [AgentTool];

    const result = await tool.execute(
      { command: "cat", args: ["nav.tmp/a.jsonl"] },
      {} as AgentToolContext,
    );

    assert.strictEqual(result.isError, true);
    assert.match(result.content, /Access denied/);
    assert.strictEqual(ran, false);
  });
});
