import { renderIconButton } from "./iconButton";

export function renderChatHeader(): string {
  return `
        <header class="chat-header>
            <span class="chat-header__title">NextDev</span>

            <div class="chat-header__actions">
                ${renderIconButton({
                  id: "new-chat-button",
                  title: "New Chat",
                  icon: "+",
                })}

                ${renderIconButton({
                  id: "chat-history-button",
                  title: "Chat History",
                  icon: "◷",
                })}
            </div>
        </header>
    `;
}
