export function renderChatInput(): string {
  return `
        <div class="chat-input">
            <div
                id="chat-attachment-list"
                class="chat-input__attachments"
                aria-label="Attached repository items"
                hidden
            ></div>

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
                        aria-label="Attach repository item"
                    >
                        <span class="codicon codicon-add"></span>
                    </button>

                    <button
                        id="navbrain-index-button"
                        class="chat-input__action"
                        type="button"
                        title="Reindex NavBrain"
                        aria-label="Reindex NavBrain"
                    >
                        <span class="codicon codicon-database"></span>
                    </button>

                    <button
                        id="navbrain-embeddings-button"
                        class="chat-input__action"
                        type="button"
                        title="Rebuild NavBrain embeddings"
                        aria-label="Rebuild NavBrain embeddings"
                    >
                        <span class="codicon codicon-symbol-numeric"></span>
                    </button>

                    <button
                        id="chat-mode-toggle"
                        class="chat-input__mode-toggle"
                        type="button"
                        data-mode="auto"
                        title="Current mode: Auto. Click for Chat mode"
                        aria-label="Current mode: Auto. Switch to Chat mode"
                    >
                        <span class="codicon codicon-wand"></span>
                        <span id="chat-mode-label">Auto</span>
                    </button>

                    <button
                        id="chat-runtime-toggle"
                        class="chat-input__runtime-toggle"
                        type="button"
                        data-runtime="any"
                        title="Current runtime: Any. Click for Cloud"
                        aria-label="Current runtime: Any. Switch to Cloud"
                    >
                        <span class="codicon codicon-layers"></span>
                        <span id="chat-runtime-label">Any</span>
                    </button>

                    <button
                        id="chat-autonomy-toggle"
                        class="chat-input__autonomy-toggle"
                        type="button"
                        data-autonomy="ask"
                        title="Current autonomy: Ask. Click for Auto Edit"
                        aria-label="Current autonomy: Ask. Switch to Auto Edit"
                    >
                        <span class="codicon codicon-shield"></span>
                        <span id="chat-autonomy-label">Ask</span>
                    </button>

                    <div
                        id="chat-model-picker"
                        class="chat-input__model-picker"
                    >
                        <button
                            id="chat-model-trigger"
                            class="chat-input__model-trigger"
                            type="button"
                            title="Model used for this chat"
                            aria-label="Choose chat model"
                            aria-haspopup="listbox"
                            aria-expanded="false"
                            aria-controls="chat-model-menu"
                        >
                            <span class="codicon codicon-server-process"></span>
                            <span
                                id="chat-model-label"
                                class="chat-input__model-current"
                            >Auto</span>
                            <span class="codicon codicon-chevron-up"></span>
                        </button>

                        <div
                            id="chat-model-menu"
                            class="chat-model-menu"
                            role="listbox"
                            aria-label="Chat models"
                            hidden
                        ></div>
                    </div>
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
