import * as assert from "assert";
import {
  normalizeToolInput,
  ToolInputNormalizationRequest,
} from "../core/agent/toolInputNormalizer";

suite("Tool input normalizer", () => {
  test("wraps singleton objects for array-shaped tool fields", () => {
    const singletonChange = {
      path: "index.html",
      expectedSha256:
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      edits: {
        oldText: "before",
        newText: "after",
      },
    };
    const request: ToolInputNormalizationRequest = {
      toolName: "workspace.applyPatch",
      tools: [
        {
          name: "workspace.applyPatch",
          description: "Patch files.",
          risk: "write",
          inputSchema: {
            type: "object",
            required: ["changes"],
            properties: {
              changes: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    path: { type: "string" },
                    expectedSha256: { type: "string" },
                    edits: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          oldText: { type: "string" },
                          newText: { type: "string" },
                        },
                      },
                    },
                  },
                },
              },
            },
            additionalProperties: false,
          },
        },
      ],
      input: {
        changes: singletonChange,
      },
    };
    const normalized = normalizeToolInput(request);

    const changes = normalized.changes as Array<{ edits: unknown[] }>;

    assert.ok(Array.isArray(changes));
    assert.ok(Array.isArray(changes[0].edits));
    assert.deepStrictEqual(changes[0].edits[0], {
      oldText: "before",
      newText: "after",
    });

    const normalizedFromString = normalizeToolInput({
      ...request,
      input: {
        changes: `use this change: ${JSON.stringify(singletonChange)}`,
      },
    });
    const stringChanges = normalizedFromString.changes as Array<{
      edits: unknown[];
    }>;

    assert.ok(Array.isArray(stringChanges));
    assert.ok(Array.isArray(stringChanges[0].edits));
  });

  test("repairs common singleton createFile inputs", () => {
    const tools = [{
      name: "workspace.createFile",
      description: "Create files.",
      risk: "write" as const,
      inputSchema: {
        type: "object",
        required: ["files"],
        properties: {
          files: {
            type: "array",
            items: {
              type: "object",
              properties: {
                path: { type: "string" },
                content: { type: "string" },
              },
            },
          },
        },
        additionalProperties: false,
      },
    }];

    assert.deepStrictEqual(
      normalizeToolInput({
        toolName: "workspace.createFile",
        tools,
        input: {
          path: "index.html",
          content: "<main></main>",
        },
      }),
      {
        files: [{
          path: "index.html",
          content: "<main></main>",
          overwrite: undefined,
        }],
      },
    );

    assert.deepStrictEqual(
      normalizeToolInput({
        toolName: "workspace.createFile",
        tools,
        input: {
          files: "styles.css",
          content: "body {}",
        },
      }),
      {
        files: [{
          path: "styles.css",
          content: "body {}",
          overwrite: undefined,
        }],
      },
    );

    assert.deepStrictEqual(
      normalizeToolInput({
        toolName: "workspace.createFile",
        tools,
        input: {
          files: [{
            path: "script.js",
            content: "console.log('ok');",
          }],
          overwrite: false,
        },
      }),
      {
        files: [{
          path: "script.js",
          content: "console.log('ok');",
          overwrite: false,
        }],
      },
    );
  });
});
