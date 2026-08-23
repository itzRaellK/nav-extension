import * as assert from "assert";
import {
  BrowserPreviewHost,
  createBrowserTools,
} from "../core/agent/tools/browserTools";

suite("Agent browser tools", () => {
  test("checks local assets and opens an HTML preview", async () => {
    const opened: string[] = [];
    const host = createHost(
      new Map([
        ["index.html", '<!doctype html><link href="styles.css" rel="stylesheet"><script src="script.js"></script>'],
        ["styles.css", "body { margin: 0; }"],
        ["script.js", "console.log('ok');"],
      ]),
      opened,
    );
    const [tool] = createBrowserTools(host);
    const result = await tool.execute(
      {
        path: "index.html",
        open: true,
      },
      { runId: "preview" },
    );

    assert.strictEqual(result.isError, undefined);
    assert.deepStrictEqual(opened, ["index.html"]);
    assert.strictEqual(result.metadata?.assetCount, 2);
    assert.deepStrictEqual(result.metadata?.missingAssets, []);
    assert.match(result.content, /No missing local assets/);
  });

  test("marks preview as failed when a local asset is missing", async () => {
    const [tool] = createBrowserTools(
      createHost(
        new Map([
          ["public/index.html", '<link href="./styles.css" rel="stylesheet"><img src="../missing.png">'],
          ["public/styles.css", "body {}"],
        ]),
      ),
    );
    const result = await tool.execute(
      {
        path: "public/index.html",
        open: false,
      },
      { runId: "preview" },
    );

    assert.strictEqual(result.isError, true);
    assert.deepStrictEqual(result.metadata?.missingAssets, ["missing.png"]);
    assert.match(result.content, /Missing local asset/);
  });

  test("requires an HTML entry point", async () => {
    const [tool] = createBrowserTools(createHost(new Map()));

    await assert.rejects(
      () => tool.execute({ path: "styles.css" }, { runId: "preview" }),
      /requires an \.html or \.htm file/,
    );
  });
});

function createHost(
  files: Map<string, string>,
  opened: string[] = [],
): BrowserPreviewHost {
  return {
    readFile: async (filePath) => {
      const text = files.get(filePath);

      if (text === undefined) {
        throw new Error(`Missing file: ${filePath}`);
      }

      return {
        displayPath: filePath,
        text,
      };
    },
    fileExists: async (filePath) => files.has(filePath),
    openHtmlPreview: async ({ path }) => {
      opened.push(path);
    },
  };
}
