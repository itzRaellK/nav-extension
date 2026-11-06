import * as assert from "assert";
import * as vm from "vm";
import { AIMessage } from "../providers/aiProvider";
import {
  buildContextCondenserMessages,
  parseTranslatedContext,
  selectRecentMessages,
} from "../core/context/contextCondenserText";
import {
  buildContextCondenserProfile,
  getContextCondenserProfile,
} from "../core/context/contextCondenser";
import {
  buildContextCompositionDiagnostic,
  buildRepositoryReferenceBlock,
  formatContextCompositionDiagnostic,
  getContextSourceProvenanceIds,
  getRepositoryReferenceProvenanceIds,
  validateContextSourceReferences,
  validateTranslatedContextReferences,
} from "../core/context/contextSources";
import { ContextCondenserOptions } from "../core/context/contextTypes";
import {
  ModelProfile,
  SUGGESTED_MODEL_PROFILES,
} from "../core/modelRegistry";
import { renderSettingsHub } from "../ui/components/settingsHub";
import { renderChatInputScript } from "../ui/scripts/chatInputScript";
import { renderSettingsPanelScript } from "../ui/scripts/settingsPanelScript";
import { renderChatInput } from "../ui/components/chatInput";
import { renderChatStyles } from "../ui/styles/chatStyles";
import { ModelRouter } from "../core/modelRouter";
import { classifyWorkspaceItem } from "../core/workspaceAttachments";
import {
  normalizeConfiguredModelProfile,
  UserModelProfile,
} from "../core/userModelSettings";

