const axios = require('axios');
const logger = require('../../../utils/logger');

/**
 * Isolated Telegram Bot API client for the Form Bot module.
 * Never logs or exposes bot tokens.
 */
class FormBotTelegramClient {
  constructor(botToken) {
    this.botToken = botToken;
    this.apiUrl = `https://api.telegram.org/bot${botToken}`;
  }

  async sendMessage(chatId, text, extra = {}) {
    try {
      const response = await axios.post(
        `${this.apiUrl}/sendMessage`,
        {
          chat_id: chatId,
          text: String(text || '').slice(0, 4096),
          ...extra,
        },
        { timeout: 15000 }
      );
      return response.data;
    } catch (err) {
      logger.error('[FormBot] Telegram sendMessage failed', {
        service: 'telegram-form-bot',
        status: err.response?.status,
        errorCode: err.response?.data?.error_code,
        description: err.response?.data?.description || err.message,
      });
      throw err;
    }
  }

  async editMessageText(chatId, messageId, text, extra = {}) {
    try {
      const response = await axios.post(
        `${this.apiUrl}/editMessageText`,
        {
          chat_id: chatId,
          message_id: messageId,
          text: String(text || '').slice(0, 4096),
          ...extra,
        },
        { timeout: 15000 }
      );
      return response.data;
    } catch (err) {
      const desc = err.response?.data?.description || '';
      if (/message is not modified/i.test(desc)) {
        return { ok: true, skipped: true };
      }
      logger.warn('[FormBot] Telegram editMessageText fallback needed', {
        service: 'telegram-form-bot',
        status: err.response?.status,
        description: desc || err.message,
      });
      return null;
    }
  }

  async answerCallbackQuery(callbackQueryId, text = '', showAlert = false) {
    if (!callbackQueryId) return null;
    try {
      const response = await axios.post(
        `${this.apiUrl}/answerCallbackQuery`,
        {
          callback_query_id: callbackQueryId,
          ...(text ? { text: String(text).slice(0, 200) } : {}),
          show_alert: Boolean(showAlert),
        },
        { timeout: 10000 }
      );
      return response.data;
    } catch (err) {
      logger.warn('[FormBot] answerCallbackQuery failed', {
        service: 'telegram-form-bot',
        description: err.response?.data?.description || err.message,
      });
      return null;
    }
  }
}

module.exports = FormBotTelegramClient;
