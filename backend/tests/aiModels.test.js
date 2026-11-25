/**
 * Regression tests for the AI model resolver.
 *
 * Google shut down Gemini 1.5 / 2.0 and deprecated 2.5-flash. Stored agents
 * still reference those names, which used to make every AI reply fail. The
 * resolver must always end up on a supported model.
 */

const {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  normalizeGeminiModel,
  getGeminiModelCandidates,
  isRetiredGeminiModel,
} = require('../src/utils/aiModels');

describe('AI model resolution', () => {
  test('default model is a currently supported Gemini model', () => {
    expect(DEFAULT_GEMINI_MODEL).toMatch(/^gemini-/);
    expect(isRetiredGeminiModel(DEFAULT_GEMINI_MODEL)).toBe(false);
  });

  test('retired Gemini models are upgraded', () => {
    ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash', 'gemini-pro'].forEach((model) => {
      expect(normalizeGeminiModel(model)).toBe(DEFAULT_GEMINI_MODEL);
    });
  });

  test('non-Gemini provider models are left untouched', () => {
    expect(normalizeGeminiModel('gpt-4o')).toBe('gpt-4o');
    expect(normalizeGeminiModel('claude-3-5-sonnet-latest')).toBe('claude-3-5-sonnet-latest');
    expect(normalizeGeminiModel('meta-llama/llama-3.3-70b-instruct')).toBe(
      'meta-llama/llama-3.3-70b-instruct'
    );
  });

  test('fallback candidates never contain a retired model', () => {
    const candidates = getGeminiModelCandidates('gemini-1.5-flash');
    expect(candidates.length).toBeGreaterThan(0);
    candidates.forEach((model) => {
      expect(isRetiredGeminiModel(model)).toBe(false);
    });
  });

  test('embedding model is a supported one', () => {
    expect(DEFAULT_GEMINI_EMBEDDING_MODEL).toBe('gemini-embedding-001');
  });
});
