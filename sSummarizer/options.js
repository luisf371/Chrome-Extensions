// options.js - Enhanced Options Page with Validation and User Feedback

// =====================
// i18n Support
// =====================
function initI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    const message = chrome.i18n.getMessage(key);
    if (message) {
      if (el.children.length === 0 || el.tagName === 'OPTION') {
        el.textContent = message;
      }
    }
  });

  const titleMsg = chrome.i18n.getMessage('extName');
  if (titleMsg) {
    document.title = titleMsg + ' - ' + chrome.i18n.getMessage('optionsTitle');
  }
}

// =====================
// Theme Support
// =====================
function initTheme() {
  const themeToggle = document.getElementById('themeToggle');

  chrome.storage.local.get(['theme'], (result) => {
    const theme = result.theme || 'dark';
    applyTheme(theme);
  });

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const currentTheme = document.body.getAttribute('data-theme') || 'dark';
      const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
      applyTheme(newTheme);
      chrome.storage.local.set({ theme: newTheme });
    });
  }

  function applyTheme(theme) {
    document.body.setAttribute('data-theme', theme);
  }
}

// =====================
// Toast Notification
// =====================
let toastTimeout = null;
let toastVisible = false;

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  if (!toast) return;

  const toastIcon = toast.querySelector('.toast-icon');
  const toastMessage = toast.querySelector('.toast-message');

  if (toastTimeout) {
    clearTimeout(toastTimeout);
  }

  if (toastVisible) {
    toast.classList.remove('show');
    setTimeout(() => displayToast(), 100);
  } else {
    displayToast();
  }

  function displayToast() {
    toastMessage.textContent = message;
    toastIcon.textContent = type === 'success' ? '\u2713' : '\u2717';
    toast.className = 'toast ' + type;

    requestAnimationFrame(() => {
      toast.classList.add('show');
      toastVisible = true;
    });

    toastTimeout = setTimeout(() => {
      toast.classList.remove('show');
      toastVisible = false;
    }, 1500);
  }
}

