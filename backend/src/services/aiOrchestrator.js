const { GoogleGenAI } = require('@google/genai');
const axios = require('axios');
const logger = require('../utils/logger');
const { DEFAULT_GEMINI_MODEL, getGeminiModelCandidates } = require('../utils/aiModels');


// Initialize Gemini
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// OpenRouter Configuration
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;

/**
 * Calls the current Gemini Flash model. Falls back to other supported Gemini
 * models, then OpenRouter (DeepSeek) if it fails.
 */
const generateResponse = async (prompt, contextData) => {
  const fullPrompt = `Context:\n${JSON.stringify(contextData)}\n\nQuestion:\n${prompt}`;

  try {
    // 1. Try the supported Gemini Flash models
    let lastGeminiError = null;
    for (const modelName of getGeminiModelCandidates(DEFAULT_GEMINI_MODEL)) {
      try {
        logger.info(`Attempting ${modelName}...`);
        const response = await ai.models.generateContent({
          model: modelName,
          contents: fullPrompt,
        });
        if (response.text) return response.text;
      } catch (modelErr) {
        lastGeminiError = modelErr;
        logger.warn(`${modelName} failed: ${modelErr.message}`);
      }
    }
    throw lastGeminiError || new Error('All Gemini models failed');
  } catch (error) {
    logger.warn('Gemini generation failed, attempting fallback to OpenRouter (DeepSeek)...', error.message);
    
    // 2. Fallback to OpenRouter (DeepSeek)
    try {
      const openRouterResponse = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          model: 'deepseek/deepseek-chat',
          messages: [
            { role: 'system', content: 'You are an AI Teacher explaining concepts in Hindi/English.' },
            { role: 'user', content: fullPrompt }
          ]
        },
        {
          headers: {
            'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
            'HTTP-Referer': 'http://localhost:5000',
            'X-Title': 'AI Teacher SaaS',
          }
        }
      );
      
      return openRouterResponse.data.choices[0].message.content;
    } catch (openRouterError) {
      if (process.env.OPENROUTER_API_KEY_2) {
        logger.warn(`OpenRouter failed (${openRouterError.message}). Retrying with OPENROUTER_API_KEY_2...`);
        try {
          const fallbackResponse = await axios.post(
            'https://openrouter.ai/api/v1/chat/completions',
            {
              model: 'deepseek/deepseek-chat',
              messages: [
                { role: 'system', content: 'You are an AI Teacher explaining concepts in Hindi/English.' },
                { role: 'user', content: fullPrompt }
              ]
            },
            {
              headers: {
                'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY_2}`,
                'HTTP-Referer': 'http://localhost:5000',
                'X-Title': 'AI Teacher SaaS',
              }
            }
          );
          return fallbackResponse.data.choices[0].message.content;
        } catch (fallbackError) {
          logger.error('OpenRouter fallback with key 2 failed:', fallbackError.message);
        }
      }
      
      logger.error('OpenRouter fallback failed:', openRouterError.message);
      return 'I am currently experiencing network issues. Please try again in a moment.';
    }
  }
};

module.exports = { generateResponse };
