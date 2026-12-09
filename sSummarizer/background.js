// background.js - Chrome Extension Service Worker
// Handles URL content extraction and API communication for summarization

importScripts('shared/azure-utils.js', 'shared/provider-utils.js', 'shared/error-utils.js', 'shared/default-prompts.js');

// Handle expected AbortErrors from cancelled API requests
self.addEventListener('unhandledrejection', event => {
  if (event.reason && event.reason.name === 'AbortError') {
    // This is expected when we cancel API requests - suppress the error
    event.preventDefault();
  }
});

// Maps unique request IDs to tab IDs for tracking multiple concurrent requests
let tabIdMap = new Map();
// Each window owns one operation; late callbacks must retain their original owner.
let abortControllers = new Map();
let sessionOwners = new Map();
// Accumulate full responses for history tracking
let responseAccumulators = new Map();
let streamStates = new Map();

// Configuration constants
const CONFIG = {
  REQUEST_TIMEOUT: 120000, // Maximum wait without provider progress (headers or body bytes)
  CONTEXT_MENU_ID: "summarize-selection",
  MAX_RETRIES: 2
};

// DEFAULT_AZURE_API_VERSION, normalizeAzureResourceName, buildAzureApiUrl
// are provided by shared/azure-utils.js; ZAI_CODING_* and provider helpers are
// provided by shared/provider-utils.js (both loaded via importScripts above).

const MAX_SUMMARY_HISTORY = 25;
const MAX_HISTORY_SUMMARY_CHARS = 100000;
const MAX_HISTORY_TITLE_CHARS = 200;
const TRACKING_QUERY_PARAMS = new Set([
  'fbclid', 'gclid', 'dclid', 'msclkid', 'mc_cid', 'mc_eid', 'ref_src', 'igshid', 'si'
]);

function beginOperation(uniqueId, tabId, operationId = crypto.randomUUID(), documentId = null) {
  const operation = { uniqueId, tabId, operationId, documentId, controller: new AbortController(), cancelled: false, settled: false, reader: null, timeoutId: null };
  abortControllers.set(uniqueId, operation);
  responseAccumulators.set(uniqueId, '');
  streamStates.set(uniqueId, createStreamState());
  return operation;
}

function ownsOperation(operation) {
  return operation && abortControllers.get(operation.uniqueId) === operation;
}

function assertOperation(operation) {
  if (!ownsOperation(operation) || operation.cancelled) throw new DOMException('Request cancelled', 'AbortError');
  operation.controller.signal.throwIfAborted();
}

function awaitOperation(operation, promise) {
  assertOperation(operation);
  return new Promise((resolve, reject) => {
    const signal = operation.controller.signal;
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

function cancelOperation(operation) {
  if (!operation || operation.settled) return;
  operation.cancelled = true;
  operation.controller.abort();
  clearTimeout(operation.timeoutId);
  clearTimeout(operation.backoffId);
  if (operation.reader) void operation.reader.cancel().catch(() => {});
  if (operation.extracting) {
    const target = operation.documentId ? { tabId: operation.tabId, documentIds: [operation.documentId] } : { tabId: operation.tabId };
    void chrome.scripting.executeScript({
      target,
      func: operationId => { if (typeof cancelContentExtraction === 'function') cancelContentExtraction(operationId); },
      args: [operation.operationId]
    }).catch(() => {});
  }
}

function finishOperation(operation) {
  operation.settled = true;
  clearTimeout(operation.timeoutId);
  clearTimeout(operation.backoffId);
  if (operation.reader) {
    void operation.reader.cancel().catch(() => {});
    try { operation.reader.releaseLock(); } catch {}
    operation.reader = null;
  }
  if (ownsOperation(operation)) {
    abortControllers.delete(operation.uniqueId);
    streamStates.delete(operation.uniqueId);
    responseAccumulators.delete(operation.uniqueId);
  }
}

function resetRequestTimeout(operation) {
  clearTimeout(operation.timeoutId);
  operation.timeoutId = setTimeout(() => {
    operation.timedOut = true;
    operation.controller.abort();
    if (operation.reader) void operation.reader.cancel().catch(() => {});
  }, CONFIG.REQUEST_TIMEOUT);
}

async function sendOperationMessage(operation, message) {
  if (!ownsOperation(operation)) return;
  return sendMessageSafely(operation.tabId, { ...message, uniqueId: operation.uniqueId, operationId: operation.operationId }, operation);
}

async function sendUiRecoveryMessages(operation, infoMessage) {
  if (!ownsOperation(operation) || operation.notified || operation.consumerGone) return;
  operation.notified = true;
  flushResumeOverlap(operation.uniqueId);
  const assistantMessage = { role: 'assistant', content: responseAccumulators.get(operation.uniqueId) || '' };
  try {
    await sendOperationMessage(operation, { action: 'hideLoading' });
    if (infoMessage) await sendOperationMessage(operation, { action: 'appendToFloatingWindow', content: infoMessage });
    await sendOperationMessage(operation, { action: 'chatUnlock', originalContext: operation.originalContext, assistantMessage });
  } catch (error) {
    console.log('[Background] UI recovery messaging failed:', error?.message || error);
  }
}

function removeSession(uniqueId) {
  tabIdMap.delete(uniqueId);
  sessionOwners.delete(uniqueId);
  void chrome.storage.session.remove(`summarySession:${uniqueId}`).catch(() => {});
}

function cancelTabOperations(tabId) {
  for (const operation of abortControllers.values()) {
    if (operation.tabId === tabId) {
      operation.consumerGone = true;
      cancelOperation(operation);
    }
  }
  for (const [uniqueId, ownerTab] of tabIdMap) if (ownerTab === tabId) removeSession(uniqueId);
  // Include sessions restored after a worker restart.
  void chrome.storage.session.get(null).then(sessions => {
    for (const [key, owner] of Object.entries(sessions)) {
      if (key.startsWith('summarySession:') && owner.tabId === tabId && !sessionOwners.has(Number(key.slice('summarySession:'.length)))) {
        void chrome.storage.session.remove(key);
      }
    }
  }).catch(() => {});
}

chrome.tabs.onRemoved.addListener(cancelTabOperations);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sSummarizer-stream-heartbeat') {
    return;
  }

  let heartbeatIdentity;

  port.onMessage.addListener((message) => {
    if (message?.type === 'heartbeat') {
      heartbeatIdentity = { uniqueId: message.uniqueId, operationId: message.operationId };
      try {
        port.postMessage({
          type: 'heartbeatAck',
          uniqueId: message.uniqueId,
          operationId: message.operationId,
          ts: Date.now()
        });
      } catch (e) {
      }
    }
  });

  port.onDisconnect.addListener(() => {
    const operation = abortControllers.get(heartbeatIdentity?.uniqueId);
    if (operation?.operationId === heartbeatIdentity?.operationId && operation.tabId === port.sender?.tab?.id &&
        (!operation.documentId || operation.documentId === port.sender?.documentId) && !operation.notified) {
      operation.consumerGone = true;
      cancelOperation(operation);
      removeSession(operation.uniqueId);
    }
  });
});