document.addEventListener('DOMContentLoaded', function () {
  initI18n();
  initTheme();

  const optionsForm = document.getElementById('options-form');
  const apiKeyInput = document.getElementById('api-key');
  const apiUrlInput = document.getElementById('api-url');
  const apiProviderSelect = document.getElementById('api-provider');
  const azureConfigFields = document.getElementById('azure-config-fields');
  const openrouterConfigFields = document.getElementById('openrouter-config-fields');
  const azureResourceInput = document.getElementById('azure-resource');
  const azureDeploymentInput = document.getElementById('azure-deployment');
  const azureApiVersionInput = document.getElementById('azure-api-version');
  const openrouterDisableReasoningInput = document.getElementById('openrouter-disable-reasoning');
  const modelInput = document.getElementById('model');
  const systemPromptInput = document.getElementById('system-prompt');
  const includeTimestampsInput = document.getElementById('include-timestamps');
  const condenseTimestampsInput = document.getElementById('condense-timestamps');
  const condenseTimestampsContainer = document.getElementById('condense-timestamps-container');
  const defaultFontSizeInput = document.getElementById('default-font-size');
  const subtitlePriorityInput = document.getElementById('subtitle-priority');
  const preferredLanguageInput = document.getElementById('preferred-language');
  const redditMaxCommentsInput = document.getElementById('reddit-max-comments');
  const redditDepthInput = document.getElementById('reddit-depth');
  const redditSortInput = document.getElementById('reddit-sort');
  const enableContextMenuInput = document.getElementById('enable-context-menu');
  const enableDebugModeInput = document.getElementById('enable-debug-mode');
  const enableSummaryHistoryInput = document.getElementById('enable-summary-history');
  const saveButton = document.querySelector('button[type="submit"]');
  const defaultPromptBtn = document.getElementById('default-prompt-btn');

  const timestampPromptInput = document.getElementById('timestamp-prompt');
  const defaultTimestampPromptBtn = document.getElementById('default-timestamp-prompt-btn');
  const timestampPromptContainer = document.getElementById('timestamp-prompt-container');

  // PROVIDER_PRESETS, normalizeProviderKey, resolveProviderConfig are provided by
  // shared/provider-utils.js; DEFAULT_AZURE_API_VERSION, normalizeAzureResourceName,
  // buildAzureApiUrl are provided by shared/azure-utils.js.
  let providerConfigs = {};
  let currentProvider = 'openai';

  function parseAzureApiUrl(apiUrl) {
    try {
      const parsed = new URL(apiUrl);
      const hostMatch = parsed.hostname.match(/^([^.]+)\.openai\.azure\.com$/i);
      const pathMatch = parsed.pathname.match(/\/openai\/deployments\/([^/]+)\/chat\/completions$/i);
      if (!hostMatch || !pathMatch) return null;
      return {
        azureResource: hostMatch[1],
        azureDeployment: decodeURIComponent(pathMatch[1] || ''),
        azureApiVersion: parsed.searchParams.get('api-version') || DEFAULT_AZURE_API_VERSION
      };
    } catch (e) {
      return null;
    }
  }

  function isAzureProviderSelected(provider = apiProviderSelect?.value) {
    return (provider || '').toLowerCase() === 'azure';
  }

  function isOpenRouterProviderSelected(provider = apiProviderSelect?.value) {
    return (provider || '').toLowerCase() === 'openrouter';
  }

  function getResolvedApiUrl(values) {
    if (isAzureProviderSelected(values?.apiProvider)) {
      return buildAzureApiUrl(values);
    }
    return (values?.apiUrl || '').trim();
  }

  function getEnforceSuffixForSelection(apiProvider) {
    return PROVIDER_PRESETS[(apiProvider || 'openai').toLowerCase()]?.enforceSuffix || '';
  }

  function buildTestConnectionRequest(values) {
    const { apiProvider, apiUrl, apiKey, model, openrouterDisableReasoning } = values;
    const providerKind = (apiProvider || 'openai').toLowerCase();
    const trimmedModel = model?.trim();
    const userMessage = 'Reply with 1';
    const resolvedApiUrl = getResolvedApiUrl(values);

    if (providerKind === 'anthropic') {
      return {
        fetchUrl: resolvedApiUrl,
        fetchOptions: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify({
            model: trimmedModel || 'claude-sonnet-4-6',
            max_tokens: 20,
            stream: false,
            messages: [{ role: 'user', content: userMessage }]
          })
        }
      };
    }

    if (providerKind === 'gemini') {
      const geminiModel = (trimmedModel || '').replace(/^models\//, '') || 'gemini-flash-latest';
      return {
        fetchUrl: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
        fetchOptions: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: userMessage }] }]
          })
        }
      };
    }

    const headers =
      providerKind === 'azure'
        ? { 'Content-Type': 'application/json', 'api-key': apiKey }
        : { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };

    const body = {
      ...(providerKind === 'openai' && /^(?:o\d(?:-|$)|gpt-5(?:[.-]|$))/i.test(trimmedModel || '')
        ? { max_completion_tokens: 1024 } // Reasoning and visible output share this budget.
        // OpenRouter reasoning models can spend a tiny budget before any visible text.
        : { max_tokens: providerKind === 'openrouter' && !openrouterDisableReasoning ? 1024 : 20 }),
      stream: false,
      messages: [{ role: 'user', content: userMessage }]
    };

    if (trimmedModel) {
      body.model = trimmedModel;
    }

    if (providerKind === 'openrouter' && openrouterDisableReasoning) {
      body.reasoning = { effort: 'none' };
    }

    // Real GLM requests turn thinking off; do the same so the small token cap is not used up by reasoning.
    if (providerKind === 'glm') {
      body.thinking = { type: 'disabled' };
    }

    return {
      fetchUrl: resolvedApiUrl,
      fetchOptions: {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }
    };
  }

  let statusTimeout = null;
  const statusDiv = document.createElement('div');
  statusDiv.id = 'status-message';
  const apiSection = apiUrlInput.closest('.form-section');
  if (apiSection) {
    apiSection.appendChild(statusDiv);
  } else {
    optionsForm.appendChild(statusDiv);
  }

  loadSavedOptions();
  setupFormListeners();
  setupSlashCommands();

  optionsForm.addEventListener('submit', handleFormSubmit);

  // DEFAULT_SYSTEM_PROMPT, DEFAULT_TIMESTAMP_PROMPT, and DEFAULT_SLASH_COMMANDS are
  // provided by shared/default-prompts.js, loaded before this script in options.html.
  // Keeping them in one shared file ensures the "Use Default" buttons here and the
  // fresh-install seeding in background.js stay in sync.

  function getByteLength(str) {
    return new TextEncoder().encode(str).length;
  }

  function getFormValues() {
    enforceProviderSuffix();
    return {
      apiKey: apiKeyInput.value.trim(),
      apiUrl: apiUrlInput.value.trim(),
      apiProvider: (apiProviderSelect?.value || 'openai'),
      azureResource: normalizeAzureResourceName(azureResourceInput?.value || ''),
      azureDeployment: (azureDeploymentInput?.value || '').trim(),
      azureApiVersion: (azureApiVersionInput?.value || '').trim(),
      openrouterDisableReasoning: openrouterDisableReasoningInput?.checked || false,
      model: modelInput.value.trim(),
      systemPrompt: systemPromptInput.value.trim(),
      timestampPrompt: timestampPromptInput.value.trim(),
      includeTimestamps: includeTimestampsInput.checked,
      condenseTimestamps: condenseTimestampsInput?.checked ?? true,
      defaultFontSize: parseInt(defaultFontSizeInput.value, 10) || 14,
      subtitlePriority: (subtitlePriorityInput?.value || 'auto'),
      preferredLanguage: (preferredLanguageInput?.value || 'en').trim().toLowerCase(),
      redditMaxComments: clampRedditMaxComments(redditMaxCommentsInput?.value),
      redditDepth: parseInt(redditDepthInput?.value || 3, 10),
      redditSort: redditSortInput?.value || 'current',
      enableContextMenu: enableContextMenuInput?.checked || false,
      enableDebugMode: enableDebugModeInput?.checked || false,
      enableSummaryHistory: enableSummaryHistoryInput?.checked ?? true
    };
  }

  function clampRedditMaxComments(value) {
    const parsed = Number.parseInt(value, 10);
    return Math.min(500, Math.max(1, Number.isFinite(parsed) ? parsed : 100));
  }

  function updateHistoryCountDisplay(count) {
    const countEl = document.getElementById('history-count');
    const clearBtn = document.getElementById('clear-history-btn');
    const safeCount = Math.max(0, Number(count) || 0);
    if (countEl) countEl.textContent = `${safeCount} / 25`;
    if (clearBtn) clearBtn.disabled = safeCount === 0;
  }

  function captureProviderFields(provider) {
    const key = normalizeProviderKey(provider);
    const entry = {
      apiKey: (apiKeyInput?.value || '').trim(),
      model: (modelInput?.value || '').trim(),
      apiUrl: (apiUrlInput?.value || '').trim()
    };
    if (key === 'azure') {
      entry.azureResource = normalizeAzureResourceName(azureResourceInput?.value || '');
      entry.azureDeployment = (azureDeploymentInput?.value || '').trim();
      entry.azureApiVersion = (azureApiVersionInput?.value || '').trim() || DEFAULT_AZURE_API_VERSION;
      entry.apiUrl = buildAzureApiUrl(entry);
    }
    if (key === 'openrouter') {
      entry.openrouterDisableReasoning = Boolean(openrouterDisableReasoningInput?.checked);
    }
    return entry;
  }

  function hasConfiguredProfile(provider, profile) {
    if (!profile || typeof profile !== 'object') return false;
    const key = normalizeProviderKey(provider);
    const preset = PROVIDER_PRESETS[key];
    if ((profile.apiKey || '').trim()) return true;
    if (key === 'azure' && ((profile.azureResource || '').trim() || (profile.azureDeployment || '').trim())) return true;
    if (key === 'openrouter' && profile.openrouterDisableReasoning) return true;
    const model = (profile.model || '').trim();
    return Boolean(model && model !== (preset?.defaultModel || ''));
  }

  function applyProviderProfile(provider, profile) {
    const key = normalizeProviderKey(provider);
    const preset = PROVIDER_PRESETS[key];
    if (apiKeyInput) {
      apiKeyInput.value = profile?.apiKey || '';
      apiKeyInput.type = 'password';
    }
    const toggleBtn = document.getElementById('toggle-password');
    if (toggleBtn) {
      toggleBtn.textContent = chrome.i18n.getMessage('btnShow') || 'Show';
      toggleBtn.title = 'Show API Key';
    }
    if (modelInput) {
      modelInput.value = profile ? (profile.model ?? '') : (preset.defaultModel || '');
      modelInput.placeholder = preset.modelHint || '';
    }
    if (azureResourceInput) azureResourceInput.value = profile?.azureResource || '';
    if (azureDeploymentInput) azureDeploymentInput.value = profile?.azureDeployment || '';
    if (azureApiVersionInput) azureApiVersionInput.value = profile?.azureApiVersion || DEFAULT_AZURE_API_VERSION;
    if (openrouterDisableReasoningInput) openrouterDisableReasoningInput.checked = Boolean(profile?.openrouterDisableReasoning);
    if (apiUrlInput) {
      apiUrlInput.value = profile?.apiUrl || preset.url || '';
    }
    [apiKeyInput, apiUrlInput, modelInput, azureResourceInput, azureDeploymentInput, azureApiVersionInput]
      .filter(Boolean)
      .forEach(resetFieldState);
  }

  function switchProvider(nextProvider) {
    const prevKey = normalizeProviderKey(currentProvider);
    const nextKey = normalizeProviderKey(nextProvider);
    if (prevKey !== nextKey) {
      const captured = captureProviderFields(prevKey);
      if (Object.hasOwn(providerConfigs, prevKey) || hasConfiguredProfile(prevKey, captured)) {
        providerConfigs[prevKey] = captured;
      }
      currentProvider = nextKey;
      const saved = Object.hasOwn(providerConfigs, nextKey) ? providerConfigs[nextKey] : null;
      applyProviderProfile(nextKey, saved);
    }
    applyProviderPreset({ shouldResetUrl: !apiUrlInput?.value?.trim() });
  }

  function loadSavedOptions() {
    try {
      chrome.storage.local.get([
        'apiKey', 'apiUrl', 'apiProvider', 'providerConfigs',
        'azureResource', 'azureDeployment', 'azureApiVersion', 'openrouterDisableReasoning',
        'model', 'systemPrompt', 'timestampPrompt', 'includeTimestamps', 'condenseTimestamps', 'defaultFontSize',
        'subtitlePriority', 'preferredLanguage', 'redditMaxComments', 'redditDepth', 'redditSort',
        'enableContextMenu', 'enableDebugMode', 'enableSummaryHistory', 'summaryHistory'
      ], function (result) {
        if (chrome.runtime.lastError) {
          showStatus('Error loading saved settings: ' + chrome.runtime.lastError.message, 'error');
          return;
        }

        const savedProvider = normalizeProviderKey(result.apiProvider);
        providerConfigs = {};
        if (result.providerConfigs && typeof result.providerConfigs === 'object') {
          for (const [k, v] of Object.entries(result.providerConfigs)) {
            if (PROVIDER_PRESETS[k] && v && typeof v === 'object') {
              providerConfigs[k] = { ...v };
            }
          }
        }
        const resolved = resolveProviderConfig(result);
        if (!providerConfigs[savedProvider] && hasConfiguredProfile(savedProvider, resolved)) {
          providerConfigs[savedProvider] = {
            apiKey: resolved.apiKey,
            model: resolved.model,
            apiUrl: resolved.apiUrl,
            ...(savedProvider === 'azure' ? {
              azureResource: resolved.azureResource,
              azureDeployment: resolved.azureDeployment,
              azureApiVersion: resolved.azureApiVersion
            } : {}),
            ...(savedProvider === 'openrouter' ? {
              openrouterDisableReasoning: resolved.openrouterDisableReasoning
            } : {})
          };
        }
        currentProvider = savedProvider;
        if (apiProviderSelect) {
          apiProviderSelect.value = savedProvider;
        }
        applyProviderProfile(savedProvider, resolved);

        systemPromptInput.value = result.systemPrompt || '';
        timestampPromptInput.value = result.timestampPrompt ?? DEFAULT_TIMESTAMP_PROMPT;
        includeTimestampsInput.checked = result.includeTimestamps ?? false;
        if (condenseTimestampsInput) condenseTimestampsInput.checked = result.condenseTimestamps ?? true;
        defaultFontSizeInput.value = result.defaultFontSize || 14;
        subtitlePriorityInput.value = result.subtitlePriority || 'auto';
        preferredLanguageInput.value = result.preferredLanguage || 'en';
        if (redditMaxCommentsInput) redditMaxCommentsInput.value = clampRedditMaxComments(result.redditMaxComments);
        if (redditDepthInput) redditDepthInput.value = result.redditDepth !== undefined ? result.redditDepth : 3;
        if (redditSortInput) redditSortInput.value = result.redditSort || 'current';
        if (enableContextMenuInput) enableContextMenuInput.checked = result.enableContextMenu ?? true;
        if (enableDebugModeInput) enableDebugModeInput.checked = result.enableDebugMode || false;
        if (enableSummaryHistoryInput) enableSummaryHistoryInput.checked = result.enableSummaryHistory ?? true;
        updateHistoryCountDisplay(Array.isArray(result.summaryHistory) ? result.summaryHistory.length : 0);

        if (isAzureProviderSelected(savedProvider) && (!resolved.azureResource || !resolved.azureDeployment)) {
          const parsedAzureUrl = parseAzureApiUrl(result.apiUrl || '');
          if (parsedAzureUrl) {
            if (azureResourceInput && !resolved.azureResource) azureResourceInput.value = parsedAzureUrl.azureResource;
            if (azureDeploymentInput && !resolved.azureDeployment) azureDeploymentInput.value = parsedAzureUrl.azureDeployment;
            if (azureApiVersionInput && !result.azureApiVersion) azureApiVersionInput.value = parsedAzureUrl.azureApiVersion;
          }
        }
        applyProviderPreset({ shouldResetUrl: !apiUrlInput.value.trim() });
        systemPromptInput.dispatchEvent(new Event('input', { bubbles: true }));
        toggleTimestampPromptVisibility();
      });
    } catch (error) {
      console.log('[Options] Error loading settings:', error);
      showStatus('Failed to load saved settings', 'error');
    }
  }

  function setupFormListeners() {

    setupProviderSelector();

    setupPasswordToggle();

    setupByteCounter();

    setupTestConnection();

    setupDefaultPromptButton();

    setupDefaultTimestampPromptButton();

    setupImmediateValidationReset();

    setupShortcutCard();

    setupSummaryHistoryControls();

    if (includeTimestampsInput) {

      includeTimestampsInput.addEventListener('change', toggleTimestampPromptVisibility);

    }

  }

  function setupShortcutCard() {
    const display = document.getElementById('shortcut-display');
    const openBtn = document.getElementById('open-shortcuts-btn');
    if (display && chrome.commands?.getAll) {
      chrome.commands.getAll((commands) => {
        if (chrome.runtime.lastError || !Array.isArray(commands)) return;
        const actionCmd = commands.find(cmd => cmd?.name === '_execute_action');
        if (actionCmd) {
          display.textContent = actionCmd.shortcut || (chrome.i18n.getMessage('shortcutNotSet') || 'Not set');
        }
      });
    }
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        if (chrome.tabs?.create) {
          chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
        }
      });
    }
  }

  function setupSummaryHistoryControls() {
    const clearBtn = document.getElementById('clear-history-btn');
    if (!clearBtn) return;
    clearBtn.addEventListener('click', () => {
      chrome.storage.local.set({ summaryHistory: [] }, () => {
        if (chrome.runtime.lastError) {
          showStatus('Error clearing history: ' + chrome.runtime.lastError.message, 'error');
          return;
        }
        updateHistoryCountDisplay(0);
        showToast(chrome.i18n.getMessage('statusHistoryCleared') || 'Summary history cleared', 'success');
      });
    });
  }

  function toggleTimestampPromptVisibility() {
    if (!timestampPromptContainer || !includeTimestampsInput || !timestampPromptInput) return;
    const isEnabled = includeTimestampsInput.checked;
    timestampPromptContainer.classList.toggle('is-disabled', !isEnabled);
    timestampPromptInput.disabled = !isEnabled;
    if (condenseTimestampsContainer && condenseTimestampsInput) {
      condenseTimestampsContainer.classList.toggle('is-disabled', !isEnabled);
      condenseTimestampsInput.disabled = !isEnabled;
    }
  }

  function setupProviderSelector() {
    if (!apiProviderSelect || !apiUrlInput) return;

    applyProviderPreset({ shouldResetUrl: !apiUrlInput.value });

    apiProviderSelect.addEventListener('change', () => switchProvider(apiProviderSelect.value));
    apiUrlInput.addEventListener('blur', enforceProviderSuffix);
    [azureResourceInput, azureDeploymentInput, azureApiVersionInput].forEach((field) => {
      if (!field) return;
      field.addEventListener('input', () => {
        syncAzurePreviewUrl();
        resetFieldState(field);
        resetFieldState(apiUrlInput);
      });
    });
  }

  function applyProviderPreset({ shouldResetUrl = false } = {}) {
    if (!apiUrlInput) return;
    let key = apiProviderSelect?.value || 'openai';
    if (!PROVIDER_PRESETS[key]) {
      key = 'openai';
      if (apiProviderSelect) apiProviderSelect.value = key;
    }
    const config = PROVIDER_PRESETS[key];
    apiUrlInput.placeholder = config.placeholder || 'https://api.example.com/v1/chat';
    apiUrlInput.dataset.enforceSuffix = getEnforceSuffixForSelection(key);
    apiUrlInput.disabled = true;
    toggleAzureFields(key);
    toggleOpenRouterFields(key);
    if (shouldResetUrl || !apiUrlInput.value.trim()) {
      apiUrlInput.value = config.url || '';
    }
    syncAzurePreviewUrl();
    if (config.modelHint && modelInput && !modelInput.value) {
      modelInput.placeholder = config.modelHint;
    }
    enforceProviderSuffix();
  }

  function toggleAzureFields(providerKey) {
    if (!azureConfigFields) return;
    azureConfigFields.hidden = !isAzureProviderSelected(providerKey);
  }

  function toggleOpenRouterFields(providerKey) {
    if (!openrouterConfigFields) return;
    openrouterConfigFields.hidden = !isOpenRouterProviderSelected(providerKey);
  }

  function syncAzurePreviewUrl() {
    if (!apiUrlInput || !isAzureProviderSelected(apiProviderSelect?.value)) return;
    const resolvedAzureUrl = buildAzureApiUrl({
      apiUrl: PROVIDER_PRESETS.azure?.url || apiUrlInput.value,
      azureResource: azureResourceInput?.value,
      azureDeployment: azureDeploymentInput?.value,
      azureApiVersion: azureApiVersionInput?.value
    });
    apiUrlInput.value = resolvedAzureUrl || (PROVIDER_PRESETS.azure?.url || '');
  }

  function enforceProviderSuffix() {
    if (!apiUrlInput) return;
    const suffix = apiUrlInput.dataset?.enforceSuffix;
    if (!suffix) return;
    const trimmed = apiUrlInput.value.trim();
    if (!trimmed || /[?#]/.test(trimmed)) {
      return;
    }
    if (trimmed.endsWith(suffix)) {
      return;
    }
    const normalized = trimmed.replace(/\/+$/, '');
    if (!normalized) return;
    if (normalized.endsWith(suffix)) {
      apiUrlInput.value = normalized;
      return;
    }
    apiUrlInput.value = `${normalized}${suffix}`;
  }

  function validateApiUrl(url) {

    const urlInput = apiUrlInput;

    if (!url) { setFieldError(urlInput, 'API URL is required'); return false; }

    try {

      const parsedUrl = new URL(url);

      if (parsedUrl.protocol !== 'https:') {

        setFieldError(urlInput, 'URL must use HTTPS protocol');

        return false;

      }

      setFieldSuccess(urlInput);

      return true;

    } catch (e) {

      setFieldError(urlInput, 'Please enter a valid URL');

      return false;

    }

  }

  function validateAzureConfig(values) {
    if (!isAzureProviderSelected(values.apiProvider)) {
      [azureResourceInput, azureDeploymentInput, azureApiVersionInput].forEach(field => field && resetFieldState(field));
      return true;
    }

    let isValid = true;
    const resource = normalizeAzureResourceName(values.azureResource);
    const deployment = (values.azureDeployment || '').trim();

    if (!resource) {
      if (azureResourceInput) setFieldError(azureResourceInput, 'Azure resource name is required');
      isValid = false;
    } else if (azureResourceInput) {
      setFieldSuccess(azureResourceInput);
    }

    if (!deployment) {
      if (azureDeploymentInput) setFieldError(azureDeploymentInput, 'Azure deployment name is required');
      isValid = false;
    } else if (azureDeploymentInput) {
      setFieldSuccess(azureDeploymentInput);
    }

    if (azureApiVersionInput) {
      if ((values.azureApiVersion || '').trim()) {
        setFieldSuccess(azureApiVersionInput);
      } else {
        resetFieldState(azureApiVersionInput);
      }
    }

    return isValid;
  }

  function validateApiKey(key) {

    const keyInput = apiKeyInput;

    if (!key) { setFieldError(keyInput, 'API Key is required'); return false; }

    if (key.length < 10) { setFieldError(keyInput, 'API Key seems too short'); return false; }

    setFieldSuccess(keyInput);

    return true;

  }

  function validateModel(model) {

    if (!model) { setFieldError(modelInput, 'Model Name is required'); return false; }

    if (model.length > 100) { setFieldError(modelInput, 'Model name is too long'); return false; }

    setFieldSuccess(modelInput);

    return true;

  }

  function validateSystemPrompt(prompt) {

    const promptInput = systemPromptInput;

    const maxBytes = 8000;

    const currentBytes = getByteLength(prompt);

    if (currentBytes > maxBytes) {

      setFieldError(promptInput, `System prompt is too large (max ${maxBytes} bytes)`);

      return false;

    }

    setFieldSuccess(promptInput);

    return true;

  }

  function setFieldError(field, message) {

    field.style.borderColor = 'var(--error-color)';

    field.style.backgroundColor = 'rgba(247, 118, 142, 0.1)';

    field.title = message;

  }

  function setFieldSuccess(field) {

    field.style.borderColor = 'var(--success-color)';

    field.style.backgroundColor = 'rgba(158, 206, 106, 0.1)';

    field.title = '';

  }

  function resetFieldState(field) {

    field.style.borderColor = '';

    field.style.backgroundColor = '';

    field.title = '';

  }

  async function handleFormSubmit(event) {

    event.preventDefault();

    const currentValues = getFormValues();
    currentValues.apiUrl = getResolvedApiUrl(currentValues);

    const isApiUrlValid = validateApiUrl(currentValues.apiUrl);

    const isApiKeyValid = validateApiKey(currentValues.apiKey);

    const isModelValid = validateModel(currentValues.model);

    const isSystemPromptValid = validateSystemPrompt(currentValues.systemPrompt);
    const isAzureConfigValid = validateAzureConfig(currentValues);

    if (!isApiUrlValid || !isApiKeyValid || !isModelValid || !isSystemPromptValid || !isAzureConfigValid) {

      showStatus('Please fix the validation errors above', 'error');

      return;

    }

    const buttonText = saveButton.querySelector('.button-text');

    saveButton.disabled = true;

    if (buttonText) buttonText.textContent = 'Saving...';

    showStatus('Saving settings...', 'info');

    const activeKey = normalizeProviderKey(currentValues.apiProvider);
    providerConfigs[activeKey] = captureProviderFields(activeKey);
    const configsToSave = {};
    for (const [k, v] of Object.entries(providerConfigs)) {
      if (k === activeKey || hasConfiguredProfile(k, v)) {
        configsToSave[k] = { ...v };
      }
    }
    const payload = { ...currentValues, providerConfigs: configsToSave };

    chrome.storage.local.set(payload, function () {

      saveButton.disabled = false;

      if (buttonText) buttonText.textContent = chrome.i18n.getMessage('btnSave') || 'Save Settings';

      if (chrome.runtime.lastError) {

        showStatus('Error saving settings: ' + chrome.runtime.lastError.message, 'error');

      } else {

        showStatus(chrome.i18n.getMessage('statusSaved') || 'Settings saved successfully!', 'success');

        [apiKeyInput, apiUrlInput, modelInput, systemPromptInput, azureResourceInput, azureDeploymentInput, azureApiVersionInput].filter(Boolean).forEach(resetFieldState);

      }

    });

  }

  function showStatus(message, type) {
    clearTimeout(statusTimeout);
    statusTimeout = null;
    statusDiv.dataset.type = type;
    statusDiv.textContent = message;
    statusDiv.style.display = 'block';

    showToast(message, type);

    if (type === 'success' || type === 'info') {
      statusTimeout = setTimeout(() => {
        statusDiv.style.display = 'none';
      }, 3000);
    }
  }

  function setupPasswordToggle() {

    const toggleButton = document.getElementById('toggle-password');

    if (!toggleButton) return;

    toggleButton.addEventListener('click', function () {

      const isPassword = apiKeyInput.type === 'password';

      apiKeyInput.type = isPassword ? 'text' : 'password';

      toggleButton.textContent = isPassword
        ? (chrome.i18n.getMessage('btnHide') || 'Hide')
        : (chrome.i18n.getMessage('btnShow') || 'Show');

      toggleButton.title = isPassword ? 'Hide API Key' : 'Show API Key';

    });

  }

  function setupByteCounter() {

    const counter = document.getElementById('prompt-counter');

    if (!counter) return;

    const maxBytes = 8000;

    systemPromptInput.addEventListener('input', function () {

      const currentBytes = getByteLength(this.value);

      counter.textContent = currentBytes;

      if (currentBytes > maxBytes) { counter.style.color = 'var(--error-color)'; }

      else if (currentBytes > maxBytes * 0.9) { counter.style.color = '#f39c12'; }

      else { counter.style.color = 'var(--accent-color-secondary)'; }

    });

  }

  function setupDefaultPromptButton() {

    if (!defaultPromptBtn) return;

    defaultPromptBtn.addEventListener('click', function () {

      systemPromptInput.value = DEFAULT_SYSTEM_PROMPT;

      systemPromptInput.dispatchEvent(new Event('input', { bubbles: true }));

    });

  }

  function setupDefaultTimestampPromptButton() {

    if (!defaultTimestampPromptBtn) return;

    defaultTimestampPromptBtn.addEventListener('click', function () {

      timestampPromptInput.value = DEFAULT_TIMESTAMP_PROMPT;

    });

  }

  function setupImmediateValidationReset() {

    const fieldsToValidate = [apiKeyInput, apiUrlInput, modelInput, systemPromptInput, azureResourceInput, azureDeploymentInput, azureApiVersionInput].filter(Boolean);

    fieldsToValidate.forEach(field => {
      // When the user starts typing, immediately remove any old error/success styles.
      field.addEventListener('input', () => {
        resetFieldState(field);
      });
    });
  }

  function validateTestConnectionResponse(data, providerKind) {
    if (data?.error) {
      const detail = extractProviderErrorDetail(JSON.stringify(data));
      throw new Error(detail.message || 'The provider returned an error.');
    }

    let text;
    let finishReason;
    let complete;
    if (providerKind === 'anthropic') {
      text = Array.isArray(data?.content) && data.content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('');
      finishReason = data?.stop_reason;
      complete = data?.type === 'message' && data?.role === 'assistant' && data?.stop_details?.type !== 'refusal' && ['end_turn', 'stop_sequence'].includes(finishReason);
    } else if (providerKind === 'gemini') {
      const candidate = Array.isArray(data?.candidates) && data.candidates[0];
      const parts = candidate?.content?.parts;
      text = Array.isArray(parts) && parts.filter(part => !part?.thought && typeof part?.text === 'string').map(part => part.text).join('');
      finishReason = data?.promptFeedback?.blockReason || candidate?.finishReason;
      complete = !data?.promptFeedback?.blockReason && finishReason === 'STOP';
    } else {
      const choice = Array.isArray(data?.choices) && data.choices[0];
      text = choice?.message?.content;
      finishReason = choice?.finish_reason;
      complete = choice?.message?.role === 'assistant' && !choice.message.refusal && finishReason === 'stop';
    }
    if (!complete || typeof text !== 'string' || !text.trim()) {
      throw new Error(`The endpoint did not return a complete text response${finishReason ? ` (${clampErrorText(String(finishReason))})` : ''}. Verify the provider and model; a test token limit may also need more room for reasoning.`);
    }
  }

  function setupTestConnection() {
    const testButton = document.getElementById('test-connection');
    if (!testButton) return;
    testButton.addEventListener('click', async function () {
      if (!window.confirm('This will send a real API request to the endpoint, which may incur costs. Do you want to proceed?')) {
        return;
      }

      const currentValues = getFormValues();
      currentValues.apiUrl = getResolvedApiUrl(currentValues);
      const { apiUrl, apiKey, model } = currentValues;

      if (!apiUrl || !apiKey || !model) {
        showStatus('API URL, API Key, and Model Name are required before testing', 'error');
        return;
      }
      if (!validateApiUrl(apiUrl) || !validateApiKey(apiKey) || !validateModel(model) || !validateAzureConfig(currentValues)) {
        showStatus('Please fix validation errors before testing', 'error');
        return;
      }

      testButton.disabled = true;
      testButton.textContent = 'Testing...';
      showStatus('Testing API connection...', 'info');

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      const providerKind = (currentValues.apiProvider || 'openai').toLowerCase();
      let response;
      try {
        const { fetchUrl, fetchOptions } = buildTestConnectionRequest(currentValues);
        response = await fetch(fetchUrl, { ...fetchOptions, signal: controller.signal });
        const responseText = await response.text();

        if (response.ok) {
          let data;
          try {
            data = JSON.parse(responseText);
          } catch {
            throw new Error('The endpoint returned an empty or invalid JSON response. Verify the API URL and provider.');
          }
          validateTestConnectionResponse(data, providerKind);
          showStatus('Non-streaming API test succeeded with a valid text response. Streaming has not been tested.', 'success');
        } else {
          const errorMessage = formatHttpError({
            status: response.status,
            statusText: response.statusText,
            body: responseText,
            providerKind,
            retryAfter: response.headers.get('retry-after')
          });
          showStatus(errorMessage, 'error');
        }
      } catch (error) {
        let errorMessage;
        if (response && !response.ok) {
          errorMessage = formatHttpError({ status: response.status, statusText: response.statusText, body: '', providerKind, retryAfter: response.headers.get('retry-after') });
        } else if (error.name === 'AbortError') {
          errorMessage = 'Connection timed out after 30 seconds. The endpoint may be slow, unreachable, or disconnected — verify the API URL.';
        } else if (isNetworkError(error)) {
          errorMessage = formatNetworkError(error, {
            providerKind: (currentValues.apiProvider || 'openai').toLowerCase(),
            apiUrl: currentValues.apiUrl
          });
        } else {
          errorMessage = `Connection failed: ${error.message}`;
        }
        showStatus(errorMessage, 'error');
      } finally {
        clearTimeout(timeoutId);
        testButton.disabled = false;
        testButton.textContent = chrome.i18n.getMessage('btnTest') || 'Test Connection';
      }
    });
  }

  const MAX_SLASH_COMMANDS = 10;
  let slashCommands = [];
  // What is currently in storage, so a command being retyped keeps its last complete version.
  let savedSlashCommands = [];

  function setupSlashCommands() {
    const addBtn = document.getElementById('add-command-btn');
    const listContainer = document.getElementById('slash-commands-list');

    if (!addBtn || !listContainer) return;

    chrome.storage.local.get(['slashCommands'], (result) => {
      slashCommands = result.slashCommands || [];
      // Real copies: edits mutate slashCommands' objects, which must not reach the saved fallback.
      savedSlashCommands = slashCommands.map(c => ({ ...c }));
      renderSlashCommands();
    });

    addBtn.addEventListener('click', () => {
      if (slashCommands.length >= MAX_SLASH_COMMANDS) {
        showToast(chrome.i18n.getMessage('errorMaxSlash') || 'Maximum 10 commands allowed', 'error');
        return;
      }

      const newCommand = {
        id: Date.now().toString(),
        command: '',
        prompt: '',
        isDefault: false
      };
      slashCommands.push(newCommand);
      renderSlashCommands();

      const newEntry = listContainer.querySelector(`[data-id="${newCommand.id}"] .command-name-input`);
      if (newEntry) newEntry.focus();
    });
  }

  function renderSlashCommands() {
    const listContainer = document.getElementById('slash-commands-list');
    const countSpan = document.getElementById('command-count');
    const addBtn = document.getElementById('add-command-btn');

    if (!listContainer) return;

    listContainer.innerHTML = '';

    if (slashCommands.length === 0) {
      listContainer.innerHTML = `<div class="empty-commands-message">${chrome.i18n.getMessage('emptySlash') || 'No commands yet. Click "Add Command" to create one.'}</div>`;
    } else {
      slashCommands.forEach((cmd, index) => {
        const entry = createCommandEntry(cmd, index);
        listContainer.appendChild(entry);
      });
    }

    if (countSpan) countSpan.textContent = slashCommands.length;
    if (addBtn) addBtn.disabled = slashCommands.length >= MAX_SLASH_COMMANDS;
  }

  function createCommandEntry(cmd, index) {
    const entry = document.createElement('div');
    entry.className = 'slash-command-entry';
    entry.dataset.id = cmd.id;

    const nameWrapper = document.createElement('div');
    nameWrapper.className = 'command-name-wrapper';

    const prefix = document.createElement('span');
    prefix.className = 'command-prefix';
    prefix.textContent = '/';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'command-name-input';
    nameInput.placeholder = chrome.i18n.getMessage('placeholderCommand') || 'command';
    nameInput.value = cmd.command;
    nameInput.maxLength = 20;
    nameInput.addEventListener('input', (e) => {
      const sanitized = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '');
      e.target.value = sanitized;
      slashCommands[index].command = sanitized;
      validateCommandName(nameInput, index);
      saveSlashCommands();
    });
    nameInput.addEventListener('blur', () => validateCommandName(nameInput, index));

    nameWrapper.appendChild(prefix);
    nameWrapper.appendChild(nameInput);

    const promptInput = document.createElement('textarea');
    promptInput.className = 'command-prompt-input';
    promptInput.placeholder = chrome.i18n.getMessage('placeholderPrompt') || 'Enter the prompt that will be sent when this command is used...';
    promptInput.value = cmd.prompt;
    promptInput.addEventListener('input', (e) => {
      slashCommands[index].prompt = e.target.value;
      validateCommandPrompt(promptInput);
      saveSlashCommands();
    });
    promptInput.addEventListener('blur', () => validateCommandPrompt(promptInput));

    const actions = document.createElement('div');
    actions.className = 'command-actions';

    // Subtle star toggle: marks the command run when the toolbar icon is clicked.
    const defaultBtn = document.createElement('button');
    defaultBtn.type = 'button';
    defaultBtn.className = 'command-default-btn' + (cmd.isDefault ? ' is-default' : '');
    defaultBtn.textContent = cmd.isDefault ? '★' : '☆'; // ★ / ☆
    defaultBtn.setAttribute('aria-pressed', cmd.isDefault ? 'true' : 'false');
    defaultBtn.title = cmd.isDefault
      ? (chrome.i18n.getMessage('tooltipIsDefault') || 'Default command — runs when you click the toolbar icon. Click to unset.')
      : (chrome.i18n.getMessage('tooltipSetDefault') || 'Set as default — runs when you click the toolbar icon.');
    defaultBtn.addEventListener('click', () => toggleDefaultCommand(cmd.id));

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'delete-command-btn';
    deleteBtn.title = 'Delete command';
    deleteBtn.textContent = '×';
    deleteBtn.addEventListener('click', () => {
      slashCommands = slashCommands.filter(c => c.id !== cmd.id);
      saveSlashCommands();
      renderSlashCommands();
    });

    actions.appendChild(defaultBtn);
    actions.appendChild(deleteBtn);

    entry.appendChild(nameWrapper);
    entry.appendChild(promptInput);
    entry.appendChild(actions);

    return entry;
  }

  // Mark a command as the default (used on toolbar-icon click), clearing any other.
  // Clicking the current default again clears it, leaving no default (icon click then
  // uses the plain system prompt).
  function toggleDefaultCommand(id) {
    const target = slashCommands.find(c => c.id === id);
    if (!target) return;
    const willBeDefault = !target.isDefault;
    slashCommands.forEach(c => { c.isDefault = false; });
    target.isDefault = willBeDefault;
    saveSlashCommands();
    renderSlashCommands();
  }

  function validateCommandName(input, currentIndex) {
    const value = input.value.trim();
    let isValid = true;

    if (!value) {
      isValid = false;
    } else {
      const duplicate = slashCommands.some((cmd, idx) =>
        idx !== currentIndex && cmd.command.toLowerCase() === value.toLowerCase()
      );
      if (duplicate) isValid = false;
    }

    input.classList.toggle('invalid', !isValid && value !== '');
    return isValid;
  }

  function validateCommandPrompt(input) {
    const value = input.value.trim();
    const isValid = value.length > 0;
    input.classList.toggle('invalid', !isValid && input.value !== '');
    return isValid;
  }

  function saveSlashCommands() {
    // A command with an empty name or prompt is not stored, but an already-saved one keeps its
    // last complete version until the field is filled in again (or the command is deleted).
    const validCommands = [];
    slashCommands.forEach(cmd => {
      if (cmd.command.trim() && cmd.prompt.trim()) {
        validCommands.push({ ...cmd });
        return;
      }
      const previous = cmd.id !== undefined && savedSlashCommands.find(c => c.id === cmd.id);
      if (previous) validCommands.push({ ...previous, isDefault: cmd.isDefault });
    });
    savedSlashCommands = validCommands;

    chrome.storage.local.set({ slashCommands: validCommands }, () => {
      if (chrome.runtime.lastError) {
        console.log('[Options] Error saving slash commands:', chrome.runtime.lastError);
      }
    });
  }
});
