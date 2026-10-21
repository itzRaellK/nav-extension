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
            const contextSettingsModelSelect = document.getElementById('context-settings-model-select');
            const contextSettingsMaxOutput = document.getElementById('context-settings-max-output');
            const contextSettingsTemperature = document.getElementById('context-settings-temperature');
            const contextSettingsKeepAlive = document.getElementById('context-settings-keep-alive');
            const contextSettingsRecentMessages = document.getElementById('context-settings-recent-messages');
            const contextSettingsMaxInput = document.getElementById('context-settings-max-input');
            const contextSettingsActiveModel = document.getElementById('context-settings-active-model');
            const settingsAgentAutonomy = document.getElementById('settings-agent-autonomy');
            const agentSettingsForm = document.getElementById('agent-settings-form');
            const agentSettingsDefaultAutonomy = document.getElementById('agent-settings-default-autonomy');
            const agentSettingsDefaultAutonomySelect = document.getElementById('agent-settings-default-autonomy-select');
            const agentSettingsRequireApproval = document.getElementById('agent-settings-require-approval');
            const agentSettingsVscodeLmTools = document.getElementById('agent-settings-vscode-lm-tools');
            const agentSettingsWebEnabled = document.getElementById('agent-settings-web-enabled');
            const agentSettingsWebAllowedHosts = document.getElementById('agent-settings-web-allowed-hosts');
            const agentSettingsWebBlockedHosts = document.getElementById('agent-settings-web-blocked-hosts');
            const agentSettingsWebTimeout = document.getElementById('agent-settings-web-timeout');
            const agentSettingsWebMaxResponse = document.getElementById('agent-settings-web-max-response');
            const agentSettingsWebMaxObservation = document.getElementById('agent-settings-web-max-observation');
            const agentSettingsWebMaxResults = document.getElementById('agent-settings-web-max-results');
            const agentSettingsTerminalCommands = document.getElementById('agent-settings-terminal-commands');
            const agentSettingsPackageScripts = document.getElementById('agent-settings-package-scripts');
            const agentSettingsVerifyDiff = document.getElementById('agent-settings-verify-diff');
            const agentSettingsVerifyDiagnostics = document.getElementById('agent-settings-verify-diagnostics');
            const agentSettingsVerifyPreview = document.getElementById('agent-settings-verify-preview');
            const agentSettingsVerifyTests = document.getElementById('agent-settings-verify-tests');
            const agentSettingsTestScript = document.getElementById('agent-settings-test-script');
            const settingsNavBrainEnabled = document.getElementById('settings-navbrain-enabled');
            const settingsNavBrainStatus = document.getElementById('settings-navbrain-status');
            const settingsToolContracts = document.getElementById('settings-tool-contracts');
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
            const modelEditorEnabled = document.getElementById('model-editor-enabled');
            const modelEditorTimeout = document.getElementById('model-editor-timeout');
            const modelEditorContextWindow = document.getElementById('model-editor-context-window');
            const modelEditorMaxTokens = document.getElementById('model-editor-max-tokens');
            const modelEditorSubtaskContextWindow = document.getElementById('model-editor-subtask-context-window');
            const modelEditorSubtaskMaxOutput = document.getElementById('model-editor-subtask-max-output');
            const modelEditorSubtaskMaxSteps = document.getElementById('model-editor-subtask-max-steps');
            const modelEditorSubtaskMaxArtifacts = document.getElementById('model-editor-subtask-max-artifacts');
            const modelEditorRequestOptions = document.getElementById('model-editor-request-options');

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

                input.value = options.some((item) => item.value === selectedValue)
                    ? selectedValue
                    : options[0]?.value || '';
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
                    const isEnabled = (model.status || 'available') === 'available';
                    const item = document.createElement('article');
                    item.className = 'settings-model settings-model--compact';
                    item.classList.toggle('settings-model--disabled', !isEnabled);

                    const main = document.createElement('div');
                    main.className = 'settings-model__main';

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
                        model.contextWindow
                            ? 'ctx ' + model.contextWindow
                            : model.effectiveContextWindow
                                ? 'ctx ' + model.effectiveContextWindow.contextWindow +
                                    ' (estimated, set it in the model editor)'
                                : undefined,
                        model.maxTokens ? 'out ' + model.maxTokens : undefined,
                        model.agentSubtaskBudget?.maxSteps
                            ? 'child steps ' + model.agentSubtaskBudget.maxSteps
                            : undefined,
                        model.agentSubtaskBudget?.maxArtifactsPerTask
                            ? 'child artifacts ' + model.agentSubtaskBudget.maxArtifactsPerTask
                            : undefined,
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

                    main.append(header, meta, capabilities);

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
                    item.append(main, actions);
                    settingsModelList.append(item);
                }

                renderProviderList(data.models);
                renderToolContracts(data.agentToolContracts || []);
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

                renderSettingsSelect(
                    agentSettingsDefaultAutonomySelect,
                    getAgentAutonomyOptions(),
                    agent.defaultAutonomy || 'ask'
                );
                agentSettingsRequireApproval.checked =
                    Boolean(agent.commands?.requireApprovalForUnlistedCommands);
                agentSettingsVscodeLmTools.checked =
                    Boolean(agent.enableVscodeLmTools);
                agentSettingsWebEnabled.checked = Boolean(agent.web?.enabled);
                agentSettingsWebAllowedHosts.value =
                    (agent.web?.allowedHosts || []).join('\\n');
                agentSettingsWebBlockedHosts.value =
                    (agent.web?.blockedHosts || []).join('\\n');
                agentSettingsWebTimeout.value = agent.web?.timeoutMs
                    ? String(Math.round(agent.web.timeoutMs / 1000))
                    : '15';
                agentSettingsWebMaxResponse.value = agent.web?.maxResponseBytes
                    ? String(agent.web.maxResponseBytes)
                    : '1000000';
                agentSettingsWebMaxObservation.value = agent.web?.maxObservationChars
                    ? String(agent.web.maxObservationChars)
                    : '12000';
                agentSettingsWebMaxResults.value = agent.web?.maxSearchResults
                    ? String(agent.web.maxSearchResults)
                    : '5';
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
                modelEditorEnabled.checked = (model?.status || 'available') === 'available';
                modelEditorTimeout.value = model?.timeoutMs
                    ? String(Math.round(model.timeoutMs / 1000))
                    : '';
                modelEditorContextWindow.value = model?.contextWindow
                    ? String(model.contextWindow)
                    : '';
                modelEditorMaxTokens.value = model?.maxTokens
                    ? String(model.maxTokens)
                    : '';
                modelEditorSubtaskContextWindow.value =
                    model?.agentSubtaskBudget?.contextWindow
                        ? String(model.agentSubtaskBudget.contextWindow)
                        : '';
                modelEditorSubtaskMaxOutput.value =
                    model?.agentSubtaskBudget?.maxOutputTokens
                        ? String(model.agentSubtaskBudget.maxOutputTokens)
                        : '';
                modelEditorSubtaskMaxSteps.value =
                    model?.agentSubtaskBudget?.maxSteps
                        ? String(model.agentSubtaskBudget.maxSteps)
                        : '';
                modelEditorSubtaskMaxArtifacts.value =
                    model?.agentSubtaskBudget?.maxArtifactsPerTask
                        ? String(model.agentSubtaskBudget.maxArtifactsPerTask)
                        : '';
                modelEditorRequestOptions.value = model?.requestOptions
                    ? JSON.stringify(model.requestOptions, null, 2)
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

            function renderToolContracts(contracts) {
                settingsToolContracts.replaceChildren();

                if (!contracts.length) {
                    const empty = document.createElement('div');
                    empty.className = 'settings-empty';
                    empty.textContent = 'No agent tool contracts available.';
                    settingsToolContracts.append(empty);
                    return;
                }

                for (const tool of contracts) {
                    const item = document.createElement('article');
                    item.className = 'settings-model settings-model--compact';

                    const main = document.createElement('div');
                    main.className = 'settings-model__main';

                    const header = document.createElement('div');
                    header.className = 'settings-model__header';

                    const title = document.createElement('strong');
                    title.textContent = tool.name;
                    header.append(title);

                    const meta = document.createElement('div');
                    meta.className = 'settings-meta';
                    meta.textContent = [
                        'risk ' + tool.risk,
                        tool.approvalPolicy ? 'approval ' + tool.approvalPolicy : undefined,
                        tool.requiresChangeSet ? 'requires change set' : undefined,
                        tool.observationKind
                    ].filter(Boolean).join(' - ');

                    const tags = document.createElement('div');
                    tags.className = 'settings-tags';

                    for (const value of [
                        tool.effects?.files ? 'files:' + tool.effects.files : undefined,
                        tool.effects?.command ? 'command' : undefined,
                        tool.effects?.verification ? 'verification' : undefined,
                        tool.effects?.network ? 'network' : undefined,
                        tool.effects?.packageInstall &&
                            tool.effects.packageInstall !== 'none'
                            ? 'packages:' + tool.effects.packageInstall
                            : undefined,
                        tool.concurrency,
                        tool.idempotent ? 'idempotent' : undefined
                    ].filter(Boolean)) {
                        const tag = document.createElement('span');
                        tag.textContent = value;
                        tags.append(tag);
                    }

                    main.append(header, meta, tags);
                    item.append(main);
                    settingsToolContracts.append(item);
                }
            }

            settingsBackButton.addEventListener('click', () => {
                vscode.postMessage({ type: 'closeSettings' });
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

            document.addEventListener('click', (event) => {
                if (
                    event.target instanceof Element &&
                    !event.target.closest('.settings-select')
                ) {
                    closeSettingsSelects();
                }
            });

            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') {
                    closeSettingsSelects();
                }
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
                        status: modelEditorEnabled.checked ? 'available' : 'unavailable',
                        timeoutSeconds: modelEditorTimeout.value
                            ? Number(modelEditorTimeout.value)
                            : undefined,
                        contextWindow: modelEditorContextWindow.value
                            ? Number(modelEditorContextWindow.value)
                            : undefined,
                        maxTokens: modelEditorMaxTokens.value
                            ? Number(modelEditorMaxTokens.value)
                            : undefined,
                        subtaskContextWindow: modelEditorSubtaskContextWindow.value
                            ? Number(modelEditorSubtaskContextWindow.value)
                            : undefined,
                        subtaskMaxOutputTokens: modelEditorSubtaskMaxOutput.value
                            ? Number(modelEditorSubtaskMaxOutput.value)
                            : undefined,
                        subtaskMaxSteps: modelEditorSubtaskMaxSteps.value
                            ? Number(modelEditorSubtaskMaxSteps.value)
                            : undefined,
                        subtaskMaxArtifacts: modelEditorSubtaskMaxArtifacts.value
                            ? Number(modelEditorSubtaskMaxArtifacts.value)
                            : undefined,
                        requestOptionsJson: modelEditorRequestOptions.value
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

                setSettingsStatus('Saving agent settings...', false);
                vscode.postMessage({
                    type: 'saveAgentSettings',
                    settings: {
                        defaultAutonomy,
                        enableVscodeLmTools: agentSettingsVscodeLmTools.checked,
                        web: {
                            enabled: agentSettingsWebEnabled.checked,
                            allowedHosts: readMultilineList(
                                agentSettingsWebAllowedHosts.value
                            ),
                            blockedHosts: readMultilineList(
                                agentSettingsWebBlockedHosts.value
                            ),
                            timeoutMs: Number(agentSettingsWebTimeout.value) * 1000,
                            maxResponseBytes: Number(agentSettingsWebMaxResponse.value),
                            maxObservationChars: Number(agentSettingsWebMaxObservation.value),
                            maxSearchResults: Number(agentSettingsWebMaxResults.value)
                        },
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

                if (message.type === 'agentSettingsSaved') {
                    renderAgentSettings(message.settings);
                    setSettingsStatus('Agent settings saved.', false);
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
