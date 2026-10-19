import * as assert from "assert";
import {
  createShadowWebContext,
  getKnownDocumentationTargets,
  shouldRequestExternalDocumentation,
} from "../core/shadow/shadowWebContext";
import type { WebToolsHost } from "../core/agent/tools/webTools";

suite("Shadow web documentation context", () => {
  test("detects explicit documentation requests", () => {
    assert.strictEqual(
      shouldRequestExternalDocumentation(
        "Use shadow. Busque a documentacao atual do Next.js.",
      ),
      true,
    );
    assert.strictEqual(
      shouldRequestExternalDocumentation("Crie um botao simples."),
      false,
    );
  });

  test("maps React and Next documentation targets", () => {
    const targets = getKnownDocumentationTargets(
      "Busque docs atuais de useId e use client no Next/React.",
    );

    assert.deepStrictEqual(targets.map((target) => target.url), [
      "https://react.dev/reference/react/useId",
      "https://nextjs.org/docs/app/api-reference/directives/use-client",
    ]);
  });

  test("fetches known documentation before Shadow generation", async () => {
    const fetchedUrls: string[] = [];
    const host: WebToolsHost = {
      search: async () => [],
      fetchText: async (url) => {
        fetchedUrls.push(url);
        return {
          url,
          finalUrl: url,
          contentType: "text/html",
          text: `<html><head><title>${url}</title></head><body><main>Current docs for ${url}</main></body></html>`,
        };
      },
    };
    const approvals: string[] = [];

    const context = await createShadowWebContext({
      goal:
        "Use shadow. Busque a documentacao atual do Next.js sobre useId/use client.",
      policy: {
        enabled: true,
        allowedHosts: ["react.dev", "nextjs.org"],
        blockedHosts: [],
        timeoutMs: 1_000,
        maxResponseBytes: 20_000,
        maxObservationChars: 4_000,
        maxSearchResults: 5,
      },
      runId: "shadow-docs-test",
      host,
      requestApproval: async (prompt) => {
        approvals.push(prompt.description);
        return "approved";
      },
    });

    assert.ok(context?.includes("2 page(s) fetched"));
    assert.ok(context?.includes("https://react.dev/reference/react/useId"));
    assert.ok(context?.includes("https://nextjs.org/docs/app/api-reference/directives/use-client"));
    assert.deepStrictEqual(fetchedUrls, [
      "https://react.dev/reference/react/useId",
      "https://nextjs.org/docs/app/api-reference/directives/use-client",
    ]);
    assert.strictEqual(approvals.length, 2);
  });

  test("does not pretend to fetch when web tools are disabled", async () => {
    const context = await createShadowWebContext({
      goal: "Busque a documentacao atual do React.",
      policy: { enabled: false },
      runId: "shadow-docs-disabled-test",
    });

    assert.match(context ?? "", /web tools are disabled/i);
  });

  test("detects version-sensitive requests and respects explicit offline scope", () => {
    assert.strictEqual(shouldRequestExternalDocumentation("Character C++ Unreal Engine 5.6"), true);
    assert.strictEqual(shouldRequestExternalDocumentation("Transação no PostgreSQL 17.2"), true);
    assert.strictEqual(shouldRequestExternalDocumentation("Unreal Engine 5.6, sem internet"), false);
    assert.deepStrictEqual(getKnownDocumentationTargets("React 19.1"), []);
    assert.strictEqual(getKnownDocumentationTargets("Consulte https://example.com/api.")[0]?.url, "https://example.com/api");
    assert.strictEqual(getKnownDocumentationTargets("Docs React")[0]?.url, "https://react.dev/learn");
  });

  test("fetches discovered official pages and preserves version in the search", async () => {
    const fetched: string[] = [];
    let searches = 0;
    const host: WebToolsHost = {
      search: async (query, options) => {
        searches++;
        assert.match(query, /5.6/);
        assert.strictEqual(options.site, "dev.epicgames.com");
        return [
          { title: "Reference", url: "https://dev.epicgames.com/docs/5.6" },
          { title: "Unrelated", url: "https://other.example/docs" },
        ];
      },
      fetchText: async (url) => {
        fetched.push(url);
        return { url, text: "<main>Observed reference version 5.6</main>" };
      },
    };
    const context = await createShadowWebContext({ goal: "Character Unreal Engine 5.6", policy: { enabled: true }, host, runId: "versioned", requestApproval: async () => "approved" });
    assert.strictEqual(searches, 1);
    assert.deepStrictEqual(fetched, ["https://dev.epicgames.com/docs/5.6"]);
    assert.match(context!, /1 page\(s\) fetched/);
    assert.match(context!, /Observed reference version 5.6/);
    assert.match(context!, /Search results identify candidates/);
  });

  test("retains failure evidence when known sources fail and uses bounded discovery fallback", async () => {
    let searches = 0;
    const context = await createShadowWebContext({
      goal: "Consulte docs de React useId", policy: { enabled: true }, runId: "failed-docs",
      host: { search: async () => { searches++; return []; }, fetchText: async () => { throw new Error("Source unavailable"); } },
      requestApproval: async () => "approved",
    });
    assert.strictEqual(searches, 1);
    assert.match(context!, /0 page\(s\) fetched/);
    assert.match(context!, /Source unavailable/);
  });

  test("keeps approvals and cancellation in the documentation path", async () => {
    let networkCalls = 0;
    const host: WebToolsHost = {
      search: async () => { networkCalls++; return []; },
      fetchText: async (url) => { networkCalls++; return { url, text: "text" }; },
    };
    const denied = await createShadowWebContext({ goal: "Docs React", policy: { enabled: true }, runId: "denied", host, requestApproval: async () => "denied" });
    assert.strictEqual(networkCalls, 0);
    assert.match(denied!, /0 page\(s\) fetched/);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(createShadowWebContext({ goal: "Python 3.13", policy: { enabled: true }, runId: "canceled", host, signal: controller.signal }), /abort/i);
    assert.strictEqual(networkCalls, 0);
  });
});