suite("Context condenser text", () => {
  test("preserves the configured number of recent messages", () => {
    const messages: AIMessage[] = [
      { role: "user", content: "first" },
      { role: "assistant", content: "second" },
      { role: "user", content: "third" },
    ];

    assert.deepStrictEqual(selectRecentMessages(messages, 2), [
      { role: "assistant", content: "second" },
      { role: "user", content: "third" },
    ]);
  });

  test("builds a condenser request with conversation and repository evidence", () => {
    const request = buildContextCondenserMessages(
      [
        { role: "user", content: "Update the router" },
        { role: "assistant", content: "I will inspect it first" },
      ],
      "Context 1: src/core/modelRouter.ts:1-20",
      undefined,
      8_000,
    );

    assert.strictEqual(request.length, 2);
    assert.strictEqual(request[0].role, "system");
    assert.match(request[0].content, /do not answer the user/i);
    assert.match(request[1].content, /Update the router/);
    assert.match(request[1].content, /modelRouter\.ts/);

    const payload = JSON.parse(request[1].content) as {
      conversation: Array<{ sequence: number; provenanceId: string }>;
    };
    assert.deepStrictEqual(
      payload.conversation.map((message) => [message.sequence, message.provenanceId]),
      [
        [0, "msg.0"],
        [1, "msg.1"],
      ],
    );
  });

  test("does not reserve space for sources that are absent", () => {
    const messages = Array.from({ length: 20 }, () => ({
      role: "user" as const,
      content: "x".repeat(1_000),
    }));

    const [, request] = buildContextCondenserMessages(
      messages,
      undefined,
      undefined,
      25_000,
    );

    const payload = JSON.parse(request.content) as { conversation: unknown[] };
    assert.strictEqual(payload.conversation.length, 20);
  });

  test("labels repository context sources and reports composition", () => {
    const sources = [
      {
        id: "repoMap" as const,
        provenanceId: "ctx.repoMap.v1",
        label: "RepoMap",
        content: "Repository map\nsource files:\n- src/extension.ts",
      },
      {
        id: "attachments" as const,
        provenanceId: "ctx.attachments.v1",
        label: "Workspace Attachments",
        content: "src/extension.ts",
      },
      {
        id: "navBrain" as const,
        label: "NavBrain References",
        content: "",
      },
      {
        id: "projectMemory" as const,
        label: "ProjectMemory",
        content: "Project memory:\nRecent Tasks:\n- Goal: Add verifier",
      },
    ];
    const references = buildRepositoryReferenceBlock(sources);
    const diagnostic = buildContextCompositionDiagnostic({
      sources,
      repositoryReferences: references,
      modelContext: references,
      preparation: {
        strategy: "literal",
        reason: "repository-evidence",
        cacheHit: false,
        recentMessages: [{ role: "user", content: "Continue" }],
      },
    });

    assert.match(references ?? "", /\[Context Source: RepoMap; id=ctx\.repoMap\.v1\]/);
    assert.match(references ?? "", /\[Context Source: Workspace Attachments; id=ctx\.attachments\.v1\]/);
    assert.match(references ?? "", /\[Context Source: ProjectMemory\]/);
    assert.doesNotMatch(references ?? "", /\[Context Source: NavBrain/);
    assert.deepStrictEqual(
      diagnostic.sources.map((source) => [source.id, source.included]),
      [
        ["repoMap", true],
        ["attachments", true],
        ["navBrain", false],
        ["projectMemory", true],
      ],
    );
    assert.match(
      formatContextCompositionDiagnostic(diagnostic),
      /sources=repoMap:\d+,attachments:\d+,navBrain:skipped,projectMemory:\d+/,
    );
    assert.deepStrictEqual(
      getContextSourceProvenanceIds(sources),
      ["ctx.repoMap.v1", "ctx.attachments.v1"],
    );
    assert.deepStrictEqual(
      validateContextSourceReferences(
        "Used id=ctx.repoMap.v1 and provenanceId=ctx.missing.v1",
        getContextSourceProvenanceIds(sources),
      ),
      {
        valid: false,
        unknownIds: ["ctx.missing.v1"],
      },
    );
    assert.deepStrictEqual(
      getRepositoryReferenceProvenanceIds(references),
      ["ctx.repoMap.v1", "ctx.attachments.v1"],
    );
    assert.deepStrictEqual(
      validateTranslatedContextReferences(
        [
          { sourceId: "ctx.repoMap.v1", summary: "Repository map" },
          { sourceId: "ctx.missing.v1", summary: "Unsupported" },
        ],
        getRepositoryReferenceProvenanceIds(references),
      ),
      {
        valid: false,
        unknownIds: ["ctx.missing.v1"],
      },
    );
  });

  test("parses structured JSON even when the model wraps it in a fence", () => {
    const translated = parseTranslatedContext(`\n\`\`\`json\n{
      "schemaVersion": 1,
      "currentGoal": "Implement context condensation",
      "userInstructions": ["Keep recent messages literal"],
      "assistantCommitments": [],
      "constraints": [],
      "confirmedFacts": [],
      "decisions": [],
      "references": [
        { "sourceId": "Context 1", "summary": "Router implementation" }
      ],
      "recentChanges": [],
      "openQuestions": [],
      "suggestedNextStep": "Add tests"
    }\n\`\`\`\n`);

    assert.strictEqual(translated.schemaVersion, 1);
    assert.strictEqual(translated.currentGoal, "Implement context condensation");
    assert.deepStrictEqual(translated.references, [
      { sourceId: "Context 1", summary: "Router implementation" },
    ]);
  });

  test("rejects condenser output without a current goal", () => {
    assert.throws(
      () => parseTranslatedContext('{"schemaVersion":1}'),
      /omitted currentGoal/,
    );
  });

  test("uses the explicitly selected context model", () => {
    const profiles: ModelProfile[] = [
      {
        id: "first",
        label: "First",
        provider: "ollama",
        capabilities: ["context"],
      },
      {
        id: "selected",
        label: "Selected",
        provider: "nvidia",
        capabilities: ["context"],
      },
    ];

    assert.strictEqual(
      getContextCondenserProfile(profiles, {
        id: "selected",
        provider: "nvidia",
      })?.id,
      "selected",
    );
    assert.strictEqual(
      getContextCondenserProfile(profiles, {
        id: "missing",
        provider: "ollama",
      }),
      undefined,
    );
  });

  test("suggests Gemma E2B as a context-only local condenser", () => {
    const gemma = SUGGESTED_MODEL_PROFILES.find(
      (profile) => profile.id === "gemma4:e2b",
    );

    assert.ok(gemma);
    assert.deepStrictEqual(gemma.capabilities, ["context"]);
    assert.strictEqual(gemma.maxTokens, 512);
    assert.deepStrictEqual(gemma.requestOptions, {
      temperature: 0.2,
      think: false,
      num_ctx: 4096,
      keep_alive: "0",
    });
  });

  test("suggests compact local Qwen profiles with conservative agent routing", () => {
    const coder = SUGGESTED_MODEL_PROFILES.find(
      (profile) => profile.id === "qwen2.5-coder:3b",
    );
    const planner = SUGGESTED_MODEL_PROFILES.find(
      (profile) => profile.id === "qwen3:4b-instruct",
    );

    assert.ok(coder);
    assert.ok(planner);
    assert.ok(coder.capabilities.includes("coder"));
    assert.ok(!coder.capabilities.includes("agent"));
    assert.ok(!coder.capabilities.includes("tool-use"));
    assert.strictEqual(coder.contextWindow, 8_192);
    assert.strictEqual(coder.maxTokens, 2_048);
    assert.strictEqual(coder.requestOptions?.num_ctx, 8_192);
    assert.strictEqual(coder.requestOptions?.keep_alive, "5m");
    assert.match(coder.notes ?? "", /unreliable tool-use/);
    assert.ok(planner.capabilities.includes("agent"));
    assert.ok(planner.capabilities.includes("review"));
    assert.ok(planner.capabilities.includes("reasoning"));
    assert.ok(planner.capabilities.includes("context"));
    assert.strictEqual(planner.contextWindow, 8_192);
    assert.strictEqual(planner.maxTokens, 2_048);
    assert.strictEqual(planner.requestOptions?.num_ctx, 8_192);
    assert.match(planner.notes ?? "", /experimental lightweight agent/);
  });

  test("suggests Qwen 3.5 4B as the local shadow tutor", () => {
    const shadow = SUGGESTED_MODEL_PROFILES.find(
      (profile) => profile.id === "qwen3.5:4b",
    );

    assert.ok(shadow);
    assert.ok(shadow.capabilities.includes("shadow"));
    assert.ok(shadow.capabilities.includes("coder"));
    assert.ok(!shadow.capabilities.includes("agent"));
    assert.ok(!shadow.capabilities.includes("tool-use"));
    assert.strictEqual(shadow.contextWindow, 8_192);
    assert.strictEqual(shadow.maxTokens, 2_048);
    assert.strictEqual(shadow.requestOptions?.think, false);
    assert.strictEqual(shadow.requestOptions?.keep_alive, "10m");
    assert.match(shadow.notes ?? "", /shadow-mode tutor/);
  });

  test("suggests Qwen 3.5 2B as an ultra-light local shadow tutor", () => {
    const shadow = SUGGESTED_MODEL_PROFILES.find(
      (profile) => profile.id === "qwen3.5:2b",
    );

    assert.ok(shadow);
    assert.ok(shadow.capabilities.includes("shadow"));
    assert.ok(shadow.capabilities.includes("coder"));
    assert.ok(shadow.capabilities.includes("reasoning"));
    assert.ok(!shadow.capabilities.includes("agent"));
    assert.ok(!shadow.capabilities.includes("tool-use"));
    assert.strictEqual(shadow.contextWindow, 4_096);
    assert.strictEqual(shadow.maxTokens, 1_536);
    assert.strictEqual(shadow.requestOptions?.think, false);
    assert.strictEqual(shadow.requestOptions?.num_ctx, 4_096);
    assert.strictEqual(shadow.requestOptions?.keep_alive, "10m");
    assert.match(shadow.notes ?? "", /Ultra-light local Shadow tutor/);
  });

  test("suggests Phi-4 Mini as a local shadow tutor candidate", () => {
    const shadow = SUGGESTED_MODEL_PROFILES.find(
      (profile) => profile.id === "phi4-mini:3.8b-q4_K_M",
    );

    assert.ok(shadow);
    assert.deepStrictEqual(shadow.capabilities, [
      "chat",
      "coder",
      "shadow",
      "review",
      "reasoning",
    ]);
    assert.ok(!shadow.capabilities.includes("agent"));
    assert.ok(!shadow.capabilities.includes("tool-use"));
    assert.strictEqual(shadow.contextWindow, 8_192);
    assert.strictEqual(shadow.maxTokens, 2_048);
    assert.strictEqual(shadow.requestOptions?.think, false);
    assert.strictEqual(shadow.requestOptions?.keep_alive, "10m");
    assert.match(shadow.notes ?? "", /Shadow tutor candidate/);
  });

  test("suggests next local shadow tutor candidates without agent routing", () => {
    const expected = [
      {
        id: "hf.co/Hob-forge/smeagle-4b:Q4_K_M",
        label: "Smeagle 4B Shadow Tutor",
        hasReview: true,
        note: /SWE\/agentic fine-tuning/,
      },
      {
        id: "granite4:3b",
        label: "Granite 4 3B Shadow Tutor",
        hasReview: true,
        note: /instruction following/,
      },
      {
        id: "ministral-3:3b",
        label: "Ministral 3 3B Shadow Tutor",
        hasReview: true,
        note: /structured instruction following/,
      },
      {
        id: "hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K",
        label: "RefinedToolCall V5 3B Shadow Tutor",
        hasReview: false,
        note: /tool discipline/,
      },
    ];

    for (const candidate of expected) {
      const shadow = SUGGESTED_MODEL_PROFILES.find(
        (profile) => profile.id === candidate.id,
      );

      assert.ok(shadow, candidate.id);
      assert.strictEqual(shadow.label, candidate.label);
      assert.ok(shadow.capabilities.includes("chat"));
      assert.ok(shadow.capabilities.includes("coder"));
      assert.ok(shadow.capabilities.includes("shadow"));
      assert.ok(shadow.capabilities.includes("reasoning"));
      assert.strictEqual(shadow.capabilities.includes("review"), candidate.hasReview);
      assert.ok(!shadow.capabilities.includes("agent"));
      assert.ok(!shadow.capabilities.includes("tool-use"));
      assert.strictEqual(shadow.contextWindow, 8_192);
      assert.strictEqual(shadow.maxTokens, 2_048);
      assert.strictEqual(shadow.requestOptions?.think, false);
      assert.strictEqual(shadow.requestOptions?.num_ctx, 8_192);
      assert.strictEqual(shadow.requestOptions?.keep_alive, "10m");
      assert.match(shadow.notes ?? "", candidate.note);
    }
  });

  test("merges new suggested request options into saved local profiles", () => {
    const savedProfile: UserModelProfile = {
      id: "qwen2.5-coder:7b",
      label: "Qwen 2.5 Coder 7B",
      provider: "ollama",
      capabilities: ["chat", "coder", "agent", "review", "reasoning"],
      contextWindow: 32_768,
      maxTokens: 4_096,
      requestOptions: {
        temperature: 0.4,
        keep_alive: "10m",
      },
    };

    const normalized = normalizeConfiguredModelProfile(savedProfile);

    assert.strictEqual(normalized.requestOptions?.num_ctx, 8_192);
    assert.strictEqual(normalized.requestOptions?.temperature, 0.4);
    assert.strictEqual(normalized.requestOptions?.keep_alive, "10m");
  });

  test("applies context-only Ollama generation options", () => {
    const profile: ModelProfile = {
      id: "qwen2.5-coder:7b",
      label: "Qwen",
      provider: "ollama",
      capabilities: ["chat", "context"],
      maxTokens: 4_096,
      requestOptions: {
        temperature: 0.8,
      },
    };
    const options: ContextCondenserOptions = {
      enabled: true,
      recentMessageCount: 6,
      maxInputChars: 30_000,
      maxOutputTokens: 1_024,
      temperature: 0.2,
      keepAlive: "15m",
    };

    const condenserProfile = buildContextCondenserProfile(profile, options);

    assert.strictEqual(condenserProfile.maxTokens, 1_024);
    assert.deepStrictEqual(condenserProfile.requestOptions, {
      temperature: 0.2,
      think: false,
      keep_alive: "15m",
    });
    assert.deepStrictEqual(profile.requestOptions, {
      temperature: 0.8,
    });
  });

  test("renders the dedicated context controls", () => {
    const html = renderSettingsHub();

    assert.match(html, /data-settings-panel="context"/);
    assert.match(html, /id="context-settings-model"/);
    assert.match(html, /id="context-settings-keep-alive"/);
    assert.match(html, /id="context-settings-max-output"/);
  });

  test("renders model enable controls in settings", () => {
    const html = renderSettingsHub();
    const script = renderSettingsPanelScript();
    const chatScript = renderChatInputScript();

    assert.match(html, /id="model-editor-enabled"/);
    assert.match(script, /toggleModelStatus/);
    assert.match(script, /skipped by routing/);
    assert.match(script, /modelEditorEnabled\.checked/);
    assert.match(script, /Test model connection/);
    assert.match(chatScript, /toggleModelStatus/);
    assert.match(chatScript, /settings-model--disabled/);
    assert.match(chatScript, /Test model connection/);
  });

  test("renders per-model child budget controls in settings", () => {
    const html = renderSettingsHub();
    const script = renderSettingsPanelScript();

    assert.match(html, /id="model-editor-subtask-context-window"/);
    assert.match(html, /id="model-editor-subtask-max-output"/);
    assert.match(html, /id="model-editor-subtask-max-steps"/);
    assert.match(html, /id="model-editor-subtask-max-artifacts"/);
    assert.match(script, /modelEditorSubtaskContextWindow\.value/);
    assert.match(script, /subtaskMaxArtifacts:/);
    assert.match(script, /agentSubtaskBudget\?\.maxSteps/);
  });

  test("renders the dedicated agent controls", () => {
    const html = renderSettingsHub();

    assert.match(html, /data-settings-panel="agent"/);
    assert.match(html, /id="agent-settings-default-autonomy"/);
    assert.match(html, /id="agent-settings-vscode-lm-tools"/);
    assert.match(html, /id="agent-settings-terminal-commands"/);
    assert.match(html, /id="agent-settings-package-scripts"/);
    assert.match(html, /id="agent-settings-verify-preview"/);
    assert.match(html, /id="agent-settings-verify-tests"/);
    assert.match(html, /id="settings-tool-contracts"/);
  });

  test("renders generic provider key controls", () => {
    const html = renderSettingsHub();

    assert.match(html, /data-settings-action="setProviderApiKey"/);
    assert.match(html, /Provider key/);
  });

  test("renders repository attachment, NavBrain and chat model controls", () => {
    const html = renderChatInput();

    assert.match(html, /id="chat-attachment-list"/);
    assert.match(html, /id="attach-button"/);
    assert.match(html, /id="navbrain-index-button"/);
    assert.match(html, /id="navbrain-embeddings-button"/);
    assert.match(html, /id="chat-mode-toggle"/);
    assert.match(html, /id="chat-mode-label"[^>]*>Auto</);
    assert.match(html, /id="chat-model-trigger"/);
    assert.strictEqual((html.match(/role="listbox"/g) || []).length, 1);
    assert.strictEqual((html.match(/aria-controls="chat-composer-menu"/g) || []).length, 4);
    assert.doesNotMatch(html, /chat-options|codicon-ellipsis/);
    assert.match(html, /chat-input__actions[\s\S]*navbrain-index-button[\s\S]*navbrain-embeddings-button[\s\S]*send-message-button/);
  });

  test("renders agent plan activity support", () => {
    const script = renderChatInputScript();

    assert.match(script, /agentPlanReady/);
    assert.match(script, /function renderAgentPlan/);
    assert.match(script, /function renderPlanList/);
    assert.match(script, /Passos/);
    assert.match(script, /Riscos/);
    assert.match(script, /Verificacao/);
  });

  test("renders agent UX receipt and approval affordances", () => {
    const script = renderChatInputScript();
    const styles = renderChatStyles();

    assert.match(script, /function renderReceiptSummary/);
    assert.match(script, /function appendHistoryStatusCard/);
    assert.match(script, /function appendApprovalMeta/);
    assert.match(script, /function extractApprovalFiles/);
    assert.match(script, /undoLastAgentRun/);
    assert.match(script, /chat-activity--provider-failure/);
    assert.match(script, /chat-activity--rate-limit/);
    assert.match(script, /Diff preview truncated to 120 lines/);
    assert.match(script, /Read-only planning with no file edits or command execution/);
    assert.match(script, /shadow: 'Shadow'/);
    assert.match(script, /codicon-open-preview/);
    assert.match(script, /function clearTransientStatus\(\)/);
    assert.match(script, /function replaceMessages\(messages\) \{\s*clearTransientStatus\(\);/);

    assert.match(styles, /chat-activity-receipt__chip/);
    assert.match(styles, /chat-activity-receipt__undo/);
    assert.match(styles, /agent-run-history__card/);
    assert.match(styles, /chat-approval__meta/);
    assert.match(styles, /chat-approval__diff-truncated/);
    assert.match(styles, /@media \(max-width: 340px\)/);
    assert.match(styles, /chat-input__select-label/);
  });

  test("routes to the exact explicitly selected response model", () => {
    const models: ModelProfile[] = [
      {
        id: "auto",
        label: "Automatic coder",
        provider: "ollama",
        capabilities: ["chat", "coder"],
      },
      {
        id: "chosen",
        label: "Chosen reviewer",
        provider: "nvidia",
        capabilities: ["chat", "review"],
      },
    ];

    const route = new ModelRouter().route("coder", models, {
      id: "chosen",
      provider: "nvidia",
    });

    assert.strictEqual(route.intent, "coder");
    assert.strictEqual(route.profile.id, "chosen");
  });

  test("requires an agent-capable model when Agent mode forces the intent", () => {
    const models: ModelProfile[] = [
      {
        id: "chat-only",
        label: "Chat only",
        provider: "ollama",
        capabilities: ["chat"],
      },
      {
        id: "agent",
        label: "Agent",
        provider: "nvidia",
        capabilities: ["chat", "agent", "tool-use"],
      },
    ];
    const router = new ModelRouter();

    assert.strictEqual(
      router.route("agent", models).profile.id,
      "agent",
    );
    assert.throws(
      () => router.route(
        "agent",
        models,
        { id: "chat-only", provider: "ollama" },
      ),
      /unavailable for agent/,
    );
  });

  test("classifies repository chips by item type", () => {
    assert.strictEqual(classifyWorkspaceItem("repo/src/router.ts", false), "source");
    assert.strictEqual(classifyWorkspaceItem("repo/test/router.test.ts", false), "test");
    assert.strictEqual(classifyWorkspaceItem("repo/docs/context.md", false), "docs");
    assert.strictEqual(classifyWorkspaceItem("repo/package.json", false), "config");
    assert.strictEqual(classifyWorkspaceItem("repo/src", true), "folder");
  });

  test("generates syntactically valid settings scripts", () => {
    for (const script of [
      renderSettingsPanelScript(),
      renderChatInputScript(),
    ]) {
      const source = script
        .replace(/^\s*<script>\s*/, "")
        .replace(/\s*<\/script>\s*$/, "");

      assert.doesNotThrow(() => new vm.Script(source));
    }
  });
});
