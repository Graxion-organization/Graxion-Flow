const crypto = require('crypto');

const META_LIMITS = {
  BUTTON_TITLE_MAX: 20,
  BUTTON_TEMPLATE_MAX_BUTTONS: 3,
  BUTTON_TEMPLATE_TEXT_MAX: 640,
  QUICK_REPLY_MAX: 13,
  QUICK_REPLY_TITLE_MAX: 20,
  QUICK_REPLY_PAYLOAD_MAX: 1000,
  GENERIC_CARD_MAX_ELEMENTS: 10,
  GENERIC_CARD_TITLE_MAX: 80,
  GENERIC_CARD_SUBTITLE_MAX: 80,
  DM_TEXT_MAX: 990,
};

const VALID_ACTION_TYPES = [
  'send_message',
  'open_url',
  'open_telegram',
  'open_custom_link',
];

const URL_ACTION_TYPES = new Set([
  'open_url',
  'open_telegram',
  'open_custom_link',
]);

const PAYLOAD_PREFIX = 'IGDM';

const truncateGraphemes = (value, maxLength) => {
  const str = String(value || '').trim();
  if (str.length <= maxLength) return str;
  // Array.from handles surrogate pairs (emojis) without cutting them in half
  const chars = Array.from(str);
  if (chars.length <= maxLength) return str;
  return chars.slice(0, maxLength).join('').trim();
};

const sanitizeHttpUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
};

const sanitizeTelegramUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Allow @channel_or_user shorthand
  if (/^@[a-zA-Z0-9_]{4,64}$/.test(trimmed)) {
    return `https://t.me/${trimmed.slice(1)}`;
  }

  // Allow t.me/foo without protocol
  if (/^(t\.me|telegram\.me)\/[a-zA-Z0-9_+/?=&%-]+$/i.test(trimmed)) {
    return sanitizeHttpUrl(`https://${trimmed}`);
  }

  const safeHttp = sanitizeHttpUrl(trimmed);
  if (!safeHttp) return '';
  return safeHttp;
};

const sanitizeButtonUrl = (raw, actionType) => {
  if (actionType === 'open_telegram') {
    return sanitizeTelegramUrl(raw);
  }
  return sanitizeHttpUrl(raw);
};

const generateButtonId = () => `btn_${crypto.randomBytes(4).toString('hex')}`;

const encodeButtonPayload = (automationId, buttonId) => {
  const autoId = String(automationId || '').trim();
  const btnId = String(buttonId || '').trim();
  const raw = `${PAYLOAD_PREFIX}:${autoId}:${btnId}`;
  return raw.slice(0, META_LIMITS.QUICK_REPLY_PAYLOAD_MAX);
};

const decodeButtonPayload = (payload) => {
  if (!payload || typeof payload !== 'string') return null;
  const trimmed = payload.trim();
  if (!trimmed.startsWith(`${PAYLOAD_PREFIX}:`)) return null;
  const parts = trimmed.split(':');
  if (parts.length < 3) return null;
  const automationId = parts[1].trim();
  const buttonId = parts.slice(2).join(':').trim();
  if (!automationId || !buttonId) return null;
  return { automationId, buttonId };
};

/**
 * Convert legacy single-button fields into the normalized `buttons[]` array when `buttons` is absent/empty.
 * Guarantees full backward compatibility for existing PostAutomation records.
 */
const normalizeAutomationButtons = (automation) => {
  if (!automation) return [];

  if (Array.isArray(automation.buttons) && automation.buttons.length > 0) {
    return automation.buttons
      .filter((btn) => btn && typeof btn === 'object' && String(btn.title || '').trim())
      .map((btn, idx) => {
        const actionType = VALID_ACTION_TYPES.includes(btn.actionType)
          ? btn.actionType
          : 'send_message';
        return {
          buttonId: String(btn.buttonId || '').trim() || `legacy_${idx}`,
          title: String(btn.title || '').trim(),
          actionType,
          responseMessage: typeof btn.responseMessage === 'string' ? btn.responseMessage.trim() : '',
          url: sanitizeButtonUrl(btn.url || '', actionType),
          urlButtonTitle: typeof btn.urlButtonTitle === 'string' ? btn.urlButtonTitle.trim() : '',
          order: Number.isFinite(Number(btn.order)) ? Number(btn.order) : idx,
          clickCount: Number.isFinite(Number(btn.clickCount)) ? Number(btn.clickCount) : 0,
        };
      })
      .sort((a, b) => a.order - b.order);
  }

  // Legacy single-button fallback
  if (automation.hasButton) {
    const title = String(automation.buttonText || '').trim();
    const responseMessage = String(automation.buttonNextMessage || '').trim();
    const safeUrl = sanitizeHttpUrl(automation.buttonNextLink || '');
    if (title || responseMessage || safeUrl) {
      const actionType = !responseMessage && safeUrl ? 'open_url' : 'send_message';
      return [
        {
          buttonId: 'legacy_btn_0',
          title: title || 'Learn More',
          actionType,
          responseMessage,
          url: safeUrl,
          urlButtonTitle: safeUrl ? (title || 'Open Link') : '',
          order: 0,
          clickCount: 0,
        },
      ];
    }
  }

  return [];
};

