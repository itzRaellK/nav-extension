import { extractWorkspaceDropValues } from "./workspaceDrop";
import { createActivityTimer, formatDurationMs } from "./activityTiming";
import { getPopoverPosition } from "./popoverPosition";

export function renderChatInputScript(): string {
  return `
        <script>
            const vscode = acquireVsCodeApi();

            const bootScreen = document.getElementById('boot-screen');
            const messagesContainer = document.getElementById('chat-messages');
            const statusElement = document.getElementById('chat-status');
            const chatOptions = document.getElementById('chat-options');
            const chatOptionsTrigger = document.getElementById('chat-options-trigger');
            const chatOptionsPanel = document.querySelector('.chat-input__options-panel');
            const textarea = document.getElementById('chat-message');
            const sendButton = document.getElementById('send-message-button');
            const chatInput = document.querySelector('.chat-input');
            const chatDropZone = document.querySelector('.chat-shell');
            const attachmentList = document.getElementById('chat-attachment-list');
            const attachButton = document.getElementById('attach-button');
            const navBrainIndexButton = document.getElementById('navbrain-index-button');
            const navBrainEmbeddingsButton = document.getElementById('navbrain-embeddings-button');
            const chatModeToggle = document.getElementById('chat-mode-toggle');
            const chatModeLabel = document.getElementById('chat-mode-label');
            const chatModeMenu = document.getElementById('chat-mode-menu');
            const chatRuntimeMenu = document.getElementById('chat-runtime-menu');
            const chatAutonomyMenu = document.getElementById('chat-autonomy-menu');
            const inlinePreferences = {
                runtime: {
                    trigger: document.getElementById('chat-runtime-trigger'),
                    menu: document.getElementById('chat-runtime-inline-menu'),
                    label: document.getElementById('chat-runtime-inline-label')
                },
                autonomy: {
                    trigger: document.getElementById('chat-autonomy-trigger'),
                    menu: document.getElementById('chat-autonomy-inline-menu'),
                    label: document.getElementById('chat-autonomy-inline-label')
                }
            };
            const chatOptionsRoot = document.getElementById('chat-options-root');
            const chatOptionsBack = document.getElementById('chat-options-back');
            const chatOptionsPageTitle = document.getElementById('chat-options-page-title');
            let optionsPage = '';
            const chatRuntimeToggle = document.getElementById('chat-runtime-toggle');
            const chatRuntimeLabel = document.getElementById('chat-runtime-label');
            const chatAutonomyToggle = document.getElementById('chat-autonomy-toggle');
            const chatAutonomyLabel = document.getElementById('chat-autonomy-label');
            const chatModelPicker = document.getElementById('chat-model-picker');
            const chatModelTrigger = document.getElementById('chat-model-trigger');
            const chatModelLabel = document.getElementById('chat-model-label');
            const chatModelMenu = document.getElementById('chat-model-menu');
            const settingsHub = document.getElementById('settings-hub');
            const settingsBackButton = document.getElementById('settings-back-button');
            const settingsStatus = document.getElementById('settings-status');
            const settingsWorkspace = document.getElementById('settings-workspace');
            const settingsModelCount = document.getElementById('settings-model-count');
            const settingsModelList = document.getElementById('settings-model-list');
            const settingsProviderList = document.getElementById('settings-provider-list');
            const settingsContextEnabled = document.getElementById('settings-context-enabled');
            const settingsAgentAutonomy = document.getElementById('settings-agent-autonomy');
            const contextSettingsForm = document.getElementById('context-settings-form');
            const contextSettingsEnabled = document.getElementById('context-settings-enabled');
            const contextSettingsModel = document.getElementById('context-settings-model');
            const contextSettingsModelSelect = document.getElementById('context-settings-model-select');
            const contextSettingsMaxOutput = document.getElementById('context-settings-max-output');
            const contextSettingsTemperature = document.getElementById('context-settings-temperature');
            const contextSettingsKeepAlive = document.getElementById('context-settings-keep-alive');
            const contextSettingsRecentMessages = document.getElementById('context-settings-recent-messages');
            const contextSettingsMaxInput = document.getElementById('context-settings-max-input');
            const contextSettingsActiveModel = document.getElementById('context-settings-active-model');
            const agentSettingsForm = document.getElementById('agent-settings-form');
            const agentSettingsDefaultAutonomy = document.getElementById('agent-settings-default-autonomy');
            const agentSettingsDefaultAutonomySelect = document.getElementById('agent-settings-default-autonomy-select');
            const agentSettingsRequireApproval = document.getElementById('agent-settings-require-approval');
            const agentSettingsVscodeLmTools = document.getElementById('agent-settings-vscode-lm-tools');
            const agentSettingsTerminalCommands = document.getElementById('agent-settings-terminal-commands');
            const agentSettingsPackageScripts = document.getElementById('agent-settings-package-scripts');
            const agentSettingsVerifyDiff = document.getElementById('agent-settings-verify-diff');
            const agentSettingsVerifyDiagnostics = document.getElementById('agent-settings-verify-diagnostics');
            const agentSettingsVerifyPreview = document.getElementById('agent-settings-verify-preview');
            const agentSettingsVerifyTests = document.getElementById('agent-settings-verify-tests');
            const agentSettingsTestScript = document.getElementById('agent-settings-test-script');
            const settingsNavBrainEnabled = document.getElementById('settings-navbrain-enabled');
            const settingsNavBrainStatus = document.getElementById('settings-navbrain-status');
            const settingsNavItems = Array.from(document.querySelectorAll('[data-settings-section]'));
            const settingsPanels = Array.from(document.querySelectorAll('[data-settings-panel]'));

            let bootScreenHidden = false;
            let bootScreenTimer;
            let currentBusy = false;
            let currentStatusText = '';
            let currentStatusIsError = false;
            let activeSettingsSection = 'models';
            let chatAttachments = [];
            const persistedComposerState = vscode.getState() || {};
            const chatModes = ['auto', 'chat', 'agent', 'shadow'];
            const runtimePreferences = ['any', 'cloud', 'local'];
            const autonomyPresets = ['ask', 'autoEdit', 'planOnly'];
            let chatMode = chatModes.includes(persistedComposerState.chatMode)
                ? persistedComposerState.chatMode
                : 'auto';
            let runtimePreference = runtimePreferences.includes(
                persistedComposerState.runtimePreference
            )
                ? persistedComposerState.runtimePreference
                : 'any';
            let hasPersistedAutonomyPreset = autonomyPresets.includes(
                persistedComposerState.autonomyPreset
            );
            let autonomyPreset = hasPersistedAutonomyPreset
                ? persistedComposerState.autonomyPreset
                : 'ask';
            let selectedModelsByMode = persistedComposerState.selectedModelsByMode || {};
            let selectedChatModel = selectedModelsByMode[chatMode] ||
                persistedComposerState.selectedChatModel || '';
            let configuredChatModels = [];
            const activityRuns = new Map();
            const finishedActivityRunIds = new Set();
            const approvalCards = new Map();

            function resizeTextarea() {
                textarea.style.height = 'auto';
                textarea.style.height = textarea.scrollHeight + 'px';
                repositionComposerPopovers();
            }

            function updateEmptyState() {
                messagesContainer.classList.toggle(
                    'chat-messages--empty',
                    messagesContainer.children.length === 0
                );
            }

            function scrollToBottom() {
                messagesContainer.scrollTop = messagesContainer.scrollHeight;
            }

            function showChatView() {
                settingsHub.hidden = true;
                messagesContainer.hidden = false;
                chatInput.hidden = false;

                if (currentBusy || currentStatusIsError) {
                    statusElement.hidden = false;
                    statusElement.textContent = currentStatusText;
                } else {
                    statusElement.hidden = true;
                    statusElement.textContent = '';
                }

                textarea.focus();
            }

            function showSettingsView() {
                hideBootScreen();
                messagesContainer.hidden = true;
                statusElement.hidden = true;
                chatInput.hidden = true;
                settingsHub.hidden = false;
                setSettingsSection(activeSettingsSection);
            }

            function hideBootScreen() {
                if (bootScreenHidden) {
                    return;
                }

                bootScreenHidden = true;
                bootScreen.classList.add('boot-screen--hidden');
            }

            function showBootScreen() {
                window.clearTimeout(bootScreenTimer);

                bootScreenHidden = false;
                bootScreen.classList.remove('boot-screen--hidden');
                bootScreenTimer = window.setTimeout(hideBootScreen, 1200);
            }

            function appendInline(parent, source) {
                let index = 0;

                function appendText(value) {
                    if (value) {
                        parent.append(document.createTextNode(value));
                    }
                }

                while (index < source.length) {
                    if (source.startsWith('**', index)) {
                        const end = source.indexOf('**', index + 2);

                        if (end !== -1) {
                            const strong = document.createElement('strong');
                            appendInline(strong, source.slice(index + 2, end));
                            parent.append(strong);
                            index = end + 2;
                            continue;
                        }
                    }

                    if (source[index] === '\`') {
                        const end = source.indexOf('\`', index + 1);

                        if (end !== -1) {
                            const code = document.createElement('code');
                            code.className = 'message-inline-code';
                            code.textContent = source.slice(index + 1, end);
                            parent.append(code);
                            index = end + 1;
                            continue;
                        }
                    }

                    if (source[index] === '[') {
                        const textEnd = source.indexOf(']', index + 1);
                        const hrefStart = textEnd !== -1 ? source.indexOf('(', textEnd) : -1;
                        const hrefEnd = hrefStart !== -1 ? source.indexOf(')', hrefStart) : -1;

                        if (textEnd !== -1 && hrefStart === textEnd + 1 && hrefEnd !== -1) {
                            const label = source.slice(index + 1, textEnd);
                            const href = source.slice(hrefStart + 1, hrefEnd).trim();

                            if (/^https?:\\/\\//i.test(href)) {
                                const link = document.createElement('a');
                                link.href = href;
                                link.title = href;
                                link.textContent = label || href;
                                parent.append(link);
                            } else {
                                appendText(source.slice(index, hrefEnd + 1));
                            }

                            index = hrefEnd + 1;
                            continue;
                        }
                    }

                    if (source[index] === '*' && source[index + 1] !== '*') {
                        const end = source.indexOf('*', index + 1);

                        if (end !== -1) {
                            const emphasis = document.createElement('em');
                            appendInline(emphasis, source.slice(index + 1, end));
                            parent.append(emphasis);
                            index = end + 1;
                            continue;
                        }
                    }

                    const nextCandidates = [
                        source.indexOf('**', index + 1),
                        source.indexOf('\`', index + 1),
                        source.indexOf('[', index + 1),
                        source.indexOf('*', index + 1)
                    ].filter((candidate) => candidate !== -1);

                    const next = nextCandidates.length
                        ? Math.min(...nextCandidates)
                        : source.length;

                    appendText(source.slice(index, next));
                    index = next;
                }
            }

            function appendParagraph(container, lines) {
                if (!lines.length) {
                    return;
                }

                const paragraph = document.createElement('p');
                appendInline(paragraph, lines.join(' '));
                container.append(paragraph);
            }

            async function copyTextToClipboard(text) {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(text);
                    return;
                }

                const copyBuffer = document.createElement('textarea');
                copyBuffer.value = text;
                copyBuffer.setAttribute('readonly', '');
                copyBuffer.style.position = 'fixed';
                copyBuffer.style.left = '-9999px';
                copyBuffer.style.top = '0';
                document.body.append(copyBuffer);
                copyBuffer.select();
                document.execCommand('copy');
                copyBuffer.remove();
            }

            function appendCodeBlock(container, codeLines, language) {
                const wrapper = document.createElement('div');
                wrapper.className = 'message-code-block';

                const codeText = codeLines.join('\\n');
                const header = document.createElement('div');
                header.className = 'message-code-block__header';

                const label = document.createElement('span');
                label.className = 'message-code-block__language';
                label.textContent = language || 'code';

                const copyButton = document.createElement('button');
                copyButton.type = 'button';
                copyButton.className = 'message-code-block__copy';
                copyButton.title = 'Copy code';
                copyButton.setAttribute('aria-label', 'Copy code');

                const copyIcon = document.createElement('span');
                copyIcon.className = 'codicon codicon-copy';
                copyButton.append(copyIcon);

                copyButton.addEventListener('click', async (event) => {
                    event.preventDefault();
                    event.stopPropagation();

                    try {
                        await copyTextToClipboard(codeText);
                        copyIcon.className = 'codicon codicon-check';
                        copyButton.title = 'Copied';
                        window.setTimeout(() => {
                            copyIcon.className = 'codicon codicon-copy';
                            copyButton.title = 'Copy code';
                        }, 1200);
                    } catch {
                        copyButton.title = 'Copy failed';
                    }
                });

                header.append(label, copyButton);
                wrapper.append(header);

                const pre = document.createElement('pre');
                const code = document.createElement('code');
                code.textContent = codeText;

                pre.append(code);
                wrapper.append(pre);
                container.append(wrapper);
            }

            function appendList(container, lines, isOrdered) {
                const list = document.createElement(isOrdered ? 'ol' : 'ul');

                for (const line of lines) {
                    const item = document.createElement('li');
                    appendInline(item, line);
                    list.append(item);
                }

                container.append(list);
            }

            function renderMarkdown(container, markdown) {
                container.replaceChildren();

                const lines = markdown.replace(/\\r\\n/g, '\\n').split('\\n');
                let paragraphLines = [];
                let listLines = [];
                let listOrdered = false;
                let codeLines = [];
                let codeLanguage = '';
                let inCodeBlock = false;

                function flushParagraph() {
                    appendParagraph(container, paragraphLines);
                    paragraphLines = [];
                }

                function flushList() {
                    if (listLines.length) {
                        appendList(container, listLines, listOrdered);
                        listLines = [];
                    }
                }

                for (const line of lines) {
                    if (line.startsWith('\`\`\`')) {
                        if (inCodeBlock) {
                            appendCodeBlock(container, codeLines, codeLanguage);
                            codeLines = [];
                            codeLanguage = '';
                            inCodeBlock = false;
                        } else {
                            flushParagraph();
                            flushList();
                            codeLanguage = line.slice(3).trim();
                            inCodeBlock = true;
                        }

                        continue;
                    }

                    if (inCodeBlock) {
                        codeLines.push(line);
                        continue;
                    }

                    if (!line.trim()) {
                        flushParagraph();
                        flushList();
                        continue;
                    }

                    const headingMatch = /^(#{1,3})\\s+(.+)$/.exec(line);

                    if (headingMatch) {
                        flushParagraph();
                        flushList();

                        const heading = document.createElement('h' + headingMatch[1].length);
                        appendInline(heading, headingMatch[2]);
                        container.append(heading);
                        continue;
                    }

                    const quoteMatch = /^>\\s?(.+)$/.exec(line);

                    if (quoteMatch) {
                        flushParagraph();
                        flushList();

                        const quote = document.createElement('blockquote');
                        appendInline(quote, quoteMatch[1]);
                        container.append(quote);
                        continue;
                    }

                    const orderedMatch = /^\\d+\\.\\s+(.+)$/.exec(line);
                    const unorderedMatch = /^[-*]\\s+(.+)$/.exec(line);

                    if (orderedMatch || unorderedMatch) {
                        flushParagraph();

                        const isOrdered = Boolean(orderedMatch);
                        const value = orderedMatch?.[1] ?? unorderedMatch[1];

                        if (listLines.length && listOrdered !== isOrdered) {
                            flushList();
                        }

                        listOrdered = isOrdered;
                        listLines.push(value);
                        continue;
                    }

                    flushList();
                    paragraphLines.push(line.trim());
                }

                if (inCodeBlock) {
                    appendCodeBlock(container, codeLines, codeLanguage);
                }

                flushParagraph();
                flushList();
            }

            function getAttachmentIcon(kind) {
                return {
                    source: 'codicon-code',
                    test: 'codicon-beaker',
                    docs: 'codicon-book',
                    config: 'codicon-settings-gear',
                    folder: 'codicon-folder',
                    other: 'codicon-file'
                }[kind] || 'codicon-file';
            }

            function createAttachmentChip(attachment, removable) {
                const chip = document.createElement('span');
                chip.className = 'repo-chip repo-chip--' + attachment.kind;
                chip.title = attachment.relativePath;

                const icon = document.createElement('span');
                icon.className = 'codicon ' + getAttachmentIcon(attachment.kind);

                const name = document.createElement('span');
                name.className = 'repo-chip__name';
                name.textContent = attachment.name;
                chip.append(icon, name);

                if (removable) {
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'repo-chip__remove';
                    remove.title = 'Remove ' + attachment.name;
                    remove.setAttribute('aria-label', 'Remove ' + attachment.name);
                    remove.dataset.attachmentUri = attachment.uri;

                    const removeIcon = document.createElement('span');
                    removeIcon.className = 'codicon codicon-close';
                    remove.append(removeIcon);
                    chip.append(remove);
                }

                return chip;
            }

            function renderAttachments() {
                attachmentList.replaceChildren();

                for (const attachment of chatAttachments) {
                    attachmentList.append(createAttachmentChip(attachment, true));
                }

                attachmentList.hidden = chatAttachments.length === 0;
            }

            function mergeAttachments(items) {
                const knownUris = new Set(chatAttachments.map((item) => item.uri));

                for (const item of items) {
                    if (!knownUris.has(item.uri) && chatAttachments.length < 12) {
                        chatAttachments.push(item);
                        knownUris.add(item.uri);
                    }
                }

                renderAttachments();
                textarea.focus();
            }

            function appendMessage(message) {
                const item = document.createElement('article');
                item.className = 'chat-message chat-message--' + message.role;

                const content = document.createElement('div');
                content.className = 'chat-message__content';
                renderMarkdown(content, message.content);

                item.append(content);

                if (message.attachments?.length) {
                    const attached = document.createElement('div');
                    attached.className = 'chat-message__attachments';

                    for (const attachment of message.attachments) {
                        attached.append(createAttachmentChip(attachment, false));
                    }

                    item.append(attached);
                }
                messagesContainer.append(item);

                hideBootScreen();
                updateEmptyState();
                scrollToBottom();
            }

            function ensureActivityRun(runId, label) {
                if (finishedActivityRunIds.has(runId)) {
                    return undefined;
                }

                const existing = activityRuns.get(runId);

                if (existing) {
                    return existing;
                }

                const item = document.createElement('article');
                item.className = 'chat-activity chat-activity--running chat-activity--collapsed';
                item.dataset.activityRunId = runId;

                const header = document.createElement('button');
                header.type = 'button';
                header.className = 'chat-activity__header';
                header.setAttribute('aria-expanded', 'false');

                const headerIcon = document.createElement('span');
                headerIcon.className = 'codicon codicon-loading codicon-modifier-spin chat-activity__header-icon';

                const heading = document.createElement('span');
                heading.className = 'chat-activity__heading';

                const title = document.createElement('span');
                title.className = 'chat-activity__title';
                title.textContent = label || 'Preparando contexto';

                const summary = document.createElement('span');
                summary.className = 'chat-activity__summary';
                summary.hidden = true;
                heading.append(title, summary);

                const duration = document.createElement('span');
                duration.className = 'chat-activity__duration';
                duration.setAttribute('role', 'timer');
                duration.setAttribute('aria-live', 'off');
                duration.title = 'Tempo total decorrido, incluindo esperas';
                heading.append(duration);

                const chevron = document.createElement('span');
                chevron.className = 'codicon codicon-chevron-up chat-activity__chevron';
                header.append(headerIcon, heading, chevron);

                const body = document.createElement('div');
                body.className = 'chat-activity__steps';
                body.hidden = true;
                header.addEventListener('click', () => {
                    const expanded = header.getAttribute('aria-expanded') === 'true';
                    header.setAttribute('aria-expanded', String(!expanded));
                    body.hidden = expanded;
                    item.classList.toggle('chat-activity--collapsed', expanded);
                });

                const previousMessage = messagesContainer.lastElementChild;
                item.append(header, body);
                messagesContainer.append(item);
                updateEmptyState();
                scrollToBottom();

                const run = {
                    item,
                    header,
                    headerIcon,
                    title,
                    summary,
                    body,
                    steps: new Map(),
                    plan: undefined,
                    planCard: undefined,
                    history: undefined,
                    historyCard: undefined,
                    status: 'running',
                    previousMessage,
                    timer: createActivityTimer(
                        (elapsedMs) => { duration.textContent = formatDurationMs(elapsedMs); },
                        {
                            now: () => performance.now(),
                            setInterval: (callback, ms) => window.setInterval(callback, ms),
                            clearInterval: (id) => window.clearInterval(id)
                        }
                    )
                };
                activityRuns.set(runId, run);
                hideBootScreen();
                return run;
            }

            function renderAgentPlan(plan) {
                const container = document.createElement('section');
                container.className = 'agent-plan';

                const header = document.createElement('div');
                header.className = 'agent-plan__header';

                const icon = document.createElement('span');
                icon.className = 'codicon codicon-list-ordered agent-plan__icon';

                const copy = document.createElement('span');
                copy.className = 'agent-plan__copy';

                const heading = document.createElement('h3');
                heading.textContent = 'Plano';

                const summary = document.createElement('p');
                summary.className = 'agent-plan__summary';
                summary.textContent = plan.summary || 'Plano preparado.';
                copy.append(heading, summary);
                header.append(icon, copy);
                container.append(header);

                const steps = Array.isArray(plan.steps) ? plan.steps : [];

                if (steps.length) {
                    container.append(renderPlanList('Passos', steps, 'codicon-checklist'));
                }

                const verification = Array.isArray(plan.verification)
                    ? plan.verification
                    : [];
                const risks = Array.isArray(plan.risks) ? plan.risks : [];

                if (risks.length) {
                    container.append(renderPlanList('Riscos', risks, 'codicon-warning'));
                }

                if (verification.length) {
                    container.append(renderPlanList('Verificacao', verification, 'codicon-beaker'));
                }

                return container;
            }

            function renderPlanList(title, rows, iconName) {
                const section = document.createElement('section');
                section.className = 'agent-plan__section';

                const heading = document.createElement('h4');
                const icon = document.createElement('span');
                icon.className = 'codicon ' + iconName;
                heading.append(icon, document.createTextNode(title));
                section.append(heading);

                const list = document.createElement('ol');
                list.className = 'agent-plan__list';

                for (const row of rows) {
                    const item = document.createElement('li');
                    item.textContent = row;
                    list.append(item);
                }

                section.append(list);
                return section;
            }

            function setAgentPlan(runId, plan) {
                const run = ensureActivityRun(runId);
                if (!run) {
                    return;
                }

                run.plan = plan;

                if (run.planCard) {
                    run.planCard.replaceWith(renderAgentPlan(plan));
                    run.planCard = run.body.querySelector('.agent-plan');
                    return;
                }

                run.planCard = renderAgentPlan(plan);
                run.body.append(run.planCard);
            }

            function getActivityStatusIcon(status) {
                if (status === 'completed') {
                    return 'codicon-check';
                }

                if (status === 'failed') {
                    return 'codicon-error';
                }

                if (status === 'waiting') {
                    return 'codicon-key';
                }

                if (status === 'canceled') {
                    return 'codicon-debug-stop';
                }

                return 'codicon-loading codicon-modifier-spin';
            }

            function updateActivity(activity) {
                const run = ensureActivityRun(activity.runId);
                if (!run) {
                    return;
                }

                let step = run.steps.get(activity.id);

                if (!step) {
                    const row = document.createElement('div');
                    row.className = 'chat-activity__step';

                    const icon = document.createElement('span');
                    const copy = document.createElement('span');
                    copy.className = 'chat-activity__step-copy';

                    const label = document.createElement('span');
                    label.className = 'chat-activity__step-label';

                    const detail = document.createElement('span');
                    detail.className = 'chat-activity__step-detail';
                    copy.append(label, detail);
                    row.append(icon, copy);
                    run.body.append(row);

                    step = { row, icon, label, detail, status: undefined };
                    run.steps.set(activity.id, step);
                }

                step.status = activity.status;
                step.row.className = 'chat-activity__step chat-activity__step--' + activity.status;
                step.icon.className = 'codicon ' + getActivityStatusIcon(activity.status) + ' chat-activity__step-icon';
                step.label.textContent = activity.label;
                step.detail.textContent = activity.detail || '';
                step.detail.hidden = !activity.detail;
                if (activity.status === 'running' || activity.status === 'waiting') {
                    run.title.textContent = activity.label.replace(/…$/, '');
                }
                run.headerIcon.className = 'codicon ' +
                    getActivityStatusIcon(activity.status === 'waiting' ? 'waiting' : 'running') +
                    ' chat-activity__header-icon';
            }

            const formatDurationMs = ${formatDurationMs.toString()};

            const createActivityTimer = ${createActivityTimer.toString()};

            function getStatusLabel(status) {
                return {
                    completed: 'completed',
                    failed: 'failed',
                    canceled: 'canceled',
                    max_steps: 'max steps'
                }[status] || String(status || 'unknown');
            }

            function getActivityRunTitle(status) {
                return {
                    completed: 'Trabalho concluido',
                    failed: 'A execucao encontrou um erro',
                    canceled: 'Trabalho interrompido'
                }[status] || 'Nav esta trabalhando';
            }

            function getActivityRunIcon(status) {
                return {
                    completed: 'codicon-check',
                    failed: 'codicon-error',
                    canceled: 'codicon-debug-stop'
                }[status] || 'codicon-loading codicon-modifier-spin';
            }

            function appendReceiptChip(parent, text, modifier, iconName) {
                if (!text) {
                    return;
                }

                const chip = document.createElement('span');
                chip.className = 'chat-activity-receipt__chip' +
                    (modifier ? ' chat-activity-receipt__chip--' + modifier : '');

                if (iconName) {
                    const icon = document.createElement('span');
                    icon.className = 'codicon ' + iconName;
                    chip.append(icon);
                }

                chip.append(document.createTextNode(text));
                parent.append(chip);
            }

            function getChangedFileCount(history) {
                return (history.files || []).filter(
                    (file) => file.operation !== 'read'
                ).length;
            }

            function getReceiptSummaryItems(run, durationMs) {
                const history = run.history || {};
                const changedFileCount = getChangedFileCount(history);
                const commandCount = (history.commands || []).length;
                const items = [
                    {
                        text: getStatusLabel(history.status || run.status),
                        modifier: run.status === 'completed'
                            ? 'success'
                            : run.status === 'failed'
                                ? 'danger'
                                : 'neutral',
                        icon: run.status === 'completed'
                            ? 'codicon-check'
                            : run.status === 'failed'
                                ? 'codicon-error'
                                : 'codicon-debug-stop'
                    },
                    {
                        text: run.steps.size + ' steps',
                        modifier: 'neutral',
                        icon: 'codicon-list-unordered'
                    },
                    {
                        text: formatDurationMs(durationMs),
                        modifier: 'neutral',
                        icon: 'codicon-clock'
                    },
                    changedFileCount
                        ? {
                            text: changedFileCount + ' file' +
                                (changedFileCount === 1 ? '' : 's'),
                            modifier: 'info',
                            icon: 'codicon-files'
                        }
                        : undefined,
                    commandCount
                        ? {
                            text: commandCount + ' command' +
                                (commandCount === 1 ? '' : 's'),
                            modifier: 'info',
                            icon: 'codicon-terminal'
                        }
                        : undefined,
                    history.verification
                        ? {
                            text: 'verification: ' + history.verification.status,
                            modifier: history.verification.status === 'failed'
                                ? 'danger'
                                : 'success',
                            icon: 'codicon-beaker'
                        }
                        : undefined,
                    history.review
                        ? {
                            text: 'review: ' + history.review.status,
                            modifier: history.review.status === 'findings'
                                ? 'warning'
                                : 'success',
                            icon: 'codicon-search'
                        }
                        : undefined,
                    history.failure?.providerCategory
                        ? {
                            text: 'provider: ' + history.failure.providerCategory,
                            modifier: (
                                history.failure.providerCategory === 'rate_limit' ||
                                history.failure.providerCategory === 'overloaded'
                            )
                                ? 'warning'
                                : 'danger',
                            icon: 'codicon-cloud'
                        }
                        : undefined,
                    history.undoAvailable
                        ? {
                            text: 'undo: ' + history.undoActionCount,
                            modifier: 'warning',
                            icon: 'codicon-discard'
                        }
                        : undefined
                ];

                return items.filter(Boolean);
            }

            function renderReceiptSummary(run, durationMs) {
                const summary = document.createElement('div');
                summary.className = 'chat-activity-receipt__summary';

                for (const item of getReceiptSummaryItems(run, durationMs)) {
                    appendReceiptChip(
                        summary,
                        item.text,
                        item.modifier,
                        item.icon
                    );
                }

                return summary;
            }

            function appendHistorySection(parent, title, rows) {
                const section = document.createElement('section');
                section.className = 'agent-run-history__section';

                const heading = document.createElement('h3');
                heading.textContent = title;
                section.append(heading);

                if (!rows.length) {
                    const empty = document.createElement('p');
                    empty.className = 'agent-run-history__empty';
                    empty.textContent = 'None recorded.';
                    section.append(empty);
                } else {
                    const list = document.createElement('ul');

                    for (const row of rows) {
                        const item = document.createElement('li');
                        item.textContent = row;
                        list.append(item);
                    }

                    section.append(list);
                }

                parent.append(section);
            }

            function appendHistoryStatusCard(parent, title, status, summary, rows, modifier) {
                const section = document.createElement('section');
                section.className = 'agent-run-history__card' +
                    (modifier ? ' agent-run-history__card--' + modifier : '');

                const heading = document.createElement('div');
                heading.className = 'agent-run-history__card-heading';

                const titleElement = document.createElement('strong');
                titleElement.textContent = title;

                const statusElement = document.createElement('span');
                statusElement.textContent = status;
                heading.append(titleElement, statusElement);
                section.append(heading);

                if (summary) {
                    const summaryElement = document.createElement('p');
                    summaryElement.textContent = summary;
                    section.append(summaryElement);
                }

                if (rows?.length) {
                    const list = document.createElement('ul');

                    for (const row of rows) {
                        const item = document.createElement('li');
                        item.textContent = row;
                        list.append(item);
                    }

                    section.append(list);
                }

                parent.append(section);
            }

            function appendHistoryToolSection(parent, tools) {
                const section = document.createElement('section');
                section.className = 'agent-run-history__section';

                const heading = document.createElement('h3');
                heading.textContent = 'Tools' + (
                    tools.length > 10 ? ' (last 10 of ' + tools.length + ')' : ''
                );
                section.append(heading);

                if (!tools.length) {
                    const empty = document.createElement('p');
                    empty.className = 'agent-run-history__empty';
                    empty.textContent = 'None recorded.';
                    section.append(empty);
                    parent.append(section);
                    return;
                }

                for (const tool of tools.slice(-10)) {
                    const details = document.createElement('details');
                    details.className = 'agent-run-history__tool';

                    const summary = document.createElement('summary');
                    summary.textContent = '#' + tool.index + ' ' + tool.name + ' - ' + tool.status;
                    details.append(summary);

                    const input = document.createElement('pre');
                    input.textContent = JSON.stringify(tool.input || {}, null, 2);
                    details.append(input);

                    const output = document.createElement('pre');
                    output.textContent = tool.content || 'No observation.';
                    details.append(output);
                    section.append(details);
                }

                parent.append(section);
            }

            function renderAgentRunHistory(history) {
                const container = document.createElement('div');
                container.className = 'agent-run-history';

                const summary = document.createElement('div');
                summary.className = 'agent-run-history__summary';
                const changedFileCount = getChangedFileCount(history);
                summary.textContent = [
                    'Run ' + getStatusLabel(history.status),
                    history.metrics ? formatDurationMs(history.metrics.durationMs) : 'n/a',
                    changedFileCount + ' changed file' +
                        (changedFileCount === 1 ? '' : 's'),
                    (history.commands || []).length + ' command' +
                        ((history.commands || []).length === 1 ? '' : 's')
                ].join(' - ');
                container.append(summary);

                if (history.verification) {
                    appendHistoryStatusCard(
                        container,
                        'Verification',
                        history.verification.status,
                        history.verification.summary,
                        (history.verification.steps || []).map(
                            (step) => step.tool + ': ' + step.status
                        ),
                        history.verification.status === 'failed'
                            ? 'danger'
                            : 'success'
                    );
                }

                if (history.review) {
                    appendHistoryStatusCard(
                        container,
                        'Review',
                        history.review.status,
                        history.review.summary,
                        (history.review.findings || []).map((finding) =>
                            finding.severity + ': ' + finding.title +
                                (finding.file ? ' (' + finding.file +
                                    (finding.line ? ':' + finding.line : '') +
                                    ')' : '') +
                                ' - ' + finding.detail
                        ),
                        history.review.status === 'findings'
                            ? 'warning'
                            : 'success'
                    );
                }

                if (history.failure) {
                    appendHistoryStatusCard(
                        container,
                        'Failure',
                        history.failure.providerCategory ||
                            history.failure.source ||
                            'failed',
                        history.failure.message,
                        [
                            history.failure.provider
                                ? 'provider: ' + history.failure.provider
                                : '',
                            history.failure.model
                                ? 'model: ' + history.failure.model
                                : '',
                            history.failure.statusCode
                                ? 'status: ' + history.failure.statusCode
                                : '',
                            history.failure.retryAfterMs
                                ? 'retry after: ' +
                                    Math.ceil(history.failure.retryAfterMs / 1000) +
                                    's'
                                : ''
                        ].filter(Boolean),
                        history.failure.providerCategory === 'rate_limit'
                            ? 'warning'
                            : 'danger'
                    );
                }

                if (history.changeSet) {
                    appendHistoryStatusCard(
                        container,
                        'Change Set',
                        history.changeSet.risk || 'planned',
                        history.changeSet.summary,
                        (history.changeSet.operations || []).map((operation) =>
                            operation.kind + ': ' + (
                                operation.path ||
                                (
                                    operation.from && operation.to
                                        ? operation.from + ' -> ' + operation.to
                                        : ''
                                ) ||
                                operation.command ||
                                operation.reason ||
                                'operation'
                            )
                        ),
                        'info'
                    );
                }

                if (history.subtasks) {
                    const receiptsByTask = new Map(
                        (history.subtasks.receipts || []).map((receipt) => [
                            receipt.taskId,
                            receipt
                        ])
                    );
                    appendHistoryStatusCard(
                        container,
                        'Subtasks',
                        history.subtasks.status,
                        (history.subtasks.receipts || []).length +
                            ' receipt(s), updated ' +
                            (history.subtasks.updatedAt || 'n/a'),
                        (history.subtasks.tasks || []).map((task) => {
                            const receipt = receiptsByTask.get(task.id);
                            return [
                                task.status + ': ' + task.title,
                                (task.artifacts || []).length
                                    ? 'files=' + task.artifacts.join(',')
                                    : '',
                                receipt?.verification
                                    ? 'verification=' + receipt.verification
                                    : '',
                                receipt?.unresolvedIssues?.length
                                    ? 'issues=' + receipt.unresolvedIssues.join(' | ')
                                    : ''
                            ].filter(Boolean).join(' - ');
                        }),
                        history.subtasks.status === 'failed' ||
                            history.subtasks.status === 'blocked'
                            ? 'danger'
                            : history.subtasks.status === 'completed'
                                ? 'success'
                                : 'info'
                    );
                }

                appendHistorySection(
                    container,
                    'Files',
                    (history.files || []).map((file) =>
                        file.operation + ': ' + file.path +
                            (file.from ? ' from ' + file.from : '')
                    )
                );

                appendHistorySection(
                    container,
                    'Commands',
                    (history.commands || []).map((command) =>
                        command.tool + ': ' +
                            (command.script || command.command || 'default') +
                            ' exit=' + String(command.exitCode)
                    )
                );

                appendHistorySection(
                    container,
                    'Repository',
                    [
                        history.repository?.statusRead ? 'git.status read' : '',
                        history.repository?.diffRead ? 'git.diff read' : '',
                        history.diagnostics?.read
                            ? 'diagnostics: ' + history.diagnostics.count
                            : '',
                        ...(history.navBrainQueries || []).map(
                            (query) => 'navbrain: ' + query
                        )
                    ].filter(Boolean)
                );

                appendHistoryToolSection(container, history.tools || []);

                if (history.metrics) {
                    appendHistorySection(
                        container,
                        'Metrics',
                        [
                            'model decisions: ' + history.metrics.modelDecisions,
                            'tool calls: ' + history.metrics.toolCalls,
                            'failed tools: ' + history.metrics.failedToolCalls,
                            'approvals: ' + history.metrics.approvalRequests,
                            'reused reads: ' + history.metrics.reusedReadObservations,
                            history.metrics.providerErrorCategory
                                ? 'provider error: ' +
                                    history.metrics.providerErrorCategory
                                : '',
                            history.metrics.providerRetryCount !== undefined
                                ? 'provider retries: ' +
                                    history.metrics.providerRetryCount
                                : '',
                            history.metrics.providerFallbackCount
                                ? 'provider fallbacks: ' +
                                    history.metrics.providerFallbackCount
                                : ''
                        ]
                            .filter(Boolean)
                    );
                }

                return container;
            }

            function setAgentRunHistory(runId, history) {
                const run = ensureActivityRun(runId);
                if (!run) {
                    return;
                }

                run.history = history;
                applyRunHistoryState(run);

                if (run.status === 'running' && isTerminalRunStatus(history.status)) {
                    finishActivityRun(runId, normalizeActivityRunStatus(history.status));
                    return;
                }

                if (run.status === 'failed' && !run.historyCard) {
                    run.historyCard = renderAgentRunHistory(history);
                    run.body.append(run.historyCard);
                }
            }

            function isTerminalRunStatus(status) {
                return ['completed', 'failed', 'canceled', 'max_steps'].includes(status);
            }

            function normalizeActivityRunStatus(status) {
                return status === 'completed'
                    ? 'completed'
                    : status === 'canceled'
                        ? 'canceled'
                        : 'failed';
            }

            function applyRunHistoryState(run) {
                const failure = run.history?.failure;
                const isTemporaryProviderFailure =
                    failure?.providerCategory === 'rate_limit' ||
                    failure?.providerCategory === 'overloaded';
                run.item.classList.toggle(
                    'chat-activity--provider-failure',
                    failure?.source === 'provider'
                );
                run.item.classList.toggle(
                    'chat-activity--rate-limit',
                    isTemporaryProviderFailure
                );

                if (failure?.providerCategory) {
                    run.summary.textContent = 'Provider ' +
                        failure.providerCategory +
                        (failure.statusCode ? ' - ' + failure.statusCode : '');
                }
            }

            function appendActivityReceipt(run, durationMs) {
                let assistantMessage = messagesContainer.lastElementChild;
                if (
                    !assistantMessage ||
                    assistantMessage === run.previousMessage ||
                    !assistantMessage.classList.contains('chat-message--assistant')
                ) {
                    assistantMessage = document.createElement('article');
                    assistantMessage.className = 'chat-message chat-message--assistant';
                    messagesContainer.append(assistantMessage);
                    updateEmptyState();
                }

                const receipt = document.createElement('details');
                receipt.className = 'chat-activity-receipt chat-activity-receipt--' + run.status;
                const needsAttention = run.history?.verification?.status === 'failed' ||
                    run.history?.review?.status === 'findings' ||
                    ['failed', 'blocked'].includes(run.history?.subtasks?.status);
                receipt.classList.toggle('chat-activity-receipt--attention', needsAttention);
                const trigger = document.createElement('summary');
                trigger.className = 'chat-activity-receipt__trigger';
                const icon = document.createElement('span');
                icon.className = 'codicon ' + (needsAttention && run.status === 'completed'
                    ? 'codicon-warning' : getActivityRunIcon(run.status));
                const label = document.createElement('span');
                label.textContent = needsAttention && run.status === 'completed'
                    ? 'Concluído com pendências' : getActivityRunTitle(run.status);
                const duration = document.createElement('span');
                duration.className = 'chat-activity__duration';
                duration.textContent = formatDurationMs(durationMs);
                const chevron = document.createElement('span');
                chevron.className = 'codicon codicon-chevron-right';
                trigger.append(icon, label, duration, chevron);
                receipt.append(trigger);

                const details = document.createElement('div');
                details.className = 'chat-activity-receipt__details';
                details.append(renderReceiptSummary(run, durationMs));
                // Move the live nodes so approval decisions remain inspectable.
                run.body.hidden = false;
                details.append(run.body);
                if (run.history && !run.historyCard) {
                    details.append(renderAgentRunHistory(run.history));
                }
                if (run.history?.undoAvailable) {
                    const undoButton = document.createElement('button');
                    undoButton.type = 'button';
                    undoButton.className = 'chat-activity-receipt__undo';
                    undoButton.textContent = 'Desfazer alterações';
                    undoButton.addEventListener('click', () => {
                        vscode.postMessage({ type: 'undoLastAgentRun' });
                    });
                    details.append(undoButton);
                }
                receipt.append(details);
                assistantMessage.prepend(receipt);
            }

            function finishActivityRun(runId, status) {
                finishedActivityRunIds.add(runId);
                const run = activityRuns.get(runId);

                if (!run) {
                    return;
                }

                if (run.status !== 'running') {
                    return;
                }

                settleOpenActivitySteps(run, status);
                run.status = status;
                const durationMs = run.timer.stop();
                run.item.className = 'chat-activity chat-activity--' + status;
                applyRunHistoryState(run);
                run.headerIcon.className = 'codicon chat-activity__header-icon ' +
                    getActivityRunIcon(status);
                run.title.textContent = getActivityRunTitle(status);
                run.summary.textContent = run.steps.size + ' etapa(s)';
                appendActivityReceipt(run, durationMs);

                for (const card of approvalCards.values()) {
                    if (card.runId === runId && !card.resolved) {
                        card.approve.disabled = true;
                        card.deny.disabled = true;
                    }
                }

                run.item.remove();
                activityRuns.delete(runId);

                scrollToBottom();
            }

            function settleOpenActivitySteps(run, runStatus) {
                const stepStatus = runStatus === 'completed'
                    ? 'completed'
                    : runStatus === 'canceled'
                        ? 'canceled'
                        : 'failed';
                const fallbackDetail = runStatus === 'completed'
                    ? 'Concluido ao finalizar a execucao.'
                    : runStatus === 'canceled'
                        ? 'Interrompido.'
                        : 'Finalizado com erro.';

                for (const step of run.steps.values()) {
                    if (
                        step.status &&
                        step.status !== 'running' &&
                        step.status !== 'waiting'
                    ) {
                        continue;
                    }

                    step.status = stepStatus;
                    step.row.className = 'chat-activity__step chat-activity__step--' + stepStatus;
                    step.icon.className = 'codicon ' + getActivityStatusIcon(stepStatus) + ' chat-activity__step-icon';

                    if (!step.detail.textContent) {
                        step.detail.textContent = fallbackDetail;
                        step.detail.hidden = false;
                    }
                }
            }

            function extractApprovalFiles(details) {
                if (!details) {
                    return [];
                }

                const files = new Set();
                const patterns = [
                    new RegExp('^diff --git a/(.+?) b/(.+)$', 'gm'),
                    new RegExp('^\\\\+\\\\+\\\\+ b/(.+)$', 'gm'),
                    new RegExp('^--- a/(.+)$', 'gm'),
                    new RegExp('^(?:Create|Update|Delete|Rename|Move) file:\\\\s+(.+)$', 'gim'),
                    new RegExp('^File:\\\\s+(.+)$', 'gim')
                ];

                for (const pattern of patterns) {
                    for (const match of details.matchAll(pattern)) {
                        const file = (match[2] || match[1] || '').trim();

                        if (file && file !== '/dev/null') {
                            files.add(file);
                        }
                    }
                }

                return Array.from(files);
            }

            function appendApprovalMeta(container, request) {
                const files = extractApprovalFiles(request.details || '');
                const meta = document.createElement('div');
                meta.className = 'chat-approval__meta';

                const riskChip = document.createElement('span');
                riskChip.className = 'chat-approval__chip chat-approval__chip--' +
                    (request.risk || 'write');
                riskChip.textContent = 'risk: ' + (request.risk || 'write');
                meta.append(riskChip);

                const fileChip = document.createElement('span');
                fileChip.className = 'chat-approval__chip';
                fileChip.textContent = files.length + ' affected file' +
                    (files.length === 1 ? '' : 's');
                meta.append(fileChip);

                for (const file of files.slice(0, 3)) {
                    const chip = document.createElement('span');
                    chip.className = 'chat-approval__chip chat-approval__chip--file';
                    chip.textContent = file;
                    meta.append(chip);
                }

                if (files.length > 3) {
                    const more = document.createElement('span');
                    more.className = 'chat-approval__chip';
                    more.textContent = '+' + (files.length - 3) + ' more';
                    meta.append(more);
                }

                container.append(meta);
            }

            function appendDiffPreview(container, diff) {
                const pre = document.createElement('pre');
                pre.className = 'chat-approval__diff';
                const lines = diff.replace(/\\r\\n/g, '\\n').split('\\n');
                const previewLines = lines.slice(0, 120);

                for (const line of previewLines) {
                    const row = document.createElement('span');
                    row.className = 'chat-approval__diff-line';

                    if (line.startsWith('+') && !line.startsWith('+++')) {
                        row.classList.add('chat-approval__diff-line--added');
                    }

                    if (line.startsWith('-') && !line.startsWith('---')) {
                        row.classList.add('chat-approval__diff-line--removed');
                    }

                    row.textContent = line || ' ';
                    pre.append(row);
                }

                container.append(pre);

                if (lines.length > previewLines.length) {
                    const truncated = document.createElement('div');
                    truncated.className = 'chat-approval__diff-truncated';
                    truncated.textContent = 'Diff preview truncated to 120 lines.';
                    container.append(truncated);
                }
            }

            function showApprovalRequest(request) {
                if (approvalCards.has(request.id)) {
                    return;
                }

                const run = ensureActivityRun(request.runId);
                if (!run) {
                    return;
                }
                const card = document.createElement('section');
                card.className = 'chat-approval';

                const heading = document.createElement('div');
                heading.className = 'chat-approval__heading';

                const icon = document.createElement('span');
                icon.className = 'codicon codicon-shield chat-approval__icon';

                const copy = document.createElement('span');
                copy.className = 'chat-approval__copy';

                const title = document.createElement('strong');
                title.textContent = request.title;

                const description = document.createElement('span');
                description.textContent = request.description;
                copy.append(title, description);
                heading.append(icon, copy);
                card.append(heading);
                appendApprovalMeta(card, request);

                if (request.details) {
                    appendDiffPreview(card, request.details);
                }

                const actions = document.createElement('div');
                actions.className = 'chat-approval__actions';

                const deny = document.createElement('button');
                deny.type = 'button';
                deny.className = 'chat-approval__button chat-approval__button--secondary';
                deny.textContent = 'Negar';

                const approve = document.createElement('button');
                approve.type = 'button';
                approve.className = 'chat-approval__button chat-approval__button--primary';
                approve.textContent = request.risk === 'destructive'
                    ? 'Autorizar ação destrutiva'
                    : 'Autorizar edição';
                actions.append(deny, approve);
                card.append(actions);
                run.body.append(card);
                run.header.setAttribute('aria-expanded', 'true');
                run.body.hidden = false;
                run.item.classList.remove('chat-activity--collapsed');

                const state = {
                    runId: request.runId,
                    card,
                    approve,
                    deny,
                    resolved: false
                };
                approvalCards.set(request.id, state);

                function decide(decision) {
                    if (state.resolved) {
                        return;
                    }

                    state.resolved = true;
                    approve.disabled = true;
                    deny.disabled = true;
                    card.classList.add('chat-approval--' + decision);
                    approve.textContent = decision === 'approved'
                        ? 'Edição autorizada'
                        : 'Não autorizado';
                    vscode.postMessage({
                        type: 'approvalDecision',
                        id: request.id,
                        decision
                    });
                }

                deny.addEventListener('click', () => decide('denied'));
                approve.addEventListener('click', () => decide('approved'));
                scrollToBottom();
            }

            function replaceMessages(messages) {
                clearTransientStatus();
                for (const run of activityRuns.values()) {
                    run.timer.stop();
                }
                messagesContainer.replaceChildren();
                activityRuns.clear();
                finishedActivityRunIds.clear();
                approvalCards.clear();

                for (const message of messages) {
                    appendMessage(message);
                }

                updateEmptyState();
                scrollToBottom();
            }

            function clearTransientStatus() {
                currentStatusText = '';
                clearStatusState();

                if (!currentBusy) {
                    statusElement.hidden = true;
                    statusElement.textContent = '';
                }
            }

            function setBusy(isBusy, statusText) {
                currentBusy = isBusy;
                sendButton.disabled = false;
                renderSendButtonState();
                const hasActiveActivity = Array.from(activityRuns.values()).some(
                    (run) => run.status === 'running'
                );

                if (isBusy) {
                    clearStatusState();
                    currentStatusText = statusText || 'Nav is thinking...';
                    statusElement.hidden = hasActiveActivity;
                    statusElement.textContent = currentStatusText;
                } else {
                    retireStrandedActivityRuns(
                        currentStatusIsError
                            ? 'failed'
                            : currentStatusText === 'Stopping...'
                                ? 'canceled'
                                : 'completed'
                    );
                }

                if (!isBusy && !statusElement.classList.contains('chat-status--error')) {
                    currentStatusText = '';
                    statusElement.hidden = true;
                    statusElement.textContent = '';
                }

                if (!isBusy) {
                    textarea.focus();
                }
            }

            function retireStrandedActivityRuns(status) {
                for (const [runId, run] of Array.from(activityRuns.entries())) {
                    if (run.status === 'running') {
                        finishActivityRun(runId, status);
                    }
                }
            }

            function renderSendButtonState() {
                const icon = sendButton.querySelector('.codicon');

                sendButton.classList.toggle('chat-input__send--stop', currentBusy);
                sendButton.title = currentBusy ? 'Stop response' : 'Send message with Enter';
                sendButton.setAttribute(
                    'aria-label',
                    currentBusy ? 'Stop response' : 'Send message'
                );

                if (icon) {
                    icon.className = 'codicon ' +
                        (currentBusy ? 'codicon-debug-stop' : 'codicon-arrow-up');
                }
            }

            function showError(message) {
                currentStatusText = message;
                currentStatusIsError = true;
                statusElement.hidden = false;
                statusElement.textContent = message;
                statusElement.classList.add('chat-status--error');
            }

            function clearStatusState() {
                currentStatusIsError = false;
                statusElement.classList.remove('chat-status--error');
            }

            function setSettingsStatus(message, isError) {
                settingsStatus.hidden = !message;
                settingsStatus.textContent = message || '';
                settingsStatus.classList.toggle('settings-hub__status--error', Boolean(isError));
            }

            function setSettingsSection(section) {
                activeSettingsSection = section;

                for (const item of settingsNavItems) {
                    item.classList.toggle(
                        'settings-nav__item--active',
                        item.getAttribute('data-settings-section') === section
                    );
                }

                for (const panel of settingsPanels) {
                    panel.classList.toggle(
                        'settings-panel--active',
                        panel.getAttribute('data-settings-panel') === section
                    );
                }
            }

            function renderSettingsSelect(root, options, selectedValue) {
                const input = root.querySelector('input[type="hidden"]');
                const menu = root.querySelector('.settings-select__menu');

                menu.replaceChildren();

                for (const item of options) {
                    const option = document.createElement('button');
                    option.type = 'button';
                    option.className = 'chat-model-menu__option';
                    option.dataset.settingsSelectValue = item.value;
                    option.dataset.settingsSelectLabel = item.label;
                    option.dataset.settingsSelectMeta = item.meta || '';
                    option.setAttribute('role', 'option');
                    option.setAttribute(
                        'aria-selected',
                        String(item.value === selectedValue)
                    );

                    const leadingIcon = document.createElement('span');
                    leadingIcon.className = 'codicon ' + (
                        item.icon || 'codicon-settings'
                    );

                    const copy = document.createElement('span');
                    copy.className = 'chat-model-menu__copy';

                    const label = document.createElement('span');
                    label.className = 'chat-model-menu__label';
                    label.textContent = item.label;
                    copy.append(label);

                    if (item.meta) {
                        const meta = document.createElement('span');
                        meta.className = 'chat-model-menu__provider';
                        meta.textContent = item.meta;
                        copy.append(meta);
                    }

                    const check = document.createElement('span');
                    check.className = 'codicon codicon-check chat-model-menu__check';
                    option.append(leadingIcon, copy, check);
                    menu.append(option);
                }

                const nextValue = options.some((item) => item.value === selectedValue)
                    ? selectedValue
                    : options[0]?.value || '';
                input.value = nextValue;
                updateSettingsSelectDisplay(root);
            }

            function updateSettingsSelectDisplay(root) {
                const input = root.querySelector('input[type="hidden"]');
                const label = root.querySelector('.settings-select__label');
                const meta = root.querySelector('.settings-select__meta');
                const options = Array.from(
                    root.querySelectorAll('[data-settings-select-value]')
                );
                const selected = options.find(
                    (option) => option.dataset.settingsSelectValue === input.value
                ) || options[0];

                for (const option of options) {
                    option.setAttribute(
                        'aria-selected',
                        String(option === selected)
                    );
                }

                label.textContent = selected?.dataset.settingsSelectLabel || 'Select';
                meta.textContent = selected?.dataset.settingsSelectMeta || '';
                meta.hidden = !meta.textContent;
            }

            function setSettingsSelectOpen(root, open) {
                const trigger = root.querySelector('.settings-select__trigger');
                const menu = root.querySelector('.settings-select__menu');

                root.classList.toggle('settings-select--open', open);
                trigger.setAttribute('aria-expanded', String(open));
                menu.hidden = !open;
            }

            function closeSettingsSelects(except) {
                for (const root of document.querySelectorAll('.settings-select')) {
                    if (root !== except) {
                        setSettingsSelectOpen(root, false);
                    }
                }
            }

            function renderSettingsData(data) {
                settingsWorkspace.textContent = data.workspace || 'No workspace';
                settingsModelCount.textContent = String(data.models.length);
                settingsModelList.replaceChildren();
                settingsProviderList.replaceChildren();

                if (!data.models.length) {
                    const empty = document.createElement('div');
                    empty.className = 'settings-empty';
                    empty.textContent = 'No models configured.';
                    settingsModelList.append(empty);
                }

                for (const model of data.models) {
                    const isEnabled = (model.status || 'available') === 'available';
                    const item = document.createElement('article');
                    item.className = 'settings-model';
                    item.classList.toggle('settings-model--disabled', !isEnabled);
                    item.dataset.provider = model.provider;
                    item.dataset.modelId = model.id;

                    const header = document.createElement('div');
                    header.className = 'settings-model__header';

                    const title = document.createElement('strong');
                    title.textContent = model.label;

                    const status = document.createElement('span');
                    status.className = 'settings-model__status';
                    status.textContent = isEnabled ? 'enabled' : 'disabled';

                    header.append(title, status);

                    const meta = document.createElement('div');
                    meta.className = 'settings-meta';
                    meta.textContent = [
                        model.id,
                        model.endpoint,
                        model.hasApiKey ? 'key stored' : undefined,
                        !isEnabled ? 'skipped by routing' : undefined
                    ].filter(Boolean).join(' - ');

                    const capabilities = document.createElement('div');
                    capabilities.className = 'settings-tags';

                    for (const capability of model.capabilities) {
                        const tag = document.createElement('span');
                        tag.textContent = capability;
                        capabilities.append(tag);
                    }

                    const provider = document.createElement('span');
                    provider.className = 'settings-provider-chip';
                    provider.textContent = model.provider;
                    capabilities.append(provider);

                    const actions = document.createElement('div');
                    actions.className = 'settings-card-actions';

                    const testButton = document.createElement('button');
                    testButton.type = 'button';
                    testButton.title = 'Test model connection';
                    testButton.setAttribute('aria-label', 'Test model connection');
                    testButton.setAttribute('data-settings-action', 'testModels');
                    testButton.setAttribute('data-model-id', model.id);
                    testButton.setAttribute('data-model-provider', model.provider);
                    testButton.innerHTML = '<span class="codicon codicon-pulse"></span>';

                    const editButton = document.createElement('button');
                    editButton.type = 'button';
                    editButton.title = 'Edit model';
                    editButton.setAttribute('aria-label', 'Edit model');
                    editButton.setAttribute('data-settings-action', 'editModel');
                    editButton.setAttribute('data-model-id', model.id);
                    editButton.setAttribute('data-model-provider', model.provider);
                    editButton.innerHTML = '<span class="codicon codicon-edit"></span>';

                    const toggleButton = document.createElement('button');
                    toggleButton.type = 'button';
                    toggleButton.title = isEnabled ? 'Disable model' : 'Enable model';
                    toggleButton.setAttribute(
                        'aria-label',
                        isEnabled ? 'Disable model' : 'Enable model'
                    );
                    toggleButton.setAttribute('data-settings-action', 'toggleModelStatus');
                    toggleButton.setAttribute('data-model-id', model.id);
                    toggleButton.setAttribute('data-model-provider', model.provider);
                    toggleButton.innerHTML = '<span class="codicon ' +
                        (isEnabled ? 'codicon-eye-closed' : 'codicon-eye') +
                        '"></span>';

                    const removeButton = document.createElement('button');
                    removeButton.type = 'button';
                    removeButton.title = 'Remove model';
                    removeButton.setAttribute('aria-label', 'Remove model');
                    removeButton.setAttribute('data-settings-action', 'removeModel');
                    removeButton.setAttribute('data-model-id', model.id);
                    removeButton.setAttribute('data-model-provider', model.provider);
                    removeButton.innerHTML = '<span class="codicon codicon-trash"></span>';

                    actions.append(testButton, toggleButton, editButton, removeButton);
                    item.append(header, meta, capabilities, actions);
                    settingsModelList.append(item);
                }

                renderProviderList(data.models);
                renderContextSettings(data.context, data.models);
                renderAgentSettings(data.agent);

                const navBrain = data.navBrain;
                settingsNavBrainEnabled.textContent = navBrain.enabled ? 'On' : 'Off';
                settingsNavBrainStatus.textContent = [
                    navBrain.indexedAt
                        ? navBrain.chunkCount + ' chunk(s)'
                        : 'No index',
                    typeof navBrain.fileCount === 'number'
                        ? navBrain.fileCount + ' file(s)'
                        : undefined,
                    'source ' + (navBrain.sourceChunkCount ?? 0),
                    'docs ' + (navBrain.docsChunkCount ?? 0),
                    'embeddings ' + (
                        navBrain.vectorState === 'readable'
                            ? navBrain.vectorChunkCount + ' chunk(s)'
                            : navBrain.vectorState
                    ),
                    navBrain.embeddingModel
                ].filter(Boolean).join(' - ');

                setSettingsStatus('', false);
            }

            function renderContextSettings(context, models) {
                const contextModels = models.filter(
                    (model) => (model.status || 'available') === 'available' &&
                        model.capabilities.includes('context')
                );
                const selectOptions = [{
                    value: '',
                    label: 'Automatic — first context model',
                    meta: 'Route by context capability',
                    icon: 'codicon-wand'
                }];

                for (const model of contextModels) {
                    selectOptions.push({
                        value: JSON.stringify({
                            id: model.id,
                            provider: model.provider
                        }),
                        label: model.label,
                        meta: model.provider,
                        icon: 'codicon-server-process'
                    });
                }

                const selectedValue = context.model
                    ? JSON.stringify(context.model)
                    : '';

                if (
                    selectedValue &&
                    !selectOptions.some((option) => option.value === selectedValue)
                ) {
                    selectOptions.push({
                        value: selectedValue,
                        label: context.model.id,
                        meta: context.model.provider + ', unavailable',
                        icon: 'codicon-warning'
                    });
                }

                contextSettingsEnabled.checked = context.enabled;
                renderSettingsSelect(
                    contextSettingsModelSelect,
                    selectOptions,
                    selectedValue
                );
                contextSettingsMaxOutput.value = String(context.maxOutputTokens);
                contextSettingsTemperature.value = String(context.temperature);
                contextSettingsKeepAlive.value = context.keepAlive;
                contextSettingsRecentMessages.value = String(context.recentMessageCount);
                contextSettingsMaxInput.value = String(context.maxInputChars);
                settingsContextEnabled.textContent = context.enabled ? 'On' : 'Off';
                contextSettingsActiveModel.textContent = context.activeModel
                    ? 'Active model: ' + context.activeModel.label +
                        ' (' + context.activeModel.provider + ')'
                    : contextModels.length
                        ? 'No available model matches the current selection.'
                        : 'Mark at least one configured model with the context capability.';
            }

            function getAgentAutonomyOptions() {
                return [
                    {
                        value: 'ask',
                        label: 'Ask',
                        meta: 'Confirm edits before writing',
                        icon: 'codicon-shield'
                    },
                    {
                        value: 'autoEdit',
                        label: 'Auto Edit',
                        meta: 'Apply safe file edits automatically',
                        icon: 'codicon-wand'
                    },
                    {
                        value: 'planOnly',
                        label: 'Plan Only',
                        meta: 'Inspect and propose without changing files',
                        icon: 'codicon-list-ordered'
                    }
                ];
            }

            function renderAgentSettings(agent) {
                if (!agent) {
                    return;
                }

                if (!hasPersistedAutonomyPreset) {
                    autonomyPreset = agent.defaultAutonomy || 'ask';
                    renderAutonomyPreset();
                }

                renderSettingsSelect(
                    agentSettingsDefaultAutonomySelect,
                    getAgentAutonomyOptions(),
                    agent.defaultAutonomy || 'ask'
                );
                agentSettingsRequireApproval.checked =
                    Boolean(agent.commands?.requireApprovalForUnlistedCommands);
                agentSettingsVscodeLmTools.checked =
                    Boolean(agent.enableVscodeLmTools);
                agentSettingsTerminalCommands.value =
                    (agent.commands?.autoApproveTerminalCommands || []).join('\\n');
                agentSettingsPackageScripts.value =
                    (agent.commands?.autoApprovePackageScripts || []).join('\\n');
                agentSettingsVerifyDiff.checked =
                    Boolean(agent.verifier?.includeGitDiff);
                agentSettingsVerifyDiagnostics.checked =
                    Boolean(agent.verifier?.includeDiagnostics);
                agentSettingsVerifyPreview.checked =
                    Boolean(agent.verifier?.includePreview);
                agentSettingsVerifyTests.checked =
                    Boolean(agent.verifier?.includeTests);
                agentSettingsTestScript.value = agent.verifier?.testScript || '';
                settingsAgentAutonomy.textContent = {
                    ask: 'Ask',
                    autoEdit: 'Auto',
                    planOnly: 'Plan'
                }[agent.defaultAutonomy] || 'Ask';
            }

            function readMultilineList(value) {
                return Array.from(new Set(
                    value
                        .split(/\\r?\\n/)
                        .map((item) => item.trim())
                        .filter(Boolean)
                ));
            }

            function renderProviderList(models) {
                const providers = new Map();

                for (const model of models) {
                    const current = providers.get(model.provider) || {
                        name: model.provider,
                        modelCount: 0,
                        endpoint: model.endpoint,
                        hasApiKey: false
                    };

                    current.modelCount += 1;
                    current.endpoint = current.endpoint || model.endpoint;
                    current.hasApiKey = current.hasApiKey || model.hasApiKey;
                    providers.set(model.provider, current);
                }

                if (!providers.size) {
                    const empty = document.createElement('div');
                    empty.className = 'settings-empty';
                    empty.textContent = 'No providers configured yet.';
                    settingsProviderList.append(empty);
                    return;
                }

                for (const provider of providers.values()) {
                    const item = document.createElement('article');
                    item.className = 'settings-provider';

                    const title = document.createElement('strong');
                    title.textContent = provider.name;

                    const meta = document.createElement('div');
                    meta.className = 'settings-meta';
                    meta.textContent = [
                        provider.modelCount + ' model(s)',
                        provider.endpoint,
                        provider.hasApiKey ? 'key stored' : undefined
                    ].filter(Boolean).join(' - ');

                    item.append(title, meta);
                    settingsProviderList.append(item);
                }
            }

            function getModelRuntime(model) {
                return model.provider === 'ollama' ? 'local' : 'cloud';
            }

            function modelMatchesRuntimePreference(model) {
                return runtimePreference === 'any' ||
                    getModelRuntime(model) === runtimePreference;
            }

            function renderChatModels(models) {
                configuredChatModels = models;
                const availableModels = models.filter((model) => {
                    const supportsResponse = model.capabilities.some(
                        (capability) => ['chat', 'coder', 'shadow', 'agent', 'review'].includes(capability)
                    );
                    const supportsAgent = model.capabilities.some(
                        (capability) => ['agent', 'tool-use'].includes(capability)
                    );

                    return (model.status || 'available') === 'available' &&
                        supportsResponse &&
                        modelMatchesRuntimePreference(model) &&
                        (chatMode !== 'agent' || supportsAgent);
                });
                const validValues = new Set(['']);

                for (const model of availableModels) {
                    validValues.add(JSON.stringify({
                        id: model.id,
                        provider: model.provider
                    }));
                }

                if (!validValues.has(selectedChatModel)) {
                    selectedChatModel = '';
                    selectedModelsByMode[chatMode] = '';
                }

                chatModelMenu.replaceChildren();

                function appendModelOption(value, label, provider, isAutomatic) {
                    const option = document.createElement('button');
                    option.type = 'button';
                    option.className = 'chat-model-menu__option';
                    option.dataset.modelValue = value;
                    option.setAttribute('role', 'option');
                    option.setAttribute(
                        'aria-selected',
                        String(value === selectedChatModel)
                    );

                    const leadingIcon = document.createElement('span');
                    leadingIcon.className = 'codicon ' + (
                        isAutomatic ? 'codicon-wand' : 'codicon-server-process'
                    );

                    const copy = document.createElement('span');
                    copy.className = 'chat-model-menu__copy';

                    const title = document.createElement('span');
                    title.className = 'chat-model-menu__label';
                    title.textContent = label;
                    copy.append(title);

                    if (provider) {
                        const meta = document.createElement('span');
                        meta.className = 'chat-model-menu__provider';
                        meta.textContent = provider;
                        copy.append(meta);
                    }

                    const check = document.createElement('span');
                    check.className = 'codicon codicon-check chat-model-menu__check';
                    option.append(leadingIcon, copy, check);
                    chatModelMenu.append(option);
                }

                appendModelOption(
                    '',
                    'Auto',
                    runtimePreference === 'any'
                        ? 'Route by task capability'
                        : 'Route by ' + runtimePreference + ' models',
                    true
                );

                for (const model of availableModels) {
                    const value = JSON.stringify({
                        id: model.id,
                        provider: model.provider
                    });
                    appendModelOption(
                        value,
                        model.label,
                        model.provider,
                        false
                    );
                }

                const selectedModel = availableModels.find(
                    (model) => JSON.stringify({
                        id: model.id,
                        provider: model.provider
                    }) === selectedChatModel
                );
                chatModelLabel.textContent = selectedModel?.label || 'Auto';
                chatModelTrigger.title = 'Escolher modelo: ' + chatModelLabel.textContent;
                chatModelTrigger.setAttribute('aria-label', chatModelTrigger.title);
                repositionComposerPopovers();
            }

            function renderChatMode() {
                const labels = {
                    auto: 'Auto',
                    chat: 'Chat',
                    agent: 'Agent',
                    shadow: 'Shadow'
                };
                const icons = {
                    auto: 'codicon-wand',
                    chat: 'codicon-comment-discussion',
                    agent: 'codicon-tools',
                    shadow: 'codicon-open-preview'
                };
                chatModeToggle.dataset.mode = chatMode;
                chatModeToggle.setAttribute(
                    'aria-label',
                    'Escolher modo: ' + labels[chatMode]
                );
                chatModeToggle.title = 'Escolher modo: ' + labels[chatMode];
                chatModeToggle.querySelector('.codicon').className =
                    'codicon ' + icons[chatMode];
                chatModeLabel.textContent = labels[chatMode];
                updateChoiceSelection(chatModeMenu, chatMode);
            }

            function renderRuntimePreference() {
                const labels = {
                    any: 'Todos',
                    cloud: 'Nuvem',
                    local: 'Local'
                };
                const icons = {
                    any: 'codicon-layers',
                    cloud: 'codicon-cloud',
                    local: 'codicon-device-desktop'
                };

                chatRuntimeToggle.dataset.runtime = runtimePreference;
                chatRuntimeToggle.setAttribute(
                    'aria-label',
                    'Escolher onde executar: ' + labels[runtimePreference]
                );
                chatRuntimeToggle.title = 'Escolher onde executar: ' + labels[runtimePreference];
                chatRuntimeToggle.querySelector('.codicon').className =
                    'codicon ' + icons[runtimePreference];
                chatRuntimeLabel.textContent = labels[runtimePreference];
                updateChoiceSelection(chatRuntimeMenu, runtimePreference);
                const inline = inlinePreferences.runtime;
                inline.trigger.dataset.runtime = runtimePreference;
                inline.trigger.title = chatRuntimeToggle.title;
                inline.trigger.setAttribute('aria-label', inline.trigger.title);
                inline.trigger.querySelector('.codicon').className = 'codicon ' + icons[runtimePreference];
                inline.label.textContent = labels[runtimePreference];
                updateChoiceSelection(inline.menu, runtimePreference);
            }

            function renderAutonomyPreset() {
                const labels = {
                    ask: 'Pedir aprovação',
                    autoEdit: 'Editar automaticamente',
                    planOnly: 'Somente planejar'
                };
                const icons = {
                    ask: 'codicon-shield',
                    autoEdit: 'codicon-edit',
                    planOnly: 'codicon-list-ordered'
                };
                const descriptions = {
                    ask: 'Ask before file writes and unlisted commands.',
                    autoEdit: 'Apply safe file edits automatically; still asks for commands and destructive work.',
                    planOnly: 'Read-only planning with no file edits or command execution.'
                };

                chatAutonomyToggle.dataset.autonomy = autonomyPreset;
                chatAutonomyToggle.setAttribute(
                    'aria-label',
                    'Current autonomy: ' + labels[autonomyPreset] + '. ' +
                        descriptions[autonomyPreset]
                );
                chatAutonomyToggle.title = 'Current autonomy: ' +
                    labels[autonomyPreset] + '. ' + descriptions[autonomyPreset];
                chatAutonomyToggle.querySelector('.codicon').className =
                    'codicon ' + icons[autonomyPreset];
                chatAutonomyLabel.textContent = labels[autonomyPreset];
                updateChoiceSelection(chatAutonomyMenu, autonomyPreset);
                const inline = inlinePreferences.autonomy;
                inline.trigger.dataset.autonomy = autonomyPreset;
                inline.trigger.title = 'Permissões: ' + labels[autonomyPreset];
                inline.trigger.setAttribute('aria-label', inline.trigger.title);
                inline.trigger.querySelector('.codicon').className = 'codicon ' + icons[autonomyPreset];
                inline.label.textContent = { ask: 'Aprovar', autoEdit: 'Autoeditar', planOnly: 'Planejar' }[autonomyPreset];
                updateChoiceSelection(inline.menu, autonomyPreset);
                chatOptionsTrigger.title = 'Opções da conversa: ' + labels[autonomyPreset];
                chatOptionsTrigger.setAttribute('aria-label', chatOptionsTrigger.title);
                chatOptionsTrigger.dataset.autonomy = autonomyPreset;
            }

            function setModelMenuOpen(isOpen) {
                if (isOpen) {
                    closeInlinePreferences();
                    setModeMenuOpen(false);
                    chatOptions.open = false;
                }
                chatModelMenu.hidden = !isOpen;
                chatModelTrigger.setAttribute('aria-expanded', String(isOpen));
                chatModelPicker.classList.toggle(
                    'chat-input__model-picker--open',
                    isOpen
                );
                if (isOpen) {
                    positionComposerPopover(chatModelMenu, chatModelTrigger, 'start');
                }
            }

            const getPopoverPosition = ${getPopoverPosition.toString()};

            function positionComposerPopover(popover, trigger, alignment) {
                // Measure its preferred CSS size before constraining it to the available space.
                popover.style.maxHeight = '';
                popover.style.maxWidth = '';
                const position = getPopoverPosition(
                    trigger.getBoundingClientRect(),
                    popover.getBoundingClientRect(),
                    { width: window.innerWidth, height: window.innerHeight },
                    alignment
                );
                popover.style.left = position.left + 'px';
                popover.style.top = position.top + 'px';
                popover.style.maxWidth = position.maxWidth + 'px';
                popover.style.maxHeight = position.maxHeight + 'px';
                popover.style.visibility = 'visible';
            }

            function repositionComposerPopovers() {
                for (const { menu, trigger } of Object.values(inlinePreferences)) {
                    if (!menu.hidden) { positionComposerPopover(menu, trigger, 'start'); }
                }
                if (!chatModeMenu.hidden) {
                    positionComposerPopover(chatModeMenu, chatModeToggle, 'start');
                }
                if (!chatModelMenu.hidden) {
                    positionComposerPopover(chatModelMenu, chatModelTrigger, 'start');
                }
                if (chatOptions.open) {
                    positionComposerPopover(chatOptionsPanel, chatOptionsTrigger, 'end');
                }
            }

            window.addEventListener('resize', repositionComposerPopovers);
            if (typeof ResizeObserver !== 'undefined') {
                const composerObserver = new ResizeObserver(repositionComposerPopovers);
                composerObserver.observe(chatInput);
                composerObserver.observe(chatModelTrigger);
            }

            const extractDraggedValues = ${extractWorkspaceDropValues.toString()};

            textarea.addEventListener('input', resizeTextarea);

            function updateChoiceSelection(menu, value) {
                for (const option of menu.querySelectorAll('.chat-choice-menu__option')) {
                    option.setAttribute('aria-selected', String(option.dataset.choiceValue === value));
                }
            }

            function focusSelectedChoice(menu) {
                (menu.querySelector('[aria-selected="true"]') || menu.querySelector('[role="option"]'))?.focus();
            }

            function setModeMenuOpen(isOpen) {
                chatModeMenu.hidden = !isOpen;
                chatModeToggle.setAttribute('aria-expanded', String(isOpen));
                if (isOpen) {
                    closeInlinePreferences();
                    setModelMenuOpen(false);
                    chatOptions.open = false;
                    positionComposerPopover(chatModeMenu, chatModeToggle, 'start');
                    focusSelectedChoice(chatModeMenu);
                }
            }

            function showOptionsPage(page = '') {
                optionsPage = page;
                chatOptionsRoot.hidden = Boolean(page);
                chatRuntimeMenu.hidden = page !== 'runtime';
                chatAutonomyMenu.hidden = page !== 'autonomy';
                chatOptionsBack.hidden = !page;
                chatRuntimeToggle.setAttribute('aria-expanded', String(page === 'runtime'));
                chatAutonomyToggle.setAttribute('aria-expanded', String(page === 'autonomy'));
                chatOptionsPageTitle.textContent = page === 'runtime' ? 'Onde executar' : 'Permissões';
                if (chatOptions.open) {
                    positionComposerPopover(chatOptionsPanel, chatOptionsTrigger, 'end');
                    if (page) { focusSelectedChoice(page === 'runtime' ? chatRuntimeMenu : chatAutonomyMenu); }
                }
            }

            function closeInlinePreferences() {
                for (const { menu, trigger } of Object.values(inlinePreferences)) {
                    menu.hidden = true;
                    trigger.setAttribute('aria-expanded', 'false');
                }
            }

            for (const { menu, trigger } of Object.values(inlinePreferences)) {
                trigger.addEventListener('click', () => {
                    const shouldOpen = menu.hidden;
                    closeInlinePreferences();
                    setModeMenuOpen(false);
                    setModelMenuOpen(false);
                    chatOptions.open = false;
                    menu.hidden = !shouldOpen;
                    trigger.setAttribute('aria-expanded', String(shouldOpen));
                    if (shouldOpen) {
                        positionComposerPopover(menu, trigger, 'start');
                        focusSelectedChoice(menu);
                    }
                });
            }

            function renderPreferenceMenus(kind, options, choose) {
                renderChoiceMenu(kind === 'runtime' ? chatRuntimeMenu : chatAutonomyMenu, options, choose);
                renderChoiceMenu(inlinePreferences[kind].menu, options, choose);
            }

            function renderChoiceMenu(menu, options, choose) {
                menu.replaceChildren();
                for (const choice of options) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'chat-model-menu__option chat-choice-menu__option';
                    button.dataset.choiceValue = choice.value;
                    button.setAttribute('role', 'option');
                    const icon = document.createElement('span');
                    icon.className = 'codicon ' + choice.icon;
                    const copy = document.createElement('span');
                    copy.className = 'chat-model-menu__copy';
                    const label = document.createElement('span');
                    label.className = 'chat-model-menu__label';
                    label.textContent = choice.label;
                    const description = document.createElement('span');
                    description.className = 'chat-model-menu__provider';
                    description.textContent = choice.description;
                    copy.append(label, description);
                    const check = document.createElement('span');
                    check.className = 'codicon codicon-check chat-model-menu__check';
                    button.append(icon, copy, check);
                    button.addEventListener('click', () => {
                        choose(choice.value);
                        closeInlinePreferences();
                        setModeMenuOpen(false);
                        chatOptions.open = false;
                        showOptionsPage();
                        textarea.focus();
                    });
                    menu.append(button);
                }
            }

            function renderComposerChoiceMenus() {
                renderChoiceMenu(chatModeMenu, [
                    { value: 'auto', label: 'Auto', icon: 'codicon-wand', description: 'A Nav escolhe como atender ao pedido.' },
                    { value: 'chat', label: 'Chat', icon: 'codicon-comment-discussion', description: 'Conversar e esclarecer dúvidas.' },
                    { value: 'agent', label: 'Agent', icon: 'codicon-tools', description: 'Executar tarefas no projeto.' },
                    { value: 'shadow', label: 'Shadow', icon: 'codicon-open-preview', description: 'Código comentado, sem alterar arquivos.' }
                ], (value) => {
                    selectedModelsByMode[chatMode] = selectedChatModel;
                    chatMode = value;
                    selectedChatModel = selectedModelsByMode[chatMode] || '';
                    renderChatMode();
                    renderChatModels(configuredChatModels);
                    vscode.setState({ ...(vscode.getState() || {}), chatMode, selectedChatModel, selectedModelsByMode });
                });
                renderPreferenceMenus('runtime', [
                    { value: 'any', label: 'Todos', icon: 'codicon-layers', description: 'Usar os modelos locais ou da nuvem disponíveis.' },
                    { value: 'cloud', label: 'Nuvem', icon: 'codicon-cloud', description: 'Usar apenas os modelos da nuvem.' },
                    { value: 'local', label: 'Local', icon: 'codicon-device-desktop', description: 'Usar apenas os modelos locais.' }
                ], (value) => {
                    if (runtimePreference === value) {
                        return;
                    }
                    runtimePreference = value;
                    selectedChatModel = '';
                    selectedModelsByMode[chatMode] = '';
                    renderRuntimePreference();
                    renderChatModels(configuredChatModels);
                    vscode.setState({ ...(vscode.getState() || {}), runtimePreference, selectedChatModel, selectedModelsByMode });
                });
                renderPreferenceMenus('autonomy', [
                    { value: 'ask', label: 'Pedir aprovação', icon: 'codicon-shield', description: 'Pedir antes de editar arquivos ou executar comandos fora da lista permitida.' },
                    { value: 'autoEdit', label: 'Editar automaticamente', icon: 'codicon-edit', description: 'Edições seguras automáticas; comandos e ações destrutivas seguem a política de aprovação.' },
                    { value: 'planOnly', label: 'Somente planejar', icon: 'codicon-list-ordered', description: 'Planejar sem editar arquivos nem executar comandos.' }
                ], (value) => {
                    autonomyPreset = value;
                    hasPersistedAutonomyPreset = true;
                    renderAutonomyPreset();
                    vscode.setState({ ...(vscode.getState() || {}), autonomyPreset });
                });
            }

            chatModeToggle.addEventListener('click', () => setModeMenuOpen(chatModeMenu.hidden));
            chatRuntimeToggle.addEventListener('click', () => showOptionsPage('runtime'));
            chatAutonomyToggle.addEventListener('click', () => showOptionsPage('autonomy'));
            chatOptionsBack.addEventListener('click', () => {
                const trigger = optionsPage === 'runtime' ? chatRuntimeToggle : chatAutonomyToggle;
                showOptionsPage();
                trigger.focus();
            });

            chatModelTrigger.addEventListener('click', () => {
                chatOptions.open = false;
                setModelMenuOpen(chatModelMenu.hidden);

                if (!chatModelMenu.hidden) {
                    chatModelMenu.querySelector('[aria-selected="true"]')?.focus();
                }
            });

            chatModelMenu.addEventListener('click', (event) => {
                const option = event.target instanceof Element
                    ? event.target.closest('[data-model-value]')
                    : undefined;

                if (!option) {
                    return;
                }

                selectedChatModel = option.dataset.modelValue || '';
                selectedModelsByMode[chatMode] = selectedChatModel;
                vscode.setState({
                    ...(vscode.getState() || {}),
                    selectedChatModel,
                    selectedModelsByMode
                });
                chatModelLabel.textContent = option.querySelector(
                    '.chat-model-menu__label'
                )?.textContent || 'Auto';
                chatModelTrigger.title = 'Escolher modelo: ' + chatModelLabel.textContent;
                chatModelTrigger.setAttribute('aria-label', chatModelTrigger.title);

                for (const item of chatModelMenu.querySelectorAll('[role="option"]')) {
                    item.setAttribute(
                        'aria-selected',
                        String(item === option)
                    );
                }

                setModelMenuOpen(false);
                textarea.focus();
            });

            document.addEventListener('click', (event) => {
                for (const { menu, trigger } of Object.values(inlinePreferences)) {
                    if (!trigger.contains(event.target) && !menu.contains(event.target)) {
                        menu.hidden = true;
                        trigger.setAttribute('aria-expanded', 'false');
                    }
                }
                if (!chatModeToggle.contains(event.target) && !chatModeMenu.contains(event.target)) {
                    setModeMenuOpen(false);
                }
                if (!chatOptions.contains(event.target)) {
                    chatOptions.open = false;
                }
                if (!chatModelPicker.contains(event.target)) {
                    setModelMenuOpen(false);
                }

                if (
                    event.target instanceof Node &&
                    !event.target.parentElement?.closest?.('.settings-select') &&
                    !(event.target instanceof Element && event.target.closest('.settings-select'))
                ) {
                    closeSettingsSelects();
                }
            });

            document.addEventListener('keydown', (event) => {
                const listbox = event.target instanceof Element ? event.target.closest('[role="listbox"]') : undefined;
                if (listbox?.closest('.chat-input') && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                    const choices = Array.from(listbox.querySelectorAll('[role="option"]'));
                    if (choices.length) {
                        event.preventDefault();
                        const current = choices.indexOf(document.activeElement);
                        const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 :
                            (current + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
                        choices[next].focus();
                    }
                }
                if (event.key === 'Escape') {
                    const inline = Object.values(inlinePreferences).find(({ menu }) => !menu.hidden);
                    if (inline) {
                        closeInlinePreferences();
                        inline.trigger.focus();
                    }
                    if (!chatModeMenu.hidden) {
                        setModeMenuOpen(false);
                        chatModeToggle.focus();
                    } else if (!chatModelMenu.hidden) {
                        setModelMenuOpen(false);
                        chatModelTrigger.focus();
                    } else if (chatOptions.open) {
                        if (optionsPage) {
                            const trigger = optionsPage === 'runtime' ? chatRuntimeToggle : chatAutonomyToggle;
                            showOptionsPage();
                            trigger.focus();
                        } else {
                            chatOptions.open = false;
                            chatOptionsTrigger.focus();
                        }
                    }
                    closeSettingsSelects();
                }
            });

            attachButton.addEventListener('click', () => {
                vscode.postMessage({ type: 'pickWorkspaceItems' });
            });

            chatOptions.addEventListener('toggle', () => {
                if (chatOptions.open) {
                    closeInlinePreferences();
                    setModelMenuOpen(false);
                    setModeMenuOpen(false);
                    showOptionsPage();
                    positionComposerPopover(chatOptionsPanel, chatOptionsTrigger, 'end');
                }
            });

            navBrainIndexButton.addEventListener('click', () => {
                chatOptions.open = false;
                statusElement.hidden = false;
                statusElement.textContent = 'Reindexing NavBrain...';
                vscode.postMessage({
                    type: 'settingsAction',
                    action: 'navBrainIndex'
                });
            });

            navBrainEmbeddingsButton.addEventListener('click', () => {
                chatOptions.open = false;
                statusElement.hidden = false;
                statusElement.textContent = 'Building NavBrain embeddings...';
                vscode.postMessage({
                    type: 'settingsAction',
                    action: 'navBrainBuildEmbeddings'
                });
            });

            attachmentList.addEventListener('click', (event) => {
                const button = event.target instanceof Element
                    ? event.target.closest('[data-attachment-uri]')
                    : undefined;

                if (!button) {
                    return;
                }

                chatAttachments = chatAttachments.filter(
                    (item) => item.uri !== button.dataset.attachmentUri
                );
                renderAttachments();
            });

            for (const eventName of ['dragenter', 'dragover']) {
                chatDropZone.addEventListener(eventName, (event) => {
                    if (!settingsHub.hidden || !event.dataTransfer) { return; }
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'copy';
                    chatInput.classList.add('chat-input--dragging');
                });
            }

            chatDropZone.addEventListener('dragleave', (event) => {
                if (!(event.relatedTarget instanceof Node) || !chatDropZone.contains(event.relatedTarget)) {
                    chatInput.classList.remove('chat-input--dragging');
                }
            });

            chatDropZone.addEventListener('drop', (event) => {
                chatInput.classList.remove('chat-input--dragging');
                if (!settingsHub.hidden) { return; }
                const values = extractDraggedValues(event.dataTransfer);

                if (values.length) {
                    event.preventDefault();
                    event.stopPropagation();
                    vscode.postMessage({
                        type: 'resolveWorkspaceItems',
                        values
                    });
                    textarea.focus();
                }
            });

            settingsBackButton.addEventListener('click', () => {
                vscode.postMessage({ type: 'showChat' });
            });

            settingsHub.addEventListener('click', (event) => {
                const target = event.target;
                const selectOption = target instanceof Element
                    ? target.closest('[data-settings-select-value]')
                    : undefined;

                if (selectOption) {
                    const root = selectOption.closest('.settings-select');
                    const input = root.querySelector('input[type="hidden"]');
                    input.value = selectOption.dataset.settingsSelectValue || '';
                    updateSettingsSelectDisplay(root);
                    setSettingsSelectOpen(root, false);
                    return;
                }

                const selectTrigger = target instanceof Element
                    ? target.closest('.settings-select__trigger')
                    : undefined;

                if (selectTrigger) {
                    const root = selectTrigger.closest('.settings-select');
                    const isOpen = root.classList.contains('settings-select--open');
                    closeSettingsSelects(root);
                    setSettingsSelectOpen(root, !isOpen);
                    return;
                }

                const sectionButton = target instanceof Element
                    ? target.closest('[data-settings-section]')
                    : undefined;

                if (sectionButton) {
                    setSettingsSection(sectionButton.getAttribute('data-settings-section'));
                    return;
                }

                const button = target instanceof Element
                    ? target.closest('[data-settings-action]')
                    : undefined;

                if (!button) {
                    return;
                }

                const action = button.getAttribute('data-settings-action');
                const modelId = button.getAttribute('data-model-id');
                const provider = button.getAttribute('data-model-provider');
                setSettingsStatus('Working...', false);

                vscode.postMessage({
                    type: 'settingsAction',
                    action,
                    model: modelId && provider
                        ? {
                            id: modelId,
                            provider
                        }
                        : undefined
                });
            });

            contextSettingsForm.addEventListener('submit', (event) => {
                event.preventDefault();

                const selectedModel = contextSettingsModel.value
                    ? JSON.parse(contextSettingsModel.value)
                    : undefined;

                setSettingsStatus('Saving context settings...', false);
                vscode.postMessage({
                    type: 'saveContextSettings',
                    settings: {
                        enabled: contextSettingsEnabled.checked,
                        model: selectedModel,
                        maxOutputTokens: Number(contextSettingsMaxOutput.value),
                        temperature: Number(contextSettingsTemperature.value),
                        keepAlive: contextSettingsKeepAlive.value,
                        recentMessageCount: Number(contextSettingsRecentMessages.value),
                        maxInputChars: Number(contextSettingsMaxInput.value)
                    }
                });
            });

            agentSettingsForm.addEventListener('submit', (event) => {
                event.preventDefault();

                if (
                    !agentSettingsVerifyDiff.checked &&
                    !agentSettingsVerifyDiagnostics.checked &&
                    !agentSettingsVerifyPreview.checked &&
                    !agentSettingsVerifyTests.checked
                ) {
                    setSettingsStatus('Enable at least one verifier check.', true);
                    return;
                }

                const defaultAutonomy = agentSettingsDefaultAutonomy.value;
                autonomyPreset = defaultAutonomy;
                renderAutonomyPreset();
                vscode.setState({
                    ...(vscode.getState() || {}),
                    autonomyPreset
                });

                setSettingsStatus('Saving agent settings...', false);
                vscode.postMessage({
                    type: 'saveAgentSettings',
                    settings: {
                        defaultAutonomy,
                        enableVscodeLmTools: agentSettingsVscodeLmTools.checked,
                        commands: {
                            autoApproveTerminalCommands: readMultilineList(
                                agentSettingsTerminalCommands.value
                            ),
                            autoApprovePackageScripts: readMultilineList(
                                agentSettingsPackageScripts.value
                            ),
                            requireApprovalForUnlistedCommands:
                                agentSettingsRequireApproval.checked
                        },
                        verifier: {
                            includeGitDiff: agentSettingsVerifyDiff.checked,
                            includeDiagnostics:
                                agentSettingsVerifyDiagnostics.checked,
                            includePreview: agentSettingsVerifyPreview.checked,
                            includeTests: agentSettingsVerifyTests.checked,
                            testScript:
                                agentSettingsTestScript.value.trim() || undefined
                        }
                    }
                });
            });

            sendButton.addEventListener('click', () => {
                if (currentBusy) {
                    vscode.postMessage({
                        type: 'stopResponse'
                    });
                    currentStatusText = 'Stopping...';
                    statusElement.hidden = false;
                    statusElement.textContent = currentStatusText;
                    return;
                }

                const message = textarea.value.trim();

                if (!message && !chatAttachments.length) {
                    return;
                }

                let model;

                if (selectedChatModel) {
                    try {
                        model = JSON.parse(selectedChatModel);
                    } catch {
                        model = undefined;
                    }
                }

                vscode.postMessage({
                    type: 'sendMessage',
                    text: message,
                    mode: chatMode,
                    autonomy: autonomyPreset,
                    model,
                    runtimePreference,
                    attachments: chatAttachments
                });

                hideBootScreen();
                textarea.value = '';
                chatAttachments = [];
                renderAttachments();
                resizeTextarea();
                clearStatusState();
            });

            renderSendButtonState();

            textarea.addEventListener('keydown', (event) => {
                if (event.isComposing) {
                    return;
                }

                if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    sendButton.click();
                }
            });

            window.addEventListener('message', (event) => {
                const message = event.data;

                if (message.type === 'replaceMessages') {
                    replaceMessages(message.messages);
                }

                if (message.type === 'appendMessage') {
                    appendMessage(message.message);
                }

                if (message.type === 'activityRunStarted') {
                    ensureActivityRun(message.runId, message.label);
                }

                if (message.type === 'activityUpdate') {
                    updateActivity(message.activity);
                }

                if (message.type === 'agentPlanReady') {
                    setAgentPlan(message.runId, message.plan);
                }

                if (message.type === 'activityRunFinished') {
                    finishActivityRun(message.runId, message.status);
                }

                if (message.type === 'agentRunHistory') {
                    setAgentRunHistory(message.runId, message.history);
                }

                if (message.type === 'approvalRequest') {
                    showApprovalRequest(message.request);
                }

                if (message.type === 'setBusy') {
                    setBusy(message.isBusy, message.statusText);
                }

                if (message.type === 'showError') {
                    showError(message.message);
                }

                if (message.type === 'showBootScreen') {
                    showBootScreen();
                }

                if (message.type === 'showSettings') {
                    showSettingsView();
                }

                if (message.type === 'showChat') {
                    showChatView();
                }

                if (message.type === 'settingsData') {
                    renderSettingsData(message.data);
                    renderChatModels(message.data.models);
                }

                if (message.type === 'chatControlsData') {
                    renderChatModels(message.models);
                    if (!hasPersistedAutonomyPreset && message.agent?.defaultAutonomy) {
                        autonomyPreset = message.agent.defaultAutonomy;
                        renderAutonomyPreset();
                    }
                }

                if (message.type === 'workspaceItemsResolved') {
                    mergeAttachments(message.items);
                }

                if (message.type === 'workspaceItemsError') {
                    showError(message.message);
                }

                if (message.type === 'navBrainActionComplete') {
                    currentStatusText = '';
                    statusElement.hidden = true;
                    statusElement.textContent = '';
                }

                if (message.type === 'contextSettingsSaved') {
                    setSettingsStatus('Context settings saved.', false);
                }

                if (message.type === 'agentSettingsSaved') {
                    renderAgentSettings(message.settings);
                    setSettingsStatus('Agent settings saved.', false);
                }

                if (message.type === 'settingsError') {
                    setSettingsStatus(message.message, true);
                }
            });

            updateEmptyState();
            renderAttachments();
            renderComposerChoiceMenus();
            renderChatMode();
            renderRuntimePreference();
            renderAutonomyPreset();
            showBootScreen();
            vscode.postMessage({ type: 'ready' });
        </script>
    `;
}
