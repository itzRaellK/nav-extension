function renderSelector(id: string, labelId: string, label: string, icon: string, title: string, extraClass = ""): string {
  return `
    <button id="${id}" class="chat-input__select-trigger ${extraClass}" type="button"
        title="${title}" aria-label="${title}" aria-haspopup="listbox"
        aria-expanded="false" aria-controls="chat-composer-menu">
      <span class="codicon ${icon}" aria-hidden="true"></span>
      <span id="${labelId}" class="chat-input__select-label">${label}</span>
      <span class="codicon codicon-chevron-down" aria-hidden="true"></span>
    </button>`;
}

export function renderChatInput(): string {
  return `
    <div class="chat-input">
      <div id="chat-attachment-list" class="chat-input__attachments" aria-label="Attached repository items" hidden></div>
      <textarea id="chat-message" class="chat-input__textarea" placeholder="Navegue com o Nav" rows="1"></textarea>
      <div class="chat-input__footer">
        <div class="chat-input__actions">
          <button id="attach-button" class="chat-input__action" type="button" title="Anexar contexto" aria-label="Anexar item do repositório">
            <span class="codicon codicon-add" aria-hidden="true"></span>
          </button>
          ${renderSelector("chat-mode-toggle", "chat-mode-label", "Auto", "codicon-wand", "Escolher modo: Auto")}
          <div id="chat-model-picker" class="chat-input__model-picker">
            ${renderSelector("chat-model-trigger", "chat-model-label", "Auto", "codicon-server-process", "Escolher modelo: Auto")}
          </div>
          ${renderSelector("chat-runtime-trigger", "chat-runtime-label", "Todos", "codicon-layers", "Escolher onde executar: Todos", "chat-input__preference-trigger")}
          ${renderSelector("chat-autonomy-trigger", "chat-autonomy-label", "Aprovar", "codicon-shield", "Permissões: Pedir aprovação", "chat-input__preference-trigger")}
          <button id="navbrain-index-button" class="chat-input__action" type="button" title="NavBrain: Atualizar índice" aria-label="NavBrain: Atualizar índice">
            <span class="codicon codicon-database" aria-hidden="true"></span>
          </button>
          <button id="navbrain-embeddings-button" class="chat-input__action" type="button" title="NavBrain: Reconstruir embeddings" aria-label="NavBrain: Reconstruir embeddings">
            <span class="codicon codicon-symbol-numeric" aria-hidden="true"></span>
          </button>
        </div>
        <button id="send-message-button" class="chat-input__send" type="button" title="Enviar mensagem com Enter" aria-label="Enviar mensagem">
          <span class="codicon codicon-arrow-up" aria-hidden="true"></span>
        </button>
      </div>
      <div id="chat-composer-menu" class="chat-composer-menu chat-choice-menu" role="listbox" aria-label="Opções" hidden></div>
    </div>`;
}
