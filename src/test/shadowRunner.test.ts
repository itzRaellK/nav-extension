import * as assert from "assert";
import { AIProvider } from "../providers/aiProvider";
import {
  buildShadowCodeMessages,
  buildShadowRepairMessages,
  createShadowRequestContract,
  createShadowCodeDraft,
  parseShadowRequestContract,
  parseShadowCodeDraft,
} from "../core/shadow/shadowRunner";

suite("Shadow runner", () => {
  test("builds a read-only explanatory study prompt", () => {
    const messages = buildShadowCodeMessages({
      goal: "Crie um componente de botão",
      modelContext: "src/Button.tsx exists",
      recentMessages: [{ role: "user", content: "Use React" }],
    });

    assert.match(messages[0].content, /Shadow Mode/);
    assert.match(messages[0].content, /evidence-grounded study companion/);
    assert.match(messages[0].content, /Always write the requested code/);
    assert.match(messages[0].content, /Use explanatory comments for study/);
    assert.match(messages[0].content, /avoid comments that merely restate obvious code/);
    assert.match(messages[0].content, /mirror the existing stack/);
    assert.match(messages[0].content, /assumptions/);
    assert.match(messages[0].content, /claim about framework, library, runtime, API behavior or version compatibility/);
    assert.match(messages[0].content, /clearly labeled as an assumption/);
    assert.match(messages[0].content, /Teaching depth: guided/);
    assert.match(messages[0].content, /production-grade code/);
    assert.match(messages[0].content, /Preserve native platform affordances/);
    assert.match(messages[0].content, /composition points/);
    assert.match(messages[0].content, /composition points/);
    assert.match(messages[0].content, /fake variants/);
    assert.match(messages[0].content, /inline styles/);
    assert.match(messages[0].content, /lifecycle\/cleanup/);
    assert.match(messages[0].content, /placeholder-only output/);
    assert.match(messages[0].content, /smallest coherent artifact/);
    assert.match(messages[0].content, /necessary companion files/);
    assert.match(messages[0].content, /single artifact stays single/);
    assert.match(messages[0].content, /Cover ALL requested behaviors/);
    assert.match(messages[0].content, /not browser Shadow DOM/);
    assert.match(messages[0].content, /Request Contract/);
    assert.match(messages[0].content, /technically sound and idiomatic/);
    assert.match(messages[0].content, /read-only code drafts/);
    assert.match(messages[0].content, /Never claim files were edited/);
    assert.match(messages[0].content, /copies code manually/);
    assert.match(messages[0].content, /The code itself is the teaching material/);
    assert.match(messages[0].content, /Do not generate a separate study guide/);
    assert.match(messages[0].content, /language's valid comment/);
    assert.match(messages[0].content, /Return Markdown only/);
    assert.match(messages[0].content, /file=relative\/path\.ext/);
    assert.match(messages[0].content, /opening fence/);
    assert.match(messages[0].content, /Return at most 8 file\(s\)/);
    assert.match(messages[1].content, /Crie um componente de botão/);
    assert.match(messages[1].content, /src\/Button\.tsx exists/);
  });

  test("builds a Markdown repair prompt for malformed shadow drafts", () => {
    const messages = buildShadowRepairMessages({
      goal: "Crie um hook React",
      recentMessages: [],
    }, {
      implementationGoal: "Criar um hook React.",
      constraints: [],
      nonGoals: [],
      deliveryModeNote: "Shadow Mode e read-only.",
    }, "{\"summary\":\"ok\"",
      new SyntaxError("Expected ',' or ']' after array element"),
    );

    assert.match(messages[0].content, /Markdown repair step/);
    assert.match(messages[0].content, /Return Markdown only/);
    assert.match(messages[0].content, /file=components\/Button\.tsx/);
    assert.match(messages[1].content, /Parse error/);
    assert.match(messages[1].content, /Unparseable Shadow output to repair/);
  });

  test("builds a local request contract for shadow requests", () => {
    const contract = createShadowRequestContract({
      goal: "Ola, preciso de um boilerplate html 5, modo shadwo",
      recentMessages: [],
    });

    assert.match(contract.implementationGoal, /boilerplate html 5/);
    assert.doesNotMatch(contract.implementationGoal, /modo sha(?:dow|dwo)/i);
    assert.match(contract.deliveryModeNote, /read-only/);
    assert.match(contract.nonGoals.join("\n"), /Shadow DOM/);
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
        "guidance": ["Use este componente onde o padrao Button for esperado."],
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
    assert.deepStrictEqual(draft.guidance, [
      "Use este componente onde o padrao Button for esperado.",
    ]);
    assert.deepStrictEqual(draft.files, [{
      path: "src/Button.tsx",
      language: "typescriptreact",
      content: "export function Button() {\n  return <button>OK</button>;\n}",
    }]);
  });

  test("parses Markdown shadow drafts with file fences", () => {
    const draft = parseShadowCodeDraft(`
      ## Summary
      Botao reutilizavel pronto para estudo.

      ## Guidance
      - O componente preserva props nativas do button.
      - A prop className permite composicao com estilos do projeto.

      ## Files
      \`\`\`tsx file=components/Button.tsx
      import type { ButtonHTMLAttributes, ReactNode } from "react";

      type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
        children: ReactNode;
      };

      export function Button({ children, type = "button", ...props }: ButtonProps) {
        return <button type={type} {...props}>{children}</button>;
      }
      \`\`\`
    `);

    assert.strictEqual(draft.summary, "Botao reutilizavel pronto para estudo.");
    assert.deepStrictEqual(draft.guidance, [
      "O componente preserva props nativas do button.",
      "A prop className permite composicao com estilos do projeto.",
    ]);
    assert.deepStrictEqual(draft.files, [{
      path: "components/Button.tsx",
      language: "tsx",
      content: `      import type { ButtonHTMLAttributes, ReactNode } from "react";

      type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
        children: ReactNode;
      };

      export function Button({ children, type = "button", ...props }: ButtonProps) {
        return <button type={type} {...props}>{children}</button>;
      }
      `.trimEnd() + "\n",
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

  test("creates drafts with a single successful provider call", async () => {
    let calls = 0;
    const provider: AIProvider = {
      chat: async (request) => {
        calls += 1;

        assert.strictEqual(request.latencyPreference, "fast");

        return {
          content: JSON.stringify({
            summary: "Boilerplate HTML5 puro.",
            guidance: ["Copie o arquivo como ponto inicial da pagina."],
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

    assert.strictEqual(calls, 1);
    assert.deepStrictEqual(draft.guidance, [
      "Copie o arquivo como ponto inicial da pagina.",
    ]);
    assert.deepStrictEqual(draft.files.map((file) => file.path), ["index.html"]);
  });

  test("repairs malformed generated draft JSON before failing", async () => {
    let calls = 0;
    const provider: AIProvider = {
      chat: async (request) => {
        calls += 1;
        assert.strictEqual(request.latencyPreference, "fast");

        if (calls === 1) {
          return {
            content:
              "{\"summary\":\"Button pronto\",\"guidance\":[\"Use em telas React\" \"Revise as variants\"],\"files\":[]}",
          };
        }

        return {
          content: [
            "## Summary",
            "Button pronto.",
            "",
            "## Guidance",
            "- Use em telas React.",
            "- Revise as variants.",
            "",
            "## Files",
            "```tsx file=src/components/Button.tsx",
            "export function Button() {",
            "  return <button>OK</button>;",
            "}",
            "```",
          ].join("\n"),
        };
      },
    };

    const draft = await createShadowCodeDraft(provider, {
      goal: "Crie um Button React em TypeScript.",
      recentMessages: [],
    });

    assert.strictEqual(calls, 2);
    assert.deepStrictEqual(draft.guidance, [
      "Use em telas React.",
      "Revise as variants.",
    ]);
    assert.deepStrictEqual(draft.files.map((file) => file.path), [
      "src/components/Button.tsx",
    ]);
  });
});
