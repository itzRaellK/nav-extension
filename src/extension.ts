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
import { registerNavBrainLifecycle } from "./core/navBrain/navBrainLifecycle";
import { NavBrainStore } from "./core/navBrain/navBrainStore";
import { ModelProfile } from "./core/modelRegistry";
import { createAIProvider } from "./providers/providerFactory";
import { AIChatRequest } from "./providers/aiProvider";
import { resolveProviderApiKey } from "./core/providerApiKeys";
import { ShadowDocumentProvider } from "./core/shadow/shadowDocumentProvider";
import { getConfiguredModelProfiles } from "./core/userModelSettings";
import {
  disposeNavBrainSourceChangeEvents,
  NavBrainSourceChangeEvent,
  onDidReconcileNavBrainSources,
} from "./core/navBrain/navBrainSourceEvents";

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
  const chatViewProvider = new ChatViewProvider(
    context.extensionUri,
    secretStorage,
    context.globalStorageUri,
    shadowDocumentProvider,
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
  registerChatHistoryCommand(context);

  registerSetNvidiaApiKeyCommand(context, secretStorage);
  registerTestNvidiaCommand(context, secretStorage);
  registerModelCommands(context, secretStorage);
  registerNavBrainCommands(context);
  registerProjectMemoryCommands(context);
  registerNavBrainLifecycle(context);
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
        );
        if (!profile) { throw new Error("Requested live-test model is not configured and enabled."); }
        if (!(await resolveProviderApiKey(secretStorage, provider, profile.apiKeySecretKey))) {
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
          const provider = await createAIProvider(payload.profile, secretStorage);
          return await provider.chat({ ...payload.request, signal: controller.signal });
        } finally {
          if (payload.requestId) { pending.delete(payload.requestId); }
        }
      },
    ),
  );
}

function getAgentE2EEnv(name: string): string | undefined {
  return process.env[`NAV_AGENT_E2E_${name}`];
}
