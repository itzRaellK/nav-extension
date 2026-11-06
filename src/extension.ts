import * as vscode from "vscode";
import { ChatViewProvider } from "./ui/chatViewProvider";
import { SettingsPanel } from "./ui/settingsPanel";
import { registerOpenChatCommand } from "./commands/openChatCommand";
import { registerNewChatCommand } from "./commands/newChatCommand";
import { SecretStorage } from "./core/secretStorage";
import { registerSetNvidiaApiKeyCommand } from "./commands/setNvidiaApiKeyCommand";
import { registerTestNvidiaCommand } from "./commands/testNvidiaCommand";
import { registerChatHistoryCommand } from "./commands/chatHistoryCommand";
import { registerModelCommands } from "./commands/modelCommands";
import { registerNavBrainCommands } from "./commands/navBrainCommands";
import { registerProjectMemoryCommands } from "./commands/projectMemoryCommands";
import {
  getNavRunLogPath,
  registerRunReportCommand,
} from "./commands/runReportCommand";
import { NavRunLog } from "./core/agent/navRunLog";
import { ConversationStore } from "./core/conversations/conversationStore";
import { NAV_PRIVATE_DIRECTORY } from "./core/workspaceExclusions";
import { registerNavBrainLifecycle } from "./core/navBrain/navBrainLifecycle";
import { NavBrainStore } from "./core/navBrain/navBrainStore";
import { ModelProfile } from "./core/modelRegistry";
import { createAIProvider } from "./providers/providerFactory";
import { AIChatRequest } from "./providers/aiProvider";
import { resolveProviderApiKey } from "./core/providerApiKeys";
import { OpenAICompatibleProvider } from "./providers/openaiCompatible/openaiCompatibleProvider";
import { ShadowDocumentProvider } from "./core/shadow/shadowDocumentProvider";
import { getConfiguredModelProfiles } from "./core/userModelSettings";
import {
  disposeNavBrainSourceChangeEvents,
  NavBrainSourceChangeEvent,
  onDidReconcileNavBrainSources,
} from "./core/navBrain/navBrainSourceEvents";
import * as fs from "fs";
import * as path from "path";

export interface NavExtensionApi {
  schemaVersion: 1;
  navBrain: {
    onDidReconcileSources: vscode.Event<NavBrainSourceChangeEvent>;
  };
}

export function activate(context: vscode.ExtensionContext): NavExtensionApi {
  console.log("Nav is now active!");

  const secretStorage = new SecretStorage(context.secrets);
  const shadowDocumentProvider = new ShadowDocumentProvider();
  shadowDocumentProvider.register(context);
  const runLog = new NavRunLog(getNavRunLogPath(context.globalStorageUri));
  const chatViewProvider = new ChatViewProvider(
    context.extensionUri,
    secretStorage,
    context.globalStorageUri,
    shadowDocumentProvider,
    runLog,
    new ConversationStore(
      vscode.Uri.joinPath(
        vscode.workspace.workspaceFolders?.[0]?.uri ?? context.globalStorageUri,
        NAV_PRIVATE_DIRECTORY,
      ).fsPath,
    ),
  );
  const settingsPanel = new SettingsPanel(
    context.extensionUri,
    context.globalStorageUri,
    secretStorage,
  );

  registerOpenChatCommand(context);
  registerNewChatCommand(context, () => chatViewProvider.startNewChat());
  context.subscriptions.push(
    vscode.commands.registerCommand("nav.stopResponse", () =>
      chatViewProvider.stopResponse(),
    ),
    vscode.commands.registerCommand("nav.undoLastAgentRun", () =>
      chatViewProvider.undoLastAgentRun(),
    ),
    vscode.commands.registerCommand("nav.openSettings", () =>
      settingsPanel.open(),
    ),
  );
  registerChatHistoryCommand(context, chatViewProvider);

  registerSetNvidiaApiKeyCommand(context, secretStorage);
  registerTestNvidiaCommand(context, secretStorage);
  registerModelCommands(context, secretStorage);
  registerNavBrainCommands(context);
  registerProjectMemoryCommands(context);
  registerRunReportCommand(context, runLog);
  registerNavBrainLifecycle(context);
  maybeLoadDevelopmentHarness(context, secretStorage);
  registerInternalAgentE2ECommands(context, secretStorage);
  context.subscriptions.push({
    dispose: () => NavBrainStore.clearMemoryCache(),
  });
  context.subscriptions.push({
    dispose: disposeNavBrainSourceChangeEvents,
  });

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      chatViewProvider,
    ),
  );

  return {
    schemaVersion: 1,
    navBrain: {
      onDidReconcileSources: onDidReconcileNavBrainSources,
    },
  };
}

export function deactivate() {}