/**
 * Validate and normalize incoming buttons array from the API editor.
 * Returns { buttons, errors }.
 */
const validateAndNormalizeButtonsInput = (rawButtons, maxButtons = META_LIMITS.QUICK_REPLY_MAX) => {
  const errors = [];
  if (!Array.isArray(rawButtons)) {
    return { buttons: [], errors };
  }

  if (rawButtons.length > maxButtons) {
    errors.push(`Maximum ${maxButtons} buttons are supported per Instagram Auto-DM.`);
  }

  const seenIds = new Set();
  const normalized = [];

  rawButtons.slice(0, maxButtons).forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      errors.push(`Button #${idx + 1} is invalid.`);
      return;
    }

    const title = String(raw.title || '').trim();
    if (!title) {
      errors.push(`Button #${idx + 1} title is required.`);
      return;
    }
    if (Array.from(title).length > META_LIMITS.BUTTON_TITLE_MAX) {
      errors.push(
        `Button "${title}" exceeds Meta's ${META_LIMITS.BUTTON_TITLE_MAX}-character title limit.`
      );
      return;
    }

    const actionType = VALID_ACTION_TYPES.includes(raw.actionType)
      ? raw.actionType
      : 'send_message';

    const responseMessage = typeof raw.responseMessage === 'string'
      ? raw.responseMessage.trim().slice(0, META_LIMITS.DM_TEXT_MAX)
      : '';

    const rawUrl = typeof raw.url === 'string' ? raw.url.trim() : '';
    const safeUrl = rawUrl ? sanitizeButtonUrl(rawUrl, actionType) : '';

    if (URL_ACTION_TYPES.has(actionType)) {
      if (!rawUrl) {
        errors.push(`Button "${title}" requires a destination URL.`);
        return;
      }
      if (!safeUrl) {
        errors.push(
          actionType === 'open_telegram'
            ? `Button "${title}" requires a valid Telegram URL (e.g. https://t.me/yourchannel or @yourchannel).`
            : `Button "${title}" requires a valid http:// or https:// URL.`
        );
        return;
      }
    } else if (rawUrl && !safeUrl) {
      errors.push(`Button "${title}" link must be a valid http:// or https:// URL.`);
      return;
    }

    if (actionType === 'send_message' && !responseMessage && !safeUrl) {
      errors.push(`Button "${title}" must have a response message configured.`);
      return;
    }

    let buttonId = String(raw.buttonId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (!buttonId || seenIds.has(buttonId)) {
      buttonId = generateButtonId();
    }
    seenIds.add(buttonId);

    const urlButtonTitle = typeof raw.urlButtonTitle === 'string'
      ? truncateGraphemes(raw.urlButtonTitle, META_LIMITS.BUTTON_TITLE_MAX)
      : '';

    normalized.push({
      buttonId,
      title,
      actionType,
      responseMessage,
      url: safeUrl,
      urlButtonTitle,
      order: idx,
      clickCount: Number.isFinite(Number(raw.clickCount)) && Number(raw.clickCount) >= 0
        ? Math.floor(Number(raw.clickCount))
        : 0,
    });
  });

  return { buttons: normalized, errors };
};

const toMetaTemplateButton = (btn, automationId) => {
  const title = truncateGraphemes(btn.title, META_LIMITS.BUTTON_TITLE_MAX);
  // Pure URL button when action is URL-based and there is no custom follow-up response text.
  // If the user configured a separate responseMessage alongside a URL action (e.g. "Join Telegram"
  // sends instructions + Telegram link button), use a postback so clicking triggers that exact
  // responseMessage + real web_url button!
  const hasSeparateResponse = Boolean(btn.responseMessage && btn.responseMessage.trim());
  if (URL_ACTION_TYPES.has(btn.actionType) && btn.url && !hasSeparateResponse) {
    return {
      type: 'web_url',
      url: btn.url,
      title,
    };
  }
  return {
    type: 'postback',
    title,
    payload: encodeButtonPayload(automationId, btn.buttonId),
  };
};

