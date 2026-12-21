const TelegramAccount = require('../../../models/TelegramAccount');
const Organization = require('../../../models/Organization');
const FormBotConfiguration = require('../models/FormBotConfiguration');
const { handleCallbackQuery, handleTextMessage } = require('../services/formBotEngine');
const { CALLBACK_PREFIX } = require('../utils/formBotConstants');
const { logFormBotActivity } = require('../services/formBotActivityService');
const logger = require('../../../utils/logger');

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Fast in-memory duplicate update guard (keeps Form Bot idempotent under retries)
const recentFormBotUpdates = new Map();
function hasRecentUpdate(key) {
  if (!key) return false;
  const now = Date.now();
  if (recentFormBotUpdates.size > 3000) {
    for (const [k, ts] of recentFormBotUpdates.entries()) {
      if (now - ts > 1800000) recentFormBotUpdates.delete(k);
    }
  }
  return recentFormBotUpdates.has(key);
}
function markRecentUpdate(key) {
  if (!key) return;
  recentFormBotUpdates.set(key, Date.now());
}

async function resolveTelegramAccount(botUsername) {
  let tgAccount = null;
  const cleanUsername = String(botUsername || '').trim().replace(/^@+/, '');
  if (cleanUsername) {
    const botRegex = new RegExp(`^${escapeRegex(cleanUsername)}$`, 'i');
    tgAccount = await TelegramAccount.findOne({
      botUsername: botRegex,
      status: 'connected',
      isActive: true,
    }).select('+botToken');
    if (!tgAccount) {
      tgAccount = await TelegramAccount.findOne({ botUsername: botRegex }).select('+botToken');
    }
  }
  if (!tgAccount) {
    tgAccount = await TelegramAccount.findOne({ status: 'connected', isActive: true }).select('+botToken');
  }
  return tgAccount;
}

/**
 * Safe dispatcher called from existing telegramWebhookController before normal processing.
 * Returns { handled: true } ONLY when the update belongs to Form Bot.
 * Normal messages and existing Bot Management commands return { handled: false } immediately.
 */
async function tryHandleUpdate(payload) {
  if (!payload || typeof payload !== 'object') return { handled: false };

  const isFormCallback =
    Boolean(payload.callback_query?.data) &&
    String(payload.callback_query.data).startsWith(CALLBACK_PREFIX);

  const hasMessage = Boolean(
    payload.message?.chat?.id && (payload.message?.from?.id || payload.message?.chat?.id)
  );

  // Fast exit: neither a Form Bot callback nor a Telegram message
  if (!isFormCallback && !hasMessage) {
    return { handled: false };
  }

  // Only reserve dedup slot AFTER confirming Form Bot actually claims the update
  const tgAccount = await resolveTelegramAccount(payload.botUsername);
  if (!tgAccount || !tgAccount.botToken) {
    return { handled: false };
  }

  const updateKey =
    payload.update_id !== undefined && payload.update_id !== null
      ? `u:${String(tgAccount._id)}:${payload.update_id}`
      : isFormCallback && payload.callback_query?.id
        ? `cq:${String(tgAccount._id)}:${payload.callback_query.id}`
        : hasMessage && payload.message?.message_id !== undefined
          ? `m:${String(tgAccount._id)}:${payload.message.chat.id}:${payload.message.message_id}`
          : '';

  const org = await Organization.findOne({
    _id: tgAccount.organization,
    isActive: { $ne: false },
  });
  if (!org) {
    return { handled: false };
  }

  const config = await FormBotConfiguration.findOne({ organization: tgAccount.organization });

  if (isFormCallback && (!config || !config.enabled)) {
    logger.info('[FormBot] Received callback while Form Bot is disabled', {
      botUsername: tgAccount.botUsername,
      hasConfig: Boolean(config),
    });
  }

  // Fast check: if this is a Form Bot callback or has an active session/command
  if (isFormCallback) {
    if (updateKey && hasRecentUpdate(updateKey)) {
      return { handled: true, duplicate: true };
    }
    try {
      const result = await handleCallbackQuery({ payload, tgAccount, config });
      if (result?.handled && updateKey) markRecentUpdate(updateKey);
      return result;
    } catch (err) {
      logger.error(`[FormBot] Callback handler failed: ${err.message}`);
      await logFormBotActivity({
        organization: tgAccount.organization,
        telegramAccount: tgAccount._id,
        action: 'webhook_error',
        message: `Callback error: ${err.message}`,
      });
      return { handled: true, error: true };
    }
  }

  if (updateKey && hasRecentUpdate(updateKey)) {
    return { handled: true, duplicate: true };
  }

  try {
    const result = await handleTextMessage({ payload, tgAccount, config });
    if (result?.handled && updateKey) {
      markRecentUpdate(updateKey);
    }
    return result || { handled: false };
  } catch (err) {
    logger.error(`[FormBot] Message handler failed: ${err.message}`);
    await logFormBotActivity({
      organization: tgAccount.organization,
      telegramAccount: tgAccount._id,
      action: 'webhook_error',
      message: `Message error: ${err.message}`,
    });
    return { handled: false };
  }
}

module.exports = { tryHandleUpdate };
