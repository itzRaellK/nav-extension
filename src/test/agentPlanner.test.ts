import * as assert from "assert";
import {
  buildAgentPlannerMessages,
  buildFallbackAgentPlan,
  formatAgentPlanForContext,
  parseAgentPlan,
} from "../core/agent/agentPlanner";

suite("Agent planner", () => {
  test("builds planner messages with goal and autonomy", () => {
    const messages = buildAgentPlannerMessages({
      goal: "Create a landing page",
      context: "Existing docs",
      autonomy: "ask",
    });

    assert.strictEqual(messages.length, 2);
    assert.strictEqual(messages[0].role, "system");
    assert.match(messages[0].content, /Return only valid JSON/);
    assert.match(messages[0].content, /artifactScope/);
    assert.match(messages[0].content, /Current date: \d{4}-\d{2}-\d{2}\./);
    assert.match(messages[1].content, /Autonomy preset: ask/);
    assert.match(messages[1].content, /Create a landing page/);
    assert.match(messages[1].content, /Existing docs/);
  });

  test("parses fenced planner JSON", () => {
    const plan = parseAgentPlan(`\`\`\`json
{
  "summary": "Create files and verify them.",
  "steps": ["Inspect repo", "Create HTML/CSS/JS"],
  "risks": ["Missing assets"],
  "verification": ["Run preview"],
  "artifactScope": {"mode": "single", "paths": ["index.html"]}
}
\`\`\``);

    assert.strictEqual(plan.summary, "Create files and verify them.");
    assert.deepStrictEqual(plan.steps, ["Inspect repo", "Create HTML/CSS/JS"]);
    assert.deepStrictEqual(plan.risks, ["Missing assets"]);
    assert.deepStrictEqual(plan.verification, ["Run preview"]);
    assert.deepStrictEqual(plan.artifactScope, {
      mode: "single",
      paths: ["index.html"],
    });
  });

  test("rejects planner output without steps", () => {
    assert.throws(
      () => parseAgentPlan('{"summary":"No steps","steps":[]}'),
      /omitted steps/,
    );
  });

  test("formats fallback plan for runtime context", () => {
    const plan = buildFallbackAgentPlan("Update docs", "bad json");
    const context = formatAgentPlanForContext(plan);

    assert.match(context, /Structured agent plan/);
    assert.match(context, /Artifact scope: unknown/);
    assert.match(context, /Planner fallback: bad json/);
    assert.match(context, /Follow this plan/);
  });
});
