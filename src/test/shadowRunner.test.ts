import * as assert from "assert";
import { AIProvider } from "../providers/aiProvider";
import {
  buildShadowCodeMessages,
  buildShadowContractMessages,
  createShadowCodeDraft,
  parseShadowRequestContract,
  parseShadowCodeDraft,
} from "../core/shadow/shadowRunner";

suite("Shadow runner", () => {
  test("builds a read-only educational prompt", () => {
    const messages = buildShadowCodeMessages({
      goal: "Crie um componente de botão",
      modelContext: "src/Button.tsx exists",
      recentMessages: [{ role: "user", content: "Use React" }],
    });

    assert.match(messages[0].content, /Shadow Mode/);
    assert.match(messages[0].content, /smallest coherent set of artifacts/);
    assert.match(messages[0].content, /Do not add companion files/);
    assert.match(messages[0].content, /Add extra files only when/);
    assert.match(messages[0].content, /Do not interpret shadow mode/);
    assert.match(messages[0].content, /Request Contract/);
    assert.match(messages[0].content, /least surprising canonical form/);
    assert.match(messages[0].content, /read-only learning draft/);
    assert.match(messages[0].content, /Never claim files were edited/);
    assert.match(messages[0].content, /copy code manually/);
    assert.match(messages[1].content, /Crie um componente de botão/);
    assert.match(messages[1].content, /src\/Button\.tsx exists/);
  });

  test("builds an AI intent contract prompt for shadow requests", () => {
    const messages = buildShadowContractMessages({
      goal: "Ola, preciso de um boilerplate html 5, modo shadow",
      recentMessages: [],
    });

    assert.match(messages[0].content, /request contract extractor/);
    assert.match(messages[0].content, /not implementation topics/);
    assert.match(messages[0].content, /must not become browser Shadow DOM/);
    assert.match(messages[0].content, /Preserve the user's exact scope/);
    assert.match(messages[1].content, /boilerplate html 5, modo shadow/);
  });

  test("uses a structured contract instead of raw delivery-mode wording", () => {
    const messages = buildShadowCodeMessages({
      goal: "Ola, preciso de um boilerplate html 5, modo shadow",
      recentMessages: [],
    }, {
      implementationGoal: "Criar um boilerplate HTML5.",
      constraints: ["Apenas HTML5; sem CSS ou JavaScript."],
      nonGoals: ["Shadow DOM do navegador."],
      deliveryModeNote: "Shadow Mode e apenas entrega read-only.",
    });

    assert.match(messages[1].content, /Request Contract/);
    assert.match(messages[1].content, /Criar um boilerplate HTML5/);
    assert.match(messages[1].content, /Shadow DOM do navegador/);
    assert.doesNotMatch(messages[1].content, /implementationGoal[\s\S]*modo shadow/i);
  });

  test("parses strict and fenced shadow drafts", () => {
    const draft = parseShadowCodeDraft(`
      \`\`\`json
      {
        "summary": "Botao pronto para estudo.",
        "files": [
          {
            "path": "src/Button.tsx",
            "language": "typescriptreact",
            "content": "export function Button() {\\n  return <button>OK</button>;\\n}"
          }
        ]
      }
      \`\`\`
    `);

    assert.strictEqual(draft.summary, "Botao pronto para estudo.");
    assert.deepStrictEqual(draft.files, [{
      path: "src/Button.tsx",
      language: "typescriptreact",
      content: "export function Button() {\n  return <button>OK</button>;\n}",
    }]);
  });

  test("rejects unsafe shadow paths", () => {
    assert.throws(
      () => parseShadowCodeDraft(JSON.stringify({
        summary: "unsafe",
        files: [{
          path: "../src/app.ts",
          content: "export {};",
        }],
      })),
      /safe relative path/,
    );
  });

  test("parses request contracts from strict JSON", () => {
    const contract = parseShadowRequestContract(JSON.stringify({
      implementationGoal: "Criar um boilerplate HTML5.",
      constraints: ["Apenas HTML5.", "Sem CSS ou JavaScript."],
      nonGoals: ["Shadow DOM."],
      deliveryModeNote: "Abrir como draft read-only.",
    }), "fallback");

    assert.deepStrictEqual(contract, {
      implementationGoal: "Criar um boilerplate HTML5.",
      constraints: ["Apenas HTML5.", "Sem CSS ou JavaScript."],
      nonGoals: ["Shadow DOM."],
      deliveryModeNote: "Abrir como draft read-only.",
    });
  });

  test("creates drafts through an AI request contract first", async () => {
    let calls = 0;
    const provider: AIProvider = {
      chat: async () => {
        calls += 1;

        if (calls === 1) {
          return {
            content: JSON.stringify({
              implementationGoal: "Criar um boilerplate HTML5.",
              constraints: ["Apenas HTML5.", "Sem CSS ou JavaScript."],
              nonGoals: ["Shadow DOM."],
              deliveryModeNote: "Shadow Mode e entrega read-only.",
            }),
          };
        }

        return {
          content: JSON.stringify({
            summary: "Boilerplate HTML5 puro.",
            files: [
              {
                path: "index.html",
                language: "html",
                content: "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n  <meta charset=\"UTF-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n  <title>Document</title>\n</head>\n<body>\n</body>\n</html>",
              },
            ],
          }),
        };
      },
    };

    const draft = await createShadowCodeDraft(provider, {
      goal: "Consegue mostrar um boilerplate html? Apenas o HTML5.",
      recentMessages: [],
    });

    assert.strictEqual(calls, 2);
    assert.deepStrictEqual(draft.files.map((file) => file.path), ["index.html"]);
  });
});
