const axios = require('axios');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');
const fs = require('fs');
const FormData = require('form-data');
const { getMetaApiBase } = require('../utils/metaApi');

class WhatsAppService {
  constructor(accessToken, phoneNumberId) {
    this.accessToken = accessToken;
    this.phoneNumberId = phoneNumberId;
    this.client = axios.create({
      baseURL: getMetaApiBase(),
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      timeout: 10000,
    });
  }

  _buildPayload(to, type, payloadBody, replyToMessageId = null) {
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type,
      [type]: payloadBody,
    };

    if (replyToMessageId) {
      payload.context = { message_id: replyToMessageId };
    }

    return payload;
  }

  _handleApiError(action, err, defaultMessage, statusCodeOverride = 502) {
    const statusCode = err.response?.status || statusCodeOverride;
    const metaErr = err.response?.data?.error || {};
    logger.error(`WhatsApp ${action} error:`, {
      service: 'whatsappService',
      provider: 'whatsapp',
      statusCode,
      errorCode: metaErr.code || err.code,
      endpoint: `/${this.phoneNumberId}/messages`,
      responseBody: err.response?.data || err.message,
    });
    // Include Meta's human-readable reason so the inbox shows something
    // actionable instead of a generic "failed to send".
    const metaMessage =
      metaErr.message ||
      metaErr.error_user_msg ||
      metaErr.error_data?.details ||
      null;
    const code = metaErr.code || err.code;
    const hints = {
      190: 'Access token is invalid or expired. Reconnect the WhatsApp number.',
      131047: 'The 24-hour customer service window has closed. Send an approved template or wait for the customer to message first.',
      131026: 'Message could not be delivered. The customer may not have an active WhatsApp account or has blocked the business.',
      131030: 'This recipient is not allowed for the current test number. Verify the number in Meta Business settings.',
      132000: 'Template parameter count does not match the approved template.',
      100: 'Meta rejected a parameter. Check the recipient phone number/country code and message content.',
      10: 'Permission denied. Verify the WhatsApp Business permissions and that the app is subscribed to the WABA.',
      200: 'Permission denied. Reconnect the WhatsApp account in Integrations.',
    };
    const hint = hints[code];
    const friendly = [defaultMessage, metaMessage && `Meta: ${metaMessage}`, hint]
      .filter(Boolean)
      .join(' ');

    const appErr = new AppError(friendly, statusCodeOverride);
    appErr.statusCode = statusCode;
    appErr.errorCode = metaErr.code || err.code;
    // Do NOT attach the raw Axios response: it holds ClientRequest /
    // IncomingMessage references and makes Express's JSON serialization fail.
    appErr.response = {
      status: statusCode,
      statusText: err.response?.statusText,
      data: err.response?.data,
    };
    throw appErr;
  }

  async markAsRead(messageId) {
    try {
      await this.client.post(`/${this.phoneNumberId}/messages`, {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
      });
    } catch (err) {
      logger.warn(`Failed to mark message ${messageId} as read.`);
    }
  }

  async sendTextMessage(to, text, replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'text', { preview_url: false, body: text }, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendTextMessage', err, 'Failed to send WhatsApp message.', 502);
    }
  }

  async sendAudioMessage(to, audioUrl, replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'audio', { link: audioUrl }, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendAudioMessage', err, 'Failed to send audio message.', 502);
    }
  }

  async sendImageMessage(to, imageUrl, caption = '', replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'image', { link: imageUrl, caption }, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendImageMessage', err, 'Failed to send image message.', 502);
    }
  }

  async sendDocumentMessage(to, documentUrl, filename = 'document.pdf', caption = '', replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'document', { link: documentUrl, caption, filename }, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendDocumentMessage', err, 'Failed to send document message.', 502);
    }
  }

  async sendVideoMessage(to, videoUrl, caption = '', replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'video', { link: videoUrl, caption }, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendVideoMessage', err, 'Failed to send video message.', 502);
    }
  }

  async sendLocationMessage(to, latitude, longitude, name = '', address = '', replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'location', { latitude, longitude, name, address }, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendLocationMessage', err, 'Failed to send location message.', 502);
    }
  }

  async sendContactMessage(to, contactsArray, replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'contacts', contactsArray, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendContactMessage', err, 'Failed to send contact message.', 502);
    }
  }

  async sendStickerMessage(to, stickerUrl, replyToMessageId = null) {
    try {
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'sticker', { link: stickerUrl }, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendStickerMessage', err, 'Failed to send sticker message.', 502);
    }
  }

  async sendReaction(to, messageId, emoji) {
    try {
      const response = await this.client.post(`/${this.phoneNumberId}/messages`, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'reaction',
        reaction: {
          message_id: messageId,
          emoji,
        },
      });
      return response.data;
    } catch (err) {
      this._handleApiError('sendReaction', err, 'Failed to send reaction.', 502);
    }
  }

  async sendListMessage(
    to,
    bodyText,
    buttonText,
    sections,
    headerText = null,
    footerText = null,
    replyToMessageId = null
  ) {
    try {
      const interactive = {
        type: 'list',
        header: headerText ? { type: 'text', text: headerText } : undefined,
        body: { text: bodyText },
        footer: footerText ? { text: footerText } : undefined,
        action: {
          button: buttonText,
          sections,
        },
      };
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, 'interactive', interactive, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError('sendListMessage', err, 'Failed to send list message.', 502);
    }
  }

  async sendTemplateMessage(to, templateName, languageCode = 'en_US', components = []) {
    try {
      // All template messages (MARKETING, UTILITY, AUTHENTICATION) use the same /messages endpoint
      const response = await this.client.post(`/${this.phoneNumberId}/messages`, {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: languageCode },
          components,
        },
      });
      return response.data;
    } catch (err) {
      this._handleApiError('sendTemplateMessage', err, 'Failed to send template message.', 502);
    }
  }

  async sendMediaById(to, type, mediaId, options = {}, replyToMessageId = null) {
    try {
      const mediaPayload = { id: mediaId };
      if ((type === 'image' || type === 'video' || type === 'document') && options.caption) {
        mediaPayload.caption = options.caption;
      }
      if (type === 'document' && options.filename) {
        mediaPayload.filename = options.filename;
      }
      const response = await this.client.post(
        `/${this.phoneNumberId}/messages`,
        this._buildPayload(to, type, mediaPayload, replyToMessageId)
      );
      return response.data;
    } catch (err) {
      this._handleApiError(`sendMediaById(${type})`, err, `Failed to send WhatsApp ${type} message.`, 502);
    }
  }

  // --- Inbound media helpers ---

  static _assertSafeMetaMediaUrl(mediaUrl) {
    let parsed;
    try {
      parsed = new URL(mediaUrl);
    } catch (_) {
      throw new AppError('Invalid WhatsApp media URL.', 400);
    }
    if (parsed.protocol !== 'https:') {
      throw new AppError('WhatsApp media URL must use HTTPS.', 400);
    }
    const host = parsed.hostname.toLowerCase();
    const allowedSuffixes = ['.fbsbx.com', '.facebook.com', '.fbcdn.net', '.whatsapp.net'];
    const isAllowed = allowedSuffixes.some((suffix) => host.endsWith(suffix));
    if (!isAllowed) {
      throw new AppError('Disallowed WhatsApp media host.', 403);
    }
    return parsed.toString();
  }

  /**
   * Resolve a Meta media ID to metadata including temporary download URL and MIME type.
   */
  async getMediaDetails(mediaId) {
    if (!mediaId || !/^[A-Za-z0-9_-]{3,128}$/.test(String(mediaId))) {
      throw new AppError('Invalid WhatsApp media ID.', 400);
    }
    try {
      const response = await this.client.get(`/${encodeURIComponent(String(mediaId))}`);
      return {
        id: String(mediaId),
        url: response.data?.url || null,
        mimeType: response.data?.mime_type || null,
        sha256: response.data?.sha256 || null,
        fileSize: response.data?.file_size || null,
      };
    } catch (err) {
      logger.error('WhatsApp getMediaDetails error:', err.response?.data || err.message);
      const status = err.response?.status === 404 ? 404 : 502;
      throw new AppError('Failed to resolve WhatsApp media URL.', status);
    }
  }

  /**
   * Resolve a Meta media ID to a temporary download URL.
   * WhatsApp Cloud API requires the app access token to fetch this URL.
   */
  async getMediaUrl(mediaId) {
    const details = await this.getMediaDetails(mediaId);
    return details?.url || null;
  }

  /**
   * Download a media URL to a local file. Meta's lookaside CDN requires the
   * Authorization Bearer header and a clean User-Agent (without JSON Content-Type).
   */
  async downloadMedia(mediaUrl, filePath) {
    try {
      const safeUrl = WhatsAppService._assertSafeMetaMediaUrl(mediaUrl);
      const { pipeline } = require('stream/promises');
      const response = await axios.get(safeUrl, {
        responseType: 'stream',
        timeout: 30000,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'User-Agent': 'GraxionFlow/1.0',
          Accept: '*/*',
        },
      });
      await pipeline(response.data, fs.createWriteStream(filePath));
      return filePath;
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error('WhatsApp downloadMedia error:', err.response?.data || err.message);
      throw new AppError('Failed to download WhatsApp media.', 502);
    }
  }

  /**
   * Stream a Meta-hosted media file for authenticated proxy delivery.
   */
  async downloadMediaStream(mediaUrl, rangeHeader = null) {
    try {
      const safeUrl = WhatsAppService._assertSafeMetaMediaUrl(mediaUrl);
      const headers = {
        Authorization: `Bearer ${this.accessToken}`,
        'User-Agent': 'GraxionFlow/1.0',
        Accept: '*/*',
      };
      if (rangeHeader && /^bytes=\d*-\d*$/.test(String(rangeHeader).trim())) {
        headers.Range = String(rangeHeader).trim();
      }
      const response = await axios.get(safeUrl, {
        responseType: 'stream',
        timeout: 30000,
        headers,
        validateStatus: (status) => (status >= 200 && status < 300) || status === 206,
      });
      return {
        stream: response.data,
        status: response.status,
        headers: response.headers,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error('WhatsApp downloadMediaStream error:', err.response?.data || err.message);
      throw new AppError('Failed to stream WhatsApp media.', 502);
    }
  }

  /**
   * Fetch the phone number's profile/quality information.
   * Used by connect/verify/diagnostics so we can prove the token really works.
   */
  async getPhoneNumberInfo() {
    try {
      const response = await this.client.get(`/${this.phoneNumberId}`, {
        params: {
          fields: [
            'verified_name',
            'display_phone_number',
            'quality_rating',
            'code_verification_status',
            'platform_type',
            'status',
            'name_status',
          ].join(','),
        },
      });
      return response.data;
    } catch (err) {
      logger.error('WhatsApp getPhoneNumberInfo error:', err.response?.data || err.message);
      const metaMessage = err.response?.data?.error?.message || err.message;
      const appErr = new AppError(`Failed to fetch WhatsApp phone number info${metaMessage ? ` (${metaMessage})` : ''}.`, 502);
      appErr.statusCode = err.response?.status || 502;
      appErr.errorCode = err.response?.data?.error?.code || err.code;
      appErr.response = {
        status: err.response?.status,
        data: err.response?.data,
      };
      throw appErr;
    }
  }

  /**
   * Check whether the app is subscribed to this WABA. If it is not, Meta will
   * never deliver inbound messages to our webhook.
   */
  async getSubscribedApps(wabaId) {
    try {
      const response = await this.client.get(`/${wabaId}/subscribed_apps`);
      return response.data;
    } catch (err) {
      logger.error('WhatsApp getSubscribedApps error:', err.response?.data || err.message);
      throw new AppError('Failed to fetch WABA webhook subscription.', 502);
    }
  }

  /**
   * Subscribe the app to a WABA so inbound messages reach the webhook.
   * Safe to call repeatedly (Meta treats it as idempotent).
   */
  async subscribeApp(wabaId) {
    try {
      const response = await this.client.post(`/${wabaId}/subscribed_apps`);
      return response.data;
    } catch (err) {
      logger.error('WhatsApp subscribeApp error:', err.response?.data || err.message);
      throw new AppError('Failed to subscribe WABA to the webhook.', 502);
    }
  }

  // --- Meta API Advanced Management ---

  async registerPhoneNumber(pin) {
    try {
      const response = await this.client.post(`/${this.phoneNumberId}/register`, {
        messaging_product: 'whatsapp',
        pin
      });
      return response.data;
    } catch (err) {
      logger.error('WhatsApp registerPhoneNumber error:', err.response?.data || err.message);
      throw new AppError('Failed to register phone number.', 502);
    }
  }

  async updateBusinessProfile(data) {
    // data: { address, description, email, websites, about, profile_picture_handle }
    try {
      const response = await this.client.post(`/${this.phoneNumberId}/whatsapp_business_profile`, {
        messaging_product: 'whatsapp',
        ...data
      });
      return response.data;
    } catch (err) {
      logger.error('WhatsApp updateBusinessProfile error:', err.response?.data || err.message);
      throw new AppError('Failed to update business profile.', 502);
    }
  }

  async uploadMediaToMeta(fileStreamOrBuffer, mimeType, length = null, filename = 'media') {
    try {
      const FormData = require('form-data');
      const form = new FormData();
      if (Buffer.isBuffer(fileStreamOrBuffer)) {
        form.append('file', fileStreamOrBuffer, {
          filename: filename || 'media',
          contentType: mimeType,
        });
      } else {
        form.append('file', fileStreamOrBuffer, {
          filename: filename || 'media',
          contentType: mimeType,
        });
      }
      form.append('type', mimeType);
      form.append('messaging_product', 'whatsapp');

      const headers = { ...form.getHeaders() };
      if (length && !Buffer.isBuffer(fileStreamOrBuffer)) {
        headers['Content-Length'] = length;
      }

      const response = await this.client.post(`/${this.phoneNumberId}/media`, form, {
        headers,
        timeout: 30000,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      });
      return response.data; // { id: '<MEDIA_ID>' }
    } catch (err) {
      logger.error('WhatsApp uploadMediaToMeta error:', err.response?.data || err.message);
      const metaMsg = err.response?.data?.error?.message || 'Failed to upload media to Meta.';
      throw new AppError(metaMsg, 502);
    }
  }

  async getMessageTemplates(wabaId) {
    try {
      const response = await this.client.get(`/${wabaId}/message_templates`);
      return response.data;
    } catch (err) {
      logger.error('WhatsApp getMessageTemplates error:', err.response?.data || err.message);
      throw new AppError('Failed to fetch message templates from Meta.', 502);
    }
  }

  async createMessageTemplate(wabaId, templateData) {
    try {
      const response = await this.client.post(`/${wabaId}/message_templates`, templateData);
      return response.data; // { id: '...', status: 'PENDING' }
    } catch (err) {
      logger.error('WhatsApp createMessageTemplate error:', err.response?.data || err.message);
      const metaMsg = err.response?.data?.error?.message || err.response?.data?.error?.error_user_msg || 'Failed to submit template to Meta Graph API.';
      throw new AppError(metaMsg, 400);
    }
  }

  async deleteMessageTemplate(wabaId, templateName) {
    try {
      const response = await this.client.delete(`/${wabaId}/message_templates`, {
        params: { name: templateName }
      });
      return response.data;
    } catch (err) {
      logger.error('WhatsApp deleteMessageTemplate error:', err.response?.data || err.message);
      const metaMsg = err.response?.data?.error?.message || 'Failed to delete template on Meta.';
      throw new AppError(metaMsg, 400);
    }
  }

  static async getSystemUserToken(appId, appSecret) {
    try {
      const axios = require('axios');
      // Fetches a generic access token using app secret (often used to manage system users)
      const response = await axios.get(`${getMetaApiBase()}/oauth/access_token`, {
        params: {
          client_id: appId,
          client_secret: appSecret,
          grant_type: 'client_credentials'
        }
      });
      return response.data;
    } catch (err) {
      logger.error('WhatsApp getSystemUserToken error:', err.response?.data || err.message);
      throw new AppError('Failed to fetch system user token.', 502);
    }
  }

  // --- Static Verifier & Parser ---
  static async verifyWebhook(mode, token, challenge) {
    // Support all historical names. Some deployments (and render.yaml) only
    // set META_VERIFY_TOKEN, which used to make Meta's GET verification fail
    // with 403 so the callback was never registered and inbound messages
    // never arrived.
    const validVerifyToken =
      process.env.META_WEBHOOK_VERIFY_TOKEN ||
      process.env.WHATSAPP_VERIFY_TOKEN ||
      process.env.META_VERIFY_TOKEN;
    if (mode === 'subscribe' && validVerifyToken && token === validVerifyToken) {
      return challenge;
    }
    throw new Error('Verification failed');
  }

  /**
   * Parses all events across all entries and changes in a WhatsApp webhook payload.
   * Ensures status updates never mask incoming messages in the same payload,
   * and multiple entries/changes/messages are all extracted safely.
   */
  static parseWebhookEvents(body) {
    const events = [];
    try {
      if (!body || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) {
        return events;
      }

      for (const entry of body.entry) {
        const changesList = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changesList) {
          const value = change?.value;
          if (!value) continue;

          // 1. Extract all status updates
          if (Array.isArray(value.statuses) && value.statuses.length > 0) {
            for (const statusObj of value.statuses) {
              if (!statusObj) continue;
              events.push({
                isStatusUpdate: true,
                messageId: statusObj.id,
                status: statusObj.status, // 'sent', 'delivered', 'read', 'failed'
                reason: statusObj.errors
                  ? (statusObj.errors[0]?.error_data?.details || statusObj.errors[0]?.message || statusObj.errors[0]?.title)
                  : undefined,
                recipientId: statusObj.recipient_id,
                timestamp: statusObj.timestamp,
                pricing: statusObj.pricing,
              });
            }
          }

          // 2. Extract template status updates
          if (value.event === 'message_template_status_update') {
            events.push({
              isTemplateStatusUpdate: true,
              templateId: value.message_template_id,
              templateName: value.message_template_name,
              templateLanguage: value.message_template_language,
              status: value.event_update?.status,
              reason: value.event_update?.reason,
            });
          }

          // 3. Extract account quality updates
          if (value.event === 'account_update' || value.event === 'account_reviews_update') {
            events.push({
              isAccountUpdate: true,
              phoneNumberId: value.phone_number_id,
              displayPhoneNumber: value.display_phone_number,
              decision: value.decision,
              event_update: value.event_update,
            });
          }

          // 4. Extract all incoming messages (even if statuses were also present in the same change value)
          if (Array.isArray(value.messages) && value.messages.length > 0) {
            const contacts = Array.isArray(value.contacts) ? value.contacts : [];
            const phoneNumId = value.metadata?.phone_number_id || value.phone_number_id || entry?.id;

            for (let i = 0; i < value.messages.length; i++) {
              const message = value.messages[i];
              if (!message) continue;

              const matchedContact =
                contacts.find((c) => c?.wa_id === message.from) ||
                contacts[i] ||
                contacts[0];

              const originalType = message.type || 'unknown';
              const supportedTypes = new Set([
                'text',
                'image',
                'audio',
                'video',
                'document',
                'sticker',
                'location',
                'contacts',
                'interactive',
                'button',
                'reaction',
              ]);
              const normalizedType = supportedTypes.has(originalType)
                ? originalType
                : originalType === 'unsupported' || originalType === 'system' || originalType === 'order'
                  ? originalType
                  : 'unknown';

              let text = '';
              let buttonReply = null;
              let listReply = null;
              let nfmReply = null;
              let templateButton = null;
              let unsupportedErrors = null;
              let systemInfo = null;
              let orderInfo = null;

              const caption =
                message.image?.caption ||
                message.video?.caption ||
                message.document?.caption ||
                '';
              const mediaObject =
                message.type === 'image'
                  ? message.image
                  : message.type === 'audio'
                    ? message.audio
                    : message.type === 'video'
                      ? message.video
                      : message.type === 'document'
                        ? message.document
                        : message.type === 'sticker'
                          ? message.sticker
                          : null;
              const mimeType = mediaObject?.mime_type || null;
              const mediaSha256 = mediaObject?.sha256 || null;
              const mediaId = mediaObject?.id || null;
              const filename = message.document?.filename || null;
              const isVoice = message.type === 'audio' ? Boolean(message.audio?.voice) : false;
              const isAnimated =
                message.type === 'sticker'
                  ? Boolean(message.sticker?.animated)
                  : Boolean(message.video?.animated);
              const isGif =
                (message.type === 'image' && String(message.image?.mime_type || '').toLowerCase() === 'image/gif') ||
                (message.type === 'video' && Boolean(message.video?.gif || message.video?.animated));
              const replyToMessageId = message.context?.id || null;

              if (message.type === 'text') {
                text = message.text?.body || '';
              } else if (message.type === 'image' || message.type === 'video' || message.type === 'document') {
                text = caption;
              } else if (message.type === 'reaction' && message.reaction) {
                text = message.reaction.emoji ? `Reacted ${message.reaction.emoji}` : '[Reaction removed]';
              } else if (message.type === 'button' && message.button) {
                templateButton = {
                  text: message.button.text || '',
                  payload: message.button.payload || '',
                };
                text = templateButton.text || templateButton.payload || '[Button reply]';
              } else if (message.type === 'interactive' && message.interactive) {
                if (message.interactive.type === 'button_reply' && message.interactive.button_reply) {
                  buttonReply = message.interactive.button_reply;
                  text = buttonReply.title || buttonReply.id || '[Button reply]';
                } else if (message.interactive.type === 'list_reply' && message.interactive.list_reply) {
                  listReply = message.interactive.list_reply;
                  text = listReply.title || listReply.id || '[List reply]';
                } else if (message.interactive.type === 'nfm_reply' && message.interactive.nfm_reply) {
                  nfmReply = message.interactive.nfm_reply;
                  text = nfmReply.body || '[WhatsApp Flow response]';
                } else {
                  text = `[Interactive message: ${message.interactive.type || 'unknown'}]`;
                }
              } else if (message.type === 'location' && message.location) {
                text = message.location.name
                  ? `[Location: ${message.location.name}]`
                  : `[Location: ${message.location.latitude}, ${message.location.longitude}]`;
              } else if (message.type === 'contacts' && Array.isArray(message.contacts)) {
                const primaryName =
                  message.contacts[0]?.name?.formatted_name ||
                  message.contacts[0]?.name?.first_name;
                text = primaryName ? `[Contact: ${primaryName}]` : '[Contact shared]';
              } else if (message.type === 'unsupported') {
                unsupportedErrors = Array.isArray(message.errors)
                  ? message.errors.map((e) => ({
                      code: e?.code ?? null,
                      title: e?.title || null,
                      message: e?.message || null,
                      details: e?.error_data?.details || null,
                    }))
                  : [];
                const firstErr = unsupportedErrors[0];
                const reasonText =
                  firstErr?.title || firstErr?.details || firstErr?.message || 'Unsupported by WhatsApp Cloud API';
                text = `[Unsupported WhatsApp message: ${reasonText}]`;
              } else if (message.type === 'system' && message.system) {
                systemInfo = {
                  type: message.system.type || null,
                  body: message.system.body || null,
                  newWaId: message.system.new_wa_id || message.system.wa_id || null,
                };
                text = systemInfo.body || `[System message: ${systemInfo.type || 'update'}]`;
              } else if (message.type === 'order' && message.order) {
                orderInfo = message.order;
                const itemCount = Array.isArray(message.order.product_items)
                  ? message.order.product_items.length
                  : 0;
                text = message.order.text || `[Order received: ${itemCount} item(s)]`;
              } else {
                text = `[Unsupported message type: ${originalType}]`;
              }

              const isSupported = supportedTypes.has(originalType);
              const requiresAI =
                isSupported &&
                originalType !== 'reaction';
              const webhookId = entry?.id && message.id ? `${entry.id}:${message.id}` : message.id || null;

              logger.info(
                `[WhatsApp Webhook] Parsed incoming message ${message.id} (${originalType}) on phoneId: ${phoneNumId}`,
                {
                  service: 'whatsapp',
                  provider: 'meta',
                  webhookId,
                  messageId: message.id,
                  messageType: normalizedType,
                  originalType,
                  phoneNumberId: phoneNumId,
                  isSupported,
                  errorCode: unsupportedErrors?.[0]?.code || undefined,
                }
              );

              events.push({
                isStatusUpdate: false,
                webhookId,
                phoneNumberId: phoneNumId,
                from: message.from,
                customerName: matchedContact?.profile?.name || 'Unknown',
                messageId: message.id,
                replyToMessageId,
                timestamp: message.timestamp,
                type: normalizedType,
                originalType,
                isSupported,
                requiresAI,
                text,
                caption,
                mimeType,
                mediaSha256,
                filename,
                isVoice,
                isAnimated,
                isGif,
                mediaId,
                audioId: message.type === 'audio' ? message.audio?.id : null,
                imageId: message.type === 'image' ? message.image?.id : null,
                documentId: message.type === 'document' ? message.document?.id : null,
                videoId: message.type === 'video' ? message.video?.id : null,
                stickerId: message.type === 'sticker' ? message.sticker?.id : null,
                reaction: message.type === 'reaction' ? message.reaction : null,
                location: message.type === 'location' ? message.location : null,
                contacts: message.type === 'contacts' ? message.contacts : null,
                buttonReply,
                listReply,
                nfmReply,
                templateButton,
                unsupportedErrors,
                systemInfo,
                orderInfo,
                normalized: {
                  type: normalizedType,
                  originalType,
                  text,
                  mediaId,
                  mimeType,
                  sha256: mediaSha256,
                  filename,
                  caption,
                  isSupported,
                  requiresAI,
                  errors: unsupportedErrors,
                  metadata: {
                    isVoice,
                    isAnimated,
                    isGif,
                    replyToMessageId,
                    interactiveType: message.interactive?.type || null,
                    webhookId,
                  },
                },
              });
            }
          }
        }
      }

      return events;
    } catch (err) {
      logger.error('Error parsing webhook body', err);
      return events;
    }
  }

  static parseWebhookMessage(body) {
    const events = WhatsAppService.parseWebhookEvents(body);
    if (!events || events.length === 0) return null;
    // Prefer returning the first incoming message if present, otherwise first event
    const firstIncomingMessage = events.find((e) => !e.isStatusUpdate && !e.isTemplateStatusUpdate && !e.isAccountUpdate);
    return firstIncomingMessage || events[0];
  }
}

module.exports = WhatsAppService;
