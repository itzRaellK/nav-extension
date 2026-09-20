export function renderSettingsHub(): string {
  return `
            <section
              id="settings-hub"
              class="settings-hub"
              aria-label="Nav settings"
              hidden
            >
              <header class="settings-hub__header">
                <div>
                  <h1>Settings</h1>
                  <p id="settings-workspace">Workspace</p>
                </div>

                <button
                  id="settings-back-button"
                  class="settings-hub__icon-button"
                  type="button"
                  title="Back to chat"
                  aria-label="Back to chat"
                >
                  <span class="codicon codicon-arrow-left"></span>
                </button>
              </header>

              <div
                id="settings-status"
                class="settings-hub__status"
                hidden
              ></div>

              <div class="settings-layout">
                <nav
                  class="settings-nav"
                  aria-label="Settings sections"
                >
                  <button
                    class="settings-nav__item settings-nav__item--active"
                    data-settings-section="models"
                    type="button"
                  >
                    <span class="codicon codicon-server-process"></span>
                    Models
                    <strong id="settings-model-count">0</strong>
                  </button>
                  <button
                    class="settings-nav__item"
                    data-settings-section="providers"
                    type="button"
                  >
                    <span class="codicon codicon-cloud"></span>
                    Providers
                  </button>
                  <button
                    class="settings-nav__item"
                    data-settings-section="context"
                    type="button"
                  >
                    <span class="codicon codicon-symbol-constant"></span>
                    Context
                    <strong id="settings-context-enabled">On</strong>
                  </button>
                  <button
                    class="settings-nav__item"
                    data-settings-section="agent"
                    type="button"
                  >
                    <span class="codicon codicon-tools"></span>
                    Agent
                    <strong id="settings-agent-autonomy">Ask</strong>
                  </button>
                  <button
                    class="settings-nav__item"
                    data-settings-section="navbrain"
                    type="button"
                  >
                    <span class="codicon codicon-database"></span>
                    Brain
                    <strong id="settings-navbrain-enabled">On</strong>
                  </button>
                  <button
                    class="settings-nav__item"
                    data-settings-section="advanced"
                    type="button"
                  >
                    <span class="codicon codicon-tools"></span>
                    Advanced
                  </button>
                </nav>

                <div class="settings-panel-stack">
                  <section
                    class="settings-panel settings-panel--active"
                    data-settings-panel="models"
                  >
                    <div class="settings-panel__header">
                      <div>
                        <h2>Models</h2>
                        <p>Configure routing targets and capabilities.</p>
                      </div>

                      <button data-settings-action="addModel" type="button">
                        <span class="codicon codicon-add"></span>
                        Add
                      </button>
                    </div>

                    <div
                      id="settings-model-list"
                      class="settings-list"
                    ></div>

                    <div class="settings-actions">
                      <button data-settings-action="testModels" type="button">
                        <span class="codicon codicon-pulse"></span>
                        Test all
                      </button>
                    </div>
                  </section>

                  <section
                    class="settings-panel"
                    data-settings-panel="providers"
                  >
                    <div class="settings-panel__header">
                      <div>
                        <h2>Providers</h2>
                        <p>Keys, cloud endpoints and local runtimes.</p>
                      </div>
                    </div>

                    <div
                      id="settings-provider-list"
                      class="settings-list"
                    ></div>

                    <div class="settings-actions">
                      <button data-settings-action="setProviderApiKey" type="button">
                        <span class="codicon codicon-key"></span>
                        Provider key
                      </button>
                      <button data-settings-action="testNvidia" type="button">
                        <span class="codicon codicon-cloud"></span>
                        Test NVIDIA
                      </button>
                      <button data-settings-action="testOllama" type="button">
                        <span class="codicon codicon-vm"></span>
                        Test Ollama
                      </button>
                    </div>
                  </section>

                  <section
                    class="settings-panel"
                    data-settings-panel="navbrain"
                  >
                    <div class="settings-panel__header">
                      <div>
                        <h2>NavBrain</h2>
                        <p>Workspace index, embeddings and retrieval.</p>
                      </div>
                    </div>

                    <div
                      id="settings-navbrain-status"
                      class="settings-brain-status"
                    ></div>

                    <div class="settings-actions">
                      <button data-settings-action="navBrainIndex" type="button">
                        <span class="codicon codicon-database"></span>
                        Index workspace
                      </button>
                      <button data-settings-action="navBrainBuildEmbeddings" type="button">
                        <span class="codicon codicon-symbol-numeric"></span>
                        Build embeddings
                      </button>
                      <button data-settings-action="navBrainStatus" type="button">
                        <span class="codicon codicon-info"></span>
                        Show status
                      </button>
                      <button data-settings-action="navBrainSemanticSearch" type="button">
                        <span class="codicon codicon-sparkle"></span>
                        Semantic search
                      </button>
                      <button data-settings-action="navBrainClearStorage" type="button">
                        <span class="codicon codicon-trash"></span>
                        Clear storage
                      </button>
                    </div>
                  </section>

                  <section
                    class="settings-panel"
                    data-settings-panel="agent"
                  >
                    <div class="settings-panel__header">
                      <div>
                        <h2>Agent runtime</h2>
                        <p>Autonomy, command allowlist and verification policy.</p>
                      </div>
                    </div>

                    <form
                      id="agent-settings-form"
                      class="settings-context-form"
                    >
                      <div class="settings-form-grid">
                        <label>
                          Default autonomy
                          <div
                            id="agent-settings-default-autonomy-select"
                            class="settings-select"
                          >
                            <input
                              id="agent-settings-default-autonomy"
                              type="hidden"
                              value="ask"
                            />
                            <button
                              id="agent-settings-default-autonomy-trigger"
                              class="settings-select__trigger"
                              type="button"
                              aria-haspopup="listbox"
                              aria-expanded="false"
                            >
                              <span class="settings-select__copy">
                                <span class="settings-select__label">Ask</span>
                                <span class="settings-select__meta">Confirm edits before writing</span>
                              </span>
                              <span class="codicon codicon-chevron-down"></span>
                            </button>
                            <div
                              id="agent-settings-default-autonomy-menu"
                              class="settings-select__menu chat-model-menu"
                              role="listbox"
                              hidden
                            ></div>
                          </div>
                        </label>

                        <label class="settings-context-toggle">
                          <input
                            id="agent-settings-require-approval"
                            type="checkbox"
                          />
                          Ask for unlisted commands
                        </label>

                        <label class="settings-context-toggle">
                          <input
                            id="agent-settings-vscode-lm-tools"
                            type="checkbox"
                          />
                          Expose VS Code LM tools
                        </label>

                        <label class="settings-context-toggle">
                          <input
                            id="agent-settings-web-enabled"
                            type="checkbox"
                          />
                          Enable web docs tools
                        </label>

                        <label>
                          Web allowed hosts
                          <textarea
                            id="agent-settings-web-allowed-hosts"
                            rows="3"
                            spellcheck="false"
                            placeholder="react.dev&#10;nextjs.org"
                          ></textarea>
                        </label>

                        <label>
                          Web blocked hosts
                          <textarea
                            id="agent-settings-web-blocked-hosts"
                            rows="3"
                            spellcheck="false"
                            placeholder="example.internal"
                          ></textarea>
                        </label>

                        <label>
                          Web timeout seconds
                          <input
                            id="agent-settings-web-timeout"
                            type="number"
                            min="1"
                            placeholder="15"
                          />
                        </label>

                        <label>
                          Web max response bytes
                          <input
                            id="agent-settings-web-max-response"
                            type="number"
                            min="10000"
                            placeholder="1000000"
                          />
                        </label>

                        <label>
                          Web max observation chars
                          <input
                            id="agent-settings-web-max-observation"
                            type="number"
                            min="500"
                            placeholder="12000"
                          />
                        </label>

                        <label>
                          Web search results
                          <input
                            id="agent-settings-web-max-results"
                            type="number"
                            min="1"
                            max="10"
                            placeholder="5"
                          />
                        </label>

                        <label>
                          Terminal allowlist
                          <textarea
                            id="agent-settings-terminal-commands"
                            rows="7"
                            spellcheck="false"
                          ></textarea>
                        </label>

                        <label>
                          Package script allowlist
                          <textarea
                            id="agent-settings-package-scripts"
                            rows="7"
                            spellcheck="false"
                          ></textarea>
                        </label>
                      </div>

                      <fieldset class="settings-fieldset">
                        <legend>Verifier</legend>

                        <div class="settings-checkbox-grid">
                          <label>
                            <input
                              id="agent-settings-verify-diff"
                              type="checkbox"
                            />
                            git.diff
                          </label>
                          <label>
                            <input
                              id="agent-settings-verify-diagnostics"
                              type="checkbox"
                            />
                            diagnostics
                          </label>
                          <label>
                            <input
                              id="agent-settings-verify-preview"
                              type="checkbox"
                            />
                            browser.preview
                          </label>
                          <label>
                            <input
                              id="agent-settings-verify-tests"
                              type="checkbox"
                            />
                            tests.run
                          </label>
                        </div>

                        <label>
                          Test script
                          <input
                            id="agent-settings-test-script"
                            placeholder="test, lint, check-types"
                          />
                        </label>
                      </fieldset>

                      <div class="settings-actions">
                        <button type="submit">
                          <span class="codicon codicon-save"></span>
                          Save agent settings
                        </button>
                      </div>
                    </form>
                  </section>

                  <section
                    class="settings-panel"
                    data-settings-panel="context"
                  >
                    <div class="settings-panel__header">
                      <div>
                        <h2>Context condenser</h2>
                        <p>Prepare conversation history and repository references for the next model.</p>
                      </div>
                    </div>

                    <form
                      id="context-settings-form"
                      class="settings-context-form"
                    >
                      <label class="settings-context-toggle">
                        <input
                          id="context-settings-enabled"
                          type="checkbox"
                        />
                        Enable context condensation
                      </label>

                      <div class="settings-form-grid">
                        <label>
                          Context model
                          <div
                            id="context-settings-model-select"
                            class="settings-select"
                          >
                            <input
                              id="context-settings-model"
                              type="hidden"
                              value=""
                            />
                            <button
                              id="context-settings-model-trigger"
                              class="settings-select__trigger"
                              type="button"
                              aria-haspopup="listbox"
                              aria-expanded="false"
                            >
                              <span class="settings-select__copy">
                                <span class="settings-select__label">Automatic — first context model</span>
                                <span class="settings-select__meta">Route by context capability</span>
                              </span>
                              <span class="codicon codicon-chevron-down"></span>
                            </button>
                            <div
                              id="context-settings-model-menu"
                              class="settings-select__menu chat-model-menu"
                              role="listbox"
                              hidden
                            ></div>
                          </div>
                        </label>

                        <label>
                          Max output tokens
                          <input
                            id="context-settings-max-output"
                            type="number"
                            min="1"
                            required
                          />
                        </label>

                        <label>
                          Temperature
                          <input
                            id="context-settings-temperature"
                            type="number"
                            min="0"
                            max="2"
                            step="0.1"
                            required
                          />
                        </label>

                        <label>
                          Ollama keep alive
                          <input
                            id="context-settings-keep-alive"
                            placeholder="0"
                            pattern="(?:-1|0|[0-9]+(?:ms|s|m|h))"
                            required
                          />
                        </label>

                        <label>
                          Recent literal messages
                          <input
                            id="context-settings-recent-messages"
                            type="number"
                            min="1"
                            required
                          />
                        </label>

                        <label>
                          Input character budget
                          <input
                            id="context-settings-max-input"
                            type="number"
                            min="4000"
                            required
                          />
                        </label>
                      </div>

                      <p
                        id="context-settings-active-model"
                        class="settings-meta"
                      ></p>

                      <div class="settings-actions">
                        <button type="submit">
                          <span class="codicon codicon-save"></span>
                          Save context settings
                        </button>
                      </div>
                    </form>
                  </section>

                  <section
                    class="settings-panel"
                    data-settings-panel="advanced"
                  >
                    <div class="settings-panel__header">
                      <div>
                        <h2>Advanced</h2>
                        <p>Raw settings and refresh tools.</p>
                      </div>
                    </div>

                    <div class="settings-actions">
                      <button data-settings-action="openModelSettings" type="button">
                        <span class="codicon codicon-json"></span>
                        JSON settings
                      </button>
                      <button data-settings-action="refreshSettings" type="button">
                        <span class="codicon codicon-refresh"></span>
                        Refresh
                      </button>
                    </div>

                    <div
                      id="settings-tool-contracts"
                      class="settings-list"
                    ></div>
                  </section>
                </div>
              </div>

              <div
                id="model-editor-modal"
                class="settings-modal"
                hidden
              >
                <form
                  id="model-editor-form"
                  class="settings-dialog"
                >
                  <header class="settings-dialog__header">
                    <div>
                      <h2 id="model-editor-title">Model</h2>
                      <p>Configure provider, routing capabilities and limits.</p>
                    </div>

                    <button
                      id="model-editor-close"
                      class="settings-hub__icon-button"
                      type="button"
                      title="Close"
                      aria-label="Close"
                    >
                      <span class="codicon codicon-close"></span>
                    </button>
                  </header>

                  <input id="model-editor-original-id" type="hidden" />
                  <input id="model-editor-original-provider" type="hidden" />

                  <label class="settings-context-toggle">
                    <input
                      id="model-editor-enabled"
                      name="enabled"
                      type="checkbox"
                      checked
                    />
                    Enabled for routing
                  </label>

                  <div class="settings-form-grid">
                    <label>
                      Provider
                      <input
                        id="model-editor-provider"
                        name="provider"
                        placeholder="openai, deepseek, ollama, nvidia"
                        required
                      />
                    </label>

                    <label>
                      Model ID
                      <input
                        id="model-editor-id"
                        name="id"
                        placeholder="gpt-4o-mini, qwen2.5-coder:7b"
                        required
                      />
                    </label>

                    <label>
                      Display name
                      <input
                        id="model-editor-label"
                        name="label"
                        placeholder="Friendly model name"
                      />
                    </label>

                    <label>
                      Endpoint / base URL
                      <input
                        id="model-editor-endpoint"
                        name="endpoint"
                        placeholder="https://api.provider.com/v1"
                      />
                    </label>

                    <label>
                      API key
                      <input
                        id="model-editor-api-key"
                        name="apiKey"
                        type="password"
                        placeholder="Leave blank to keep current key"
                      />
                    </label>

                    <label>
                      Timeout seconds
                      <input
                        id="model-editor-timeout"
                        name="timeout"
                        type="number"
                        min="1"
                        placeholder="60"
                      />
                    </label>

                    <label>
                      Context window
                      <input
                        id="model-editor-context-window"
                        name="contextWindow"
                        type="number"
                        min="1"
                        placeholder="1000000"
                      />
                    </label>

                    <label>
                      Max output tokens
                      <input
                        id="model-editor-max-tokens"
                        name="maxTokens"
                        type="number"
                        min="1"
                        placeholder="8192"
                      />
                    </label>

                    <label>
                      Child context window
                      <input
                        id="model-editor-subtask-context-window"
                        name="subtaskContextWindow"
                        type="number"
                        min="2048"
                        max="1048576"
                        placeholder="Adaptive"
                      />
                    </label>

                    <label>
                      Child max output tokens
                      <input
                        id="model-editor-subtask-max-output"
                        name="subtaskMaxOutputTokens"
                        type="number"
                        min="256"
                        max="65536"
                        placeholder="Adaptive"
                      />
                    </label>

                    <label>
                      Child max steps
                      <input
                        id="model-editor-subtask-max-steps"
                        name="subtaskMaxSteps"
                        type="number"
                        min="1"
                        max="64"
                        placeholder="Adaptive"
                      />
                    </label>

                    <label>
                      Artifacts per child
                      <input
                        id="model-editor-subtask-max-artifacts"
                        name="subtaskMaxArtifacts"
                        type="number"
                        min="1"
                        max="12"
                        placeholder="Adaptive"
                      />
                    </label>

                    <label>
                      Request options JSON
                      <textarea
                        id="model-editor-request-options"
                        name="requestOptions"
                        rows="5"
                        spellcheck="false"
                        placeholder='{"temperature":0.2,"top_p":0.9}'
                      ></textarea>
                    </label>
                  </div>

                  <fieldset class="settings-fieldset">
                    <legend>Capabilities</legend>

                    <div class="settings-checkbox-grid">
                      <label><input type="checkbox" name="capabilities" value="chat" /> chat</label>
                      <label><input type="checkbox" name="capabilities" value="context" /> context</label>
                      <label><input type="checkbox" name="capabilities" value="coder" /> coder</label>
                      <label><input type="checkbox" name="capabilities" value="shadow" /> shadow</label>
                      <label><input type="checkbox" name="capabilities" value="agent" /> agent</label>
                      <label><input type="checkbox" name="capabilities" value="review" /> review</label>
                      <label><input type="checkbox" name="capabilities" value="reasoning" /> reasoning</label>
                      <label><input type="checkbox" name="capabilities" value="tool-use" /> tool-use</label>
                      <label><input type="checkbox" name="capabilities" value="vision" /> vision</label>
                      <label><input type="checkbox" name="capabilities" value="embedding" /> embedding</label>
                    </div>
                  </fieldset>

                  <footer class="settings-dialog__footer">
                    <button
                      id="model-editor-cancel"
                      type="button"
                    >
                      Cancel
                    </button>
                    <button type="submit">
                      <span class="codicon codicon-save"></span>
                      Save model
                    </button>
                  </footer>
                </form>
              </div>
            </section>
    `;
}