const toMetaQuickReply = (btn, automationId) => ({
  content_type: 'text',
  title: truncateGraphemes(btn.title, META_LIMITS.QUICK_REPLY_TITLE_MAX),
  payload: encodeButtonPayload(automationId, btn.buttonId),
});

/**
 * Build an official Meta Instagram Button Template message payload (max 3 buttons, max 640 chars text).
 */
const buildButtonTemplateMessage = (text, buttons, automationId) => {
  const cleanText = String(text || '').trim().slice(0, META_LIMITS.BUTTON_TEMPLATE_TEXT_MAX);
  const metaButtons = buttons
    .slice(0, META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS)
    .map((btn) => toMetaTemplateButton(btn, automationId));

  return {
    attachment: {
      type: 'template',
      payload: {
        template_type: 'button',
        text: cleanText,
        buttons: metaButtons,
      },
    },
  };
};

/**
 * Build an official Meta Instagram Generic Template carousel payload for >3 buttons
 * (groups buttons in official cards of up to 3 buttons each).
 */
const buildGenericTemplateMessage = (text, buttons, automationId, options = {}) => {
  const cleanText = String(text || '').trim();
  const maxButtonsTotal = META_LIMITS.GENERIC_CARD_MAX_ELEMENTS * META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS;
  const usable = buttons.slice(0, maxButtonsTotal);
  const elements = [];

  for (let i = 0; i < usable.length; i += META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS) {
    const chunk = usable.slice(i, i + META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS);
    const cardIndex = Math.floor(i / META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS) + 1;
    const totalCards = Math.ceil(usable.length / META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS);
    const cardTitle = totalCards > 1 && i > 0
      ? truncateGraphemes(`More Options (${cardIndex}/${totalCards})`, META_LIMITS.GENERIC_CARD_TITLE_MAX)
      : truncateGraphemes(cleanText || 'Choose an option', META_LIMITS.GENERIC_CARD_TITLE_MAX);
    const subtitleSource = i === 0 && cleanText.length > META_LIMITS.GENERIC_CARD_TITLE_MAX
      ? cleanText.slice(META_LIMITS.GENERIC_CARD_TITLE_MAX).trim()
      : (options.subtitle || (i > 0 ? 'Tap a button below' : ''));
    const element = {
      title: cardTitle,
      buttons: chunk.map((btn) => toMetaTemplateButton(btn, automationId)),
    };
    if (subtitleSource) {
      element.subtitle = truncateGraphemes(subtitleSource, META_LIMITS.GENERIC_CARD_SUBTITLE_MAX);
    }
    if (options.imageUrl && i === 0) {
      const safeImg = sanitizeHttpUrl(options.imageUrl);
      if (safeImg) element.image_url = safeImg;
    }
    elements.push(element);
  }

  return {
    attachment: {
      type: 'template',
      payload: {
        template_type: 'generic',
        elements,
      },
    },
  };
};

/**
 * Build an official Meta Instagram Quick Replies message payload (max 13 buttons, text max 990 chars).
 */
const buildQuickRepliesMessage = (text, buttons, automationId) => {
  const cleanText = String(text || '').trim().slice(0, META_LIMITS.DM_TEXT_MAX);
  return {
    text: cleanText,
    quick_replies: buttons
      .slice(0, META_LIMITS.QUICK_REPLY_MAX)
      .map((btn) => toMetaQuickReply(btn, automationId)),
  };
};

/**
 * Choose the optimal official Meta interactive format for an Auto-DM without ever
 * simulating buttons using plain text URLs.
 */
