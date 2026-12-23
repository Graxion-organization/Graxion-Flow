const axios = require('axios');
const logger = require('../../../utils/logger');
const { safeDecrypt } = require('../../../utils/encryption');

const TRANSIENT_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ECONNABORTED',
  'ENOTFOUND',
  'EPIPE',
  'ERR_NETWORK',
]);

const MAX_SEND_ATTEMPTS = 3;
const MAX_TEXT_LENGTH = 4096;
const MAX_CALLBACK_BYTES = 64;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Slices text without splitting a UTF-16 surrogate pair (e.g. emoji) at the boundary,
 * preventing Telegram 400 UTF-8 encoding errors.
 */
function safeSlice(input, maxLen = MAX_TEXT_LENGTH) {
  const str = String(input ?? '');
  if (str.length <= maxLen) return str;
  let cut = maxLen;
  const code = str.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) {
    cut -= 1;
  }
  return str.slice(0, cut);
}

/**
 * Removes empty/invalid inline buttons and trims oversized labels or callback_data
 * so malformed reply_markup never triggers a Telegram 400 rejection.
 */
function sanitizeReplyMarkup(replyMarkup) {
  if (!replyMarkup || typeof replyMarkup !== 'object') return undefined;
  if (!Array.isArray(replyMarkup.inline_keyboard)) return replyMarkup;

  const cleanRows = [];
  for (const row of replyMarkup.inline_keyboard) {
    if (!Array.isArray(row)) continue;
    const cleanRow = [];
    for (const btn of row) {
      if (!btn || typeof btn !== 'object') continue;
      const text = safeSlice(String(btn.text ?? '').trim(), 64);
      if (!text) continue;
      if (btn.callback_data !== undefined) {
        const cb = String(btn.callback_data);
        if (!cb || Buffer.byteLength(cb, 'utf8') > MAX_CALLBACK_BYTES) continue;
        cleanRow.push({ ...btn, text, callback_data: cb });
      } else {
        cleanRow.push({ ...btn, text });
      }
    }
    if (cleanRow.length > 0) cleanRows.push(cleanRow);
  }

  if (cleanRows.length === 0) return undefined;
  return { ...replyMarkup, inline_keyboard: cleanRows };
}

function isTransientTelegramError(err) {
  const status = err?.response?.status;
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  if (!err?.response && err?.code && TRANSIENT_CODES.has(String(err.code))) return true;
  if (!err?.response && /timeout|network|socket hang up/i.test(String(err?.message || ''))) return true;
  return false;
}

function isBlockedOrUnreachableError(err) {
  const status = err?.response?.status;
  const desc = String(err?.response?.data?.description || '');
  if (status === 403) {
    return /blocked|deactivated|kicked|can't initiate|not enough rights|have no rights/i.test(desc);
  }
  return false;
}

function getRetryDelayMs(err, attempt) {
  const retryAfterSec = Number(err?.response?.data?.parameters?.retry_after);
  if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
    return Math.min(3000, Math.max(250, Math.ceil(retryAfterSec * 1000)));
  }
  return attempt * 400;
}

/**
 * Isolated Telegram Bot API client for the Form Bot module.
 * Never logs or exposes bot tokens.
 */
class FormBotTelegramClient {
  constructor(botToken) {
    this.botToken = String(safeDecrypt(botToken) || '').trim();
    this.apiUrl = `https://api.telegram.org/bot${this.botToken}`;
  }

