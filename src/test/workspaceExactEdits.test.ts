import * as assert from "assert";

import { applyExactTextEdits } from "../core/agent/tools/workspaceWriteTools";

suite("Workspace exact text edits", () => {
  test("writes dollar sequences in newText literally", () => {
    const before = "export function formatPrice(cents) {\n  return `$${cents / 100}`;\n}\n";

    const after = applyExactTextEdits(
      before,
      [{
        oldText: "  return `$${cents / 100}`;",
        newText: "  return `$${(cents / 100).toFixed(2)}`;",
        replaceAll: false,
      }],
      "src/priceFormat.mjs",
    );

    assert.strictEqual(
      after,
      "export function formatPrice(cents) {\n  return `$${(cents / 100).toFixed(2)}`;\n}\n",
    );
  });

  test("does not expand any replacement pattern", () => {
    for (const newText of ["$$", "$&", "$`", "$'", "$1", "price: $$5 and $& and $1"]) {
      assert.strictEqual(
        applyExactTextEdits("a TARGET b", [{ oldText: "TARGET", newText, replaceAll: false }], "f.txt"),
        `a ${newText} b`,
        newText,
      );
    }
  });

  test("keeps dollar sequences literal with replaceAll too", () => {
    assert.strictEqual(
      applyExactTextEdits(
        "x X x X",
        [{ oldText: "X", newText: "$$", replaceAll: true }],
        "f.txt",
      ),
      "x $$ x $$",
    );
  });

  test("a correct patch on a dollar-heavy file is not reported as no change", () => {
    const corrupted = "  return `${(cents / 100).toFixed(2)}`;";

    const after = applyExactTextEdits(
      corrupted,
      [{
        oldText: corrupted,
        newText: "  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;",
        replaceAll: false,
      }],
      "src/priceFormat.mjs",
    );

    assert.notStrictEqual(after, corrupted);
    assert.ok(after.includes("$${(Math.abs(cents)"));
  });
});
