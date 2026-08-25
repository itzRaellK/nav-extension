import * as assert from "assert";
import { buildAgentDecisionMessages } from "../core/agent/jsonAgentTurnDriver";

suite("Agent tool shape cards", () => {
  test("adds concrete write tool shapes to the decision prompt", () => {
    const messages = buildAgentDecisionMessages({
      runId: "shape-card-test",
      goal: "Edit index.html.",
      tools: [
        {
          name: "workspace.applyPatch",
          description: "Patch files.",
          inputSchema: {
            type: "object",
            required: ["changes"],
            properties: {
              changes: { type: "array" },
            },
          },
          risk: "write",
        },
      ],
      steps: [],
    });
    const system = messages[0].content;

    assert.match(system, /Valid tool input shapes/);
    assert.match(system, /workspace\.applyPatch input/);
    assert.match(system, /changes and edits must always be arrays/);
  });
});