  async sendMessage(chatId, text, extra = {}) {
    const cleanChatId = String(chatId ?? '').trim();
    const cleanText = safeSlice(String(text ?? '').trim(), MAX_TEXT_LENGTH);

    // Strip internal control flags so unknown keys are never forwarded to Telegram
    const { __optional = false, reply_markup: rawMarkup, ...restExtra } = extra || {};

    if (!this.botToken) {
      logger.warn('[FormBot] Skipping sendMessage: missing bot token', {
        service: 'telegram-form-bot',
        provider: 'telegram-form-bot',
      });
      return null;
    }
    if (!cleanChatId || !cleanText) {
      logger.warn('[FormBot] Skipping sendMessage: empty chatId or text', {
        service: 'telegram-form-bot',
        provider: 'telegram-form-bot',
        hasChatId: Boolean(cleanChatId),
        hasText: Boolean(cleanText),
        optional: Boolean(__optional),
      });
      return null;
    }

    const sanitizedMarkup = sanitizeReplyMarkup(rawMarkup);
    const payload = {
      chat_id: cleanChatId,
      text: cleanText,
      ...restExtra,
      ...(sanitizedMarkup ? { reply_markup: sanitizedMarkup } : {}),
    };

    let lastErr = null;
    for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt += 1) {
      try {
        const response = await axios.post(`${this.apiUrl}/sendMessage`, payload, {
          timeout: 15000,
        });
        return response.data;
      } catch (err) {
        lastErr = err;
        const canRetry = attempt < MAX_SEND_ATTEMPTS && isTransientTelegramError(err);
        if (canRetry) {
          await sleep(getRetryDelayMs(err, attempt));
          continue;
        }
        break;
      }
    }

    const status = lastErr?.response?.status;
    const errorCode = lastErr?.response?.data?.error_code || lastErr?.code;
    const description = lastErr?.response?.data?.description || lastErr?.message || 'Unknown error';
    const meta = {
      service: 'telegram-form-bot',
      provider: 'telegram-form-bot',
      status,
      statusCode: status,
      errorCode,
      description,
      chatType: cleanChatId.startsWith('-') ? 'group_or_channel' : 'private',
      hasReplyMarkup: Boolean(sanitizedMarkup),
      textLength: cleanText.length,
      optional: Boolean(__optional),
      attempts: isTransientTelegramError(lastErr) ? MAX_SEND_ATTEMPTS : 1,
    };

    if (__optional || isBlockedOrUnreachableError(lastErr)) {
      logger.warn('[FormBot] Telegram sendMessage skipped/unreachable', meta);
      return null;
    }

    logger.error('[FormBot] Telegram sendMessage failed', meta);
    throw lastErr;
  }

  async editMessageText(chatId, messageId, text, extra = {}) {
    const cleanChatId = String(chatId ?? '').trim();
    const cleanText = safeSlice(String(text ?? '').trim(), MAX_TEXT_LENGTH);
    if (!this.botToken || !cleanChatId || !messageId || !cleanText) {
      return null;
    }

    const { reply_markup: rawMarkup, ...restExtra } = extra || {};
    const sanitizedMarkup = sanitizeReplyMarkup(rawMarkup);

    try {
      const response = await axios.post(
        `${this.apiUrl}/editMessageText`,
        {
          chat_id: cleanChatId,
          message_id: messageId,
          text: cleanText,
          ...restExtra,
          ...(sanitizedMarkup ? { reply_markup: sanitizedMarkup } : {}),
        },
        { timeout: 15000 }
      );
      return response.data;
    } catch (err) {
      const desc = err?.response?.data?.description || '';
      if (/message is not modified/i.test(desc)) {
        return { ok: true, skipped: true };
      }
      logger.warn('[FormBot] Telegram editMessageText fallback needed', {
        service: 'telegram-form-bot',
        provider: 'telegram-form-bot',
        status: err?.response?.status,
        description: desc || err?.message,
      });
      return null;
    }
  }

  async answerCallbackQuery(callbackQueryId, text = '', showAlert = false) {
    if (!this.botToken || !callbackQueryId) return null;
    const cleanText = safeSlice(String(text ?? '').trim(), 200);
    try {
      const response = await axios.post(
        `${this.apiUrl}/answerCallbackQuery`,
        {
          callback_query_id: callbackQueryId,
          ...(cleanText ? { text: cleanText } : {}),
          show_alert: Boolean(showAlert),
        },
        { timeout: 10000 }
      );
      return response.data;
    } catch (err) {
      logger.warn('[FormBot] answerCallbackQuery failed', {
        service: 'telegram-form-bot',
        provider: 'telegram-form-bot',
        description: err?.response?.data?.description || err?.message,
      });
      return null;
    }
  }
}

module.exports = FormBotTelegramClient;