/**
 * The benchmark and smoke harness is a separate bundle (`dist/devHarness.js`)
 * that only development builds produce and the VSIX never ships, so the
 * production extension carries none of it.
 */
function maybeLoadDevelopmentHarness(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
): void {
  if (context.extensionMode !== vscode.ExtensionMode.Development) {
    return;
  }
  const harnessPath = path.join(context.extensionPath, "dist", "devHarness.js");
  if (!fs.existsSync(harnessPath)) {
    return;
  }
  const harness = require(harnessPath) as
    typeof import("./core/dev/projectionSmokeAutoRun");
  harness.maybeRunProjectionSmokeInDevelopmentHost(context, secretStorage);
}

function registerInternalAgentE2ECommands(
  context: vscode.ExtensionContext,
  secretStorage: SecretStorage,
): void {
  if (context.extensionMode !== vscode.ExtensionMode.Test && !getAgentE2EEnv("PROVIDER")) {
    return;
  }

  const pending = new Map<string, AbortController>();
  context.subscriptions.push(
    { dispose: () => { for (const controller of pending.values()) { controller.abort(); } } },
    vscode.commands.registerCommand(
      "nav.internal.agentE2EConfiguredProfile",
      async (provider: string, id: string, allowUnavailable = false) => {
        const profile = getConfiguredModelProfiles().find((candidate) =>
          candidate.provider === provider && candidate.id === id &&
          (allowUnavailable || candidate.status !== "unavailable")
        ) ?? getAgentE2EEnvProfile(provider, id);
        if (!profile) { throw new Error("Requested live-test model is not configured and enabled."); }
        if (
          !getAgentE2EEnvApiKey(profile) &&
          !(await resolveProviderApiKey(secretStorage, provider, profile.apiKeySecretKey))
        ) {
          throw new Error("Requested live-test model has no key in this VS Code profile.");
        }
        return profile;
      },
    ),
    vscode.commands.registerCommand("nav.internal.agentE2ECancel", (id: string) => pending.get(id)?.abort()),
    vscode.commands.registerCommand(
      "nav.internal.agentE2EHasNvidiaApiKey",
      async () => Boolean(await resolveProviderApiKey(secretStorage, "nvidia")),
    ),
    vscode.commands.registerCommand(
      "nav.internal.agentE2ECloudChat",
      async (payload: {
        requestId?: string;
        profile: ModelProfile;
        request: Omit<AIChatRequest, "signal">;
      }) => {
        const controller = new AbortController();
        if (payload.requestId) { pending.set(payload.requestId, controller); }
        try {
          const envApiKey = getAgentE2EEnvApiKey(payload.profile);
          const provider = envApiKey && payload.profile.endpoint
            ? new OpenAICompatibleProvider(envApiKey, payload.profile)
            : await createAIProvider(payload.profile, secretStorage);
          return await provider.chat({ ...payload.request, signal: controller.signal });
        } finally {
          if (payload.requestId) { pending.delete(payload.requestId); }
        }
      },
    ),
  );
}

function getAgentE2EEnvProfile(provider: string, id: string): ModelProfile | undefined {
  const envProvider = getAgentE2EEnv("PROVIDER");
  const envModel = getAgentE2EEnv("MODEL");
  const endpoint = getAgentE2EEnv("ENDPOINT");

  if (
    envProvider !== provider ||
    envModel !== id ||
    !endpoint ||
    !getAgentE2EEnv("API_KEY")
  ) {
    return undefined;
  }

  return {
    id,
    label: getAgentE2EEnv("LABEL") ?? id,
    provider,
    capabilities: ["chat", "agent", "reasoning", "tool-use"],
    contextWindow: getAgentE2EPositiveInteger("CONTEXT_WINDOW"),
    maxTokens: getAgentE2EPositiveInteger("MAX_TOKENS"),
    timeoutMs: getAgentE2EPositiveInteger("TIMEOUT_MS"),
    status: "available",
    endpoint,
    requestOptions: {
      temperature: getAgentE2ENumber("TEMPERATURE"),
      top_p: getAgentE2ENumber("TOP_P"),
    },
  };
}

function getAgentE2EEnvApiKey(profile: ModelProfile): string | undefined {
  const envProvider = getAgentE2EEnv("PROVIDER");
  const envModel = getAgentE2EEnv("MODEL");
  const apiKey = getAgentE2EEnv("API_KEY");

  return envProvider === profile.provider && envModel === profile.id
    ? apiKey
    : undefined;
}

function getAgentE2EPositiveInteger(name: string): number | undefined {
  const value = Number(getAgentE2EEnv(name));
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

function getAgentE2ENumber(name: string): number | undefined {
  const value = Number(getAgentE2EEnv(name));
  return Number.isFinite(value) ? value : undefined;
}

function getAgentE2EEnv(name: string): string | undefined {
  return process.env[`NAV_AGENT_E2E_${name}`];
}
