import * as assert from "assert";
import { extractWorkspaceDropValues } from "../ui/scripts/workspaceDrop";
import { renderChatInputScript } from "../ui/scripts/chatInputScript";
import * as vm from "vm";

suite("Workspace drag payloads", () => {
  const extract = (type: string, payload: string) => extractWorkspaceDropValues({ types: [type], getData: () => payload });
  test("accepts Explorer resource lists and Windows paths", () => {
    assert.deepStrictEqual(extract("ResourceURLs", '["file:///C:/repo/file.ts"]'), ["file:///C:/repo/file.ts"]);
    assert.deepStrictEqual(extract("CodeFiles", '["C:\\\\repo\\\\file.ts"]'), ["C:\\repo\\file.ts"]);
  });
  test("reconstructs serialized editor URIs without attaching selection metadata", () => {
    assert.deepStrictEqual(extract("CodeEditors", JSON.stringify([{ resource: { scheme: "file", path: "/C:/Produção/a #1.ts" }, options: { selection: { startLineNumber: 2 } } }])), ["file:///C%3A/Produ%C3%A7%C3%A3o/a%20%231.ts"]);
    assert.deepStrictEqual(extract("CodeEditors", JSON.stringify([{ resource: { scheme: "vscode-remote", authority: "ssh-remote+dev", path: "/repo/a.ts" } }])), ["vscode-remote://ssh-remote+dev/repo/a.ts"]);
  });
  test("ignores URI comments and ordinary text and deduplicates", () => {
    assert.deepStrictEqual(extract("text/uri-list", "# comment\r\nfile:///repo/a.ts\r\nfile:///repo/a.ts"), ["file:///repo/a.ts"]);
    assert.deepStrictEqual(extract("text/plain", "hello world"), []);
    assert.deepStrictEqual(extractWorkspaceDropValues(null), []);
  });
  test("works when serialized into the webview and the rendered script parses", () => {
    const browserFunction = vm.runInNewContext(`(${extractWorkspaceDropValues.toString()})`);
    assert.strictEqual(browserFunction({ types: ["text/plain"], getData: () => "/repo/a.ts" })[0], "/repo/a.ts");
    new vm.Script(renderChatInputScript().replace(/^\s*<script>/, "").replace(/<\/script>\s*$/, ""));
  });
});
