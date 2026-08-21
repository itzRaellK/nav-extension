export function renderSettingsPanelScript(): string {
  return `
        <script>
            const vscode = acquireVsCodeApi();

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
            const modelEditorModal = document.getElementById('model-editor-modal');
            const modelEditorForm = document.getElementById('model-editor-form');
            const modelEditorTitle = document.getElementById('model-editor-title');
            const modelEditorClose = document.getElementById('model-editor-close');
            const modelEditorCancel = document.getElementById('model-editor-cancel');
            const modelEditorOriginalId = document.getElementById('model-editor-original-id');
            const modelEditorOriginalProvider = document.getElementById('model-editor-original-provider');
            const modelEditorProvider = document.getElementById('model-editor-provider');
            const modelEditorId = document.getElementById('model-editor-id');
            const modelEditorLabel = document.getElementById('model-editor-label');
            const modelEditorEndpoint = document.getElementById('model-editor-endpoint');
            const modelEditorApiKey = document.getElementById('model-editor-api-key');
            const modelEditorTimeout = document.getElementById('model-editor-timeout');
            const modelEditorMaxTokens = document.getElementById('model-editor-max-tokens');

            let activeSettingsSection = 'models';
            let currentModels = [];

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
                currentModels = data.models;
                settingsHub.hidden = false;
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
                    item.className = 'settings-model settings-model--compact';

                    const main = document.createElement('div');
                    main.className = 'settings-model__main';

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

                    main.append(header, meta, capabilities);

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
                    item.append(main, actions);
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

            function openModelEditor(model) {
                const isEdit = Boolean(model);

                modelEditorForm.reset();
                modelEditorTitle.textContent = isEdit ? 'Edit model' : 'Add model';
                modelEditorOriginalId.value = model?.id || '';
                modelEditorOriginalProvider.value = model?.provider || '';
                modelEditorProvider.value = model?.provider || 'openai';
                modelEditorId.value = model?.id || '';
                modelEditorLabel.value = model?.label || '';
                modelEditorEndpoint.value = model?.endpoint || (
                    model?.provider === 'ollama' ? 'http://localhost:11434' : ''
                );
                modelEditorApiKey.value = '';
                modelEditorTimeout.value = model?.timeoutMs
                    ? String(Math.round(model.timeoutMs / 1000))
                    : '';
                modelEditorMaxTokens.value = model?.maxTokens
                    ? String(model.maxTokens)
                    : '';

                const selectedCapabilities = new Set(
                    model?.capabilities || ['chat', 'coder']
                );

                for (const input of modelEditorForm.querySelectorAll('input[name="capabilities"]')) {
                    input.checked = selectedCapabilities.has(input.value);
                }

                modelEditorModal.hidden = false;
                modelEditorProvider.focus();
            }

            function closeModelEditor() {
                modelEditorModal.hidden = true;
                modelEditorForm.reset();
            }

            function getModelFromButton(button) {
                const modelId = button.getAttribute('data-model-id');
                const provider = button.getAttribute('data-model-provider');

                return currentModels.find(
                    (model) => model.id === modelId && model.provider === provider
                );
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

            settingsBackButton.addEventListener('click', () => {
                vscode.postMessage({ type: 'closeSettings' });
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

                if (action === 'addModel') {
                    openModelEditor(undefined);
                    return;
                }

                if (action === 'editModel') {
                    openModelEditor(getModelFromButton(button));
                    return;
                }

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

            modelEditorClose.addEventListener('click', closeModelEditor);
            modelEditorCancel.addEventListener('click', closeModelEditor);

            modelEditorModal.addEventListener('click', (event) => {
                if (event.target === modelEditorModal) {
                    closeModelEditor();
                }
            });

            modelEditorForm.addEventListener('submit', (event) => {
                event.preventDefault();

                const capabilities = Array.from(
                    modelEditorForm.querySelectorAll('input[name="capabilities"]:checked')
                ).map((input) => input.value);

                setSettingsStatus('Saving model...', false);

                vscode.postMessage({
                    type: 'saveModel',
                    original: modelEditorOriginalId.value && modelEditorOriginalProvider.value
                        ? {
                            id: modelEditorOriginalId.value,
                            provider: modelEditorOriginalProvider.value
                        }
                        : undefined,
                    model: {
                        provider: modelEditorProvider.value,
                        id: modelEditorId.value,
                        label: modelEditorLabel.value,
                        endpoint: modelEditorEndpoint.value,
                        apiKey: modelEditorApiKey.value,
                        capabilities,
                        timeoutSeconds: modelEditorTimeout.value
                            ? Number(modelEditorTimeout.value)
                            : undefined,
                        maxTokens: modelEditorMaxTokens.value
                            ? Number(modelEditorMaxTokens.value)
                            : undefined
                    }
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

            window.addEventListener('message', (event) => {
                const message = event.data;

                if (message.type === 'settingsData') {
                    renderSettingsData(message.data);
                }

                if (message.type === 'modelSaved') {
                    closeModelEditor();
                    setSettingsStatus('', false);
                }

                if (message.type === 'contextSettingsSaved') {
                    setSettingsStatus('Context settings saved.', false);
                }

                if (message.type === 'settingsError') {
                    setSettingsStatus(message.message, true);
                }
            });

            setSettingsSection(activeSettingsSection);
            vscode.postMessage({ type: 'ready' });
        </script>
    `;
}
