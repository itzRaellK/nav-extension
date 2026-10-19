import * as assert from "assert";
import { AIProvider } from "../providers/aiProvider";
import { createShadowCodeDraft, createShadowRequestContract, parseShadowCodeDraft, formatShadowRepairFailure } from "../core/shadow/shadowRunner";
import { createAIProviderError } from "../providers/aiProvider";
import { assessShadowCodeDraft, formatShadowResponse, resolveShadowTeachingDepth } from "../core/shadow/shadowTutor";

function lesson(files: Array<[string, string]>, pending?: string): string {
  return [
    "## Summary\nUnidade de estudo.",
    pending ? `## Pending\n${pending}` : "",
    "## Files",
    ...files.map(([path, content]) => `\`\`\` file=${path}\n${content}\n\`\`\``),
  ].join("\n\n");
}

suite("Shadow tutor study units", () => {
  test("accepts commented code without a separate lesson or an auxiliary checklist", async () => {
    let calls = 0;
    const progress: string[] = [];
    const provider: AIProvider = { chat: async () => {
      calls++;
      return { content: lesson([["A.h", "// Declares the movement entry point.\nclass A { void Move(); };"], ["A.cpp", "// Uses the requested direction to update movement.\nvoid A::Move() {}"]])
        .replace("## Files", "## Guidance\n- Configure input assets in the editor.\n\n## Files") };
    } };
    const draft = await createShadowCodeDraft(provider, { goal: "Movement study", recentMessages: [], onProgress: (stage) => { progress.push(stage); } });
    assert.strictEqual(calls, 1);
    assert.deepStrictEqual(progress, ["generating"]);
    assert.strictEqual(draft.assessment?.status, "study_draft");
    assert.deepStrictEqual(draft.files.map((file) => file.path), ["A.h", "A.cpp"]);
    assert.match(formatShadowResponse(draft, 1), /Configure input assets/);
    assert.doesNotMatch(formatShadowResponse(draft, 1), /guia de estudo|Exercises|Coverage/);
  });

  test("explains repair failure categories without leaking provider response details", () => {
    assert.match(formatShadowRepairFailure(createAIProviderError({ category: "timeout", message: "private body" })), /tempo limite/);
    assert.match(formatShadowRepairFailure(new SyntaxError("private body")), /formato inválido/);
    assert.doesNotMatch(formatShadowRepairFailure(new Error("private body")), /private body/);
  });
  test("preserves C++ companion files and their inline explanations", () => {
    const text = lesson([
      ["Source/RogueCharacter.h", "// Declares movement responsibilities.\nclass RogueCharacter { void Move(); };"],
      ["Source/RogueCharacter.cpp", "// Applies movement input; returns no value.\nvoid RogueCharacter::Move() {}"],
    ]);
    const draft = parseShadowCodeDraft(text);
    assert.deepStrictEqual(draft.files.map((file) => file.path), ["Source/RogueCharacter.h", "Source/RogueCharacter.cpp"]);
    assert.match(draft.files[1]!.content, /RogueCharacter::Move/);
    assert.match(draft.files[0]!.content, /Declares movement/);
    assert.match(draft.files[1]!.content, /returns no value/);
    assert.strictEqual(Object.hasOwn(draft, "studyGuide"), false);
    assert.strictEqual(assessShadowCodeDraft(draft, "Movimentação completa").status, "study_draft");
  });

  test("retains long multiline explanations and more than three guidance items", () => {
    const notes = Array.from({ length: 6 }, (_, i) => `${i}: ${"Conceito explicado. ".repeat(30)}\n  Exemplo e consequência.`);
    const draft = parseShadowCodeDraft(JSON.stringify({ summary: "Estudo", guidance: notes, files: [{ path: "a.sql", content: "SELECT 1;" }] }));
    assert.deepStrictEqual(draft.guidance, notes);
    const markdown = parseShadowCodeDraft(`## Summary\nEstudo\n## Guidance\n- ${notes[0]}\n- ${notes[1]}\n## Files\n\`\`\`sql file=a.sql\nSELECT 1;\n\`\`\``);
    assert.deepStrictEqual(markdown.guidance, notes.slice(0, 2));
    assert.ok(formatShadowResponse(markdown, 1).includes(notes[1]!));
  });

  test("keeps fenced integration snippets in chat and supports CRLF, tilde and longer fences", () => {
    const text = lesson([["main.py", "print('ok')"]]).replace("## Files", "## Guidance\nInstall the dependency:\n````text\n``` example\n````\n\n## Files")
      .replace("``` file=main.py", "~~~python file=main.py").replace("print('ok')\n```", "print('ok')\n~~~").replace(/\n/g, "\r\n");
    const draft = parseShadowCodeDraft(text);
    assert.strictEqual(draft.files.length, 1);
    assert.match(formatShadowResponse(draft, 1), /``` example/);
    assert.match(draft.files[0]!.content, /print\('ok'\)/);
  });

  test("keeps headings and list markers inside integration snippets intact", () => {
    const snippet = "```text\n## Pending\n- This is example configuration, not missing code.\n```";
    const text = lesson([["settings.json", '{"enabled":true}']])
      .replace("## Files", `## Guidance\n- Keep the existing configuration:\n${snippet}\n- Restart the service.\n\n## Files`);
    const draft = parseShadowCodeDraft(text);
    assert.deepStrictEqual(draft.pending, []);
    assert.deepStrictEqual(draft.guidance, [`Keep the existing configuration:\n${snippet}`, "Restart the service."]);
    assert.deepStrictEqual(JSON.parse(draft.files[0]!.content), { enabled: true });
    assert.ok(formatShadowResponse(draft, 1).includes(snippet));
  });

  test("rejects unfinished companion output even after a valid first file", () => {
    assert.throws(() => parseShadowCodeDraft(`${lesson([["A.h", "class A {};"]])}\n\`\`\`cpp file=A.cpp\nvoid A::run()`), /unfinished code fence/);
  });

  test("rejects excess files, duplicate paths, unsafe companions and oversized code without clipping", () => {
    const json = (files: Array<{ path: string; content: string }>) => JSON.stringify({ summary: "x", files });
    assert.throws(() => parseShadowCodeDraft(json(Array.from({ length: 9 }, (_, i) => ({ path: `${i}.ts`, content: "export {};" })))), /at most 8/);
    for (const path of ["../a.ts", "C:/a.ts", "a\u0000.ts", "a:bad.ts"]) {
      assert.throws(() => parseShadowCodeDraft(json([{ path: "safe.ts", content: "ok" }, { path, content: "bad" }])), /safe relative path/);
    }
    assert.throws(() => parseShadowCodeDraft(json([{ path: "src/A.h", content: "a" }, { path: "src\\a.h", content: "b" }])), /Duplicate Shadow path/);
    assert.throws(() => parseShadowCodeDraft(json([{ path: "a.ts", content: "a".repeat(120_001) }])), /exceeds/);
  });

  test("selects depth without losing the original long request", () => {
    assert.strictEqual(resolveShadowTeachingDepth("Me ensine a fundo SQL"), "deep");
    assert.strictEqual(resolveShadowTeachingDepth("Quero o essencial"), "essential");
    assert.strictEqual(resolveShadowTeachingDepth("Crie um endpoint"), "guided");
    const goal = `Explique a fundo: ${"requisito ".repeat(150)}SEM PERDER ESTE REQUISITO FINAL`;
    const contract = createShadowRequestContract({ goal, recentMessages: [] });
    assert.strictEqual(contract.teachingDepth, "deep");
    assert.ok(contract.implementationGoal.endsWith("REQUISITO FINAL"));
  });

  test("reports missing implementation while accepting explicit header-only scope", () => {
    const draft = parseShadowCodeDraft(lesson([["Player.h", "class Player { void Move(); };"]], "- Move implementation is missing."));
    const assessment = assessShadowCodeDraft(draft, "Crie o sistema completo");
    assert.strictEqual(assessment.status, "partial");
    assert.ok(assessment.issues.some((issue) => issue.code === "declarations_only"));
    assert.ok(assessment.issues.some((issue) => issue.code === "pending_code"));
    assert.ok(!assessShadowCodeDraft(draft, "Apenas o header").issues.some((issue) => issue.code === "declarations_only"));
    const headerOnly = parseShadowCodeDraft(lesson([["Player.h", "class Player { void Move(); };"]]));
    assert.strictEqual(assessShadowCodeDraft(headerOnly, "Only the header").status, "study_draft");
    assert.match(formatShadowResponse({ ...draft, assessment }, 1_000), /sem compila/);
    assert.match(formatShadowResponse({ ...draft, assessment }, 1_000), /Shadow parcial/);
  });

  test("repairs an incomplete study exactly once, preserving requested companion implementation", async () => {
    let calls = 0;
    const progress: string[] = [];
    const provider: AIProvider = { chat: async (request) => {
      calls++;
      assert.strictEqual(request.tools, undefined);
      if (calls === 2) {
        assert.match(request.messages[1]!.content, /declarações C\+\+/);
      }
      return { content: calls === 1
        ? lesson([["Player.h", "class Player { void Move(); };"]])
        : lesson([["Player.h", "class Player { void Move(); };"], ["Player.cpp", "void Player::Move() {}"]]) };
    } };
    const draft = await createShadowCodeDraft(provider, { goal: "Movimentação completa", recentMessages: [], onProgress: (stage) => { progress.push(stage); } });
    assert.strictEqual(calls, 2);
    assert.deepStrictEqual(progress, ["generating", "repairing"]);
    assert.strictEqual(draft.assessment?.status, "study_draft");
    assert.strictEqual(draft.files.length, 2);
  });

  test("keeps usable code when a missing-implementation correction fails", async () => {
    let calls = 0;
    const provider: AIProvider = { chat: async () => {
      calls++;
      if (calls === 2) { throw new Error("Provider unavailable"); }
      return { content: JSON.stringify({ summary: "Rascunho", pending: ["Missing error handling"], files: [{ path: "a.py", content: "print(1)" }] }) };
    } };
    const draft = await createShadowCodeDraft(provider, { goal: "Ensine Python", recentMessages: [] });
    assert.strictEqual(calls, 2);
    assert.strictEqual(draft.assessment?.status, "partial");
    assert.ok(draft.assessment?.issues.some((issue) => issue.code === "repair_unavailable"));
  });

  test("propagates cancellation instead of delivering an old partial draft", async () => {
    const controller = new AbortController();
    let calls = 0;
    const provider: AIProvider = { chat: async () => {
      calls++;
      if (calls === 2) { controller.abort(); }
      return { content: lesson([["a.py", "print(1)"]], "- Missing requested behavior") };
    } };
    await assert.rejects(createShadowCodeDraft(provider, { goal: "Estudo", recentMessages: [], signal: controller.signal }), /abort/i);
    assert.strictEqual(calls, 2);
  });

  test("does not lose an existing companion during correction", async () => {
    let calls = 0;
    const provider: AIProvider = { chat: async () => ({ content: ++calls === 1
      ? lesson([["A.h", "class A {};"], ["A.cpp", "// behavior"]], "- Missing requested behavior")
      : lesson([["A.h", "class A {};"]]) }) };
    const draft = await createShadowCodeDraft(provider, { goal: "Estudo C++", recentMessages: [] });
    assert.strictEqual(calls, 2);
    assert.strictEqual(draft.files.length, 2);
    assert.strictEqual(draft.assessment?.status, "partial");
    assert.match(draft.assessment?.issues.at(-1)?.message ?? "", /omitiu ou renomeou/);
  });

  test("returns partial after one unsuccessful completeness repair", async () => {
    let calls = 0;
    const provider: AIProvider = { chat: async () => {
      calls++;
      return { content: lesson([["query.sql", "SELECT 1;"]], "- Missing requested transaction rollback") };
    } };
    const draft = await createShadowCodeDraft(provider, { goal: "Estudo SQL", recentMessages: [] });
    assert.strictEqual(calls, 2);
    assert.strictEqual(draft.assessment?.status, "partial");
    assert.match(formatShadowResponse(draft, 1), /Missing requested transaction rollback/);
  });

  for (const [goal, files, marker] of [
    ["Componente tipado", [["Button.tsx", "// type=button avoids submitting a surrounding form.\nexport function Button() { return <button type=\"button\">OK</button>; }"]], "type=\"button\""],
    ["Endpoint HTTP com falha explícita", [["app.py", "def read_user(user_id):\n    # Receives an identifier; returns its representation or raises on missing input.\n    if user_id is None: raise ValueError('missing id')\n    return {'id': user_id}"]], "ValueError"],
    ["Transação SQL", [["transfer.sql", "-- Groups both updates into one transaction; COMMIT persists both.\nBEGIN;\nUPDATE accounts SET balance = balance - 10 WHERE id = 1;\nUPDATE accounts SET balance = balance + 10 WHERE id = 2;\nCOMMIT;"]], "COMMIT"],
  ] as Array<[string, Array<[string, string]>, string]>) {
    test(`preserves a technology-independent teaching unit: ${goal}`, () => {
      const draft = parseShadowCodeDraft(lesson(files));
      assert.strictEqual(draft.files[0]!.content.trimEnd(), files[0]![1]);
      assert.ok(draft.files[0]!.content.includes(marker));
      assert.strictEqual(assessShadowCodeDraft(draft, goal).status, "study_draft");
      assert.strictEqual(draft.files.length, files.length);
    });
  }
});
