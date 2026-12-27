const { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } = require('@google/generative-ai');
const Agent = require('../models/Agent');
const logger = require('../utils/logger');
const { redis, isRedisReady } = require('../config/redis');
const ApiRequestLog = require('../models/ApiRequestLog');
const {
  DEFAULT_GEMINI_MODEL,
  DEEPSEEK_MODEL,
  normalizeGeminiModel,
  getGeminiModelCandidates,
  getDeepSeekModelCandidates,
  isDeepSeekModel,
} = require('../utils/aiModels');
const AIUsageGuard = require('./aiUsageGuard');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || 'MOCK_KEY');

// Remember which DeepSeek model actually worked so a non-existent alias (for
// example a custom "flash" name) is not retried on every single message.
let workingDeepSeekModel = null;

class AIService {
  static async logApiRequest(provider, modelName, requestPayload, responsePayload, status, error, startTime) {
    try {
      const processingTimeMs = Date.now() - startTime;
      await ApiRequestLog.create({
        provider,
        modelName,
        requestPayload,
        responsePayload,
        status,
        error: error ? error.toString() : null,
        processingTimeMs
      });
    } catch (err) {
      logger.error('Failed to log API request:', err);
    }
  }

  static sanitizeForWhatsApp(text) {
    if (!text) return '';
    let sanitized = text.replace(/\*\*(.*?)\*\*/g, '*$1*');
    sanitized = sanitized.replace(/###/g, '');
    sanitized = sanitized.replace(/__/g, '_');
    return sanitized.trim();
  }

  static sanitizeForPlatform(text, platform) {
    if (!text) return '';
    if (platform === 'whatsapp') {
      return this.sanitizeForWhatsApp(text);
    }
    // For Facebook, Instagram, Telegram (which don't parse standard raw markdown well in basic text msgs)
    // Strip bold (**text** -> text), italics, headers
    let sanitized = text.replace(/\*\*(.*?)\*\*/g, '$1'); // Remove bold asterisks
    sanitized = sanitized.replace(/\*(.*?)\*/g, '$1');   // Remove single asterisks
    sanitized = sanitized.replace(/###/g, '');           // Remove headers
    sanitized = sanitized.replace(/__/g, '');            // Remove underscores
    return sanitized.trim();
  }

  static isWithinBusinessHours(businessHours) {
    if (!businessHours || !businessHours.enabled) return true;

    const timezone = businessHours.timezone || 'Asia/Kolkata';
    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

    let currentDay;
    let currentHourMinute;
    try {
      const weekday = new Date().toLocaleDateString('en-US', { timeZone: timezone, weekday: 'long' });
      currentDay = weekday.toLowerCase();
      const timeString = new Date().toLocaleTimeString('en-US', {
        timeZone: timezone,
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
      });
      currentHourMinute = timeString.substring(0, 5);
    } catch (err) {
      currentDay = dayNames[new Date().getDay()];
      currentHourMinute = new Date().toISOString().substring(11, 16);
    }

    // Support both the schema shape (businessHours.schedule.monday = { active, open, close })
    // and legacy/flat shapes (businessHours.monday = { isOpen, start, end }).
    const schedule = businessHours.schedule || businessHours;
    const todayHours = schedule[currentDay] || schedule[currentDay?.toUpperCase?.()];

    // No configuration for the day means "open" instead of silently blocking replies.
    if (!todayHours) return true;

    const isOpen =
      todayHours.isOpen !== undefined
        ? todayHours.isOpen
        : todayHours.active !== undefined
          ? todayHours.active
          : todayHours.open !== undefined && todayHours.close !== undefined
            ? true
            : false;

    if (!isOpen) return false;

    const start = todayHours.start || todayHours.open;
    const end = todayHours.end || todayHours.close;

    if (!start || !end) return true;

    // Overnight windows such as 22:00 -> 02:00
    if (end < start) {
      return currentHourMinute >= start || currentHourMinute <= end;
    }

    return currentHourMinute >= start && currentHourMinute <= end;
  }

  static shouldHandoffToHuman(userMessageText, handoffKeywords) {
    if (!userMessageText || !handoffKeywords || handoffKeywords.length === 0) return false;

    const lowerMessage = userMessageText.toLowerCase();
    return handoffKeywords.some((keyword) => {
      if (!keyword) return false;
      return lowerMessage.includes(keyword.toLowerCase());
    });
  }

  static isCannedError(text) {
    if (!text || typeof text !== 'string') return true;
    const lower = text.toLowerCase().trim();
    if (lower.length === 0) return true;
    return (
      lower.includes('experiencing some technical difficulties') ||
      lower.includes('technical difficulties') ||
      lower.includes('currently unable to process') ||
      lower.includes('unable to process your request') ||
      lower.includes('canned error response') ||
      lower.includes('ai provider error') ||
      lower.includes('model is overloaded') ||
      lower.includes('rate limit exceeded') ||
      lower.includes('an error occurred while processing')
    );
  }

  static async callGemini(modelName, systemPrompt, effectiveContext, userMessageText, temperature, maxTokens) {
    const startTime = Date.now();
    let history = [];
    try {
      const model = genAI.getGenerativeModel(
        {
          model: modelName,
          systemInstruction: systemPrompt,
        },
        // Never let a slow/hung provider block a customer reply for minutes.
        { timeout: 20000 }
      );

      history = effectiveContext.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      }));

      // Gemini strictly requires the first message in history to be from 'user'
      while (history.length > 0 && history[0].role === 'model') {
        history.shift();
      }

      // Gemini strictly requires alternating roles (user, model, user, model)
      const validHistory = [];
      let expectedRole = 'user';
      for (const msg of history) {
        if (msg.role === expectedRole) {
          validHistory.push(msg);
          expectedRole = expectedRole === 'user' ? 'model' : 'user';
        }
      }

      // To use chat.sendMessage(), the history MUST end with a 'model' message, or be empty.
      // Because sendMessage() adds a 'user' message to the end of the history.
      if (validHistory.length > 0 && validHistory[validHistory.length - 1].role === 'user') {
        validHistory.pop(); // Remove the trailing user message so history ends with 'model'
      }

      history = validHistory;

      const chat = model.startChat({
        history,
        generationConfig: {
          temperature: temperature || 0.7,
          ...(maxTokens ? { maxOutputTokens: maxTokens } : {}),
        },
      });

      const result = await chat.sendMessage(userMessageText);
      const responseText = result.response.text();

      if (!responseText || AIService.isCannedError(responseText)) {
        throw new Error(`Gemini returned empty or canned error response.`);
      }

      await AIService.logApiRequest('gemini', modelName, { systemPrompt, history, userMessageText }, { responseText }, 'SUCCESS', null, startTime);
      return responseText;
    } catch (error) {
      await AIService.logApiRequest('gemini', modelName, { systemPrompt, history, userMessageText }, null, 'FAILED', error, startTime);
      throw error;
    }
  }

  /**
   * Try the preferred Gemini model first, then fall back through the supported
   * model list. Guards against retired models, missing model access on the API
   * key and temporary model outages.
   */
  static async callGeminiWithFallback(preferredModel, systemPrompt, effectiveContext, userMessageText, temperature, maxTokens) {
    const candidates = getGeminiModelCandidates(preferredModel);
    let lastError = null;

    for (const candidate of candidates) {
      try {
        if (candidate !== candidates[0]) {
          logger.warn(`[AI_SERVICE] Retrying with fallback Gemini model: ${candidate}`);
        }
        return await AIService.callGemini(
          candidate,
          systemPrompt,
          effectiveContext,
          userMessageText,
          temperature,
          maxTokens
        );
      } catch (error) {
        lastError = error;
        logger.warn(
          `[AI_SERVICE] Gemini model ${candidate} failed: ${error.message || error}. Trying next fallback...`
        );
      }
    }

    throw lastError || new Error('All configured Gemini models failed.');
  }

  /**
   * Primary message provider: DeepSeek (OpenAI-compatible API).
   * Configure with DEEPSEEK_API_KEY + DEEPSEEK_MODEL. All other providers stay
   * as fallbacks in generate().
   */
  static async callDeepSeek(modelName, systemPrompt, effectiveContext, userMessageText, temperature, maxTokens) {
    const startTime = Date.now();
    let messages = [];
    try {
      if (!process.env.DEEPSEEK_API_KEY) {
        throw new Error('DEEPSEEK_API_KEY is not configured on server.');
      }

      const { OpenAI } = require('openai');
      const baseURL = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
      const client = new OpenAI({
        apiKey: process.env.DEEPSEEK_API_KEY,
        baseURL,
        timeout: 20000,
        maxRetries: 1,
      });

      messages = [{ role: 'system', content: systemPrompt }];
      effectiveContext.forEach((msg) => {
        messages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: msg.content });
      });
      messages.push({ role: 'user', content: userMessageText });

      const completion = await client.chat.completions.create({
        model: modelName,
        messages,
        temperature: temperature || 0.7,
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
      });
      const responseText = completion?.choices?.[0]?.message?.content;

      if (!responseText || AIService.isCannedError(responseText)) {
        throw new Error(`DeepSeek (${modelName}) returned empty or canned error response.`);
      }

      await AIService.logApiRequest('deepseek', modelName, messages, completion, 'SUCCESS', null, startTime);
      return responseText;
    } catch (error) {
      await AIService.logApiRequest('deepseek', modelName, messages, null, 'FAILED', error, startTime);
      throw error;
    }
  }

  static async callOpenAI(modelName, systemPrompt, effectiveContext, userMessageText, temperature, maxTokens) {
    const startTime = Date.now();
    let messages = [];
    try {
      const { OpenAI } = require('openai');
      const openai = new OpenAI({
        apiKey: process.env.OPENAI_API_KEY,
        timeout: 20000,
        maxRetries: 1,
      });
      
      messages = [{ role: 'system', content: systemPrompt }];
      effectiveContext.forEach(msg => {
        messages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: msg.content });
      });
      messages.push({ role: 'user', content: userMessageText });

      const completion = await openai.chat.completions.create({
        model: modelName,
        messages: messages,
        temperature: temperature || 0.7,
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
      });
      const responseText = completion?.choices?.[0]?.message?.content;

      if (!responseText || AIService.isCannedError(responseText)) {
        throw new Error(`OpenAI returned empty or canned error response.`);
      }

      await AIService.logApiRequest('openai', modelName, messages, completion, 'SUCCESS', null, startTime);
      return responseText;
    } catch (error) {
      await AIService.logApiRequest('openai', modelName, messages, null, 'FAILED', error, startTime);
      throw error;
    }
  }

  static async callAnthropic(modelName, systemPrompt, effectiveContext, userMessageText, temperature, maxTokens) {
    const startTime = Date.now();
    let messages = [];
    try {
      const Anthropic = require('@anthropic-ai/sdk');
      const anthropic = new Anthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
        timeout: 20000,
        maxRetries: 1,
      });
      
      effectiveContext.forEach(msg => {
        messages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: msg.content });
      });
      messages.push({ role: 'user', content: userMessageText });

      const msg = await anthropic.messages.create({
        model: modelName,
        system: systemPrompt,
        max_tokens: maxTokens || 1024,
        temperature: temperature || 0.7,
        messages: messages,
      });
      const responseText = msg?.content?.[0]?.text;

      if (!responseText || AIService.isCannedError(responseText)) {
        throw new Error(`Anthropic returned empty or canned error response.`);
      }

      await AIService.logApiRequest('anthropic', modelName, { systemPrompt, messages }, msg, 'SUCCESS', null, startTime);
      return responseText;
    } catch (error) {
      await AIService.logApiRequest('anthropic', modelName, { systemPrompt, messages }, null, 'FAILED', error, startTime);
      throw error;
    }
  }

  static async callOpenRouter(modelName, systemPrompt, effectiveContext, userMessageText, temperature, maxTokens, useBackupKey = false) {
    const startTime = Date.now();
    let messages = [];
    try {
      const { OpenAI } = require('openai');
      const apiKey = useBackupKey && process.env.OPENROUTER_API_KEY_2 ? process.env.OPENROUTER_API_KEY_2 : process.env.OPENROUTER_API_KEY;
      
      if (!apiKey) {
        throw new Error('OPENROUTER_API_KEY is not configured on server.');
      }

      const openai = new OpenAI({
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: apiKey,
        timeout: 20000,
        maxRetries: 1,
        defaultHeaders: {
          "HTTP-Referer": process.env.FRONTEND_URL || "http://localhost:3000",
          "X-Title": "WhatsApp SaaS",
        }
      });
      
      messages = [{ role: 'system', content: systemPrompt }];
      effectiveContext.forEach(msg => {
        messages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: msg.content });
      });
      messages.push({ role: 'user', content: userMessageText });

      const completion = await openai.chat.completions.create({
        model: modelName,
        messages: messages,
        temperature: temperature || 0.7,
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
      });
      const responseText = completion?.choices?.[0]?.message?.content;

      if (!responseText || AIService.isCannedError(responseText)) {
        throw new Error(`OpenRouter (${modelName}) returned empty or canned error response.`);
      }

      await AIService.logApiRequest('openrouter', modelName, messages, completion, 'SUCCESS', null, startTime);
      return responseText;
    } catch (error) {
      if (!useBackupKey && process.env.OPENROUTER_API_KEY_2) {
        logger.warn(`[AI_SERVICE] OpenRouter failed (${error.message || error.status}). Retrying with OPENROUTER_API_KEY_2...`);
        return await this.callOpenRouter(modelName, systemPrompt, effectiveContext, userMessageText, temperature, maxTokens, true);
      }
      await AIService.logApiRequest('openrouter', modelName, messages, null, 'FAILED', error, startTime);
      throw error;
    }
  }

  // WA-011: Redis Caching & WA-009: Memory Summarization
  static async generate(agent, contextMessages, userMessageText, platform, wantsVoice = false, ragContext = '', memoryContext = '', guardScopeKey = '') {
    try {
      // 1. Sanitize contextMessages: strip out any past canned error messages so the LLM doesn't hallucinate or repeat them
      const cleanContext = (contextMessages || []).filter(msg => {
        if (!msg || !msg.content) return false;
        if (msg.role === 'assistant' && AIService.isCannedError(msg.content)) {
          return false;
        }
        return true;
      });

      // 1b. Usage guard: Graxion ka AI sirf business ke liye hai. Off-topic,
      // abusive, jailbreak aur spam messages LLM tak pahunchne se pehle hi
      // politely refuse kar do — isse token burn bilkul nahi hota.
      // Spam counters sirf tab jab caller ne conversation/user scope diya ho,
      // warna ek busy agent ke customers ek dusre ko block kar denge.
      const guardScope = guardScopeKey
        ? String(guardScopeKey)
        : agent._id
          ? `agent:${String(agent._id)}`
          : agent.organization
            ? `org:${String(agent.organization)}`
            : `anon:${String(agent.name || 'agent').toLowerCase()}`;
      const guardResult = await AIUsageGuard.inspect({
        text: userMessageText,
        agent,
        platform,
        scopeKey: guardScope,
        enableSpamCheck: Boolean(guardScopeKey),
      });
      if (guardResult.blocked) {
        return {
          content: guardResult.reply,
          isVoiceResponse: false,
          tokensUsed: 0,
          blocked: true,
          guardCategory: guardResult.category,
        };
      }

      const ownerUserId = agent?.user?._id || agent?.user || null;
      if (ownerUserId) {
        const quota = await AIUsageGuard.checkTokenQuota(ownerUserId);
        if (quota.blocked) {
          return {
            content: quota.reply,
            isVoiceResponse: false,
            tokensUsed: 0,
            blocked: true,
            guardCategory: quota.category,
          };
        }
      }

      // 2. Safe Redis cache check (v4 prefix immediately bypasses any stale/poisoned keys in Redis)
      const contextString = JSON.stringify(cleanContext.slice(-4));
      const cacheHash = Buffer.from((userMessageText + contextString).toLowerCase().trim()).toString('base64').substring(0, 64);
      // Scope the cache per agent/organization. Temp agents used to share the
      // same id (or have no id at all), which could serve one tenant's cached
      // reply to another tenant. Skip caching entirely when there is no scope.
      const cacheScope = agent._id
        ? String(agent._id)
        : agent.organization
          ? String(agent.organization)
          : null;
      // v5 invalidates replies cached before DeepSeek became the primary model.
      const cacheKey = cacheScope ? `ai_cache_v5_deepseek:${cacheScope}:${cacheHash}` : null;

      let cached = null;
      try {
        if (cacheKey && isRedisReady() && typeof redis.get === 'function') {
          const getPromise = redis.get(cacheKey);
          const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Cache timeout')), 500));
          cached = await Promise.race([getPromise, timeoutPromise]);
        }
      } catch (redisGetErr) {
        // Cache misses or offline Redis seamlessly proceed to generation
      }

      if (cached) {
        if (AIService.isCannedError(cached)) {
          logger.warn(`[AI Cache] Purging poisoned cache entry for key ${cacheKey}`);
          try {
            if (isRedisReady() && typeof redis.del === 'function') redis.del(cacheKey).catch(() => {});
          } catch (delErr) {}
        } else {
          logger.info(`[AI Cache Hit] Returned instant response for ${userMessageText}`);
          return { content: cached, isVoiceResponse: wantsVoice, tokensUsed: 0 };
        }
      }
 
      // If context is too long, summarize it
      let effectiveContext = cleanContext;
      if (cleanContext.length > 10) {
        effectiveContext = await this.summarizeContext(cleanContext);
      }
 
      let systemPrompt = agent.systemPrompt || 'You are a helpful AI assistant.';
      
      // Enforce conciseness and human-like tone to reduce token usage and improve UX
      systemPrompt += `\n\n[CRITICAL SYSTEM INSTRUCTION]: You are chatting with a user on a messaging app (${platform || 'whatsapp'}). 
1. Keep your replies EXTREMELY CONCISE, short, and conversational (human-like).
2. DO NOT output large blocks of text or bulleted lists of services unless the user explicitly asks for them. 
3. If the user says a casual greeting (e.g. "Kaise ho aap", "Hi"), respond naturally with a short greeting (e.g. "Main theek hoon, aap bataiye?"). DO NOT introduce yourself or list your services on a casual greeting.
4. Save tokens by getting straight to the point in as few words as possible. Act like a human friend, not a corporate brochure.`;

      // Lock the agent to the business scope even if the user prompt tries to
      // turn it into a general-purpose chatbot.
      systemPrompt += AIUsageGuard.buildScopeLock(agent);

      if (ragContext) {
        systemPrompt += `\n\n[Relevant Knowledge Base Context]:\n${ragContext}`;
      }
      if (memoryContext) {
        systemPrompt += `\n\n[Context Memory/Learned Profile]:\n${memoryContext}`;
      }
 
      let modelName = agent.model || DEFAULT_GEMINI_MODEL;
      // Hard cap per reply so a single message cannot burn a huge prompt budget.
      const maxTokens = Math.max(50, Math.min(Number(agent.maxTokens) || 500, 1000));
      // Retired models (gemini-1.5-*, gemini-2.0-*, deprecated 2.5) are mapped
      // to a currently supported model so stored agent configs keep working.
      modelName = normalizeGeminiModel(modelName);
      let responseText = '';

      // 1. PRIMARY: DeepSeek for all message replies.
      let deepseekDone = false;
      if (process.env.DEEPSEEK_API_KEY && process.env.DISABLE_DEEPSEEK !== 'true') {
        const preferred = isDeepSeekModel(agent.model)
          ? agent.model
          : workingDeepSeekModel || DEEPSEEK_MODEL;

        for (const candidate of getDeepSeekModelCandidates(preferred)) {
          try {
            logger.info(`[RENDER_LOG] [AI_SERVICE] Calling DeepSeek model: ${candidate}`);
            responseText = await this.callDeepSeek(
              candidate,
              systemPrompt,
              effectiveContext,
              userMessageText,
              agent.temperature,
              maxTokens
            );
            workingDeepSeekModel = candidate;
            deepseekDone = true;
            logger.info(`[RENDER_LOG] [AI_SERVICE] DeepSeek primary succeeded with ${candidate}`);
            break;
          } catch (deepseekErr) {
            logger.warn(`[AI_SERVICE] DeepSeek model ${candidate} failed: ${deepseekErr.message}. Trying next fallback...`);
          }
        }
      } else {
        logger.warn('[AI_SERVICE] DEEPSEEK_API_KEY is not configured; using the existing provider fallbacks.');
      }

      // 2. FALLBACK: existing provider chain (Gemini / OpenAI / Anthropic / OpenRouter).
      if (!deepseekDone) {
        // A DeepSeek model name cannot be sent to Gemini; route it to the safe default.
        if (isDeepSeekModel(modelName)) modelName = DEFAULT_GEMINI_MODEL;

        try {
          if (modelName.startsWith('gpt')) {
            logger.info(`[RENDER_LOG] [AI_SERVICE] Calling OpenAI model: ${modelName}`);
            responseText = await this.callOpenAI(modelName, systemPrompt, effectiveContext, userMessageText, agent.temperature, maxTokens);
          } else if (modelName.startsWith('claude')) {
            logger.info(`[RENDER_LOG] [AI_SERVICE] Calling Anthropic model: ${modelName}`);
            responseText = await this.callAnthropic(modelName, systemPrompt, effectiveContext, userMessageText, agent.temperature, maxTokens);
          } else if (modelName.includes('/')) {
            logger.info(`[RENDER_LOG] [AI_SERVICE] Calling OpenRouter model: ${modelName}`);
            responseText = await this.callOpenRouter(modelName, systemPrompt, effectiveContext, userMessageText, agent.temperature, maxTokens);
          } else {
            logger.info(`[RENDER_LOG] [AI_SERVICE] Calling Gemini model: ${modelName}`);
            responseText = await this.callGeminiWithFallback(modelName, systemPrompt, effectiveContext, userMessageText, agent.temperature, maxTokens);
          }
        } catch (providerError) {
          logger.error(`[RENDER_LOG] [AI_SERVICE] Primary AI Provider Error (${modelName}): ${providerError.message}`);
          logger.info(`[RENDER_LOG] [AI_SERVICE] Falling back to default Gemini model (${DEFAULT_GEMINI_MODEL})...`);

          try {
            // Fallback to the current default Gemini model if the primary fails
            responseText = await this.callGeminiWithFallback(DEFAULT_GEMINI_MODEL, systemPrompt, effectiveContext, userMessageText, agent.temperature, maxTokens);
          } catch (geminiError) {
            logger.error(`[RENDER_LOG] [AI_SERVICE] Fallback Gemini Error: ${geminiError.message}`);

            // OpenRouter Ultimate Fallbacks (ordered by speed and reliability)
            const openRouterFallbacks = [
              'google/gemini-2.5-flash',
              'meta-llama/llama-3.3-70b-instruct',
              'qwen/qwen-2.5-72b-instruct',
              'meta-llama/llama-3.1-8b-instruct',
              'mistralai/mistral-small-24b-instruct-2501'
            ];

            let success = false;
            let lastErr = null;

            for (const fallbackModel of openRouterFallbacks) {
              try {
                logger.info(`[RENDER_LOG] [AI_SERVICE] Attempting Ultimate Fallback to OpenRouter (${fallbackModel})...`);
                const candidate = await this.callOpenRouter(fallbackModel, systemPrompt, effectiveContext, userMessageText, agent.temperature, maxTokens);
                if (candidate && !AIService.isCannedError(candidate)) {
                  responseText = candidate;
                  logger.info(`[RENDER_LOG] [AI_SERVICE] Ultimate Fallback Success with ${fallbackModel}`);
                  success = true;
                  break;
                }
              } catch (openRouterErr) {
                logger.warn(`OpenRouter fallback ${fallbackModel} failed: ${openRouterErr.message}`);
                lastErr = openRouterErr;
              }
            }

            if (!success && lastErr) {
              logger.error(`[RENDER_LOG] [AI_SERVICE] ALL FALLBACKS EXHAUSTED! Final error: ${lastErr.message}`);
              throw lastErr;
            }
          }
        }
      }

      if (!responseText || AIService.isCannedError(responseText)) {
        throw new Error("AI provider returned a canned or empty error response.");
      }

      const inputTokens = (systemPrompt.length + JSON.stringify(effectiveContext).length + userMessageText.length) / 4;
      const outputTokens = responseText.length / 4;
      const tokensUsed = Math.ceil(inputTokens + outputTokens);

      if (ownerUserId && tokensUsed > 0) {
        AIUsageGuard.recordTokenUsage(ownerUserId, tokensUsed).catch(() => {});
      }

      // Cache valid non-error answer for 24 hours (non-blocking fire-and-forget)
      try {
        if (cacheKey && isRedisReady() && typeof redis.setex === 'function') {
          redis.setex(cacheKey, 86400, responseText).catch(() => {});
        }
      } catch (redisWriteErr) {
        // Non-blocking
      }

      return {
        content: responseText,
        isVoiceResponse: wantsVoice,
        tokensUsed,
      };
    } catch (error) {
      logger.error('AI generation final fallback failed:', error);
      
      // Save webhook and send email in background
      (async () => {
        try {
          // 1. Log to WebhookLog
          const WebhookLog = require('../models/WebhookLog');
          await WebhookLog.create({
            platform: platform || 'unknown',
            eventType: 'ai_generation_failed',
            payload: { userMessageText, error: error.message },
            status: 'FAILED',
            error: error.message,
          });

          // 2. Send email to agent owner
          if (agent && agent.user) {
            const User = require('../models/User');
            const owner = await User.findById(agent.user);
            if (owner && owner.email) {
              const { sendEmail, emailTemplates } = require('./emailService');
              const { subject, html } = emailTemplates.aiGenerationFailed(
                agent.name || 'AI Agent',
                platform || 'messaging',
                error.message,
                userMessageText
              );
              await sendEmail({ to: owner.email, subject, html });
            }
          }
        } catch (logErr) {
          logger.error('Failed to log WebhookLog or send error email:', logErr);
        }
      })();

      // Return null so webhook controllers skip sending a message
      return {
        content: null,
        isVoiceResponse: false,
        tokensUsed: 0,
      };
    }
  }

  static async summarizeContext(messages) {
    try {
      const model = genAI.getGenerativeModel({ model: DEFAULT_GEMINI_MODEL });
      const prompt =
        'Summarize the following chat history into a dense paragraph retaining all important facts and user intents: \n' +
        JSON.stringify(messages);
      const result = await model.generateContent(prompt);
      return [{ role: 'system', content: `Previous context summary: ${result.response.text()}` }];
    } catch (err) {
      return messages; // fallback
    }
  }
}

module.exports = AIService;
