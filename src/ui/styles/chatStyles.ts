export function renderChatStyles(): string {
  return `
        <style>
            body {
                margin: 0;
                padding: 0;
                color: var(--vscode-foreground);
                background: var(--vscode-sideBar-background);
                font-family: var(--vscode-font-family);
                font-size: var(--vscode-font-size);
            }

            .chat-header {
                display: flex;
                justify-content: flex-end;
                align-items: center;
                padding: 6px 8px;
            }

            .chat-header__actions {
                display: flex;
                align-items: center;
                gap: 4px;
            }

            .icon-button {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 28px;
                height: 28px;
                padding: 0;
                border: 0;
                border-radius: 20px;
                color: var(--vscode-foreground);
                background: transparent;
                cursor: pointer;                
            }

            .icon-button:hover {
                background: var(--vscode-toolbar-hoverBackground);
            }

            .chat-input {
                position: absolute;
                left: 8px;
                right: 8px;
                bottom: 8px;
                padding: 10px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 12px;
                background: var(--vscode-input-background);
            }

            .chat-input__textarea {
                width: 100%;
                min-height: 24px;
                max-height: 220px;
                padding: 0;
                resize: none;
                overflow-y: auto;
                border: 0;
                outline: none;
                color: var(--vscode-input-foreground);
                background: transparent;
                font: inherit;
                box-sizing: border-box;
            }

            .chat-input__footer {
                display: flex;
                align-items: center;
                justify-content: space-between;
                margin-top: 8px;
            }

            .chat-input__action,
            .chat-input__send{
                width: 28px;
                height: 28px;
                border: 0;
                border-radius: 20px;
                cursor: pointer;
            }

            .chat-input__action {
                color: var(--vscode-foreground);
                background: transparent;
            }

            .chat-input__send {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 28px;
                height: 28px;
                padding: 0;
                border: 0;
                border-radius: 50%;
                color: var(--vscode-button-foreground);
                background: var(--vscode-button-background);
                cursor: pointer;
                appearance: none;
            }

            .chat-input__send:hover {
                background: var(--vscode-button-hoverBackground);
            }
        </style>
    `;
}
