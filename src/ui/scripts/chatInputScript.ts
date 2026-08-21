export function renderChatInputScript(): string {
  return `
        <script>
            const vscode = acquireVsCodeApi();

            const bootScreen = document.getElementById('boot-screen');
            const messagesContainer = document.getElementById('chat-messages');
            const statusElement = document.getElementById('chat-status');
            const activityDock = document.getElementById('chat-activity-dock');
            const textarea = document.getElementById('chat-message');
            const sendButton = document.getElementById('send-message-button');
            const chatInput = document.querySelector('.chat-input');
            const attachmentList = document.getElementById('chat-attachment-list');
            const attachButton = document.getElementById('attach-button');
            const navBrainIndexButton = document.getElementById('navbrain-index-button');
            const navBrainEmbeddingsButton = document.getElementById('navbrain-embeddings-button');
            const chatModeToggle = document.getElementById('chat-mode-toggle');
            const chatModeLabel = document.getElementById('chat-mode-label');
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
            const contextSettingsForm = document.getElementById('context-settings-form');
            const contextSettingsEnabled = document.getElementById('context-settings-enabled');
            const contextSettingsModel = document.getElementById('context-settings-model');
            const contextSettingsMaxOutput = document.getElementById('context-settings-max-output');
            const contextSettingsTemperature = document.getElementById('context-settings-temperature');
            const contextSettingsKeepAlive = document.getElementById('context-settings-keep-alive');
            const contextSettingsRecentMessages = document.getElementById('context-settings-recent-messages');
            const contextSettingsMaxInput = document.getElementById('context-settings-max-input');
            const contextSettingsActiveModel = document.getElementById('context-settings-active-model');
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
            const chatModes = ['auto', 'chat', 'agent'];
            let chatMode = chatModes.includes(persistedComposerState.chatMode)
                ? persistedComposerState.chatMode
                : 'auto';
            let selectedModelsByMode = persistedComposerState.selectedModelsByMode || {};
            let selectedChatModel = selectedModelsByMode[chatMode] ||
                persistedComposerState.selectedChatModel || '';
            let configuredChatModels = [];
            const activityRuns = new Map();
            const approvalCards = new Map();

            function resizeTextarea() {
                textarea.style.height = 'auto';
                textarea.style.height = textarea.scrollHeight + 'px';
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

            function appendCodeBlock(container, codeLines, language) {
                const wrapper = document.createElement('div');
                wrapper.className = 'message-code-block';

                if (language) {
                    const header = document.createElement('div');
                    header.className = 'message-code-block__header';
                    header.textContent = language;
                    wrapper.append(header);
                }

                const pre = document.createElement('pre');
                const code = document.createElement('code');
                code.textContent = codeLines.join('\\n');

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
                title.textContent = label || 'Nav está trabalhando';

                const summary = document.createElement('span');
                summary.className = 'chat-activity__summary';
                summary.textContent = 'Iniciando…';
                heading.append(title, summary);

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

                const progress = document.createElement('span');
                progress.className = 'chat-activity__progress';
                progress.setAttribute('aria-hidden', 'true');

                item.append(header, progress, body);
                activityDock.replaceChildren(item);
                activityDock.hidden = false;

                const run = {
                    item,
                    header,
                    headerIcon,
                    title,
                    summary,
                    body,
                    steps: new Map(),
                    status: 'running',
                    startedAt: performance.now()
                };
                activityRuns.set(runId, run);
                hideBootScreen();
                return run;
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

                return 'codicon-loading codicon-modifier-spin';
            }

            function updateActivity(activity) {
                const run = ensureActivityRun(activity.runId);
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

                    step = { row, icon, label, detail };
                    run.steps.set(activity.id, step);
                }

                step.row.className = 'chat-activity__step chat-activity__step--' + activity.status;
                step.icon.className = 'codicon ' + getActivityStatusIcon(activity.status) + ' chat-activity__step-icon';
                step.label.textContent = activity.label;
                step.detail.textContent = activity.detail || '';
                step.detail.hidden = !activity.detail;
                run.summary.textContent = activity.status === 'running'
                    ? activity.label.replace(/…$/, '')
                    : run.steps.size + ' etapa(s)';

                if (activity.status === 'waiting') {
                    run.header.setAttribute('aria-expanded', 'true');
                    run.body.hidden = false;
                    run.item.classList.remove('chat-activity--collapsed');
                }
            }

            function appendActivityReceipt(run, durationMs) {
                const assistantMessages = messagesContainer.querySelectorAll(
                    '.chat-message--assistant'
                );
                const assistantMessage = assistantMessages.item(
                    assistantMessages.length - 1
                );

                if (!assistantMessage) {
                    return;
                }

                const receipt = document.createElement('div');
                receipt.className = 'chat-activity-receipt';

                const trigger = document.createElement('button');
                trigger.type = 'button';
                trigger.className = 'chat-activity-receipt__trigger';
                trigger.setAttribute('aria-expanded', 'false');

                const icon = document.createElement('span');
                icon.className = 'codicon codicon-check';

                const label = document.createElement('span');
                const durationLabel = durationMs < 1000
                    ? Math.round(durationMs) + ' ms'
                    : (durationMs / 1000).toFixed(1).replace('.0', '') + ' s';
                label.textContent = run.steps.size + ' etapas · ' + durationLabel + ' · Ver detalhes';
                trigger.append(icon, label);

                const details = document.createElement('div');
                details.className = 'chat-activity-receipt__details';
                details.hidden = true;
                const steps = run.body.cloneNode(true);
                steps.hidden = false;
                details.append(steps);

                trigger.addEventListener('click', () => {
                    const expanded = trigger.getAttribute('aria-expanded') === 'true';
                    trigger.setAttribute('aria-expanded', String(!expanded));
                    details.hidden = expanded;
                    label.textContent = run.steps.size + ' etapas · ' + durationLabel +
                        (expanded ? ' · Ver detalhes' : ' · Ocultar detalhes');
                });

                receipt.append(trigger, details);
                assistantMessage.append(receipt);
            }

            function finishActivityRun(runId, status) {
                const run = activityRuns.get(runId);

                if (!run) {
                    return;
                }

                run.status = status;
                run.item.className = 'chat-activity chat-activity--' + status;
                run.headerIcon.className = 'codicon chat-activity__header-icon ' + (
                    status === 'completed'
                        ? 'codicon-check'
                        : status === 'canceled'
                            ? 'codicon-debug-stop'
                            : 'codicon-error'
                );
                run.title.textContent = status === 'completed'
                    ? 'Trabalho concluído'
                    : status === 'canceled'
                        ? 'Trabalho interrompido'
                        : 'A execução encontrou um erro';
                run.summary.textContent = run.steps.size + ' etapa(s)';

                for (const card of approvalCards.values()) {
                    if (card.runId === runId && !card.resolved) {
                        card.approve.disabled = true;
                        card.deny.disabled = true;
                    }
                }

                if (status === 'completed') {
                    const durationMs = Math.max(0, performance.now() - run.startedAt);
                    const durationLabel = durationMs < 1000
                        ? Math.round(durationMs) + ' ms'
                        : (durationMs / 1000).toFixed(1).replace('.0', '') + ' s';
                    run.summary.textContent = run.steps.size + ' etapas · ' + durationLabel;
                    appendActivityReceipt(run, durationMs);
                    run.header.setAttribute('aria-expanded', 'false');
                    run.body.hidden = true;
                    run.item.classList.add('chat-activity--collapsed');

                    window.setTimeout(() => {
                        run.item.classList.add('chat-activity--leaving');
                    }, 900);
                    window.setTimeout(() => {
                        if (activityDock.contains(run.item)) {
                            activityDock.hidden = true;
                            activityDock.replaceChildren();
                        }
                        activityRuns.delete(runId);
                    }, 1250);
                }

                if (status === 'canceled') {
                    window.setTimeout(() => {
                        if (activityDock.contains(run.item)) {
                            activityDock.hidden = true;
                            activityDock.replaceChildren();
                        }
                        activityRuns.delete(runId);
                    }, 1250);
                }

                scrollToBottom();
            }

            function appendDiffPreview(container, diff) {
                const pre = document.createElement('pre');
                pre.className = 'chat-approval__diff';

                for (const line of diff.replace(/\\r\\n/g, '\\n').split('\\n')) {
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
            }

            function showApprovalRequest(request) {
                if (approvalCards.has(request.id)) {
                    return;
                }

                const run = ensureActivityRun(request.runId);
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
                messagesContainer.replaceChildren();
                activityDock.replaceChildren();
                activityDock.hidden = true;
                activityRuns.clear();
                approvalCards.clear();

                for (const message of messages) {
                    appendMessage(message);
                }

                updateEmptyState();
                scrollToBottom();
            }

            function setBusy(isBusy, statusText) {
                currentBusy = isBusy;
                sendButton.disabled = isBusy;
                const hasActiveActivity = Array.from(activityRuns.values()).some(
                    (run) => run.status === 'running'
                );

                if (isBusy) {
                    clearStatusState();
                    currentStatusText = statusText || 'Nav is thinking...';
                    statusElement.hidden = hasActiveActivity;
                    statusElement.textContent = currentStatusText;
                } else if (!statusElement.classList.contains('chat-status--error')) {
                    currentStatusText = '';
                    statusElement.hidden = true;
                    statusElement.textContent = '';
                }

                if (!isBusy) {
                    textarea.focus();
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
                    const item = document.createElement('article');
                    item.className = 'settings-model';
                    item.dataset.provider = model.provider;
                    item.dataset.modelId = model.id;

                    const header = document.createElement('div');
                    header.className = 'settings-model__header';

                    const title = document.createElement('strong');
                    title.textContent = model.label;

                    header.append(title);

                    const meta = document.createElement('div');
                    meta.className = 'settings-meta';
                    meta.textContent = [
                        model.id,
                        model.endpoint,
                        model.hasApiKey ? 'key stored' : undefined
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

                    const editButton = document.createElement('button');
                    editButton.type = 'button';
                    editButton.title = 'Edit model';
                    editButton.setAttribute('aria-label', 'Edit model');
                    editButton.setAttribute('data-settings-action', 'editModel');
                    editButton.setAttribute('data-model-id', model.id);
                    editButton.setAttribute('data-model-provider', model.provider);
                    editButton.innerHTML = '<span class="codicon codicon-edit"></span>';

                    const removeButton = document.createElement('button');
                    removeButton.type = 'button';
                    removeButton.title = 'Remove model';
                    removeButton.setAttribute('aria-label', 'Remove model');
                    removeButton.setAttribute('data-settings-action', 'removeModel');
                    removeButton.setAttribute('data-model-id', model.id);
                    removeButton.setAttribute('data-model-provider', model.provider);
                    removeButton.innerHTML = '<span class="codicon codicon-trash"></span>';

                    actions.append(editButton, removeButton);
                    item.append(header, meta, capabilities, actions);
                    settingsModelList.append(item);
                }

                renderProviderList(data.models);
                renderContextSettings(data.context, data.models);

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
                    (model) => model.capabilities.includes('context')
                );
                const automaticOption = document.createElement('option');
                automaticOption.value = '';
                automaticOption.textContent = 'Automatic — first context model';
                contextSettingsModel.replaceChildren(automaticOption);

                for (const model of contextModels) {
                    const option = document.createElement('option');
                    option.value = JSON.stringify({
                        id: model.id,
                        provider: model.provider
                    });
                    option.textContent = model.label + ' (' + model.provider + ')';
                    contextSettingsModel.append(option);
                }

                const selectedValue = context.model
                    ? JSON.stringify(context.model)
                    : '';

                if (
                    selectedValue &&
                    !Array.from(contextSettingsModel.options).some(
                        (option) => option.value === selectedValue
                    )
                ) {
                    const unavailableOption = document.createElement('option');
                    unavailableOption.value = selectedValue;
                    unavailableOption.textContent = context.model.id +
                        ' (' + context.model.provider + ', unavailable)';
                    contextSettingsModel.append(unavailableOption);
                }

                contextSettingsEnabled.checked = context.enabled;
                contextSettingsModel.value = selectedValue;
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

            function renderChatModels(models) {
                configuredChatModels = models;
                const availableModels = models.filter((model) => {
                    const supportsResponse = model.capabilities.some(
                        (capability) => ['chat', 'coder', 'agent', 'review'].includes(capability)
                    );
                    const supportsAgent = model.capabilities.some(
                        (capability) => ['agent', 'tool-use'].includes(capability)
                    );

                    return (model.status || 'available') === 'available' &&
                        supportsResponse &&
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

                appendModelOption('', 'Auto', 'Route by task capability', true);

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
            }

            function renderChatMode() {
                const modeIndex = chatModes.indexOf(chatMode);
                const nextMode = chatModes[(modeIndex + 1) % chatModes.length];
                const labels = {
                    auto: 'Auto',
                    chat: 'Chat',
                    agent: 'Agent'
                };
                const icons = {
                    auto: 'codicon-wand',
                    chat: 'codicon-comment-discussion',
                    agent: 'codicon-tools'
                };
                chatModeToggle.dataset.mode = chatMode;
                chatModeToggle.setAttribute(
                    'aria-label',
                    'Current mode: ' + labels[chatMode] +
                        '. Switch to ' + labels[nextMode] + ' mode'
                );
                chatModeToggle.title = 'Current mode: ' + labels[chatMode] +
                    '. Click for ' + labels[nextMode] + ' mode';
                chatModeToggle.querySelector('.codicon').className =
                    'codicon ' + icons[chatMode];
                chatModeLabel.textContent = labels[chatMode];
            }

            function setModelMenuOpen(isOpen) {
                chatModelMenu.hidden = !isOpen;
                chatModelTrigger.setAttribute('aria-expanded', String(isOpen));
                chatModelPicker.classList.toggle(
                    'chat-input__model-picker--open',
                    isOpen
                );
            }

            function addDraggedValue(values, value) {
                if (typeof value !== 'string') {
                    return;
                }

                const trimmed = value.trim();

                if (
                    trimmed.startsWith('file:') ||
                    trimmed.startsWith('vscode-remote:') ||
                    /^[a-zA-Z]:[\\\\/]/.test(trimmed)
                ) {
                    values.add(trimmed);
                }
            }

            function collectJsonStrings(values, value) {
                if (typeof value === 'string') {
                    addDraggedValue(values, value);
                    return;
                }

                if (Array.isArray(value)) {
                    value.forEach((item) => collectJsonStrings(values, item));
                    return;
                }

                if (value && typeof value === 'object') {
                    Object.values(value).forEach(
                        (item) => collectJsonStrings(values, item)
                    );
                }
            }

            function extractDraggedValues(dataTransfer) {
                const values = new Set();
                const types = Array.from(dataTransfer.types || []);

                for (const type of types) {
                    const payload = dataTransfer.getData(type);

                    if (!payload) {
                        continue;
                    }

                    if (type === 'text/uri-list' || type === 'text/plain') {
                        payload.split(/\\r?\\n/).forEach(
                            (line) => addDraggedValue(values, line)
                        );
                    }

                    try {
                        collectJsonStrings(values, JSON.parse(payload));
                    } catch {
                        addDraggedValue(values, payload);
                    }
                }

                for (const file of Array.from(dataTransfer.files || [])) {
                    addDraggedValue(values, file.path);
                }

                return Array.from(values);
            }

            textarea.addEventListener('input', resizeTextarea);

            chatModeToggle.addEventListener('click', () => {
                selectedModelsByMode[chatMode] = selectedChatModel;
                const modeIndex = chatModes.indexOf(chatMode);
                chatMode = chatModes[(modeIndex + 1) % chatModes.length];
                selectedChatModel = selectedModelsByMode[chatMode] || '';
                renderChatMode();
                renderChatModels(configuredChatModels);
                vscode.setState({
                    ...(vscode.getState() || {}),
                    chatMode,
                    selectedChatModel,
                    selectedModelsByMode
                });
            });

            chatModelTrigger.addEventListener('click', () => {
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
                if (!chatModelPicker.contains(event.target)) {
                    setModelMenuOpen(false);
                }
            });

            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && !chatModelMenu.hidden) {
                    setModelMenuOpen(false);
                    chatModelTrigger.focus();
                }
            });

            attachButton.addEventListener('click', () => {
                vscode.postMessage({ type: 'pickWorkspaceItems' });
            });

            navBrainIndexButton.addEventListener('click', () => {
                statusElement.hidden = false;
                statusElement.textContent = 'Reindexing NavBrain...';
                vscode.postMessage({
                    type: 'settingsAction',
                    action: 'navBrainIndex'
                });
            });

            navBrainEmbeddingsButton.addEventListener('click', () => {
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
                chatInput.addEventListener(eventName, (event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'copy';
                    chatInput.classList.add('chat-input--dragging');
                });
            }

            chatInput.addEventListener('dragleave', (event) => {
                if (!chatInput.contains(event.relatedTarget)) {
                    chatInput.classList.remove('chat-input--dragging');
                }
            });

            chatInput.addEventListener('drop', (event) => {
                event.preventDefault();
                chatInput.classList.remove('chat-input--dragging');
                const values = extractDraggedValues(event.dataTransfer);

                if (values.length) {
                    vscode.postMessage({
                        type: 'resolveWorkspaceItems',
                        values
                    });
                }
            });

            settingsBackButton.addEventListener('click', () => {
                vscode.postMessage({ type: 'showChat' });
            });

            settingsHub.addEventListener('click', (event) => {
                const target = event.target;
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

            sendButton.addEventListener('click', () => {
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
                    model,
                    attachments: chatAttachments
                });

                hideBootScreen();
                textarea.value = '';
                chatAttachments = [];
                renderAttachments();
                resizeTextarea();
                clearStatusState();
            });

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

                if (message.type === 'activityRunFinished') {
                    finishActivityRun(message.runId, message.status);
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

                if (message.type === 'settingsError') {
                    setSettingsStatus(message.message, true);
                }
            });

            updateEmptyState();
            renderAttachments();
            renderChatMode();
            showBootScreen();
            vscode.postMessage({ type: 'ready' });
        </script>
    `;
}
