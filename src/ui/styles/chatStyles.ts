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
                padding: 14px 14px 20px;
                overflow-y: auto;
                box-sizing: border-box;
                user-select: text;
                -webkit-user-select: text;
            }

            .chat-messages--empty {
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .chat-messages[hidden] {
                display: none;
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
                line-height: 1.6;
                box-sizing: border-box;
                user-select: text;
                -webkit-user-select: text;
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
                user-select: text;
                -webkit-user-select: text;
            }

            .message-code-block__header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 6px 9px;
                border-bottom: 1px solid var(--vscode-input-border);
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
                line-height: 1;
            }

            .message-code-block__language {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .message-code-block__copy {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 22px;
                height: 22px;
                padding: 0;
                border: 0;
                border-radius: 5px;
                color: var(--vscode-descriptionForeground);
                background: transparent;
                cursor: pointer;
                flex: none;
                user-select: none;
                -webkit-user-select: none;
            }

            .message-code-block__copy:hover {
                color: var(--vscode-foreground);
                background: var(--vscode-toolbar-hoverBackground);
            }

            .message-code-block pre {
                margin: 0;
                padding: 10px;
                overflow-x: auto;
                user-select: text;
                -webkit-user-select: text;
            }

            .message-code-block code {
                color: var(--vscode-editor-foreground);
                font-family: var(--vscode-editor-font-family);
                font-size: var(--vscode-editor-font-size);
                line-height: 1.6;
                white-space: pre;
                user-select: text;
                -webkit-user-select: text;
            }

            .chat-message--user .chat-message__content {
                max-width: 92%;
                padding: 8px 10px;
                border-radius: 8px;
                color: var(--vscode-foreground);
                background: var(--vscode-editorWidget-background);
            }

            .chat-message--assistant .chat-message__content {
                width: 100%;
                padding: 0;
                color: var(--vscode-foreground);
                background: transparent;
            }

            .chat-activity {
                margin: 0 0 12px;
                color: var(--vscode-descriptionForeground);
                background: transparent;
                box-sizing: border-box;
            }

            .chat-activity__header {
                display: grid;
                grid-template-columns: 14px minmax(0, 1fr) 12px;
                align-items: center;
                gap: 6px;
                width: 100%;
                min-height: 28px;
                padding: 4px 0;
                border: 0;
                color: inherit;
                background: transparent;
                text-align: left;
                cursor: pointer;
            }

            .chat-activity__header:hover {
                background: var(--vscode-toolbar-hoverBackground);
            }

            .chat-activity__header:focus-visible {
                outline: 1px solid var(--vscode-focusBorder);
                outline-offset: -1px;
            }

            .chat-activity__header-icon {
                color: var(--vscode-descriptionForeground);
                font-size: 12px;
            }

            .chat-activity--completed .chat-activity__header-icon {
                color: var(--vscode-testing-iconPassed, #73c991);
            }

            .chat-activity--failed .chat-activity__header-icon {
                color: var(--vscode-errorForeground);
            }

            .chat-activity__heading {
                display: flex;
                align-items: baseline;
                gap: 7px;
                min-width: 0;
            }

            .chat-activity__step-copy {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            .chat-activity__title,
            .chat-activity__step-label {
                overflow: hidden;
                color: var(--vscode-foreground);
                font-size: 12px;
                font-weight: 500;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .chat-activity__summary,
            .chat-activity__step-detail {
                margin-top: 1px;
                overflow: hidden;
                font-size: 10px;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .chat-activity__chevron {
                font-size: 10px;
                transition: transform 120ms ease;
            }

            .chat-activity__duration {
                margin: 0;
                flex-shrink: 0;
                font-size: 11px;
                font-variant-numeric: tabular-nums;
                color: var(--vscode-descriptionForeground);
            }

            .chat-activity__duration::before {
                content: "·";
                margin-right: 7px;
            }

            .chat-activity__step-detail {
                white-space: pre-wrap;
                overflow-wrap: anywhere;
            }

            .chat-activity--collapsed .chat-activity__chevron {
                transform: rotate(180deg);
            }

            .chat-activity__steps {
                padding: 2px 8px 8px 12px;
                border-top: 0;
            }

            .chat-activity__steps[hidden] {
                display: none;
            }

            .chat-activity__step {
                position: relative;
                display: grid;
                grid-template-columns: 16px minmax(0, 1fr);
                align-items: start;
                gap: 7px;
                min-height: 27px;
                padding-top: 7px;
            }

            .chat-activity__step:not(:last-child)::after {
                position: absolute;
                top: 22px;
                bottom: -5px;
                left: 7px;
                width: 1px;
                background: var(--vscode-widget-border, var(--vscode-input-border));
                content: "";
            }

            .chat-activity__step-icon {
                margin-top: 1px;
                color: var(--vscode-descriptionForeground);
                font-size: 12px;
            }

            .chat-activity__step--running .chat-activity__step-icon {
                color: var(--vscode-progressBar-background);
            }

            .chat-activity__step--completed .chat-activity__step-icon {
                color: var(--vscode-testing-iconPassed, #73c991);
            }

            .chat-activity__step--failed .chat-activity__step-icon {
                color: var(--vscode-errorForeground);
            }

            .chat-activity__step--waiting .chat-activity__step-icon {
                color: var(--vscode-notificationsWarningIcon-foreground, #cca700);
            }

            .chat-activity--provider-failure .chat-activity__header-icon,
            .chat-activity--rate-limit .chat-activity__header-icon {
                color: var(--vscode-notificationsWarningIcon-foreground, #cca700);
            }

            .chat-activity-receipt {
                width: 100%;
                margin: 0 0 10px;
                color: var(--vscode-descriptionForeground);
            }

            .chat-activity-receipt__summary {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin-bottom: 4px;
            }

            .chat-activity-receipt__chip {
                display: inline-flex;
                align-items: center;
                max-width: 100%;
                gap: 4px;
                padding: 2px 6px;
                border: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
                border-radius: 999px;
                color: var(--vscode-descriptionForeground);
                background: var(--vscode-editorWidget-background);
                font-size: 10px;
                line-height: 1.2;
            }

            .chat-activity-receipt__chip .codicon {
                font-size: 10px;
            }

            .chat-activity-receipt__chip--success {
                border-color: color-mix(in srgb, var(--vscode-testing-iconPassed, #73c991) 55%, transparent);
                color: var(--vscode-testing-iconPassed, #73c991);
            }

            .chat-activity-receipt__chip--danger {
                border-color: color-mix(in srgb, var(--vscode-errorForeground) 55%, transparent);
                color: var(--vscode-errorForeground);
            }

            .chat-activity-receipt__chip--warning {
                border-color: color-mix(in srgb, var(--vscode-notificationsWarningIcon-foreground, #cca700) 55%, transparent);
                color: var(--vscode-notificationsWarningIcon-foreground, #cca700);
            }

            .chat-activity-receipt__chip--info {
                border-color: color-mix(in srgb, var(--vscode-textLink-foreground) 45%, transparent);
                color: var(--vscode-textLink-foreground);
            }

            .chat-activity-receipt > summary::-webkit-details-marker {
                display: none;
            }

            .chat-activity-receipt--failed > summary {
                color: var(--vscode-errorForeground);
            }

            .chat-activity-receipt--completed.chat-activity-receipt--attention > summary {
                color: var(--vscode-notificationsWarningIcon-foreground, var(--vscode-foreground));
            }

            .chat-activity-receipt[open] > summary .codicon-chevron-right {
                transform: rotate(90deg);
            }

            .chat-activity-receipt__trigger {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 4px 0;
                min-height: 24px;
                list-style: none;
                border: 0;
                color: inherit;
                background: transparent;
                font: inherit;
                font-size: 11px;
                cursor: pointer;
            }

            .chat-activity-receipt__trigger:hover {
                color: var(--vscode-foreground);
            }

            .chat-activity-receipt__trigger .codicon {
                color: inherit;
                font-size: 11px;
            }

            .chat-activity-receipt__undo {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                margin-left: 8px;
                padding: 2px 0;
                border: 0;
                color: var(--vscode-textLink-foreground);
                background: transparent;
                font: inherit;
                font-size: 10px;
                cursor: pointer;
            }

            .chat-activity-receipt__undo:hover {
                color: var(--vscode-textLink-activeForeground, var(--vscode-textLink-foreground));
            }

            .chat-activity-receipt__details {
                max-width: 560px;
                margin-top: 4px;
                padding: 3px 8px 8px;
                border: 0;
                border-radius: 7px;
                background: var(--vscode-editorWidget-background);
            }

            .chat-activity-receipt__details[hidden] {
                display: none;
            }

            .chat-activity-receipt__details .chat-activity__steps {
                padding: 0;
            }

            .agent-plan {
                margin: 7px 0 4px;
                padding: 8px;
                border: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
                border-radius: 7px;
                background: var(--vscode-sideBar-background, var(--vscode-editor-background));
            }

            .agent-plan__header {
                display: grid;
                grid-template-columns: 16px minmax(0, 1fr);
                gap: 7px;
                align-items: start;
            }

            .agent-plan__icon {
                margin-top: 1px;
                color: var(--vscode-textLink-foreground);
                font-size: 13px;
            }

            .agent-plan__copy {
                min-width: 0;
            }

            .agent-plan h3,
            .agent-plan__section h4 {
                margin: 0 0 5px;
                color: var(--vscode-foreground);
                font-size: 11px;
                font-weight: 600;
                line-height: 1.25;
            }

            .agent-plan__section {
                margin-top: 7px;
            }

            .agent-plan__section h4 {
                display: flex;
                align-items: center;
                gap: 5px;
                margin-bottom: 3px;
                color: var(--vscode-descriptionForeground);
            }

            .agent-plan__summary {
                margin: 0 0 6px;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
                line-height: 1.35;
                overflow-wrap: anywhere;
            }

            .agent-plan__list {
                margin: 0;
                padding-left: 16px;
            }

            .agent-plan__list li {
                margin: 3px 0;
                color: var(--vscode-foreground);
                font-size: 10px;
                line-height: 1.35;
                overflow-wrap: anywhere;
            }

            .agent-plan__meta {
                display: flex;
                flex-direction: column;
                gap: 3px;
                margin-top: 7px;
                padding-top: 6px;
                border-top: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
            }

            .agent-plan__meta span {
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
                line-height: 1.3;
                overflow-wrap: anywhere;
            }

            .agent-run-history {
                display: flex;
                flex-direction: column;
                gap: 8px;
                margin-top: 8px;
                padding-top: 8px;
                border-top: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
            }

            .agent-run-history__summary {
                color: var(--vscode-foreground);
                font-size: 11px;
                font-weight: 600;
                line-height: 1.3;
                overflow-wrap: anywhere;
            }

            .agent-run-history__card {
                padding: 7px;
                border: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
                border-radius: 6px;
                background: var(--vscode-sideBar-background, var(--vscode-editor-background));
            }

            .agent-run-history__card--success {
                border-color: color-mix(in srgb, var(--vscode-testing-iconPassed, #73c991) 45%, var(--vscode-widget-border, var(--vscode-input-border)));
            }

            .agent-run-history__card--warning {
                border-color: color-mix(in srgb, var(--vscode-notificationsWarningIcon-foreground, #cca700) 55%, var(--vscode-widget-border, var(--vscode-input-border)));
            }

            .agent-run-history__card--info {
                border-color: color-mix(in srgb, var(--vscode-textLink-foreground) 45%, var(--vscode-widget-border, var(--vscode-input-border)));
            }

            .agent-run-history__card--danger {
                border-color: color-mix(in srgb, var(--vscode-errorForeground) 55%, var(--vscode-widget-border, var(--vscode-input-border)));
            }

            .agent-run-history__card-heading {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-bottom: 4px;
                color: var(--vscode-foreground);
                font-size: 11px;
            }

            .agent-run-history__card-heading span {
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
            }

            .agent-run-history__card p,
            .agent-run-history__card li {
                margin: 2px 0;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
                line-height: 1.35;
                overflow-wrap: anywhere;
            }

            .agent-run-history__card ul {
                margin: 4px 0 0;
                padding-left: 15px;
            }

            .agent-run-history__section h3 {
                margin: 0 0 4px;
                color: var(--vscode-foreground);
                font-size: 11px;
                font-weight: 600;
                line-height: 1.2;
            }

            .agent-run-history__section ul {
                margin: 0;
                padding-left: 16px;
            }

            .agent-run-history__section li,
            .agent-run-history__empty {
                margin: 2px 0;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
                line-height: 1.35;
                overflow-wrap: anywhere;
            }

            .agent-run-history__tool {
                margin: 4px 0;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
            }

            .agent-run-history__tool summary {
                color: var(--vscode-foreground);
                cursor: pointer;
                overflow-wrap: anywhere;
            }

            .agent-run-history__tool pre {
                max-height: 180px;
                margin: 5px 0;
                padding: 7px;
                overflow: auto;
                border: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
                border-radius: 5px;
                color: var(--vscode-editor-foreground);
                background: var(--vscode-textCodeBlock-background, var(--vscode-editor-background));
                font-family: var(--vscode-editor-font-family);
                font-size: 10px;
                line-height: 1.4;
                white-space: pre;
            }

            .chat-approval {
                margin: 9px 0 2px;
                padding: 9px;
                border: 1px solid var(--vscode-notificationsWarningIcon-foreground, #cca700);
                border-radius: 6px;
                background: var(--vscode-editor-background);
            }

            .chat-approval__heading {
                display: flex;
                align-items: flex-start;
                gap: 7px;
            }

            .chat-approval__icon {
                margin-top: 1px;
                color: var(--vscode-notificationsWarningIcon-foreground, #cca700);
            }

            .chat-approval__copy {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
                font-size: 11px;
            }

            .chat-approval__copy strong {
                color: var(--vscode-foreground);
                font-size: 12px;
            }

            .chat-approval__meta {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin-top: 7px;
            }

            .chat-approval__chip {
                display: inline-flex;
                align-items: center;
                max-width: 100%;
                padding: 2px 6px;
                overflow: hidden;
                border: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
                border-radius: 999px;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
                line-height: 1.2;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .chat-approval__chip--write {
                color: var(--vscode-textLink-foreground);
            }

            .chat-approval__chip--destructive {
                border-color: var(--vscode-errorForeground);
                color: var(--vscode-errorForeground);
            }

            .chat-approval__chip--file {
                max-width: 180px;
            }

            .chat-approval__diff {
                max-height: 240px;
                margin: 9px 0;
                padding: 7px 0;
                overflow: auto;
                border: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
                border-radius: 4px;
                color: var(--vscode-editor-foreground);
                background: var(--vscode-textCodeBlock-background, var(--vscode-editor-background));
                font-family: var(--vscode-editor-font-family);
                font-size: 10px;
                line-height: 1.6;
            }

            .chat-approval__diff-line {
                display: block;
                min-width: max-content;
                padding: 0 7px;
                white-space: pre;
            }

            .chat-approval__diff-truncated {
                margin: -4px 0 8px;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
            }

            .chat-approval__diff-line--added {
                color: var(--vscode-gitDecoration-addedResourceForeground, #73c991);
                background: var(--vscode-diffEditor-insertedLineBackground);
            }

            .chat-approval__diff-line--removed {
                color: var(--vscode-gitDecoration-deletedResourceForeground, #f14c4c);
                background: var(--vscode-diffEditor-removedLineBackground);
            }

            .chat-approval__actions {
                display: flex;
                justify-content: flex-end;
                gap: 6px;
            }

            .chat-approval__button {
                min-height: 25px;
                padding: 3px 9px;
                border: 1px solid transparent;
                border-radius: 4px;
                font: inherit;
                font-size: 11px;
                cursor: pointer;
            }

            .chat-approval__button--primary {
                color: var(--vscode-button-foreground);
                background: var(--vscode-button-background);
            }

            .chat-approval__button--primary:hover:not(:disabled) {
                background: var(--vscode-button-hoverBackground);
            }

            .chat-approval__button--secondary {
                border-color: var(--vscode-button-secondaryBackground);
                color: var(--vscode-button-secondaryForeground);
                background: var(--vscode-button-secondaryBackground);
            }

            .chat-approval__button:disabled {
                cursor: default;
                opacity: 0.65;
            }

            .chat-approval--approved {
                border-color: var(--vscode-testing-iconPassed, #73c991);
            }

            .chat-approval--denied {
                opacity: 0.72;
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
                --nav-control-radius: 6px;
                --nav-menu-radius: 8px;
                position: relative;
                flex: none;
                margin: 0 12px 12px;
                padding: 10px;
                border: 1px solid var(--vscode-input-border, var(--vscode-widget-border, transparent));
                border-radius: var(--nav-menu-radius);
                background: var(--vscode-input-background);
                transition: border-color 120ms ease, box-shadow 120ms ease;
            }

            .chat-input [hidden] {
                display: none !important;
            }

            .chat-input button,
            .chat-input summary {
                font-family: inherit;
            }

            .chat-input .repo-chip {
                border-radius: var(--nav-control-radius);
            }

            .chat-input .repo-chip__remove {
                border-radius: 4px;
            }

            .chat-input:focus-within {
                border-color: var(--vscode-focusBorder);
            }

            .chat-input__options {
                flex: none;
            }

            .chat-input__options > summary {
                display: grid;
                place-items: center;
                width: 28px;
                height: 28px;
                border-radius: var(--nav-control-radius);
                color: var(--vscode-descriptionForeground);
                cursor: pointer;
                list-style: none;
            }

            .chat-input__options > summary::-webkit-details-marker {
                display: none;
            }

            .chat-input__options > summary:hover,
            .chat-input__options[open] > summary {
                color: var(--vscode-foreground);
                background: var(--vscode-toolbar-hoverBackground);
            }

            #chat-options-trigger[data-autonomy="autoEdit"] {
                color: var(--vscode-textLink-foreground);
            }

            .chat-composer-menu {
                position: fixed;
                visibility: hidden;
                z-index: 21;
                display: flex;
                flex-direction: column;
                gap: 2px;
                width: min(280px, calc(100vw - 24px));
                max-height: min(360px, 60vh);
                overflow-y: auto;
                box-sizing: border-box;
                padding: 6px;
                border: 1px solid var(--vscode-widget-border, var(--vscode-input-border));
                border-radius: var(--nav-menu-radius);
                background: var(--vscode-dropdown-background);
                color: var(--vscode-dropdown-foreground);
                box-shadow: 0 4px 16px var(--vscode-widget-shadow);
            }

            .chat-input__options:not([open]) > .chat-input__options-panel {
                display: none;
            }

            #chat-options-root {
                display: flex;
                flex-direction: column;
            }

            .chat-input__options-back {
                margin-bottom: 4px;
            }

            .chat-composer-menu .chat-model-menu__option:first-child {
                margin-bottom: 0;
                box-shadow: none;
            }

            .chat-choice-menu .chat-model-menu__provider {
                white-space: normal;
                overflow: visible;
                line-height: 1.4;
                font-size: 11px;
            }

            .chat-input__option-heading {
                padding: 8px 8px 4px;
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
            }

            .chat-input__options-panel button:not(.chat-choice-menu__option) {
                display: flex;
                align-items: center;
                gap: 8px;
                width: 100%;
                min-height: 32px;
                height: auto;
                margin: 0;
                padding: 7px 8px;
                border: 0;
                border-radius: 4px;
                background: transparent;
                color: var(--vscode-dropdown-foreground);
                font: inherit;
                font-size: 12px;
                text-align: left;
                cursor: pointer;
            }

            .chat-input__options-panel button:hover {
                background: var(--vscode-list-hoverBackground);
            }

            #chat-runtime-label,
            #chat-autonomy-label {
                margin-left: auto;
                color: var(--vscode-descriptionForeground);
                font-size: 11px;
            }

            .chat-input :is(button, summary):focus-visible {
                outline: 1px solid var(--vscode-focusBorder);
                outline-offset: 1px;
            }

            .chat-input--dragging {
                border-color: var(--vscode-focusBorder);
                box-shadow: 0 0 0 1px var(--vscode-focusBorder);
            }

            .chat-input__attachments,
            .chat-message__attachments {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                min-width: 0;
            }

            .chat-input__attachments[hidden] {
                display: none;
            }

            .chat-input__attachments {
                margin-bottom: 8px;
            }

            .chat-message__attachments {
                justify-content: flex-end;
                max-width: 82%;
                margin-top: 5px;
            }

            .repo-chip {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                max-width: 100%;
                min-width: 0;
                height: 22px;
                padding: 0 6px;
                border: 1px solid currentColor;
                border-radius: 11px;
                background: var(--vscode-editorWidget-background);
                font-size: 11px;
                line-height: 20px;
                box-sizing: border-box;
            }

            .repo-chip__name {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .repo-chip__remove {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 16px;
                height: 16px;
                margin-right: -3px;
                padding: 0;
                border: 0;
                border-radius: 50%;
                color: inherit;
                background: transparent;
                cursor: pointer;
            }

            .repo-chip__remove:hover {
                background: var(--vscode-toolbar-hoverBackground);
            }

            .repo-chip--source {
                color: var(--vscode-charts-blue, #3794ff);
            }

            .repo-chip--test {
                color: var(--vscode-testing-iconPassed, #73c991);
            }

            .repo-chip--docs {
                color: var(--vscode-charts-purple, #b180d7);
            }

            .repo-chip--config {
                color: var(--vscode-charts-orange, #d18616);
            }

            .repo-chip--folder {
                color: var(--vscode-charts-yellow, #cca700);
            }

            .repo-chip--other {
                color: var(--vscode-descriptionForeground);
            }

            .chat-input__textarea {
                width: 100%;
                min-height: 40px;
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
                gap: 4px;
                margin-top: 6px;
            }

            .chat-input__actions {
                display: flex;
                align-items: center;
                flex: 1 1 auto;
                flex-wrap: nowrap;
                gap: 2px;
                min-width: 0;
            }

            .chat-input__action,
            .chat-input__send{
                width: 28px;
                height: 28px;
                border: 0;
                border-radius: var(--nav-control-radius);
                cursor: pointer;
            }

            .chat-input__action {
                flex: none;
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

            .chat-input__select-trigger {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                min-width: 0;
                height: 28px;
                padding: 0 6px;
                border: 1px solid transparent;
                border-radius: var(--nav-control-radius);
                color: var(--vscode-descriptionForeground);
                background: transparent;
                font: inherit;
                font-size: 11px;
                cursor: pointer;
            }

            .chat-input__select-trigger:hover,
            .chat-input__select-trigger[aria-expanded="true"] {
                color: var(--vscode-foreground);
                background: var(--vscode-toolbar-hoverBackground);
            }

            .chat-input__mode-toggle {
                flex-shrink: 0;
            }

            .chat-input__preference-trigger {
                flex: none;
                min-width: 28px;
                justify-content: center;
                padding-right: 5px;
                padding-left: 5px;
            }

            .chat-input__preference-label {
                max-width: 100px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            #chat-autonomy-trigger[data-autonomy="autoEdit"] {
                color: var(--vscode-textLink-foreground);
            }

            @media (max-width: 520px) {
                .chat-input__preference-label {
                    display: none;
                }
            }

            .chat-input__model-picker {
                min-width: 28px;
                max-width: min(180px, 35vw);
                flex: 0 1 auto;
                margin-left: 2px;
            }

            .chat-input__model-trigger {
                max-width: 100%;
                overflow: hidden;
            }

            .chat-input__model-current {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .chat-input__model-trigger .codicon-chevron-down {
                margin-left: auto;
                font-size: 10px;
                transition: transform 120ms ease;
            }

            .chat-input__model-picker--open .codicon-chevron-down {
                transform: rotate(180deg);
            }

            .chat-input__mode-toggle[aria-expanded="true"] .codicon-chevron-down {
                transform: rotate(180deg);
            }

            .chat-input__mode-toggle > .codicon-chevron-down {
                font-size: 10px;
            }

            .chat-model-menu[hidden] {
                display: none;
            }

            .chat-model-menu__option {
                display: grid;
                grid-template-columns: 18px minmax(0, 1fr) 16px;
                align-items: center;
                gap: 7px;
                width: 100%;
                min-height: 38px;
                padding: 5px 7px;
                border: 0;
                border-radius: 5px;
                color: var(--vscode-dropdown-foreground);
                background: transparent;
                text-align: left;
                font: inherit;
                cursor: pointer;
            }

            .chat-model-menu__option:hover,
            .chat-model-menu__option:focus-visible {
                outline: none;
                color: var(--vscode-list-activeSelectionForeground);
                background: var(--vscode-list-hoverBackground);
            }

            .chat-model-menu__option[aria-selected="true"] {
                color: var(--vscode-list-activeSelectionForeground);
                background: var(--vscode-list-activeSelectionBackground);
            }

            .chat-model-menu__option:first-child {
                margin-bottom: 3px;
                box-shadow: 0 1px 0 var(--vscode-widget-border, var(--vscode-input-border));
            }

            .chat-model-menu__copy {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            .chat-model-menu__label,
            .chat-model-menu__provider {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .chat-model-menu__label {
                font-size: 12px;
                font-weight: 500;
            }

            .chat-model-menu__provider {
                margin-top: 1px;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
            }

            .chat-model-menu__option[aria-selected="true"] .chat-model-menu__provider {
                color: inherit;
                opacity: 0.75;
            }

            .chat-model-menu__check {
                visibility: hidden;
            }

            .chat-model-menu__option[aria-selected="true"] .chat-model-menu__check {
                visibility: visible;
            }

            .chat-input__send {
                display: flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 28px;
                width: 28px;
                height: 28px;
                margin-left: auto;
                padding: 0;
                border: 0;
                border-radius: var(--nav-control-radius);
                color: var(--vscode-button-foreground);
                background: var(--vscode-button-background);
                cursor: pointer;
                appearance: none;
            }

            .chat-input__send:hover {
                background: var(--vscode-button-hoverBackground);
            }

            .chat-input__send--stop {
                color: var(--vscode-button-foreground);
                background: var(--vscode-errorForeground, #f14c4c);
            }

            .chat-input__send--stop:hover {
                background: color-mix(in srgb, var(--vscode-errorForeground, #f14c4c) 82%, white);
            }

            @media (max-width: 340px) {
                .chat-input__footer {
                    gap: 3px;
                }
                .chat-input__actions {
                    gap: 1px;
                }
                .chat-input__model-picker {
                    margin-left: 0;
                }
                .chat-input__mode-toggle > .codicon:first-child {
                    display: none;
                }
                .chat-input {
                    margin: 0 8px 8px;
                    padding: 8px;
                }
                .chat-messages {
                    padding-right: 10px;
                    padding-left: 10px;
                }
                .chat-input__model-picker {
                    max-width: 27vw;
                }
                .chat-input__model-trigger > .codicon:first-child {
                    display: none;
                }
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
                min-height: 40px;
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

            .settings-model--disabled {
                border-style: dashed;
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

            .settings-model--disabled .settings-model__header strong,
            .settings-model--disabled .settings-meta,
            .settings-model--disabled .settings-tags span {
                color: var(--vscode-disabledForeground, var(--vscode-descriptionForeground));
            }

            .settings-model--disabled .settings-model__status {
                color: var(--vscode-disabledForeground, var(--vscode-descriptionForeground));
                background: var(--vscode-input-background);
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

            .settings-form-grid input,
            .settings-form-grid select,
            .settings-form-grid textarea {
                width: 100%;
                padding: 5px 8px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 5px;
                color: var(--vscode-input-foreground);
                background: var(--vscode-input-background);
                font: inherit;
                font-size: 12px;
                box-sizing: border-box;
            }

            .settings-form-grid input:focus,
            .settings-form-grid textarea:focus,
            .settings-select__trigger:focus-visible {
                outline: none;
                border-color: var(--vscode-focusBorder);
                box-shadow: 0 0 0 1px var(--vscode-focusBorder);
            }

            .settings-form-grid input,
            .settings-form-grid select {
                min-height: 28px;
            }

            .settings-form-grid textarea {
                min-height: 92px;
                resize: vertical;
                font-family: var(--vscode-editor-font-family);
                line-height: 1.35;
            }

            .settings-select {
                position: relative;
                width: 100%;
                min-width: 0;
            }

            .settings-select__trigger {
                display: grid;
                grid-template-columns: minmax(0, 1fr) 16px;
                align-items: center;
                gap: 8px;
                width: 100%;
                min-height: 30px;
                padding: 4px 7px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 5px;
                color: var(--vscode-input-foreground);
                background: var(--vscode-input-background);
                font: inherit;
                font-size: 12px;
                text-align: left;
                cursor: pointer;
                box-sizing: border-box;
            }

            .settings-select__trigger:hover {
                background: var(--vscode-list-hoverBackground);
            }

            .settings-select__copy {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            .settings-select__label,
            .settings-select__meta {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .settings-select__label {
                color: var(--vscode-input-foreground);
                font-size: 12px;
                line-height: 1.3;
            }

            .settings-select__meta {
                margin-top: 1px;
                color: var(--vscode-descriptionForeground);
                font-size: 10px;
                line-height: 1.2;
            }

            .settings-select__menu {
                top: calc(100% + 6px);
                bottom: auto;
                left: 0;
                width: min(100%, 420px);
                max-height: min(260px, 45vh);
            }

            .settings-select--open {
                z-index: 25;
            }

            .settings-select--open .codicon-chevron-down {
                transform: rotate(180deg);
            }

            .settings-context-form {
                display: flex;
                flex-direction: column;
                gap: 12px;
                padding: 10px;
                border: 1px solid var(--vscode-input-border);
                border-radius: 6px;
                background: var(--vscode-editorWidget-background);
            }

            .settings-context-form .settings-form-grid {
                grid-template-columns: 1fr;
            }

            .settings-window .settings-context-form .settings-form-grid {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .settings-context-toggle {
                display: flex;
                flex-direction: row;
                align-items: center;
                gap: 7px;
                color: var(--vscode-foreground);
                font-size: 12px;
                font-weight: 600;
            }

            .settings-context-toggle input[type="checkbox"],
            .settings-checkbox-grid input[type="checkbox"] {
                appearance: none;
                display: grid;
                place-content: center;
                flex: 0 0 14px;
                width: 14px;
                height: 14px;
                min-height: 14px;
                margin: 0;
                padding: 0;
                border: 1px solid var(--vscode-checkbox-border, var(--vscode-input-border));
                border-radius: 4px;
                color: var(--vscode-checkbox-foreground, var(--vscode-foreground));
                background: var(--vscode-checkbox-background, var(--vscode-input-background));
                cursor: pointer;
                box-sizing: border-box;
            }

            .settings-context-toggle input[type="checkbox"]::before,
            .settings-checkbox-grid input[type="checkbox"]::before {
                content: "";
                width: 7px;
                height: 4px;
                border: 2px solid currentColor;
                border-top: 0;
                border-right: 0;
                opacity: 0;
                transform: rotate(-45deg) translateY(-1px);
            }

            .settings-context-toggle input[type="checkbox"]:checked,
            .settings-checkbox-grid input[type="checkbox"]:checked {
                border-color: var(--vscode-button-background);
                background: var(--vscode-button-background);
            }

            .settings-context-toggle input[type="checkbox"]:checked::before,
            .settings-checkbox-grid input[type="checkbox"]:checked::before {
                opacity: 1;
            }

            .settings-context-toggle input[type="checkbox"]:focus-visible,
            .settings-checkbox-grid input[type="checkbox"]:focus-visible {
                outline: none;
                box-shadow: 0 0 0 1px var(--vscode-focusBorder);
            }

            .settings-context-form .settings-actions {
                grid-template-columns: minmax(0, 220px);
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

            @keyframes nav-activity-progress {
                from {
                    left: -38%;
                }

                to {
                    left: 100%;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .boot-screen,
                .boot-screen__content,
                .boot-loader__dot,
                .chat-message,
                .chat-activity,
                .chat-activity__progress::after {
                    animation: none;
                    transition: none;
                }
            }
        </style>
    `;
}
