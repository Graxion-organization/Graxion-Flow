/**
 * Central AI model configuration.
 *
 * Google retired the Gemini 1.x and 2.0 Flash models long ago (1.5 was shut down
 * in 2025, 2.0 Flash on 2026-06-01) and deprecated gemini-2.5-flash (shutdown
 * 2026-12-01), which automatically routes to gemini-3.5-flash-lite. Any agent
 * still configured with an old model name used to fail on every single message,
 * which silently disabled AI replies on WhatsApp / Instagram / Facebook /
 * Telegram / YouTube / LinkedIn.
 *
 * Always resolve model names through this file so a retired model can never
 * take the whole reply pipeline down again.
 */

const SAFE_DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const SAFE_DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

// DeepSeek is the primary chat provider. `deepseek-flash` is the preferred
// model; `deepseek-chat` is the stable API fallback if the flash alias is not
// available on the account/region.
const DEEPSEEK_MODEL = (process.env.DEEPSEEK_MODEL || 'deepseek-flash').trim();
const DEEPSEEK_FALLBACK_MODELS = ['deepseek-chat', 'deepseek-reasoner'];

// Model families that Google has already shut down / is shutting down. Keeping
// the list explicit is safer than guessing on prefixes alone.
const RETIRED_GEMINI_MODEL_PATTERNS = [
  /^gemini-1\.0/i,
  /^gemini-pro/i,
  /^gemini-ultra/i,
  /^gemini-1\.5/i,
  /^gemini-2\.0/i,
  // gemini-2.5-flash / gemini-2.5-pro are deprecated (shutdown 2026-12-01)
  /^gemini-2\.5-pro/i,
  /^gemini-2\.5-flash$/i,
];

const RETIRED_EMBEDDING_MODEL_PATTERNS = [
  /^text-embedding-004$/i,
  /^text-embedding-005$/i,
  /^embedding-001$/i,
  /^gemini-embedding-exp/i,
  /^gemini-embedding-2-preview/i,
];

const cleanModelName = (model) => String(model).trim().replace(/^models\//i, '');

const isRetiredGeminiModel = (model) => {
  if (!model || typeof model !== 'string') return false;
  const clean = cleanModelName(model);
  return RETIRED_GEMINI_MODEL_PATTERNS.some((pattern) => pattern.test(clean));
};

const isRetiredEmbeddingModel = (model) => {
  if (!model || typeof model !== 'string') return false;
  const clean = cleanModelName(model);
  return RETIRED_EMBEDDING_MODEL_PATTERNS.some((pattern) => pattern.test(clean));
};

const resolveDefaultGeminiModel = () => {
  const configured = (process.env.GEMINI_MODEL || '').trim();
  if (configured && !isRetiredGeminiModel(configured)) {
    return cleanModelName(configured);
  }
  return SAFE_DEFAULT_GEMINI_MODEL;
};

const DEFAULT_GEMINI_MODEL = resolveDefaultGeminiModel();

const DEFAULT_GEMINI_EMBEDDING_MODEL = (() => {
  const configured = (process.env.GEMINI_EMBEDDING_MODEL || '').trim();
  if (configured && !isRetiredEmbeddingModel(configured)) {
    return cleanModelName(configured);
  }
  return SAFE_DEFAULT_EMBEDDING_MODEL;
})();

// Ordered list used when the configured model is unavailable (quota, rollout,
// API key without access, deprecation, ...).
const GEMINI_FALLBACK_MODELS = [
  DEFAULT_GEMINI_MODEL,
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
];

const isGeminiModel = (model) =>
  typeof model === 'string' && /^gemini/i.test(cleanModelName(model));

/**
 * Map a stored/configured model name onto a currently supported one.
 * Non-Gemini models (gpt-*, claude-*, openrouter vendor/model ids) pass through.
 */
const normalizeGeminiModel = (model) => {
  if (!model || typeof model !== 'string') return DEFAULT_GEMINI_MODEL;

  const clean = cleanModelName(model);
  if (!clean) return DEFAULT_GEMINI_MODEL;

  // OpenRouter style ids (vendor/model) must not be rewritten.
  if (clean.includes('/')) return clean;

  if (!isGeminiModel(clean)) return clean;

  if (isRetiredGeminiModel(clean)) return DEFAULT_GEMINI_MODEL;

  return clean;
};

/**
 * Ordered, de-duplicated list of Gemini models to try for a request.
 */
const getGeminiModelCandidates = (preferred) => {
  const primary = normalizeGeminiModel(preferred);
  const list = [primary, ...GEMINI_FALLBACK_MODELS.map(normalizeGeminiModel)];

  const seen = new Set();
  return list.filter((name) => {
    if (!name || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
};

const isDeepSeekModel = (model) =>
  typeof model === 'string' && /^deepseek/i.test(cleanModelName(model));

/**
 * Ordered, de-duplicated DeepSeek model candidates.
 */
const getDeepSeekModelCandidates = (preferred) => {
  const primary = preferred && isDeepSeekModel(preferred)
    ? cleanModelName(preferred)
    : DEEPSEEK_MODEL;

  const list = [primary, ...DEEPSEEK_FALLBACK_MODELS];
  const seen = new Set();
  return list.filter((name) => {
    if (!name || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
};

module.exports = {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  GEMINI_FALLBACK_MODELS,
  DEEPSEEK_MODEL,
  DEEPSEEK_FALLBACK_MODELS,
  normalizeGeminiModel,
  getGeminiModelCandidates,
  getDeepSeekModelCandidates,
  isRetiredGeminiModel,
  isRetiredEmbeddingModel,
  isDeepSeekModel,
};
