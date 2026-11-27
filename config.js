// Конфигурация сервера из переменных окружения. Ключи живут только здесь.

const DEFAULT_MODELS = {
  anthropic: 'claude-sonnet-5-5',
};

export function loadConfig(env = process.env) {
  const apiKey = env.AI_API_KEY?.trim() || '';
  const baseUrl = (env.AI_BASE_URL?.trim() || '').replace(/\/+$/, '');
  let provider = (env.AI_PROVIDER?.trim().toLowerCase() || (apiKey || baseUrl ? 'openai' : 'demo'));
  if (!['openai', 'anthropic', 'demo'].includes(provider)) provider = 'demo';
  const model = env.AI_MODEL?.trim() || DEFAULT_MODELS[provider] || '';

  const warnings = [];
  let mode = 'live';
  if (provider === 'demo') mode = 'demo';
  else if (provider === 'anthropic' && !apiKey) { mode = 'demo'; warnings.push('AI_PROVIDER=anthropic, но AI_API_KEY не задан'); }
  else if (provider === 'openai' && !apiKey && !baseUrl) { mode = 'demo'; warnings.push('Для OpenAI-совместимого API нужен AI_API_KEY или AI_BASE_URL (например, локальный Ollama)'); }
  if (mode === 'live' && !model) { mode = 'demo'; warnings.push('Не задан AI_MODEL'); }

  return {
    port: Number(env.PORT) || 3000,
    host: env.HOST || '0.0.0.0',
    provider: mode === 'demo' ? 'demo' : provider,
    mode,
    apiKey,
    baseUrl: baseUrl || (provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'),
    model,
    allowModelOverride: env.AI_ALLOW_MODEL_OVERRIDE === 'true',
    maxTokens: Number(env.AI_MAX_TOKENS) || 1024,
    accessToken: env.ACCESS_TOKEN?.trim() || '',
    rateLimit: { windowMs: 60_000, max: Number(env.RATE_LIMIT_PER_MINUTE) || 20 },
    maxBodyBytes: 512 * 1024,
    trustProxy: env.TRUST_PROXY === 'true',
    warnings,
  };
}

/** Публичная часть конфигурации — то, что можно отдать браузеру. */
export function publicConfig(config) {
  return {
    mode: config.mode,
    provider: config.provider,
    model: config.mode === 'live' ? config.model : null,
    allowModelOverride: config.allowModelOverride,
    requiresAccessToken: Boolean(config.accessToken),
    warnings: config.warnings,
  };
}
