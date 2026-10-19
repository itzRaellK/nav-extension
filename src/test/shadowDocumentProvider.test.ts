import * as assert from "assert";
import { ShadowDocumentProvider } from "../core/shadow/shadowDocumentProvider";

suite("Shadow virtual study documents", () => {
  test("opens only the supplied artifacts with their inline explanations", () => {
    const provider = new ShadowDocumentProvider();
    try {
      const documents = provider.updateDraft({
        summary: "Estudo",
        guidance: [],
        files: [
          { path: "Source/Player.h", content: "class Player;" },
          { path: "Source/Player.cpp", content: "// implementação" },
        ],
      });
      assert.strictEqual(documents.length, 2);
      assert.ok(documents.every(({ uri }) => uri.scheme === "nav-shadow"));
      assert.match(documents[0]!.uri.path, /Player.h$/);
      assert.match(documents[1]!.uri.path, /Player.cpp$/);
      assert.strictEqual(provider.provideTextDocumentContent(documents[1]!.uri), "// implementação\n");
    } finally { provider.dispose(); }
  });

  test("updates current content and invalidates all obsolete tabs after a new run", () => {
    const provider = new ShadowDocumentProvider();
    const changed: string[] = [];
    const subscription = provider.onDidChange((uri) => changed.push(uri.toString()));
    try {
      const first = provider.updateDraft({ summary: "Primeiro", guidance: [], files: [{ path: "a.sql", content: "SELECT 1;" }, { path: "b.sql", content: "SELECT 2;" }] });
      const next = provider.updateDraft({ summary: "Segundo", guidance: [], files: [{ path: "a.sql", content: "SELECT 3;" }] });
      assert.strictEqual(first[0]!.uri.toString(), next[0]!.uri.toString());
      assert.match(provider.provideTextDocumentContent(first[0]!.uri), /SELECT 3/);
      assert.match(provider.provideTextDocumentContent(first[1]!.uri), /no longer available/);
      assert.ok(changed.includes(first[1]!.uri.toString()));
    } finally { subscription.dispose(); provider.dispose(); }
  });

  test("preserves Markdown when it is an actual requested artifact", () => {
    const provider = new ShadowDocumentProvider();
    try {
      const documents = provider.updateDraft({ summary: "README solicitado", guidance: [], files: [{ path: "README.md", content: "# Projeto\n\nComo executar." }] });
      assert.strictEqual(documents.length, 1);
      assert.strictEqual(provider.provideTextDocumentContent(documents[0]!.uri), "# Projeto\n\nComo executar.\n");
    } finally { provider.dispose(); }
  });
});