// ===== PROVIDER ADAPTERS =====
// Adapter objects for different API providers (OpenAI, Anthropic, Gemini)
// Each adapter provides: buildHeaders, transformRequest, parseStreamChunk, isStreamEnd

const OpenAIAdapter = {
  buildHeaders(apiKey) {
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey.trim()}`
    };
  },

  transformRequest(messages, model, systemPrompt) {
    // OpenAI format: system message in messages array
    const formattedMessages = [];
    if (systemPrompt) {
      formattedMessages.push({ role: 'system', content: systemPrompt });
    }
    formattedMessages.push(...messages);
    return {
      model: model?.trim() || 'gpt-5.2',
      messages: formattedMessages,
      stream: true
    };
  },

  parseStreamChunk(jsonData) {
    // OpenAI: choices[0].delta.content for streaming
    if (jsonData.choices?.[0]?.delta?.content) {
      return jsonData.choices[0].delta.content;
    }
    // Non-streaming fallback
    if (jsonData.choices?.[0]?.message?.content && !jsonData.choices?.[0]?.delta) {
      return jsonData.choices[0].message.content;
    }
    return null;
  },

  isStreamEnd(data) {
    // OpenAI uses [DONE] signal (handled in processBuffer) or any non-null finish_reason
    return data === '[DONE]' || Boolean(data?.choices?.[0]?.finish_reason);
  }
};

// GLM uses the OpenAI wire format; only the default model and the thinking switch differ.
const GLMAdapter = {
  ...OpenAIAdapter,
  transformRequest(messages, model, systemPrompt) {
    return { ...OpenAIAdapter.transformRequest(messages, model?.trim() || 'glm-5', systemPrompt), thinking: { type: 'disabled' } };
  }
};

const AnthropicAdapter = {
  buildHeaders(apiKey) {
    return {
      'Content-Type': 'application/json',
      'x-api-key': apiKey.trim(),
      'anthropic-version': '2023-06-01',
      // Extension requests carry a chrome-extension:// Origin; Anthropic requires this opt-in for them.
      'anthropic-dangerous-direct-browser-access': 'true'
    };
  },

  transformRequest(messages, model, systemPrompt) {
    // Anthropic: system is a separate top-level field, not in messages
    // Messages must alternate user/assistant, no system role in messages
    const filteredMessages = messages.filter(m => m.role !== 'system');
    return {
      model: model?.trim() || 'claude-sonnet-4-6',
      system: systemPrompt || undefined,
      messages: filteredMessages,
      max_tokens: 16000,
      stream: true
    };
  },

  parseStreamChunk(jsonData) {
    // Anthropic: content_block_delta with delta.text
    if (jsonData.type === 'content_block_delta' && jsonData.delta?.text) {
      return jsonData.delta.text;
    }
    return null;
  },

  isStreamEnd(data) {
    // message_delta carries the outcome; message_stop ends trailing metadata.
    return data?.type === 'message_stop';
  }
};

const AzureAdapter = {
  buildHeaders(apiKey) {
    return {
      'Content-Type': 'application/json',
      'api-key': apiKey.trim()
    };
  },

  transformRequest(messages, model, systemPrompt) {
    const formattedMessages = [];
    if (systemPrompt) {
      formattedMessages.push({ role: 'system', content: systemPrompt });
    }
    formattedMessages.push(...messages);

    const request = {
      messages: formattedMessages,
      stream: true
    };

    if (model?.trim()) {
      request.model = model.trim();
    }
    return request;
  },

  // Azure OpenAI uses the same SSE wire format as OpenAI — delegate shared parsing.
  parseStreamChunk(jsonData) { return OpenAIAdapter.parseStreamChunk(jsonData); },
  isStreamEnd(data) { return OpenAIAdapter.isStreamEnd(data); }
};

const GeminiAdapter = {
  buildHeaders(apiKey) {
    // Gemini uses x-goog-api-key header authentication
    return {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey.trim()
    };
  },

  transformRequest(messages, model, systemPrompt) {
    // Gemini: uses contents array with parts structure
    // System prompt goes in systemInstruction field
    const contents = messages.map(msg => ({
      role: msg.role === 'assistant' ? 'model' : msg.role,
      parts: [{ text: msg.content }]
    }));

    const request = {
      contents: contents
    };

    if (systemPrompt) {
      request.systemInstruction = {
        parts: [{ text: systemPrompt }]
      };
    }

    return request;
  },

  parseStreamChunk(jsonData) {
    return jsonData.candidates?.[0]?.content?.parts?.filter(part => !part.thought && typeof part.text === 'string').map(part => part.text).join('') || null;
  },

  isStreamEnd(data) {
    // Gemini: finishReason in candidates
    return Boolean(data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason);
  }
};

function getAdapter(provider) {
  // Route based on provider name
  const providerLower = (provider || '').toLowerCase();

  if (providerLower.includes('anthropic') || providerLower.includes('claude')) {
    return AnthropicAdapter;
  }

  if (providerLower.includes('azure')) {
    return AzureAdapter;
  }

  if (providerLower.includes('gemini') || providerLower.includes('google')) {
    return GeminiAdapter;
  }

  if (providerLower.includes('glm')) {
    return GLMAdapter;
  }

  // Default to OpenAI (works for OpenAI, Azure, Groq, and other OpenAI-compatible APIs)
  return OpenAIAdapter;
}

// Build the effective system prompt sent to the provider.
// The user's system prompt holds the hard rules and stays on top; an optional
// slash-command prompt is layered beneath it (combine, not replace), and the
// timestamp instructions are appended last when enabled. This is the single
// place that defines `system = systemPrompt + slashCommandPrompt (+ timestamps)`.
function composeSystemPrompt({ systemPrompt, slashCommandPrompt, includeTimestamps, timestampPrompt }) {
  const base = (systemPrompt || '').trim() || 'You are a helpful assistant that summarizes content concisely.';
  const parts = [base];

  const slash = (slashCommandPrompt || '').trim();
  if (slash) {
    parts.push(slash);
  }

  let combined = parts.join('\n\n');

  if (includeTimestamps && (timestampPrompt || '').trim()) {
    combined += '\n\n' + timestampPrompt.trim();
  }

  return combined;
}

function createStreamState(overrides = {}) {
  return {
    sawTerminal: false,
    errorMessage: null,
    requestDiagnostics: null,
    recentEvents: [],
    resumeDeduper: null,
    ...overrides
  };
}

// Saved custom URLs may carry credentials or tokens (e.g. ?key=); show and log only the endpoint shape.
function endpointShape(url) {
  try {
    const { origin, pathname } = new URL(url);
    return origin + pathname;
  } catch {
    return '';
  }
}

function buildRequestDiagnostics({ uniqueId, providerKind, model, fetchUrl, requestBody, messages, openrouterDisableReasoning, isFollowUp, retryAttempt }) {
  return {
    uniqueId,
    providerKind,
    model: model?.trim() || null,
    fetchUrl: endpointShape(fetchUrl),
    isFollowUp,
    retryAttempt,
    openrouterDisableReasoning: Boolean(openrouterDisableReasoning),
    requestBodyKeys: Object.keys(requestBody || {}),
    reasoningConfig: requestBody?.reasoning || null,
    messageCount: Array.isArray(messages) ? messages.length : 0,
    messageSummary: Array.isArray(messages) ? messages.map(({ role, content }) => ({ role, contentLength: content.length })) : []
  };
}

function appendStreamDiagnostic(uniqueId, entry) {
  const streamState = streamStates.get(uniqueId);
  if (!streamState) {
    return;
  }
  streamState.recentEvents.push({
    at: Date.now(),
    ...entry
  });
  if (streamState.recentEvents.length > 8) {
    streamState.recentEvents.shift();
  }
}

function logDiagnostics(label, details) {
  console.log(`[sSummarizer Diagnostics] ${label}`, details);
}

function buildContinuationRetryPrompt() {
  return 'Continue exactly from where you stopped. Do not restart, summarize, or repeat prior text unless needed to finish the interrupted sentence. Continue the existing answer only.';
}

// Transient unless a deterministic client error; null/string codes count as transient.
function isRetryableStatus(status) {
  return !(status >= 400 && status < 500) || [408, 409, 429].includes(status);
}

// String error codes/types/statuses (OpenAI, Anthropic, Gemini) that no resend can fix.
const FINAL_STREAM_ERROR_CODES = new Set([
  'invalid_request_error', 'authentication_error', 'permission_error', 'not_found_error', 'request_too_large',
  'context_length_exceeded', 'invalid_api_key', 'model_not_found', 'insufficient_quota',
  'invalid_argument', 'unauthenticated', 'permission_denied', 'not_found', 'failed_precondition'
]);

function applyResumeOverlapDedupe(uniqueId, chunk, flush = false) {
  const deduper = streamStates.get(uniqueId)?.resumeDeduper;
  if (!deduper?.active) return chunk || '';
  deduper.pending += chunk || '';
  const { existingText, pending } = deduper;
  // Wait while this prefix could still grow into a longer suffix match.
  if (!flush && existingText.slice(0, -1).includes(pending)) return '';
  let overlap = Math.min(existingText.length, pending.length);
  while (overlap > 0 && !existingText.endsWith(pending.slice(0, overlap))) overlap--;
  deduper.active = false;
  deduper.pending = '';
  return pending.slice(overlap);
}

function appendResponseChunk(uniqueId, content) {
  const operation = abortControllers.get(uniqueId);
  if (!content || !operation) return;
  responseAccumulators.set(uniqueId, (responseAccumulators.get(uniqueId) || '') + content);
  void sendOperationMessage(operation, { action: 'appendToFloatingWindow', content, isDelta: true }).catch(() => {});
}

function flushResumeOverlap(uniqueId) {
  appendResponseChunk(uniqueId, applyResumeOverlapDedupe(uniqueId, '', true));
}

function recordFinishReason(state, data) {
  const reason = data?.choices?.[0]?.finish_reason ?? data?.delta?.stop_reason ?? data?.stop_reason ??
    data?.candidates?.[0]?.finishReason ?? data?.promptFeedback?.blockReason;
  if (!reason) return;
  state.finishReason = reason;
  if (['stop', 'STOP', 'end_turn', 'stop_sequence'].includes(reason)) return;
  if (['length', 'max_tokens', 'MAX_TOKENS', 'model_context_window_exceeded'].includes(reason)) {
    state.errorMessage = `The provider stopped at its output or context limit (${reason}). The answer is incomplete; you can ask a follow-up to continue.`;
  } else if (data?.promptFeedback?.blockReason || ['content_filter', 'refusal', 'SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT'].includes(reason)) {
    state.errorMessage = `The provider blocked this response (${reason}).`;
  } else {
    state.errorMessage = `The provider ended the response with ${reason}. The answer may be incomplete.`;
  }
}

function validFollowUpMessages(messages) {
  return Array.isArray(messages) && messages.length > 0 &&
    messages[messages.length - 1]?.role === 'user' &&
    messages.every(message => message && ['user', 'assistant'].includes(message.role) &&
      typeof message.content === 'string');
}

// ===== END PROVIDER ADAPTERS =====

// Initialize context menu on install/update; seed built-in defaults on fresh install
chrome.runtime.onInstalled.addListener((details) => {
  if (details?.reason === 'install') {
    seedDefaultSettings().catch(err => console.log('[Background] seedDefaultSettings error:', err));
  }
  queueContextMenuSetup();
});

// On a fresh install, pre-populate the built-in system prompt, timestamp prompt, and
// starter slash commands so the defaults are active without the user having to click
// "Use Default". Each key is only written when absent, so existing data is never
// clobbered (and re-running this is a no-op).
async function seedDefaultSettings() {
  const existing = await chrome.storage.local.get(['systemPrompt', 'timestampPrompt', 'slashCommands']);
  const toSet = {};

  if (existing.systemPrompt === undefined || existing.systemPrompt === '') {
    toSet.systemPrompt = DEFAULT_SYSTEM_PROMPT;
  }
  if (existing.timestampPrompt === undefined) {
    toSet.timestampPrompt = DEFAULT_TIMESTAMP_PROMPT;
  }
  if (!Array.isArray(existing.slashCommands) || existing.slashCommands.length === 0) {
    // Deep-clone so the seeded objects are independent of the shared constant.
    toSet.slashCommands = DEFAULT_SLASH_COMMANDS.map(cmd => ({ ...cmd }));
  }

  if (Object.keys(toSet).length > 0) {
    await chrome.storage.local.set(toSet);
  }
}

// Initialize context menu on startup
chrome.runtime.onStartup.addListener(() => {
  queueContextMenuSetup();
});

// The menu shows only command names, so typing a command's prompt (saved on
// every keystroke) must not rebuild it.
function slashCommandNames(commands) {
  return JSON.stringify(Array.isArray(commands) ? commands.map(cmd => cmd?.command) : []);
}

// Update context menu when settings change
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const namesChanged = changes.slashCommands &&
    slashCommandNames(changes.slashCommands.oldValue) !== slashCommandNames(changes.slashCommands.newValue);
  if (changes.enableContextMenu || namesChanged) {
    queueContextMenuSetup();
  }
});

// Serialize setupContextMenu() runs. Two separate storage writes
// (enableContextMenu and slashCommands are saved independently) can fire
// onChanged close together; without serialization the concurrent runs
// interleave around the awaited removeAll() and create() throws a
// duplicate-id error for "quick-commands-parent".
let contextMenuSetupChain = Promise.resolve();
function queueContextMenuSetup() {
  contextMenuSetupChain = contextMenuSetupChain
    .then(() => setupContextMenu())
    .catch(err => console.log('[Background] setupContextMenu error:', err));
  return contextMenuSetupChain;
}

async function runWithDefaultSlashCommand(tab, directTextContent = null) {
  const result = await chrome.storage.local.get(['slashCommands']);
  const commands = Array.isArray(result?.slashCommands) ? result.slashCommands : [];
  const defaultCommand = commands.find(cmd => cmd && cmd.isDefault && cmd.command && cmd.prompt);
  if (defaultCommand) {
    await handleIconClick(tab, directTextContent, defaultCommand.prompt, defaultCommand.command);
  } else {
    await handleIconClick(tab, directTextContent);
  }
}

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === CONFIG.CONTEXT_MENU_ID && info.selectionText) {
    runWithDefaultSlashCommand(tab, info.selectionText).catch(err => {
      console.log('[Background] Context menu handler error:', err);
    });
  } else if (typeof info.menuItemId === 'string' && info.menuItemId.startsWith('slash-cmd-')) {
    // New: Slash command clicked from extension icon menu
    const index = parseInt(info.menuItemId.replace('slash-cmd-', ''), 10);

    chrome.storage.local.get(['slashCommands'], (result) => {
      const cmd = result.slashCommands?.[index];
      if (cmd) {
        handleIconClick(tab, null, cmd.prompt, cmd.command).catch(err => {
          console.log('[Background] Slash command handler error:', err);
        });
      } else {
        console.log('[Background] Slash command not found at index:', index);
      }
    });
  }
});

async function setupContextMenu() {
  const { enableContextMenu, slashCommands } = await chrome.storage.local.get(['enableContextMenu', 'slashCommands']);

  // Default to true if not set (undefined)
  const isEnabled = enableContextMenu ?? true;
  const commands = slashCommands || [];

  // Remove existing to avoid duplicates, then recreate
  await chrome.contextMenus.removeAll();

  chrome.contextMenus.create({
    id: "quick-commands-parent",
    title: chrome.i18n.getMessage('menuQuickCommands') || "Quick /slash Selection",
    contexts: ["action"]
  });

  if (commands.length > 0) {
    commands.forEach((cmd, index) => {
      chrome.contextMenus.create({
        id: `slash-cmd-${index}`,
        parentId: "quick-commands-parent",
        title: `/${cmd.command}`,
        contexts: ["action"]
      });
    });
  } else {
    chrome.contextMenus.create({
      id: "configure-commands",
      parentId: "quick-commands-parent",
      title: chrome.i18n.getMessage('menuConfigureCommands') || "Configure commands...",
      contexts: ["action"],
      enabled: false
    });
  }

  if (isEnabled) {
    chrome.contextMenus.create({
      id: CONFIG.CONTEXT_MENU_ID,
      title: chrome.i18n.getMessage('menuSummarizeSelection') || "Summarize selection",
      contexts: ["selection"]
    });
  }
}

// Add message listener for stopping API requests, follow-ups, regeneration, and opening settings
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || !['stopApiRequest', 'submitFollowUp', 'regenerateSummary', 'openOptionsPage'].includes(request.action)) return;
  if (sender?.id !== chrome.runtime.id || !Number.isInteger(sender.tab?.id) || sender.frameId !== 0) {
    sendResponse({ success: false, error: 'Invalid request or sender.' });
    return;
  }
  if (request.action === 'openOptionsPage') {
    Promise.resolve(chrome.runtime.openOptionsPage?.()).then(
      () => sendResponse({ success: true }),
      error => sendResponse({ success: false, error: error?.message || 'Could not open settings.' })
    );
    return true;
  }
  if (!Number.isSafeInteger(request.uniqueId) || typeof request.operationId !== 'string' || !request.operationId ||
      (request.action === 'submitFollowUp' && !validFollowUpMessages(request.messages))) {
    sendResponse({ success: false, error: 'Invalid request or sender.' });
    return;
  }
  const active = abortControllers.get(request.uniqueId);
  if (request.action === 'stopApiRequest') {
    if (active && (active.tabId !== sender.tab.id || active.operationId !== request.operationId ||
        (active.documentId && active.documentId !== sender.documentId))) {
      sendResponse({ success: false, error: 'Request does not own this operation.' });
      return;
    }
    if (active) {
      stopApiRequest(request.uniqueId, sender.tab.id, request.operationId, request.closeWindow === true)
        .then(() => sendResponse({ success: true }), () => sendResponse({ success: false }));
    } else {
      const key = `summarySession:${request.uniqueId}`;
      chrome.storage.session.get(key).then(async saved => {
        const owner = sessionOwners.get(request.uniqueId) || saved[key];
        if (!owner || owner.tabId !== sender.tab.id || owner.lastOperationId !== request.operationId ||
            (owner.documentId && owner.documentId !== sender.documentId)) {
          sendResponse({ success: false, error: 'Unknown session.' });
          return;
        }
        await stopApiRequest(request.uniqueId, sender.tab.id, request.operationId, request.closeWindow === true);
        sendResponse({ success: true });
      }).catch(() => sendResponse({ success: false }));
    }
    return true;
  }
  if (active && !active.cancelled && !active.settled) {
    sendResponse({ success: false, error: 'A request is already running.' });
    return;
  }
  // Reserve before storage awaits so Stop can cancel even restored sessions.
  const operation = beginOperation(request.uniqueId, sender.tab.id, request.operationId, sender.documentId);
  (async () => {
    try {
      const key = `summarySession:${request.uniqueId}`;
      const owner = sessionOwners.get(request.uniqueId) || (await awaitOperation(operation, chrome.storage.session.get(key)))[key];
      assertOperation(operation);
      if (!owner || owner.tabId !== sender.tab.id || (owner.documentId && owner.documentId !== sender.documentId) || owner.lastOperationId === request.operationId) {
        throw new Error('Request does not own this session.');
      }
      owner.lastOperationId = request.operationId;
      sessionOwners.set(request.uniqueId, owner);
      await awaitOperation(operation, chrome.storage.session.set({ [key]: owner }));
      assertOperation(operation);
      tabIdMap.set(request.uniqueId, sender.tab.id);
      sendResponse({ success: true });
      if (request.action === 'regenerateSummary') {
        const stored = await awaitOperation(operation, chrome.storage.local.get([
          'apiUrl', 'model', 'apiKey', 'apiProvider', 'providerConfigs',
          'azureResource', 'azureDeployment', 'azureApiVersion', 'openrouterDisableReasoning',
          'enableDebugMode'
        ]));
        assertOperation(operation);
        const setupNeeded = getSetupRequirement(stored);
        if (setupNeeded) {
          await sendOperationMessage(operation, { action: 'hideLoading' });
          await sendOperationMessage(operation, {
            action: 'showSetupCard',
            provider: setupNeeded.provider,
            reason: setupNeeded.reason
          });
          removeSession(request.uniqueId);
          return;
        }
        const targetUrl = owner.tabUrl || sender.tab.url || '';
        const targetTitle = owner.tabTitle || sender.tab.title || '';
        const { content, isYouTube } = await extractTabContent(targetUrl, operation);
        await makeApiCall(content, request.uniqueId, owner.customPrompt || null, owner.commandName || null, {
          operation,
          isYouTube,
          tabUrl: targetUrl,
          tabTitle: targetTitle,
          isSelection: false
        });
        return;
      }
      await makeApiCall(request.messages, request.uniqueId, null, null, {
        operation,
        isYouTube: Boolean(owner.isYouTube)
      });
    } catch (error) {
      sendResponse({ success: false, error: operation.cancelled ? 'Request stopped.' : error.message });
      if (request.action === 'regenerateSummary' && !operation.cancelled && ownsOperation(operation)) {
        await handleApiError(request.uniqueId, error.message, operation);
      }
      await operation.recoveryPromise;
      finishOperation(operation);
    }
  })();
  return true;
});

// Wrap click logic in its own async function so we can catch errors.
// If a slash command is flagged as the default, the toolbar-icon click runs it
// (its prompt is combined with the hard-rules system prompt); otherwise the plain
// system prompt is used.
chrome.action.onClicked.addListener((tab) => {
  runWithDefaultSlashCommand(tab, null).catch(err => {
    console.log('[Background] handleIconClick error:', err);
  });
});

// Tabs that already have a summary starting or streaming, so a double click does not
// open a second window and pay for a second request.
const busyTabs = new Set();

// Pages the extension cannot inject into (internal pages, the Web Store, the PDF viewer).
function isRestrictedUrl(url) {
  if (/^(chrome|chrome-extension|chrome-untrusted|chrome-search|moz-extension|edge|about|view-source|devtools):/i.test(url)) return true;
  try {
    const { hostname, pathname } = new URL(url);
    return hostname === 'chromewebstore.google.com' ||
      (hostname === 'chrome.google.com' && pathname.startsWith('/webstore'));
  } catch {
    return false;
  }
}

// Show a short "!" on the toolbar icon so a click that cannot work is not silent.
function flashUnavailableBadge(tabId) {
  try {
    chrome.action.setBadgeBackgroundColor({ color: '#d93025', tabId });
    chrome.action.setBadgeText({ text: '!', tabId });
    setTimeout(() => {
      try { chrome.action.setBadgeText({ text: '', tabId }); } catch {}
    }, 4000);
  } catch {}
}

// Returns { videoId } for a YouTube watch or Shorts page, otherwise null.
function parseYouTubeVideoUrl(url) {
  try {
    const { hostname, pathname, searchParams } = new URL(url);
    if (!/^(?:www\.|m\.|music\.)?youtube\.com$/i.test(hostname)) return null;
    if (pathname === '/watch') return { videoId: searchParams.get('v') || '' };
    const shorts = pathname.match(/^\/shorts\/([^/]+)/);
    return shorts ? { videoId: shorts[1] } : null;
  } catch {
    return null;
  }
}

function normalizeHistoryUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const youTube = parseYouTubeVideoUrl(rawUrl);
    if (youTube) {
      if (!youTube.videoId) return null;
      return parsed.pathname.startsWith('/shorts/')
        ? `https://www.youtube.com/shorts/${youTube.videoId}`
        : `https://www.youtube.com/watch?v=${youTube.videoId}`;
    }
    parsed.hash = '';
    for (const key of [...parsed.searchParams.keys()]) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.searchParams.sort();
    parsed.hostname = parsed.hostname.toLowerCase();
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function findCachedSummary(history, normalizedUrl, commandName = '') {
  if (!Array.isArray(history) || !normalizedUrl) return null;
  const targetCmd = (commandName || '').toLowerCase();
  return history.find(entry =>
    entry &&
    entry.url === normalizedUrl &&
    (entry.commandName || '').toLowerCase() === targetCmd &&
    typeof entry.summary === 'string' &&
    entry.summary.trim().length > 0
  ) || null;
}

