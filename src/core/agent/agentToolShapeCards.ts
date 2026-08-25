import { AgentToolDescriptor } from "./agentTypes";

const TOOL_SHAPE_CARDS: Record<string, string> = {
  "workspace.planChanges": [
    "workspace.planChanges input:",
    "{",
    '  "id": "optional stable change set id",',
    '  "summary": "short root or subtask summary",',
    '  "operations": [',
    '    { "kind": "create|edit|rename|delete|command|verify", "path": "relative/path", "reason": "why" }',
    "  ],",
    '  "verification": ["optional checks"]',
    "}",
    "For file operations, path is required except rename, which uses from/to. artifact.kind and artifact.role are optional open labels, not enums.",
  ].join("\n"),
  "workspace.applyPatch": [
    "workspace.applyPatch input:",
    "{",
    '  "changeSetId": "optional id returned by workspace.planChanges",',
    '  "changes": [',
    "    {",
    '      "path": "relative/path",',
    '      "expectedSha256": "64-char sha from workspace.readFile",',
    '      "edits": [',
    '        { "oldText": "exact current text", "newText": "replacement text" }',
    "      ]",
    "    }",
    "  ]",
    "}",
    "changes and edits must always be arrays. For a broad rewrite, use one edit with oldText as the full current file and newText as the full replacement.",
  ].join("\n"),
  "workspace.createFile": [
    "workspace.createFile input:",
    "{",
    '  "changeSetId": "optional id returned by workspace.planChanges",',
    '  "files": [',
    '    { "path": "relative/path", "content": "complete file content", "overwrite": false }',
    "  ]",
    "}",
    "files must always be an array.",
  ].join("\n"),
  "workspace.renameFile": [
    "workspace.renameFile input:",
    "{",
    '  "changeSetId": "optional id returned by workspace.planChanges",',
    '  "files": [',
    '    { "from": "old/path", "to": "new/path", "expectedSha256": "optional 64-char sha" }',
    "  ]",
    "}",
    "files must always be an array.",
  ].join("\n"),
  "workspace.deleteFile": [
    "workspace.deleteFile input:",
    "{",
    '  "changeSetId": "optional id returned by workspace.planChanges",',
    '  "files": [',
    '    { "path": "relative/path", "expectedSha256": "optional 64-char sha" }',
    "  ]",
    "}",
    "files must always be an array.",
  ].join("\n"),
  "tests.run": [
    "tests.run input:",
    "{",
    '  "script": "test",',
    '  "packagePath": "optional/package.json"',
    "}",
  ].join("\n"),
  "terminal.run": [
    "terminal.run input:",
    "{",
    '  "command": "command",',
    '  "args": ["optional", "args"]',
    "}",
  ].join("\n"),
};

export function buildToolShapeCardsForDescriptors(
  tools: AgentToolDescriptor[],
): string | undefined {
  return buildToolShapeCards(tools.map((tool) => tool.name));
}

export function buildToolShapeCards(toolNames: string[]): string | undefined {
  const cards = [...new Set(toolNames)]
    .map((name) => TOOL_SHAPE_CARDS[name])
    .filter((card): card is string => Boolean(card));

  return cards.length
    ? ["Valid tool input shapes:", ...cards].join("\n\n")
    : undefined;
}

export function buildToolInputCorrection(
  toolName: string,
  errorMessage: string,
): string {
  const card = TOOL_SHAPE_CARDS[toolName];

  return [
    `Invalid ${toolName} input: ${errorMessage}`,
    card ? `Retry using this exact shape:\n${card}` : undefined,
  ].filter(Boolean).join("\n\n");
}
