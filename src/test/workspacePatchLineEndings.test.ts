import * as assert from "assert";
import { applyExactTextEdits } from "../core/agent/tools/workspaceWriteTools";

suite("Workspace patch line endings", () => {
  test("matches a multi-line edit against a CRLF file and keeps CRLF", () => {
    const after = applyExactTextEdits(
      "first\r\nsecond\r\nthird\r\n",
      [{ oldText: "first\nsecond", newText: "one\ntwo\nthree", replaceAll: false }],
      "a.md",
    );

    assert.strictEqual(after, "one\r\ntwo\r\nthree\r\nthird\r\n");
  });

  test("appends a line to a CRLF file without mixing endings", () => {
    const after = applyExactTextEdits(
      "last line\r\n",
      [{ oldText: "last line", newText: "last line\nnew line", replaceAll: false }],
      "a.md",
    );

    assert.strictEqual(after, "last line\r\nnew line\r\n");
  });

  test("accepts CRLF from the model on an LF file", () => {
    const after = applyExactTextEdits(
      "first\nsecond\n",
      [{ oldText: "first\r\nsecond", newText: "one\r\ntwo", replaceAll: false }],
      "a.md",
    );

    assert.strictEqual(after, "one\ntwo\n");
  });

  test("leaves an LF file as it was written", () => {
    const after = applyExactTextEdits(
      "first\nsecond\n",
      [{ oldText: "first\nsecond", newText: "one\ntwo", replaceAll: false }],
      "a.md",
    );

    assert.strictEqual(after, "one\ntwo\n");
  });

  test("still refuses text the file does not hold", () => {
    assert.throws(
      () => applyExactTextEdits(
        "first\r\n",
        [{ oldText: "absent\nline", newText: "x", replaceAll: false }],
        "a.md",
      ),
      /Exact text was not found/,
    );
  });
});