async function saveSummaryToHistory(entry) {
  try {
    if (!entry?.url || typeof entry.summary !== 'string' || !entry.summary.trim()) return;
    const result = await chrome.storage.local.get(['summaryHistory']);
    const existing = Array.isArray(result?.summaryHistory) ? result.summaryHistory : [];
    const targetCmd = (entry.commandName || '').toLowerCase();
    const filtered = existing.filter(item =>
      item && !(item.url === entry.url && (item.commandName || '').toLowerCase() === targetCmd)
    );
    const sanitized = {
      url: entry.url,
      rawUrl: typeof entry.rawUrl === 'string' ? entry.rawUrl : entry.url,
      title: String(entry.title || '').slice(0, MAX_HISTORY_TITLE_CHARS),
      commandName: entry.commandName || '',
      model: entry.model || '',
      provider: entry.provider || '',
      summary: entry.summary.slice(0, MAX_HISTORY_SUMMARY_CHARS),
      isYouTube: Boolean(entry.isYouTube),
      savedAt: entry.savedAt || Date.now()
    };
    const nextHistory = [sanitized, ...filtered].slice(0, MAX_SUMMARY_HISTORY);
    await chrome.storage.local.set({ summaryHistory: nextHistory });
  } catch (error) {
    console.log('[Background] saveSummaryToHistory error:', error?.message || error);
  }
}

