export function renderChatInput(): string {
  return `
        <div class="chat-input">
            <textarea
                id="chat-message"
                class="chat-input__textarea"
                placeholder="Navegue com o Nav"
                rows="1"
            ></textarea>

            <div class="chat-input__footer">
                <div class="chat-input__actions">
                    <button
                        id="attach-button"
                        class="chat-input__action"
                        type="button"
                        title="Attach context"
                    >
                        <span class="codicon codicon-add"></span>
                    </button>
                </div>

                <button
                    id="send-message-button"
                    class="chat-input__send"
                    type="button"
                    title="Send message with Enter"
                >
                    <span class="codicon codicon-arrow-up"></span>
                </button>
            </div>
        </div>
    `;
}
