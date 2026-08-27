import * as assert from "assert";
import { createWebTools, WebToolsHost } from "../core/agent/tools/webTools";

suite("Agent web tools", () => {
  test("declares network tools as approval-gated execute tools", () => {
    const tools = createWebTools({ enabled: true });
    const names = tools.map((tool) => tool.name);

    assert.deepStrictEqual(names, ["web.search", "web.fetch"]);

    for (const tool of tools) {
      assert.strictEqual(tool.risk, "execute");
      assert.strictEqual(tool.approvalPolicy, "ask");
      assert.strictEqual(tool.effects?.network, true);
      assert.strictEqual(tool.observationKind, "web");
    }
  });

  test("keeps web access disabled by default", async () => {
    const [, fetchTool] = createWebTools({}, createFakeHost());

    const result = await assert.rejects(
      () => fetchTool.execute({ url: "https://example.com/docs" }, { runId: "run" }),
      /Web tools are disabled/,
    );

    assert.strictEqual(result, undefined);
  });

  test("requires approval before fetching a URL", async () => {
    let approvalTitle = "";
    let fetchedUrl = "";
    const host = createFakeHost({
      fetchText: async (url) => {
        fetchedUrl = url;

        return {
          url,
          finalUrl: url,
          contentType: "text/html",
          title: "Docs",
          text: "<html><title>Docs</title><body><h1>Hello</h1><script>bad()</script><p>World</p></body></html>",
        };
      },
    });
    const [, fetchTool] = createWebTools({ enabled: true }, host);
    const result = await fetchTool.execute(
      { url: "https://example.com/docs", maxChars: 1000 },
      {
        runId: "run",
        requestApproval: async (request) => {
          approvalTitle = request.title;
          return "approved";
        },
      },
    );

    assert.strictEqual(approvalTitle, "Allow web fetch");
    assert.strictEqual(fetchedUrl, "https://example.com/docs");
    assert.match(result.content, /Fetched: https:\/\/example\.com\/docs/);
    assert.match(result.content, /Title: Docs/);
    assert.match(result.content, /Hello/);
    assert.match(result.content, /World/);
    assert.doesNotMatch(result.content, /bad\(\)/);
  });

  test("does not call the host when approval is denied", async () => {
    let called = false;
    const host = createFakeHost({
      fetchText: async (url) => {
        called = true;
        return { url, text: "never" };
      },
    });
    const [, fetchTool] = createWebTools({ enabled: true }, host);

    await assert.rejects(
      () => fetchTool.execute(
        { url: "https://example.com/docs" },
        {
          runId: "run",
          requestApproval: async () => "denied",
        },
      ),
      /denied/,
    );
    assert.strictEqual(called, false);
  });

  test("blocks localhost and private URL targets", async () => {
    const [, fetchTool] = createWebTools({ enabled: true }, createFakeHost());

    await assert.rejects(
      () => fetchTool.execute(
        { url: "https://localhost/docs" },
        { runId: "run", requestApproval: async () => "approved" },
      ),
      /blocked by policy/,
    );
    await assert.rejects(
      () => fetchTool.execute(
        { url: "https://192.168.1.10/docs" },
        { runId: "run", requestApproval: async () => "approved" },
      ),
      /blocked by policy/,
    );
  });

  test("formats search results and passes optional site scope", async () => {
    let receivedSite: string | undefined;
    const host = createFakeHost({
      search: async (_query, options) => {
        receivedSite = options.site;

        return [
          {
            title: "React useId",
            url: "https://react.dev/reference/react/useId",
            snippet: "API reference",
          },
        ];
      },
    });
    const [searchTool] = createWebTools({ enabled: true }, host);
    const result = await searchTool.execute(
      { query: "React useId", site: "react.dev" },
      { runId: "run", requestApproval: async () => "approved" },
    );

    assert.strictEqual(receivedSite, "react.dev");
    assert.match(result.content, /Web search results for: React useId site:react\.dev/);
    assert.match(result.content, /React useId/);
    assert.match(result.content, /https:\/\/react\.dev\/reference\/react\/useId/);
  });
});

function createFakeHost(overrides: Partial<WebToolsHost> = {}): WebToolsHost {
  return {
    search: async () => [],
    fetchText: async (url) => ({ url, text: "" }),
    ...overrides,
  };
}