function buildCachedFollowUpContext(entry) {
  const label = entry?.title || entry?.rawUrl || entry?.url || 'this page';
  const ref = entry?.rawUrl || entry?.url || '';
  return `Saved summary context for "${label}"${ref ? ` (${ref})` : ''}. The assistant previously produced the summary below.`;
}

async function extractTabContent(tabUrl, operation) {
  let extractorFn, errorContext;
  const youTube = parseYouTubeVideoUrl(tabUrl);
  if (youTube) {
    if (!youTube.videoId) throw new Error('Could not extract video ID from the URL.');
    extractorFn = (operationId) => extractYouTubeCaptions(operationId);
    errorContext = 'YouTube video';
  } else if (tabUrl.match(/reddit\.com\/r\/.*\/comments\//)) {
    extractorFn = (operationId) => extractRedditThread(operationId);
    errorContext = 'Reddit thread';
  } else {
    extractorFn = () => getPageContent();
    errorContext = 'page';
  }
  const target = operation.documentId ? { tabId: operation.tabId, documentIds: [operation.documentId] } : { tabId: operation.tabId };
  await awaitOperation(operation, chrome.scripting.executeScript({ target, files: ['scripts/content-scraper.js'] }));
  assertOperation(operation);
  operation.extracting = true;
  const results = await awaitOperation(operation, chrome.scripting.executeScript({
    target, func: extractorFn, args: [operation.operationId]
  }));
  operation.extracting = false;
  assertOperation(operation);
  const content = results?.[0]?.result;
  if (typeof content !== 'string' || !content.trim()) throw new Error(`Could not extract content from this ${errorContext}.`);
  return { content, isYouTube: Boolean(youTube) };
}

async function handleIconClick(tab, directTextContent = null, customPrompt = null, commandName = null) {
  if (!tab || !Number.isInteger(tab.id) || !tab.url) return;
  if (isRestrictedUrl(tab.url)) {
    flashUnavailableBadge(tab.id);
    return;
  }
  if (busyTabs.has(tab.id)) return;
  busyTabs.add(tab.id);
  try {
    await runIconClick(tab, directTextContent, customPrompt, commandName);
  } finally {
    busyTabs.delete(tab.id);
  }
}

async function runIconClick(tab, directTextContent, customPrompt, commandName) {
  const uniqueId = Date.now() + Math.floor(Math.random() * 1000);
  const operation = beginOperation(uniqueId, tab.id);
  tabIdMap.set(uniqueId, tab.id);
  try {
    const [injection, stored] = await awaitOperation(operation, Promise.all([
      chrome.scripting.executeScript({
        target: { tabId: tab.id }, files: ['content.js']
      }),
      chrome.storage.local.get([
        'apiUrl', 'model', 'apiKey', 'apiProvider', 'providerConfigs',
        'azureResource', 'azureDeployment', 'azureApiVersion', 'openrouterDisableReasoning',
        'enableDebugMode', 'enableSummaryHistory', 'summaryHistory'
      ])
    ]));
    assertOperation(operation);
    operation.documentId = injection?.[0]?.documentId || null;
    const youTube = parseYouTubeVideoUrl(tab.url);
    const isYouTube = Boolean(youTube) && !directTextContent;
    const owner = {
      tabId: tab.id,
      documentId: operation.documentId,
      lastOperationId: operation.operationId,
      isYouTube,
      tabUrl: tab.url,
      tabTitle: tab.title || '',
      customPrompt: customPrompt || null,
      commandName: commandName || null
    };
    sessionOwners.set(uniqueId, owner);
    await awaitOperation(operation, chrome.storage.session.set({ [`summarySession:${uniqueId}`]: owner }));

    const shouldUseHistory = !directTextContent && !stored?.enableDebugMode && stored?.enableSummaryHistory !== false;
    const normalizedUrl = shouldUseHistory ? normalizeHistoryUrl(tab.url) : null;
    const cached = normalizedUrl ? findCachedSummary(stored?.summaryHistory, normalizedUrl, commandName) : null;
    if (cached) {
      const ready = await sendOperationMessage(operation, { action: 'createFloatingWindow', showLoading: false });
      assertOperation(operation);
      if (!ready?.success) throw new Error(ready?.error || 'Could not initialize the summary window.');
      operation.uiReady = true;
      operation.notified = true;
      await sendOperationMessage(operation, {
        action: 'renderCachedSummary',
        summary: cached.summary,
        savedAt: cached.savedAt,
        commandName: cached.commandName || '',
        model: cached.model || '',
        title: cached.title || tab.title || '',
        url: cached.rawUrl || tab.url,
        originalContext: buildCachedFollowUpContext(cached)
      });
      await saveSummaryToHistory({ ...cached, savedAt: cached.savedAt });
      return;
    }

    const setupNeeded = getSetupRequirement(stored || {});
    if (setupNeeded) {
      const ready = await sendOperationMessage(operation, { action: 'createFloatingWindow', showLoading: false });
      assertOperation(operation);
      if (!ready?.success) throw new Error(ready?.error || 'Could not initialize the summary window.');
      operation.uiReady = true;
      operation.notified = true;
      await sendOperationMessage(operation, {
        action: 'showSetupCard',
        provider: setupNeeded.provider,
        reason: setupNeeded.reason
      });
      removeSession(uniqueId);
      return;
    }

    const ready = await sendOperationMessage(operation, { action: 'createFloatingWindow', showLoading: true });
    assertOperation(operation);
    if (!ready?.success) throw new Error(ready?.error || 'Could not initialize the summary window.');
    operation.uiReady = true;
    if (directTextContent) {
      await makeApiCall(directTextContent, uniqueId, customPrompt, commandName, {
        operation,
        isYouTube: false,
        tabUrl: tab.url,
        tabTitle: tab.title || '',
        isSelection: true
      });
      return;
    }
    const { content } = await extractTabContent(tab.url, operation);
    await makeApiCall(content, uniqueId, customPrompt, commandName, {
      operation,
      isYouTube,
      tabUrl: tab.url,
      tabTitle: tab.title || '',
      isSelection: false
    });
  } catch (error) {
    if (!operation.cancelled && ownsOperation(operation)) {
      if (operation.uiReady) await handleApiError(uniqueId, error.message, operation);
      else {
        console.log('[Background] Failed to initialize UI:', error.message);
        removeSession(uniqueId);
        flashUnavailableBadge(tab.id);
      }
    }
  } finally {
    await operation.recoveryPromise;
    if (!operation.settled) finishOperation(operation);
  }
}

/**
 * Helper function to safely send messages to content script
 */
async function sendMessageSafely(tabId, message, operation = null) {
  return new Promise((resolve, reject) => {
    const callback = response => {
      const error = chrome.runtime.lastError;
      if (response?.stale && ownsOperation(operation) && !operation.notified) {
        operation.consumerGone = true;
        cancelOperation(operation);
        removeSession(operation.uniqueId);
      }
      if (error) {
        if (ownsOperation(operation) && /Receiving end does not exist|No tab with id|No document with id|port closed|message port closed/i.test(error.message)) {
          operation.consumerGone = true;
          cancelOperation(operation);
          removeSession(operation.uniqueId);
        }
        reject(new Error(error.message));
      } else {
        resolve(response);
      }
    };
    if (operation?.documentId) chrome.tabs.sendMessage(tabId, message, { documentId: operation.documentId }, callback);
    else chrome.tabs.sendMessage(tabId, message, callback);
  });
}

async function makeApiCall(inputData, uniqueId, customUserPrompt = null, commandName = null, options = {}) {
  const tabId = tabIdMap.get(uniqueId);
  if (tabId == null) return;
  const operation = options.operation || beginOperation(uniqueId, tabId, options.operationId);
  let providerKind = '', resolvedApiUrl = '';
  try {
    assertOperation(operation);
    let messages;
    if (typeof inputData === 'string' && inputData.trim()) {
      const content = inputData.trim();
      operation.originalContext = customUserPrompt ? `${customUserPrompt}\n\n---\n\n${content}` : content;
      messages = [{ role: 'user', content }];
    } else if (validFollowUpMessages(inputData)) {
      messages = inputData;
    } else {
      throw new Error('Invalid text content or conversation history');
    }
    await sendOperationMessage(operation, { action: 'streamStart', originalContext: operation.originalContext || null });
    assertOperation(operation);
    const settings = await awaitOperation(operation, chrome.storage.local.get(
      ['apiUrl', 'model', 'systemPrompt', 'timestampPrompt', 'apiKey', 'enableDebugMode', 'includeTimestamps', 'apiProvider', 'providerConfigs', 'azureResource', 'azureDeployment', 'azureApiVersion', 'openrouterDisableReasoning', 'enableSummaryHistory']
    ));
    assertOperation(operation);
    const { systemPrompt, timestampPrompt, enableDebugMode, includeTimestamps, enableSummaryHistory } = settings;
    const resolved = resolveProviderConfig(settings);
    const { apiKey, model, openrouterDisableReasoning } = resolved;
    const apiProvider = resolved.apiProvider;
    const adapter = getAdapter(apiProvider);
    providerKind = apiProvider;
    resolvedApiUrl = resolved.apiUrl;
    const effectiveSystemPrompt = composeSystemPrompt({
      systemPrompt,
      slashCommandPrompt: typeof inputData === 'string' ? customUserPrompt : null,
      includeTimestamps: Boolean(includeTimestamps && options.isYouTube),
      timestampPrompt
    });
    if (enableDebugMode) {
      const debugContent = typeof inputData === 'string' ? inputData : JSON.stringify(inputData, null, 2);
      const label = commandName ? `/${commandName}` : customUserPrompt ? 'Custom Prompt' : 'Default Summary';
      await sendOperationMessage(operation, { action: 'appendToFloatingWindow', content:
        `**[DEBUG MODE]**\n\n**Action:** ${label}\n**Model:** ${model}\n**Target URL:** ${endpointShape(resolvedApiUrl) || '(not set or invalid)'}\n**System Prompt:**\n${effectiveSystemPrompt}\n\n**Content Payload (${debugContent.length} chars):**\n\n${debugContent}\n` });
      await sendUiRecoveryMessages(operation, null);
      return;
    }
    if (!resolvedApiUrl || !apiKey?.trim()) {
      throw new Error('API URL or API Key not set. Please configure in extension options by right-clicking the extension icon.');
    }
    let parsedUrl;
    try { parsedUrl = new URL(resolvedApiUrl); } catch { throw new Error('Invalid API URL format. Please check your configuration.'); }
    if (parsedUrl.protocol !== 'https:') throw new Error('API URL must use HTTPS. Please reconfigure in extension options.');
    if (customUserPrompt) {
      const label = commandName ? `/${commandName}` : customUserPrompt.split('\n')[0].substring(0, 50);
      await sendOperationMessage(operation, { action: 'appendToFloatingWindow', content: `\n**YOU:** ${label}${commandName ? '' : '...'}\n\n---\n` });
    }
    // Accept ids copied from ListModels ("models/gemini-...") and keep odd characters out of the URL path.
    const geminiModel = (model || '').trim().replace(/^models\//, '') || 'gemini-flash-latest';
    const fetchUrl = providerKind === 'gemini'
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:streamGenerateContent?alt=sse`
      : resolvedApiUrl;
    // Every retry is rebuilt from this base so continuations never duplicate earlier output.
    const baseMessages = messages;
    for (let attempt = 0; ; attempt++) {
      assertOperation(operation);
      const state = streamStates.get(uniqueId);
      // Provider boundary: send only role/content and merge same-role turns
      // (strict providers reject [user, user] after a failed answer).
      const providerMessages = messages.reduce((out, { role, content }) => {
        const last = out.at(-1);
        if (last?.role === role) last.content += `\n\n${content}`;
        else out.push({ role, content });
        return out;
      }, []);
      const requestBody = adapter.transformRequest(providerMessages, model, effectiveSystemPrompt);
      if (providerKind === 'openrouter' && openrouterDisableReasoning) requestBody.reasoning = { effort: 'none' };
      state.requestDiagnostics = buildRequestDiagnostics({ uniqueId, providerKind, model, fetchUrl, requestBody, messages: providerMessages, openrouterDisableReasoning, isFollowUp: Array.isArray(inputData), retryAttempt: attempt });
      logDiagnostics('request-start', state.requestDiagnostics);
      let failure = null, result = null;
      resetRequestTimeout(operation);
      try {
        const response = await awaitOperation(operation, fetch(fetchUrl, {
          method: 'POST', headers: adapter.buildHeaders(apiKey), body: JSON.stringify(requestBody), signal: operation.controller.signal
        }));
        assertOperation(operation);
        resetRequestTimeout(operation); // Response headers are provider progress too.
        const contentType = response.headers.get('content-type') || '';
        if (!response.ok) {
          let errorText = '';
          try { errorText = await awaitOperation(operation, response.text()); } catch (error) {
            if (operation.cancelled || !ownsOperation(operation)) throw error;
          }
          const retryAfter = response.headers.get('retry-after');
          failure = { kind: 'http', status: response.status, retryAfter, retryable: isRetryableStatus(response.status),
            message: formatHttpError({ status: response.status, statusText: response.statusText, body: errorText, providerKind, retryAfter }) };
        } else if (/application\/json/i.test(contentType) && !/event-stream/i.test(contentType)) {
          // A JSON body on a stream request is a provider error or ignored `stream`; surface its text.
          const detail = extractProviderErrorDetail(await awaitOperation(operation, response.text()));
          failure = { kind: 'non-streaming', message: `The provider returned a non-streaming response.${detail.message ? ` Provider said: ${detail.message}` : ''}` };
        } else {
          if (!response.body) throw new Error('Response body is not available for streaming');
          const reader = operation.reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!state.sawTerminal) {
            const { done, value } = await awaitOperation(operation, reader.read());
            assertOperation(operation);
            if (value?.byteLength) {
              resetRequestTimeout(operation);
              buffer += decoder.decode(value, { stream: true });
            }
            if (done) buffer += decoder.decode();
            result = processBuffer(buffer, uniqueId, adapter);
            buffer = result.buffer;
            if (result.errorMessage || result.shouldStop || done) break;
          }
          const message = result?.errorMessage || state.errorMessage;
          if (message) {
            failure = { kind: 'stream', code: result?.errorCode ?? state.finishReason ?? null, message,
              // An explicit error event decides; a bare finish_reason "error" stays retryable.
              retryable: result?.retryable ?? state.finishReason === 'error' };
          } else if (!state.sawTerminal) {
            failure = { kind: 'eof', retryable: true, info: true,
              message: 'Stream interrupted before the provider sent a completion marker. You can ask a follow-up to continue.' };
          }
        }
      } catch (error) {
        if (operation.cancelled || operation.timedOut || !ownsOperation(operation) || !isNetworkError(error)) throw error;
        failure = { kind: 'network', retryable: true, message: formatNetworkError(error, { providerKind, apiUrl: resolvedApiUrl }) };
      } finally {
        clearTimeout(operation.timeoutId);
        if (operation.reader) {
          void operation.reader.cancel().catch(() => {});
          try { operation.reader.releaseLock(); } catch {}
          operation.reader = null;
        }
      }
      if (operation.cancelled || !ownsOperation(operation)) return;
      flushResumeOverlap(uniqueId);
      if (!failure) {
        const fullResponse = responseAccumulators.get(uniqueId) || '';
        if (!fullResponse.trim()) {
          await handleApiError(uniqueId, 'The provider finished without returning any text. Try again, or ask a follow-up.', operation);
          break;
        }
        operation.notified = true;
        await sendOperationMessage(operation, {
          action: 'streamEnd', fullResponse, originalContext: operation.originalContext,
          assistantMessage: { role: 'assistant', content: fullResponse }
        });
        await sendOperationMessage(operation, { action: 'hideLoading' });
        if (typeof inputData === 'string' && !options.isSelection && !enableDebugMode && enableSummaryHistory !== false) {
          const normalizedUrl = normalizeHistoryUrl(options.tabUrl);
          if (normalizedUrl) {
            await saveSummaryToHistory({
              url: normalizedUrl,
              rawUrl: options.tabUrl,
              title: options.tabTitle || '',
              commandName: commandName || '',
              model,
              provider: providerKind,
              summary: fullResponse,
              isYouTube: Boolean(options.isYouTube),
              savedAt: Date.now()
            });
          }
        }
        break;
      }
      // Numeric Retry-After up to 10 s is honored; longer means give up. Dates/missing use 1 s, 2 s.
      const retryAfter = failure.retryAfter == null ? NaN : Number(failure.retryAfter);
      const willRetry = Boolean(failure.retryable) && !operation.timedOut && attempt < CONFIG.MAX_RETRIES && !(retryAfter > 10);
      const delay = retryAfter >= 0 && retryAfter <= 10 ? retryAfter * 1000 : 1000 * 2 ** attempt;
      logDiagnostics('attempt-failed', { ...state.requestDiagnostics,
        failure: { kind: failure.kind, status: failure.status ?? null, code: failure.code ?? null, retryable: Boolean(failure.retryable), message: failure.message },
        willRetry, delay: willRetry ? delay : null, recentEvents: [...state.recentEvents] });
      if (!willRetry) {
        await sendUiRecoveryMessages(operation, `${failure.info ? '[Info]' : '[Error]'} ${failure.message}`);
        break;
      }
      const partialContent = responseAccumulators.get(uniqueId) || '';
      const resumed = partialContent.trim().length > 0;
      messages = resumed
        ? [...baseMessages, { role: 'assistant', content: partialContent }, { role: 'user', content: buildContinuationRetryPrompt() }]
        : baseMessages;
      // Keep one operation and the same effective system/slash prompt throughout backoff.
      streamStates.set(uniqueId, createStreamState({
        // ponytail: dedupe checks only the last 4096 characters; use a prefix table for larger overlaps.
        resumeDeduper: resumed ? { active: true, existingText: partialContent.slice(-4096), pending: '' } : null
      }));
      await awaitOperation(operation, new Promise(resolve => { operation.backoffId = setTimeout(resolve, delay); }));
    }
  } catch (error) {
    if (!ownsOperation(operation) || operation.cancelled || operation.consumerGone) return;
    const message = operation.timedOut
      ? `The request timed out after ${Math.round(CONFIG.REQUEST_TIMEOUT / 1000)} seconds without provider progress. You can ask a follow-up to continue.`
      : error.message || 'The provider request failed.';
    await handleApiError(uniqueId, message, operation);
  } finally {
    await operation.recoveryPromise;
    finishOperation(operation);
  }
}

/**
 * Stop an ongoing API request
 */
async function stopApiRequest(uniqueId, fallbackTabId = null, operationId = null, closeWindow = false) {
  const operation = abortControllers.get(uniqueId);
  if (operation && (!operationId || operation.operationId === operationId) &&
      (fallbackTabId == null || operation.tabId === fallbackTabId)) {
    cancelOperation(operation);
    if (closeWindow) operation.consumerGone = true;
    else {
      operation.recoveryPromise = sendUiRecoveryMessages(operation, '[Info] Request stopped by user.');
      await operation.recoveryPromise;
    }
  }
  if (closeWindow && (!operation || operation.operationId === operationId)) removeSession(uniqueId);
}

/**
 * Handle API errors consistently
 */
async function handleApiError(uniqueId, message, operation = abortControllers.get(uniqueId)) {
  if (!ownsOperation(operation) || operation.cancelled) return;
  await sendUiRecoveryMessages(operation, `[Error] ${message}`);
}

function processBuffer(buffer, uniqueId, adapter) {
  const operation = abortControllers.get(uniqueId);
  const state = streamStates.get(uniqueId);
  if (!operation || operation.cancelled || !state) return { buffer: '', shouldStop: true };
  state.sseData ||= [];
  if (state.skipNextLf && buffer.length) {
    if (buffer[0] === '\n') buffer = buffer.slice(1);
    state.skipNextLf = false;
  }
  while (buffer.length) {
    const end = buffer.search(/[\r\n]/);
    if (end < 0) break;
    const line = buffer.slice(0, end);
    // A final CR already ends the line; swallow a following LF on the next read.
    state.skipNextLf = buffer[end] === '\r' && end === buffer.length - 1;
    buffer = buffer.slice(end + (buffer[end] === '\r' && buffer[end + 1] === '\n' ? 2 : 1));
    if (!line) {
      if (!state.sseData.length) continue;
      const json = state.sseData.join('\n');
      state.sseData = [];
      if (!json) continue;
      if (json === '[DONE]') {
        state.sawTerminal = true;
        appendStreamDiagnostic(uniqueId, { type: 'done' });
      } else {
        const result = handleJsonLine(json, uniqueId, adapter);
        if (result?.errorMessage) return { buffer: '', shouldStop: true, ...result };
      }
      if (state.sawTerminal) return { buffer: '', shouldStop: true, errorMessage: state.errorMessage };
    } else if (line === 'data' || line.startsWith('data:')) {
      state.sseData.push(line === 'data' ? '' : line.slice(5).replace(/^ /, ''));
    }
  }
  // SSE requires a blank line to dispatch; EOF never certifies a partial event.
  return { buffer, shouldStop: false };
}

function handleJsonLine(jsonLine, uniqueId, adapter) {
  const operation = abortControllers.get(uniqueId);
  const state = streamStates.get(uniqueId);
  if (!operation || operation.cancelled || !state) return null;
  try {
    const data = JSON.parse(jsonLine);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected a provider event object');
    if (data.error) {
      const code = data.error.code ?? data.error.type ?? null;
      state.sawTerminal = true;
      state.errorMessage = formatStreamError({
        message: data.error.message || 'The provider returned a stream error.',
        code,
        providerKind: state.requestDiagnostics?.providerKind
      });
      appendStreamDiagnostic(uniqueId, { type: 'error', code });
      // Mid-stream errors are usually upstream failures; only a numeric/digit-string deterministic
      // 4xx or a known request/auth/quota code is final (a resend fails the same way).
      const status = /^\d+$/.test(String(code)) ? Number(code) : null;
      const final = [data.error.code, data.error.type, data.error.status]
        .some(value => FINAL_STREAM_ERROR_CODES.has(String(value).toLowerCase()));
      return { errorMessage: state.errorMessage, errorCode: code, retryable: !final && isRetryableStatus(status) };
    }
    const rawContent = adapter.parseStreamChunk(data);
    if (rawContent != null && typeof rawContent !== 'string') throw new Error('Expected a text delta');
    appendResponseChunk(uniqueId, applyResumeOverlapDedupe(uniqueId, rawContent));
    recordFinishReason(state, data);
    appendStreamDiagnostic(uniqueId, { type: 'chunk', finishReason: state.finishReason || null, contentLength: rawContent?.length || 0 });
    if (adapter.isStreamEnd(data)) state.sawTerminal = true;
  } catch (error) {
    state.errorMessage = `Invalid provider stream data: ${error.message}. The answer may be incomplete.`;
    appendStreamDiagnostic(uniqueId, { type: 'parse-failure', message: error.message });
    return { errorMessage: state.errorMessage };
  }
  return null;
}
