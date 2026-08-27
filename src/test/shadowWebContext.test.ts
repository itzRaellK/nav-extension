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

    assert.ok(context?.includes("External documentation context fetched"));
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
});
