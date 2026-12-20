const FormBotActivityLog = require('../models/FormBotActivityLog');
const logger = require('../../../utils/logger');

async function logFormBotActivity({
  organization,
  telegramAccount = null,
  formId = null,
  submissionId = null,
  actorUserId = null,
  telegramUserId = '',
  telegramUsername = '',
  action,
  message,
  metadata = {},
}) {
  if (!organization || !action || !message) return null;
  try {
    return await FormBotActivityLog.create({
      organization,
      telegramAccount,
      formId,
      submissionId,
      actorUserId,
      telegramUserId: String(telegramUserId || ''),
      telegramUsername: String(telegramUsername || ''),
      action: String(action).slice(0, 64),
      message: String(message).slice(0, 500),
      metadata: metadata && typeof metadata === 'object' ? metadata : {},
    });
  } catch (err) {
    logger.warn(`[FormBot] Failed to write activity log: ${err.message}`);
    return null;
  }
}

module.exports = { logFormBotActivity };
