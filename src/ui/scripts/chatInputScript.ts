export function renderChatInputScript(): string {
  return `
        <script>
            const vscode = acquireVsCodeApi();

            const bootScreen = document.getElementById('boot-screen');
            const messagesContainer = document.getElementById('chat-messages');
            const statusElement = document.getElementById('chat-status');
            const textarea = document.getElementById('chat-message');
            const sendButton = document.getElementById('send-message-button');
            const chatInput = document.querySelector('.chat-input');
            const settingsHub = document.getElementById('settings-hub');
            const settingsBackButton = document.getElementById('settings-back-button');
            const settingsStatus = document.getElementById('settings-status');
            const settingsWorkspace = document.getElementById('settings-workspace');
            const settingsModelCount = document.getElementById('settings-model-count');
            const settingsModelList = document.getElementById('settings-model-list');
            const settingsProviderList = document.getElementById('settings-provider-list');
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

            function appendMessage(message) {
                const item = document.createElement('article');
                item.className = 'chat-message chat-message--' + message.role;

                const content = document.createElement('div');
                content.className = 'chat-message__content';
                renderMarkdown(content, message.content);

                item.append(content);
                messagesContainer.append(item);

                hideBootScreen();
                updateEmptyState();
                scrollToBottom();
            }

            function replaceMessages(messages) {
                messagesContainer.replaceChildren();

                for (const message of messages) {
                    appendMessage(message);
                }

                updateEmptyState();
                scrollToBottom();
            }

            function setBusy(isBusy, statusText) {
                currentBusy = isBusy;
                sendButton.disabled = isBusy;

                if (isBusy) {
                    clearStatusState();
                    currentStatusText = statusText || 'Nav is thinking...';
                    statusElement.hidden = false;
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

            textarea.addEventListener('input', resizeTextarea);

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

            sendButton.addEventListener('click', () => {
                const message = textarea.value.trim();

                if (!message) {
                    return;
                }

                vscode.postMessage({
                    type: 'sendMessage',
                    text: message
                });

                hideBootScreen();
                textarea.value = '';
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
                }
            });

            updateEmptyState();
            showBootScreen();
            vscode.postMessage({ type: 'ready' });
        </script>
    `;
}
