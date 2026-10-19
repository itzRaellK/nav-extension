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
                        id="chat-mode-toggle"
                        class="chat-input__mode-toggle chat-input__select-trigger"
                        type="button"
                        data-mode="auto"
                        title="Escolher modo"
                        aria-label="Escolher modo: Auto"
                        aria-haspopup="listbox"
                        aria-expanded="false"
                        aria-controls="chat-mode-menu"
                    >
                        <span class="codicon codicon-wand"></span>
                        <span id="chat-mode-label">Auto</span>
                        <span class="codicon codicon-chevron-down" aria-hidden="true"></span>
                    </button>
                    <div id="chat-mode-menu" class="chat-composer-menu chat-choice-menu" role="listbox" aria-label="Modo da conversa" hidden></div>

                    <div
                        id="chat-model-picker"
                        class="chat-input__model-picker"
                    >
                        <button
                            id="chat-model-trigger"
                            class="chat-input__model-trigger chat-input__select-trigger"
                            type="button"
                            title="Escolher modelo: Auto"
                            aria-label="Escolher modelo: Auto"
                            aria-haspopup="listbox"
                            aria-expanded="false"
                            aria-controls="chat-model-menu"
                        >
                            <span class="codicon codicon-server-process"></span>
                            <span
                                id="chat-model-label"
                                class="chat-input__model-current"
                            >Auto</span>
                            <span class="codicon codicon-chevron-down" aria-hidden="true"></span>
                        </button>

                        <div
                            id="chat-model-menu"
                            class="chat-model-menu chat-composer-menu"
                            role="listbox"
                            aria-label="Modelos da conversa"
                            hidden
                        ></div>
                    </div>
                    <button id="chat-runtime-trigger" class="chat-input__select-trigger chat-input__preference-trigger" type="button" title="Escolher onde executar: Todos" aria-label="Escolher onde executar: Todos" aria-haspopup="listbox" aria-expanded="false" aria-controls="chat-runtime-inline-menu">
                        <span class="codicon codicon-layers" aria-hidden="true"></span>
                        <span id="chat-runtime-inline-label" class="chat-input__preference-label">Todos</span>
                    </button>
                    <div id="chat-runtime-inline-menu" class="chat-composer-menu chat-choice-menu" role="listbox" aria-label="Onde executar" hidden></div>
                    <button id="chat-autonomy-trigger" class="chat-input__select-trigger chat-input__preference-trigger" type="button" title="Permissões: Pedir aprovação" aria-label="Permissões: Pedir aprovação" aria-haspopup="listbox" aria-expanded="false" aria-controls="chat-autonomy-inline-menu">
                        <span class="codicon codicon-shield" aria-hidden="true"></span>
                        <span id="chat-autonomy-inline-label" class="chat-input__preference-label">Aprovar</span>
                    </button>
                    <div id="chat-autonomy-inline-menu" class="chat-composer-menu chat-choice-menu" role="listbox" aria-label="Permissões" hidden></div>
                </div>

                <details id="chat-options" class="chat-input__options">
                    <summary id="chat-options-trigger" title="Opções da conversa" aria-label="Opções da conversa">
                        <span class="codicon codicon-ellipsis" aria-hidden="true"></span>
                    </summary>
                    <div class="chat-input__options-panel chat-composer-menu" aria-label="Opções da conversa">
                        <button id="chat-options-back" class="chat-input__option chat-input__options-back" type="button" hidden>
                            <span class="codicon codicon-chevron-left" aria-hidden="true"></span>
                            <span id="chat-options-page-title">Opções</span>
                        </button>
                        <div id="chat-options-root">
                        <span class="chat-input__option-heading">Execução</span>
                        <button id="chat-runtime-toggle" class="chat-input__runtime-toggle" type="button" data-runtime="any" aria-haspopup="listbox" aria-expanded="false" aria-controls="chat-runtime-menu">
                            <span class="codicon codicon-layers"></span>
                            <span>Modelos</span>
                            <span id="chat-runtime-label">Todos</span>
                            <span class="codicon codicon-chevron-right" aria-hidden="true"></span>
                        </button>
                        <button id="chat-autonomy-toggle" class="chat-input__autonomy-toggle" type="button" data-autonomy="ask" aria-haspopup="listbox" aria-expanded="false" aria-controls="chat-autonomy-menu">
                            <span class="codicon codicon-shield"></span>
                            <span>Permissões</span>
                            <span id="chat-autonomy-label">Pedir aprovação</span>
                            <span class="codicon codicon-chevron-right" aria-hidden="true"></span>
                        </button>
                        <span class="chat-input__option-heading">NavBrain</span>
                        <button id="navbrain-index-button" class="chat-input__option" type="button">
                            <span class="codicon codicon-database"></span>
                            Atualizar índice
                        </button>
                        <button id="navbrain-embeddings-button" class="chat-input__option" type="button">
                            <span class="codicon codicon-symbol-numeric"></span>
                            Reconstruir embeddings
                        </button>
                        </div>
                        <div id="chat-runtime-menu" class="chat-choice-menu" role="listbox" aria-label="Onde executar" hidden></div>
                        <div id="chat-autonomy-menu" class="chat-choice-menu" role="listbox" aria-label="Permissões" hidden></div>
                    </div>
                </details>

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