const buildInteractiveDmPlan = (automation) => {
  const text = String(automation?.dmMessage || '').trim();
  const buttons = normalizeAutomationButtons(automation);
  const automationId = automation?._id ? String(automation._id) : 'preview';
  const preferred = automation?.templateType || 'auto';

  if (buttons.length === 0) {
    return {
      format: 'text',
      message: { text: text.slice(0, META_LIMITS.DM_TEXT_MAX) },
      buttons: [],
      fallbackFormat: null,
    };
  }

  const hasDirectUrlButton = buttons.some(
    (b) => URL_ACTION_TYPES.has(b.actionType) && b.url && !b.responseMessage
  );
  const allPostbackStyle = !hasDirectUrlButton;

  // Explicit quick_reply preference or >3 postback-only buttons
  if (
    preferred === 'quick_reply' ||
    (preferred === 'auto' && buttons.length > META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS && allPostbackStyle)
  ) {
    return {
      format: 'quick_reply',
      message: buildQuickRepliesMessage(text, buttons, automationId),
      buttons,
      fallbackFormat: buttons.length <= META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS ? 'button_template' : null,
      ...(buttons.length <= META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS
        ? { fallbackMessage: buildButtonTemplateMessage(text, buttons, automationId) }
        : {}),
    };
  }

  // Up to 3 buttons -> Official Button Template (supports real web_url + postback buttons)
  if (buttons.length <= META_LIMITS.BUTTON_TEMPLATE_MAX_BUTTONS) {
    return {
      format: 'button_template',
      message: buildButtonTemplateMessage(text, buttons, automationId),
      buttons,
      // Quick reply is a real interactive Meta fallback if Button Template is rejected on private reply
      fallbackFormat: 'quick_reply',
      fallbackMessage: buildQuickRepliesMessage(text, buttons, automationId),
    };
  }

  // >3 buttons containing at least one direct URL button -> Generic Template carousel
  return {
    format: 'generic_template',
    message: buildGenericTemplateMessage(text, buttons, automationId, {
      imageUrl: automation?.mediaThumbnail || '',
    }),
    buttons,
    fallbackFormat: 'quick_reply',
    fallbackMessage: buildQuickRepliesMessage(text, buttons, automationId),
  };
};

/**
 * Build the official Meta message sent when a user taps ONE specific interactive button.
 */
const buildButtonResponseMessage = (button) => {
  if (!button) return null;

  const responseText = String(button.responseMessage || '').trim();
  const safeUrl = sanitizeButtonUrl(button.url || '', button.actionType);
  const defaultLinkTitle = button.actionType === 'open_telegram'
    ? 'Open Telegram'
    : button.actionType === 'open_custom_link'
      ? 'Open Link'
      : 'Open Website';
  const urlTitle = truncateGraphemes(
    button.urlButtonTitle || button.title || defaultLinkTitle,
    META_LIMITS.BUTTON_TITLE_MAX
  );

  // If destination URL is present, send an official Button Template with a real web_url button
  if (safeUrl) {
    const promptText = (
      responseText ||
      (button.actionType === 'open_telegram'
        ? 'Tap the button below to join on Telegram.'
        : 'Tap the button below to open the link.')
    ).slice(0, META_LIMITS.BUTTON_TEMPLATE_TEXT_MAX);

    return {
      format: 'button_template',
      message: {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: promptText,
            buttons: [
              {
                type: 'web_url',
                url: safeUrl,
                title: urlTitle,
              },
            ],
          },
        },
      },
      fallbackText: `${promptText}\n\n${safeUrl}`.slice(0, META_LIMITS.DM_TEXT_MAX),
      hasUrlButton: true,
      url: safeUrl,
      responseText: promptText,
    };
  }

  // Pure text follow-up for send_message without link
  if (responseText) {
    return {
      format: 'text',
      message: { text: responseText.slice(0, META_LIMITS.DM_TEXT_MAX) },
      fallbackText: responseText.slice(0, META_LIMITS.DM_TEXT_MAX),
      hasUrlButton: false,
      url: '',
      responseText,
    };
  }

  return null;
};

/**
 * Strictly verify that Meta API actually confirmed delivery.
 * Never mark a DM as successful unless Meta returns a confirmation identifier.
 */
const isMetaDeliveryConfirmed = (responseData) => {
  if (!responseData || typeof responseData !== 'object') {
    return { confirmed: false, messageId: '', recipientId: '' };
  }
  if (responseData.error) {
    return { confirmed: false, messageId: '', recipientId: '' };
  }
  const messageId = String(responseData.message_id || responseData.id || '').trim();
  const recipientId = String(responseData.recipient_id || '').trim();
  return {
    confirmed: Boolean(messageId || recipientId),
    messageId,
    recipientId,
  };
};

module.exports = {
  META_LIMITS,
  VALID_ACTION_TYPES,
  URL_ACTION_TYPES,
  PAYLOAD_PREFIX,
  truncateGraphemes,
  sanitizeHttpUrl,
  sanitizeTelegramUrl,
  sanitizeButtonUrl,
  generateButtonId,
  encodeButtonPayload,
  decodeButtonPayload,
  normalizeAutomationButtons,
  validateAndNormalizeButtonsInput,
  toMetaTemplateButton,
  toMetaQuickReply,
  buildButtonTemplateMessage,
  buildGenericTemplateMessage,
  buildQuickRepliesMessage,
  buildInteractiveDmPlan,
  buildButtonResponseMessage,
  isMetaDeliveryConfirmed,
};
