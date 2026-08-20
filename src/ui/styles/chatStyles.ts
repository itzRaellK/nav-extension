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

            html,
            body {
                height: 100%;
                overflow: hidden;
            }

            button:disabled,
            textarea:disabled {
                cursor: default;
                opacity: 0.65;
            }

            .chat-shell {
                position: relative;
                display: flex;
                flex-direction: column;
                height: 100vh;
                box-sizing: border-box;
            }

            .boot-screen {
                position: absolute;
                inset: 0;
                z-index: 10;
                display: grid;
                place-items: center;
                padding-bottom: 74px;
                color: var(--vscode-foreground);
                background: var(--vscode-sideBar-background);
                opacity: 1;
                transition:
                    opacity 220ms ease-out,
                    visibility 220ms ease-out;
            }

            .boot-screen--hidden {
                visibility: hidden;
                opacity: 0;
                pointer-events: none;
            }

            .boot-screen__content {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 8px;
                animation: boot-content-in 260ms ease-out both;
            }

            .boot-screen__title {
                font-size: 18px;
                font-weight: 600;
                line-height: 1.1;
            }

            .boot-screen__subtitle {
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
                line-height: 1;
            }

            .boot-loader {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 5px;
                height: 14px;
                margin-top: 6px;
            }

            .boot-loader__dot {
                width: 5px;
                height: 5px;
                border-radius: 999px;
                background: var(--vscode-descriptionForeground);
                opacity: 0.3;
                animation: boot-dot 900ms ease-in-out infinite;
            }

            .boot-loader__dot:nth-child(1) {
                animation-delay: 0ms;
            }

            .boot-loader__dot:nth-child(2) {
                animation-delay: 80ms;
            }

            .boot-loader__dot:nth-child(3) {
                animation-delay: 160ms;
            }

            .boot-loader__dot:nth-child(4) {
                animation-delay: 240ms;
            }

            .boot-loader__dot:nth-child(5) {
                animation-delay: 320ms;
            }

            .boot-loader__dot:nth-child(6) {
                animation-delay: 400ms;
            }

            .boot-loader__dot:nth-child(7) {
                animation-delay: 480ms;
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

            .chat-messages {
                flex: 1;
                min-height: 0;
                padding: 12px 10px 18px;
                overflow-y: auto;
                box-sizing: border-box;
            }

            .chat-messages--empty {
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .chat-messages--empty::before {
                content: "";
                color: var(--vscode-descriptionForeground);
                font-size: 13px;
            }

            .chat-message {
                display: flex;
                flex-direction: column;
                margin-bottom: 18px;
                animation: message-in 160ms ease-out both;
            }

            .chat-message--user {
                align-items: flex-end;
            }

            .chat-message--assistant {
                align-items: flex-start;
            }

            .chat-message__content {
                max-width: min(100%, 760px);
                white-space: normal;
                overflow-wrap: anywhere;
                line-height: 1.45;
                box-sizing: border-box;
            }

            .chat-message__content p,
            .chat-message__content ul,
            .chat-message__content ol,
            .chat-message__content blockquote,
            .chat-message__content .message-code-block {
                margin: 0 0 10px;
            }

            .chat-message__content > :last-child {
                margin-bottom: 0;
            }

            .chat-message__content h1,
            .chat-message__content h2,
            .chat-message__content h3 {
                margin: 14px 0 8px;
                font-weight: 600;
                line-height: 1.25;
            }

            .chat-message__content h1 {
                font-size: 16px;
            }

            .chat-message__content h2 {
                font-size: 14px;
            }

            .chat-message__content h3 {
                font-size: 13px;
            }

            .chat-message__content ul,
            .chat-message__content ol {
                padding-left: 20px;
            }

            .chat-message__content li {
                margin: 3px 0;
            }

            .chat-message__content blockquote {
                padding-left: 10px;
                border-left: 2px solid var(--vscode-input-border);
                color: var(--vscode-descriptionForeground);
            }

            .chat-message__content a {
                color: var(--vscode-textLink-foreground);
                text-decoration: none;
            }

            .chat-message__content a:hover {
                color: var(--vscode-textLink-activeForeground);
                text-decoration: underline;
            }

            .message-inline-code {
                padding: 1px 4px;
                border-radius: 4px;
                color: var(--vscode-textPreformat-foreground);
                background: var(--vscode-textCodeBlock-background);
                font-family: var(--vscode-editor-font-family);
                font-size: 0.92em;
            }

            .message-code-block {
                overflow: hidden;
                border: 1px solid var(--vscode-input-border);
                border-radius: 8px;
                background: var(--vscode-textCodeBlock-background);
            }

            .message-code-block__header {
                padding: 6px 9px;
                border-bottom: 1px solid var(--vscode-input-border);
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
                line-height: 1;
            }

            .message-code-block pre {
                margin: 0;
                padding: 10px;
                overflow-x: auto;
            }

            .message-code-block code {
                color: var(--vscode-editor-foreground);
                font-family: var(--vscode-editor-font-family);
                font-size: var(--vscode-editor-font-size);
                line-height: 1.45;
                white-space: pre;
            }

            .chat-message--user .chat-message__content {
                max-width: 82%;
                padding: 7px 9px;
                border-radius: 15px;
                color: var(--vscode-foreground);
                background: var(--vscode-editorWidget-background);
            }

            .chat-message--assistant .chat-message__content {
                width: 100%;
                padding: 0;
                color: var(--vscode-foreground);
                background: transparent;
            }

            .chat-status {
                margin: 0 10px 8px;
                color: var(--vscode-descriptionForeground);
                font-size: 12px;
            }

            .chat-status--error {
                color: var(--vscode-errorForeground);
            }

            .chat-input {
                margin: 0 10px 10px;
                padding: 9px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 8px;
                background: var(--vscode-input-background);
            }

            .chat-input__textarea {
                width: 100%;
                min-height: 26px;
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
                margin-top: 6px;
            }

            .chat-input__action,
            .chat-input__send{
                width: 24px;
                height: 24px;
                border: 0;
                border-radius: 20px;
                cursor: pointer;
            }

            .chat-input__action {
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0;
                color: var(--vscode-foreground);
                background: transparent;
            }

            .chat-input__action:hover {
                background: var(--vscode-toolbar-hoverBackground);
            }

            .chat-input__send {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 24px;
                height: 24px;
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

            .settings-hub {
                flex: 1;
                min-height: 0;
                padding: 10px;
                overflow: hidden;
                box-sizing: border-box;
            }

            .settings-window {
                display: flex;
                flex-direction: column;
                height: 100vh;
                min-height: 0;
                background: var(--vscode-editor-background);
            }

            .settings-window .settings-hub {
                width: min(1180px, 100%);
                height: 100vh;
                margin: 0 auto;
                padding: 18px;
            }

            .settings-hub__header {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 12px;
            }

            .settings-hub__header h1 {
                margin: 0;
                font-size: 16px;
                font-weight: 600;
                line-height: 1.25;
            }

            .settings-hub__header p {
                margin: 3px 0 0;
                color: var(--vscode-descriptionForeground);
                font-size: 12px;
                line-height: 1.3;
                overflow-wrap: anywhere;
            }

            .settings-hub__icon-button {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 28px;
                height: 28px;
                padding: 0;
                border: 0;
                border-radius: 6px;
                color: var(--vscode-foreground);
                background: transparent;
                cursor: pointer;
            }

            .settings-hub__icon-button:hover {
                background: var(--vscode-toolbar-hoverBackground);
            }

            .settings-hub__status {
                margin-bottom: 10px;
                padding: 7px 8px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 6px;
                color: var(--vscode-descriptionForeground);
                background: var(--vscode-editorWidget-background);
                font-size: 12px;
                line-height: 1.35;
            }

            .settings-hub__status--error {
                color: var(--vscode-errorForeground);
            }

            .settings-layout {
                display: grid;
                grid-template-columns: minmax(86px, 0.36fr) minmax(0, 1fr);
                gap: 10px;
                height: calc(100vh - 78px);
                min-height: 0;
            }

            .settings-window .settings-layout {
                grid-template-columns: 180px minmax(0, 1fr);
                gap: 18px;
                height: calc(100vh - 96px);
            }

            .settings-nav {
                display: flex;
                flex-direction: column;
                gap: 4px;
                min-width: 0;
                padding-right: 8px;
                border-right: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-input-border));
            }

            .settings-nav__item {
                display: grid;
                grid-template-columns: 16px minmax(0, 1fr);
                align-items: center;
                gap: 6px;
                min-height: 30px;
                padding: 6px;
                border: 0;
                border-radius: 6px;
                color: var(--vscode-descriptionForeground);
                background: transparent;
                font: inherit;
                font-size: 11px;
                line-height: 1.2;
                text-align: left;
                cursor: pointer;
            }

            .settings-nav__item:hover {
                color: var(--vscode-foreground);
                background: var(--vscode-toolbar-hoverBackground);
            }

            .settings-nav__item--active {
                color: var(--vscode-list-activeSelectionForeground);
                background: var(--vscode-list-activeSelectionBackground);
            }

            .settings-nav__item .codicon {
                justify-self: center;
            }

            .settings-nav__item strong {
                grid-column: 2;
                color: inherit;
                font-size: 10px;
                font-weight: 400;
                opacity: 0.8;
            }

            .settings-panel-stack {
                min-width: 0;
                min-height: 0;
                overflow: hidden;
            }

            .settings-panel {
                display: none;
                height: 100%;
                min-height: 0;
                overflow-y: auto;
                padding-right: 2px;
                box-sizing: border-box;
            }

            .settings-panel--active {
                display: flex;
                flex-direction: column;
                gap: 10px;
            }

            .settings-panel__header {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 8px;
                padding-bottom: 8px;
                border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-input-border));
            }

            .settings-panel__header h2 {
                margin: 0;
                font-size: 13px;
                font-weight: 600;
                line-height: 1.25;
            }

            .settings-panel__header p {
                margin: 3px 0 0;
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
                line-height: 1.3;
            }

            .settings-panel__header button {
                display: flex;
                align-items: center;
                gap: 5px;
                min-height: 26px;
                padding: 4px 7px;
                border: 1px solid var(--vscode-button-border, transparent);
                border-radius: 6px;
                color: var(--vscode-button-foreground);
                background: var(--vscode-button-background);
                font: inherit;
                font-size: 11px;
                cursor: pointer;
                white-space: nowrap;
            }

            .settings-panel__header button:hover {
                background: var(--vscode-button-hoverBackground);
            }

            .settings-section {
                padding: 11px 0 12px;
                border-top: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-input-border));
            }

            .settings-section__header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-bottom: 8px;
            }

            .settings-section__header h2 {
                margin: 0;
                font-size: 12px;
                font-weight: 600;
                line-height: 1.2;
                text-transform: uppercase;
            }

            .settings-section__header span {
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
                line-height: 1;
            }

            .settings-list {
                display: flex;
                flex-direction: column;
                gap: 8px;
                margin-bottom: 9px;
            }

            .settings-model {
                position: relative;
                padding: 8px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 6px;
                background: var(--vscode-editorWidget-background);
            }

            .settings-model--compact {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 10px;
                min-height: 42px;
                padding: 7px 9px;
            }

            .settings-model__main {
                min-width: 0;
                flex: 1 1 auto;
            }

            .settings-model__header {
                display: flex;
                align-items: flex-start;
                justify-content: flex-start;
                gap: 8px;
                margin-bottom: 2px;
            }

            .settings-model__header strong {
                min-width: 0;
                font-size: 12px;
                font-weight: 600;
                line-height: 1.3;
                overflow-wrap: anywhere;
            }

            .settings-model__header span {
                flex: 0 0 auto;
                padding: 2px 5px;
                border-radius: 4px;
                color: var(--vscode-badge-foreground);
                background: var(--vscode-badge-background);
                font-size: 10px;
                line-height: 1.1;
            }

            .settings-model__side {
                display: flex;
                flex: 0 0 auto;
                flex-direction: column;
                align-items: flex-end;
                justify-content: space-between;
                gap: 8px;
                min-height: 40px;
            }

            .settings-provider-chip {
                padding: 2px 5px;
                border-radius: 4px;
                color: var(--vscode-badge-foreground);
                background: var(--vscode-badge-background);
                font-size: 10px;
                line-height: 1.1;
                white-space: nowrap;
            }

            .settings-meta,
            .settings-empty {
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
                line-height: 1.35;
                overflow-wrap: anywhere;
            }

            .settings-tags {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin-top: 4px;
            }

            .settings-tags span {
                padding: 2px 5px;
                border-radius: 4px;
                color: var(--vscode-descriptionForeground);
                background: var(--vscode-input-background);
                font-size: 10px;
                line-height: 1.2;
            }

            .settings-card-actions {
                display: flex;
                justify-content: flex-end;
                gap: 4px;
                margin-top: 6px;
            }

            .settings-model--compact .settings-card-actions {
                flex: 0 0 auto;
                align-self: center;
                margin-top: 0;
            }

            .settings-card-actions button {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 24px;
                height: 24px;
                padding: 0;
                border: 0;
                border-radius: 5px;
                color: var(--vscode-descriptionForeground);
                background: transparent;
                cursor: pointer;
            }

            .settings-card-actions button:hover {
                color: var(--vscode-foreground);
                background: var(--vscode-toolbar-hoverBackground);
            }

            .settings-provider,
            .settings-brain-status {
                padding: 8px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 6px;
                background: var(--vscode-editorWidget-background);
            }

            .settings-provider strong {
                display: block;
                margin-bottom: 4px;
                font-size: 12px;
                line-height: 1.25;
            }

            .settings-actions {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 6px;
            }

            .settings-actions button {
                display: flex;
                align-items: center;
                justify-content: flex-start;
                gap: 6px;
                min-width: 0;
                min-height: 28px;
                padding: 5px 7px;
                border: 1px solid var(--vscode-button-border, transparent);
                border-radius: 6px;
                color: var(--vscode-button-secondaryForeground);
                background: var(--vscode-button-secondaryBackground);
                font: inherit;
                font-size: 11px;
                line-height: 1.2;
                cursor: pointer;
                overflow: hidden;
            }

            .settings-actions button:hover {
                background: var(--vscode-button-secondaryHoverBackground);
            }

            .settings-actions .codicon {
                flex: 0 0 auto;
            }

            .settings-modal {
                position: fixed;
                inset: 0;
                z-index: 30;
                display: grid;
                place-items: center;
                padding: 24px;
                background: rgba(0, 0, 0, 0.46);
                box-sizing: border-box;
            }

            .settings-modal[hidden] {
                display: none;
            }

            .settings-dialog {
                width: min(720px, 100%);
                max-height: min(760px, calc(100vh - 48px));
                overflow-y: auto;
                padding: 16px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 8px;
                color: var(--vscode-foreground);
                background: var(--vscode-editor-background);
                box-shadow: 0 16px 48px rgba(0, 0, 0, 0.42);
                box-sizing: border-box;
            }

            .settings-dialog__header {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 12px;
                margin-bottom: 14px;
            }

            .settings-dialog__header h2 {
                margin: 0;
                font-size: 16px;
                font-weight: 600;
                line-height: 1.25;
            }

            .settings-dialog__header p {
                margin: 3px 0 0;
                color: var(--vscode-descriptionForeground);
                font-size: 12px;
                line-height: 1.35;
            }

            .settings-form-grid {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 10px;
            }

            .settings-form-grid label,
            .settings-fieldset {
                display: flex;
                flex-direction: column;
                gap: 5px;
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
                line-height: 1.2;
            }

            .settings-form-grid input {
                width: 100%;
                min-height: 28px;
                padding: 4px 7px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 5px;
                color: var(--vscode-input-foreground);
                background: var(--vscode-input-background);
                font: inherit;
                font-size: 12px;
                box-sizing: border-box;
            }

            .settings-fieldset {
                margin: 12px 0 0;
                padding: 10px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 6px;
            }

            .settings-fieldset legend {
                padding: 0 4px;
                color: var(--vscode-foreground);
                font-size: 12px;
                font-weight: 600;
            }

            .settings-checkbox-grid {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: 8px;
            }

            .settings-checkbox-grid label {
                display: flex;
                flex-direction: row;
                align-items: center;
                gap: 6px;
                color: var(--vscode-foreground);
                font-size: 12px;
            }

            .settings-dialog__footer {
                display: flex;
                justify-content: flex-end;
                gap: 8px;
                margin-top: 14px;
            }

            .settings-dialog__footer button {
                display: flex;
                align-items: center;
                gap: 6px;
                min-height: 30px;
                padding: 5px 10px;
                border: 1px solid var(--vscode-button-border, transparent);
                border-radius: 6px;
                color: var(--vscode-button-secondaryForeground);
                background: var(--vscode-button-secondaryBackground);
                font: inherit;
                font-size: 12px;
                cursor: pointer;
            }

            .settings-dialog__footer button[type="submit"] {
                color: var(--vscode-button-foreground);
                background: var(--vscode-button-background);
            }

            .settings-dialog__footer button:hover {
                background: var(--vscode-button-secondaryHoverBackground);
            }

            .settings-dialog__footer button[type="submit"]:hover {
                background: var(--vscode-button-hoverBackground);
            }

            @media (max-width: 380px) {
                .settings-layout {
                    grid-template-columns: 1fr;
                    height: calc(100vh - 78px);
                }

                .settings-nav {
                    flex-direction: row;
                    overflow-x: auto;
                    padding-right: 0;
                    padding-bottom: 8px;
                    border-right: 0;
                    border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-input-border));
                }

                .settings-nav__item {
                    flex: 0 0 auto;
                    min-width: 78px;
                }
            }

            @keyframes boot-content-in {
                from {
                    opacity: 0;
                    transform: translateY(4px);
                }

                to {
                    opacity: 1;
                    transform: translateY(0);
                }
            }

            @keyframes boot-dot {
                0%,
                70%,
                100% {
                    opacity: 0.28;
                    transform: scale(1);
                }

                35% {
                    opacity: 0.9;
                    transform: scale(1.9);
                }
            }

            @keyframes message-in {
                from {
                    opacity: 0;
                    transform: translateY(5px);
                }

                to {
                    opacity: 1;
                    transform: translateY(0);
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .boot-screen,
                .boot-screen__content,
                .boot-loader__dot,
                .chat-message {
                    animation: none;
                    transition: none;
                }
            }
        </style>
    `;
}
