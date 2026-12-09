// shared/provider-utils.js
// Provider presets, per-provider profile resolution, and pre-scrape setup checks
// shared between background.js (via importScripts) and options.js (via <script> tag).
// IMPORTANT: Keep this file free of browser-context-specific DOM APIs so it runs in both contexts.

const ZAI_CODING_BASE_URL = 'https://api.z.ai/api/coding/paas/v4';
const ZAI_CODING_CHAT_COMPLETIONS_URL = ZAI_CODING_BASE_URL + '/chat/completions';

const PROVIDER_PRESETS = {
  openai: {
    url: 'https://api.openai.com/v1/chat/completions',
    placeholder: 'https://api.openai.com/v1/chat',
    enforceSuffix: '/completions',
    modelHint: 'gpt-5.2',
    defaultModel: 'gpt-5.2'
  },
  azure: {
    url: 'https://{resource}.openai.azure.com/openai/deployments/{deployment}/chat/completions?api-version=2025-04-01-preview',
    placeholder: 'https://your-resource.openai.azure.com/...',
    enforceSuffix: '',
    modelHint: '{deployment-name}',
    defaultModel: ''
  },
  groq: {
    url: 'https://api.groq.com/openai/v1/chat/completions',
    placeholder: 'https://api.groq.com/openai/v1/chat',
    enforceSuffix: '/completions',
    modelHint: 'openai/gpt-oss-120b',
    defaultModel: 'openai/gpt-oss-120b'
  },
  perplexity: {
    url: 'https://api.perplexity.ai/chat/completions',
    placeholder: 'https://api.perplexity.ai/chat',
    enforceSuffix: '/completions',
    modelHint: 'sonar',
    defaultModel: 'sonar'
  },
  glm: {
    url: ZAI_CODING_CHAT_COMPLETIONS_URL,
    placeholder: 'https://api.z.ai/api/coding/paas/v4/chat',
    enforceSuffix: '/completions',
    modelHint: 'glm-5',
    defaultModel: 'glm-5'
  },
  anthropic: {
    url: 'https://api.anthropic.com/v1/messages',
    placeholder: 'https://api.anthropic.com/v1/messages',
    enforceSuffix: '',
    modelHint: 'claude-sonnet-4-6',
    defaultModel: 'claude-sonnet-4-6'
  },
  gemini: {
    url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
    placeholder: 'https://generativelanguage.googleapis.com/...',
    enforceSuffix: '',
    modelHint: 'gemini-flash-latest',
    defaultModel: 'gemini-flash-latest'
  },
  openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    placeholder: 'https://openrouter.ai/api/v1/chat',
    enforceSuffix: '/completions',
    modelHint: 'openrouter/auto',
    defaultModel: 'openrouter/auto'
  }
};

function normalizeProviderKey(provider) {
  const key = (provider || '').toLowerCase().trim();
  return Object.hasOwn(PROVIDER_PRESETS, key) ? key : 'openai';
}

function resolveProviderConfig(settings = {}, providerOverride = null) {
  const activeProvider = normalizeProviderKey(settings.apiProvider);
  const provider = providerOverride ? normalizeProviderKey(providerOverride) : activeProvider;
  const preset = PROVIDER_PRESETS[provider];
  const saved = settings.providerConfigs && typeof settings.providerConfigs === 'object'
    ? settings.providerConfigs[provider]
    : null;
  const useLegacy = !saved && provider === activeProvider;

  const apiKey = String((saved ? saved.apiKey : (useLegacy ? settings.apiKey : '')) || '').trim();
  const model = String(
    saved
      ? (saved.model ?? '')
      : (useLegacy ? (settings.model ?? '') : preset.defaultModel)
  ).trim();
  const azureResource = String((saved ? saved.azureResource : (useLegacy ? settings.azureResource : '')) || '').trim();
  const azureDeployment = String((saved ? saved.azureDeployment : (useLegacy ? settings.azureDeployment : '')) || '').trim();
  const azureApiVersion = String(
    (saved ? saved.azureApiVersion : (useLegacy ? settings.azureApiVersion : '')) || DEFAULT_AZURE_API_VERSION
  ).trim();
  const openrouterDisableReasoning = Boolean(
    saved ? saved.openrouterDisableReasoning : (useLegacy ? settings.openrouterDisableReasoning : false)
  );

  let apiUrl = '';
  if (provider === 'azure') {
    const rawAzureUrl = String((saved ? saved.apiUrl : (useLegacy ? settings.apiUrl : '')) || '').trim();
    const cleanedAzureUrl = /\{resource\}|\{deployment\}/.test(rawAzureUrl) ? '' : rawAzureUrl;
    apiUrl = buildAzureApiUrl({
      apiUrl: cleanedAzureUrl,
      azureResource,
      azureDeployment,
      azureApiVersion
    });
  } else if (provider === 'glm') {
    apiUrl = ZAI_CODING_CHAT_COMPLETIONS_URL;
  } else {
    apiUrl = String((saved?.apiUrl || (useLegacy ? settings.apiUrl : '') || preset.url) || '').trim();
  }

  return {
    apiProvider: provider,
    apiKey,
    apiUrl,
    model,
    azureResource,
    azureDeployment,
    azureApiVersion,
    openrouterDisableReasoning
  };
}

function getSetupRequirement(settings = {}) {
  if (settings.enableDebugMode) {
    return null;
  }
  const config = resolveProviderConfig(settings);
  if (!config.apiKey) {
    return { reason: 'missing_key', provider: config.apiProvider };
  }
  if (!config.apiUrl || /\{resource\}|\{deployment\}/.test(config.apiUrl)) {
    return { reason: 'missing_endpoint', provider: config.apiProvider };
  }
  try {
    const parsed = new URL(config.apiUrl);
    if (parsed.protocol !== 'https:') {
      return { reason: 'missing_endpoint', provider: config.apiProvider };
    }
  } catch {
    return { reason: 'missing_endpoint', provider: config.apiProvider };
  }
  return null;
}
