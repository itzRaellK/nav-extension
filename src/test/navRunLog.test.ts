import * as assert from "assert";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import {
  buildNavRunRecord,
  formatNavRunReport,
  NavRunLog,
  NavRunRecordInput,
} from "../core/agent/navRunLog";
import { AgentRunHistorySnapshot } from "../core/agent/agentRunHistory";

const BASE: NavRunRecordInput = {
  runId: "run-1",
  workspace: "nextadv",
  content: "Fix   the\ninvoice total",
  mode: "agent",
  workflow: "agent",
  status: "completed",
  provider: "deepseek",
  model: "deepseek-v4-flash",
  startedAtMs: 1_000,
  nowMs: 91_000,
};

function history(): AgentRunHistorySnapshot {
  return {
    files: [
      { path: "src/read.ts", operation: "read" },
      { path: "src/edit.ts", operation: "modified" },
    ],
    tools: [
      { index: 0, name: "workspace.readFile", input: {}, status: "completed", content: "SECRET FILE BODY" },
      { index: 1, name: "workspace.applyPatch", input: {}, status: "failed", content: "ERR_STALE:\n sha mismatch" },
    ],
  } as unknown as AgentRunHistorySnapshot;
}

suite("Nav run log", () => {
  test("keeps failures and changed files without file contents", () => {
    const record = buildNavRunRecord({ ...BASE, history: history() });

    assert.strictEqual(record.goal, "Fix the invoice total");
    assert.strictEqual(record.durationMs, 90_000);
    assert.deepStrictEqual(record.changedFiles, ["src/edit.ts"]);
    assert.deepStrictEqual(record.failedTools, [
      { name: "workspace.applyPatch", error: "ERR_STALE: sha mismatch" },
    ]);
    assert.doesNotMatch(JSON.stringify(record), /SECRET FILE BODY/);
  });

  test("does not report a user cancellation as a failure", () => {
    const record = buildNavRunRecord({
      ...BASE,
      status: "canceled",
      errorMessage: "Request canceled.",
    });

    assert.strictEqual(record.failure, undefined);
  });

  test("records provider failures on runs without an agent", () => {
    const record = buildNavRunRecord({
      ...BASE,
      workflow: "chat",
      status: "failed",
      failure: {
        source: "provider",
        message: "Rate limited",
        providerCategory: "rate_limit",
        statusCode: 429,
      },
    });

    assert.deepStrictEqual(record.failure, {
      source: "provider",
      category: "rate_limit",
      statusCode: 429,
      message: "Rate limited",
    });
  });

  test("summarizes models, failures and tool errors", () => {
    const report = formatNavRunReport([
      buildNavRunRecord({ ...BASE, history: history() }),
      buildNavRunRecord({
        ...BASE,
        status: "failed",
        model: "glm-5.3-flash",
        errorMessage: "Timed out",
      }),
    ], "agent-runs.jsonl");

    assert.match(report, /Runs: 2\. Completed: 1\. Failed: 1\. Canceled: 0\./);
    assert.match(report, /- deepseek-v4-flash: 1 runs, 0 failed, median 1m30s/);
    assert.match(report, /1x Timed out/);
    assert.match(report, /1x workspace\.applyPatch: ERR_STALE/);
    assert.match(report, /completed \[nextadv\] "Fix the invoice total"/);
  });

  test("explains an empty log", () => {
    assert.match(formatNavRunReport([], "x"), /No runs recorded yet/);
  });

  test("reads rotated records first and skips broken lines", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "nav-run-log-"));
    const file = path.join(directory, "nested", "agent-runs.jsonl");
    const log = new NavRunLog(file);

    try {
      log.append(buildNavRunRecord({ ...BASE, runId: "current" }));
      await log.flush();
      await fs.appendFile(file, "{broken\n");
      await fs.writeFile(
        `${file}.1`,
        `${JSON.stringify(buildNavRunRecord({ ...BASE, runId: "old" }))}\n`,
      );

      assert.deepStrictEqual(
        (await log.read()).map((record) => record.runId),
        ["old", "current"],
      );
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});
