import * as vscode from "vscode";
import { ConversationInfo } from "../core/conversations/conversationStore";

export interface ConversationHistoryHost {
  listConversations(): Promise<ConversationInfo[]>;
  openConversation(id: string): Promise<void>;
  renameConversation(id: string, title: string): Promise<void>;
  deleteConversation(id: string): Promise<void>;
}

interface ConversationPickItem extends vscode.QuickPickItem {
  conversation: ConversationInfo;
}

const RENAME_BUTTON: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon("edit"),
  tooltip: "Renomear",
};
const DELETE_BUTTON: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon("trash"),
  tooltip: "Apagar",
};

export function registerChatHistoryCommand(
  context: vscode.ExtensionContext,
  host: ConversationHistoryHost,
) {
  const disposable = vscode.commands.registerCommand(
    "nav.chatHistory",
    () => showConversationHistory(host),
  );

  context.subscriptions.push(disposable);
}

async function showConversationHistory(
  host: ConversationHistoryHost,
): Promise<void> {
  const picker = vscode.window.createQuickPick<ConversationPickItem>();
  picker.placeholder = "Abrir conversa";
  picker.matchOnDescription = true;

  const refresh = async (): Promise<void> => {
    picker.busy = true;
    const conversations = await host.listConversations();
    picker.items = conversations.map(toPickItem);
    picker.placeholder = conversations.length
      ? "Abrir conversa"
      : "Nenhuma conversa salva neste projeto";
    picker.busy = false;
  };

  picker.onDidAccept(() => {
    const [selected] = picker.selectedItems;
    picker.hide();
    if (selected) {
      void run(host.openConversation(selected.conversation.id));
    }
  });
  picker.onDidTriggerItemButton(({ button, item }) => {
    void run(button === RENAME_BUTTON
      ? renameConversation(host, item.conversation)
        .then(() => showConversationHistory(host))
      : deleteConversation(host, item.conversation).then(refresh));
  });
  picker.onDidHide(() => picker.dispose());
  picker.show();
  await run(refresh());
}

function toPickItem(conversation: ConversationInfo): ConversationPickItem {
  const updatedAt = new Date(conversation.updatedAt).toLocaleString("pt-BR");

  return {
    conversation,
    label: conversation.title,
    description: `${conversation.messageCount} mensagens · ${updatedAt}`,
    buttons: [RENAME_BUTTON, DELETE_BUTTON],
  };
}

async function renameConversation(
  host: ConversationHistoryHost,
  conversation: ConversationInfo,
): Promise<void> {
  const title = await vscode.window.showInputBox({
    prompt: "Novo nome da conversa",
    value: conversation.title,
    ignoreFocusOut: true,
  });
  if (title?.trim()) {
    await host.renameConversation(conversation.id, title);
  }
}

async function deleteConversation(
  host: ConversationHistoryHost,
  conversation: ConversationInfo,
): Promise<void> {
  const confirmation = "Apagar";
  const choice = await vscode.window.showWarningMessage(
    `Apagar "${conversation.title}"?`,
    { modal: true, detail: "Esta ação não pode ser desfeita." },
    confirmation,
  );
  if (choice === confirmation) {
    await host.deleteConversation(conversation.id);
  }
}

async function run(action: Promise<void>): Promise<void> {
  try {
    await action;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Erro desconhecido.";
    void vscode.window.showErrorMessage(`Nav: ${detail}`);
  }
}
