import * as assert from "assert";
import { AIProvider } from "../providers/aiProvider";
import {
  buildShadowCodeMessages,
  buildShadowContractMessages,
  buildShadowRepairMessages,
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
    assert.match(messages[0].content, /senior developer and practical study companion/);
    assert.match(messages[0].content, /Always write the requested code/);
    assert.match(messages[0].content, /Use explanatory comments for study/);
    assert.match(messages[0].content, /Avoid comments that merely restate obvious code/);
    assert.match(messages[0].content, /mirror the existing stack/);
    assert.match(messages[0].content, /state the assumption in guidance/);
    assert.match(messages[0].content, /production-grade code/);
    assert.match(messages[0].content, /Preserve native platform affordances/);
    assert.match(messages[0].content, /natural extension points/);
    assert.match(messages[0].content, /children\/content slots/);
    assert.match(messages[0].content, /no fake variants/);
    assert.match(messages[0].content, /no inline styles/);
    assert.match(messages[0].content, /hooks\/services\/utilities/);
    assert.match(messages[0].content, /no placeholder-only output/);
    assert.match(messages[0].content, /smallest coherent artifact/);
    assert.match(messages[0].content, /Focus on one file per Shadow run/);
    assert.match(messages[0].content, /Do not add companion files/);
    assert.match(messages[0].content, /Add extra files only when/);
    assert.match(messages[0].content, /Do not interpret shadow mode/);
    assert.match(messages[0].content, /Request Contract/);
    assert.match(messages[0].content, /least surprising canonical form/);
    assert.match(messages[0].content, /read-only study draft/);
    assert.match(messages[0].content, /Never claim files were edited/);
    assert.match(messages[0].content, /copy code manually/);
    assert.match(messages[0].content, /guidance/);
    assert.match(messages[0].content, /Return Markdown only/);
    assert.match(messages[0].content, /file=relative\/file\.ext/);
    assert.match(messages[0].content, /normal fenced code blocks/);
    assert.match(messages[0].content, /Return at most 1 file\(s\)/);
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
      `,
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

    assert.strictEqual(calls, 2);
    assert.deepStrictEqual(draft.guidance, [
      "Copie o arquivo como ponto inicial da pagina.",
    ]);
    assert.deepStrictEqual(draft.files.map((file) => file.path), ["index.html"]);
  });

  test("repairs malformed generated draft JSON before failing", async () => {
    let calls = 0;
    const provider: AIProvider = {
      chat: async () => {
        calls += 1;

        if (calls === 1) {
          return {
            content: JSON.stringify({
              implementationGoal: "Criar um Button React.",
              constraints: ["Usar TypeScript."],
              nonGoals: [],
              deliveryModeNote: "Shadow Mode e entrega read-only.",
            }),
          };
        }

        if (calls === 2) {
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

    assert.strictEqual(calls, 3);
    assert.deepStrictEqual(draft.guidance, [
      "Use em telas React.",
      "Revise as variants.",
    ]);
    assert.deepStrictEqual(draft.files.map((file) => file.path), [
      "src/components/Button.tsx",
    ]);
  });
});
