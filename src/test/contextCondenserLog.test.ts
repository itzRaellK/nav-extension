import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import {
  ContextCondenser,
  getContextCondenserInputBudget,
} from "../core/context/contextCondenser";
import {
  ContextCondenserAttemptRecord,
  ContextCondenserLog,
} from "../core/context/contextCondenserLog";
import { SecretStorage } from "../core/secretStorage";

suite("Context condenser budget and log", () => {
  test("fits the payload to a 4,096-token window instead of 30,000 chars", () => {
    const budget = getContextCondenserInputBudget(4_096, 512, 30_000);

    assert.strictEqual(budget, 5_094);
    assert.ok(budget / 1.6 + 512 + 400 <= 4_096);
  });

  test("grows with the window and never exceeds the configured maximum", () => {
    assert.strictEqual(getContextCondenserInputBudget(8_192, 512, 30_000), 11_648);
    assert.strictEqual(getContextCondenserInputBudget(12_288, 512, 30_000), 18_201);
    assert.strictEqual(getContextCondenserInputBudget(131_072, 512, 30_000), 30_000);
  });

  test("keeps the builder's payload floor for very small windows", () => {
    assert.strictEqual(getContextCondenserInputBudget(2_048, 512, 30_000), 4_000);
  });

  test("appends one JSON line per record and clips long output", async () => {
    const filePath = path.join(tempDirectory(), "diagnostics", "condenser.jsonl");
    const log = new ContextCondenserLog(filePath);

    log.append(record({ outcome: "skipped", reason: "disabled" }));
    log.append(record({ outcome: "condensed", output: "x".repeat(5_000) }));
    await log.flush();

    const lines = fs.readFileSync(filePath, "utf8").trim().split("\n")
      .map((line) => JSON.parse(line) as ContextCondenserAttemptRecord);
    assert.deepStrictEqual(lines.map((line) => line.outcome), [
      "skipped",
      "condensed",
    ]);
    assert.strictEqual(lines[1].output?.length, 4_000);
  });

  test("rotates the log once it passes 2 MB", async () => {
    const filePath = path.join(tempDirectory(), "condenser.jsonl");
    fs.writeFileSync(filePath, "x".repeat(2 * 1024 * 1024));
    const log = new ContextCondenserLog(filePath);

    log.append(record({ outcome: "skipped" }));
    await log.flush();

    assert.ok(fs.existsSync(`${filePath}.1`));
    assert.strictEqual(fs.readFileSync(filePath, "utf8").trim().split("\n").length, 1);
  });

  test("records a preparation that keeps the literal history", async () => {
    const records: ContextCondenserAttemptRecord[] = [];
    const condenser = new ContextCondenser(
      {} as SecretStorage,
      (entry) => records.push(entry),
    );

    const result = await condenser.prepare({
      messages: [{ role: "user", content: "hello" }],
      signal: new AbortController().signal,
    });

    assert.strictEqual(result.strategy, "literal");
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0].outcome, "skipped");
    assert.strictEqual(records[0].reason, result.reason);
  });
});

function record(
  overrides: Partial<ContextCondenserAttemptRecord>,
): ContextCondenserAttemptRecord {
  return {
    at: "2026-10-22T00:00:00.000Z",
    outcome: "skipped",
    reason: "literal-history-sufficient",
    ...overrides,
  };
}

function tempDirectory(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "nav-condenser-log-"));
}
