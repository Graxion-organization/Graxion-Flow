const axios = require('axios');
const logger = require('../utils/logger');
const { safeDecrypt } = require('../utils/encryption');

class TelegramService {
  constructor(botToken) {
    this.botToken = String(safeDecrypt(botToken) || '').trim();
    this.apiUrl = `https://api.telegram.org/bot${this.botToken}`;
  }

  async sendAction(chatId, action = 'typing') {
    try {
      await axios.post(`${this.apiUrl}/sendChatAction`, {
        chat_id: chatId,
        action: action
      });
    } catch (error) {
      logger.error('Error sending Telegram chat action:', error.response?.data || error.message);
    }
  }

  async sendTextMessage(chatId, text, options = {}) {
    try {
      const response = await axios.post(`${this.apiUrl}/sendMessage`, {
        chat_id: chatId,
        text: text,
        ...options
      });
      return response.data;
    } catch (error) {
      logger.error('Error sending Telegram message:', error.response?.data || error.message);
      throw error;
    }
  }

  async sendPhoto(chatId, photoUrl, caption = '') {
    try {
      const response = await axios.post(`${this.apiUrl}/sendPhoto`, {
        chat_id: chatId,
        photo: photoUrl,
        caption,
      });
      return response.data;
    } catch (error) {
      logger.error('Error sending Telegram photo:', error.response?.data || error.message);
      throw error;
    }
  }

  async sendVideo(chatId, videoUrl, caption = '') {
    try {
      const response = await axios.post(`${this.apiUrl}/sendVideo`, {
        chat_id: chatId,
        video: videoUrl,
        caption,
      });
      return response.data;
    } catch (error) {
      logger.error('Error sending Telegram video:', error.response?.data || error.message);
      throw error;
    }
  }

  async sendMediaGroup(chatId, media = []) {
    try {
      const response = await axios.post(`${this.apiUrl}/sendMediaGroup`, {
        chat_id: chatId,
        media,
      });
      return response.data;
    } catch (error) {
      logger.error('Error sending Telegram media group:', error.response?.data || error.message);
      throw error;
    }
  }

  async setWebhook(url, options = {}) {
    try {
      const cleanUrl = typeof url === 'string' ? url.trim() : '';
      const secretToken = String(options.secret_token || process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
      const payload = cleanUrl
        ? {
            url: cleanUrl,
            allowed_updates: options.allowed_updates || ['message', 'edited_message', 'callback_query'],
            drop_pending_updates: Boolean(options.drop_pending_updates),
            ...(secretToken && /^[A-Za-z0-9_-]{1,256}$/.test(secretToken) ? { secret_token: secretToken } : {}),
          }
        : { url: '' };
      const response = await axios.post(`${this.apiUrl}/setWebhook`, payload, { timeout: 15000 });
      if (!response.data?.ok) {
        const desc = response.data?.description || 'Telegram rejected setWebhook request';
        throw new Error(desc);
      }
      return response.data;
    } catch (error) {
      logger.error('Error setting Telegram webhook:', error.response?.data || error.message);
      throw error;
    }
  }

  async getWebhookInfo() {
    try {
      const response = await axios.get(`${this.apiUrl}/getWebhookInfo`);
      return response.data;
    } catch (error) {
      logger.error('Error getting Telegram webhook info:', error.response?.data || error.message);
      throw error;
    }
  }
  
  async getMe() {
    try {
      const response = await axios.get(`${this.apiUrl}/getMe`);
      return response.data;
    } catch (error) {
      logger.error('Error getting Telegram bot info:', error.response?.data || error.message);
      throw error;
    }
  }

  async getUserProfilePhotos(userId) {
    try {
      const response = await axios.get(`${this.apiUrl}/getUserProfilePhotos`, {
        params: { user_id: userId, limit: 1 }
      });
      return response.data;
    } catch (error) {
      logger.error('Error getting Telegram bot profile photos:', error.response?.data || error.message);
      throw error;
    }
  }

  async getFile(fileId) {
    try {
      const response = await axios.get(`${this.apiUrl}/getFile`, {
        params: { file_id: fileId }
      });
      return response.data;
    } catch (error) {
      logger.error('Error getting Telegram file:', error.response?.data || error.message);
      throw error;
    }
  }

  static parseWebhookMessage(body) {
    if (!body || typeof body !== 'object') return null;
    const msg = body.message || body.edited_message;
    if (!msg || !msg.chat || msg.chat.id === undefined || msg.chat.id === null) {
      return null;
    }

    const from = msg.from || msg.sender_chat || msg.chat;
    const firstName = from.first_name || from.title || '';
    const lastName = from.last_name || '';
    const fromName = [firstName, lastName].filter(Boolean).join(' ').trim();

    let messageType = 'text';
    let media = null;
    let fallbackText = '';

    if (msg.contact) {
      messageType = 'contacts';
      fallbackText = `[Contact Shared: ${msg.contact.phone_number || msg.contact.first_name || 'Contact'}]`;
    } else if (Array.isArray(msg.photo) && msg.photo.length > 0) {
      const largest = msg.photo[msg.photo.length - 1];
      messageType = 'image';
      media = { id: largest.file_id, fileUniqueId: largest.file_unique_id, type: 'image' };
      fallbackText = msg.caption || '[Photo received]';
    } else if (msg.video) {
      messageType = 'video';
      media = { id: msg.video.file_id, mimeType: msg.video.mime_type, filename: msg.video.file_name, type: 'video' };
      fallbackText = msg.caption || '[Video received]';
    } else if (msg.voice) {
      messageType = 'audio';
      media = { id: msg.voice.file_id, mimeType: msg.voice.mime_type, isVoice: true, duration: msg.voice.duration, type: 'audio' };
      fallbackText = msg.caption || '[Voice message received]';
    } else if (msg.audio) {
      messageType = 'audio';
      media = { id: msg.audio.file_id, mimeType: msg.audio.mime_type, filename: msg.audio.file_name, duration: msg.audio.duration, type: 'audio' };
      fallbackText = msg.caption || '[Audio received]';
    } else if (msg.document) {
      messageType = 'document';
      media = { id: msg.document.file_id, mimeType: msg.document.mime_type, filename: msg.document.file_name, type: 'document' };
      fallbackText = msg.caption || `[Document: ${msg.document.file_name || 'file'}]`;
    } else if (msg.sticker) {
      messageType = 'sticker';
      media = { id: msg.sticker.file_id, emoji: msg.sticker.emoji, isAnimated: Boolean(msg.sticker.is_animated || msg.sticker.is_video), type: 'sticker' };
      fallbackText = msg.sticker.emoji ? `[Sticker ${msg.sticker.emoji}]` : '[Sticker received]';
    } else if (msg.location) {
      messageType = 'location';
      media = { latitude: msg.location.latitude, longitude: msg.location.longitude, type: 'location' };
      fallbackText = `[Location: ${msg.location.latitude}, ${msg.location.longitude}]`;
    }

    const text = typeof msg.text === 'string' && msg.text.length > 0
      ? msg.text
      : typeof msg.caption === 'string' && msg.caption.length > 0
        ? msg.caption
        : '';

    return {
      messageId: msg.message_id,
      chatId: msg.chat.id,
      fromId: from.id ?? msg.chat.id,
      fromName: fromName || from.username || String(from.id ?? msg.chat.id),
      fromUsername: from.username || '',
      text,
      caption: msg.caption || '',
      contact: msg.contact || null,
      type: messageType,
      media,
      fallbackText,
      timestamp: msg.date,
    };
  }
}

module.exports = TelegramService;
