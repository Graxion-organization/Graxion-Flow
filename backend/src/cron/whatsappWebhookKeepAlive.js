const cron = require('node-cron');
const WhatsappAccount = require('../models/WhatsappAccount');
const WhatsAppService = require('../services/whatsappService');
const { safeDecrypt } = require('../utils/encryption');
const logger = require('../utils/logger');

/**
 * Re-subscribe every active WABA to this app.
 *
 * Meta silently stops delivering inbound webhooks when the app is no longer
 * subscribed to a WABA (token refresh, permission change, dashboard edit...).
 * Outbound sending keeps working in that state, which makes "messages don't
 * arrive in the inbox" very hard to diagnose. Re-subscribing is idempotent and
 * cheap, so we repair all accounts once on startup and then daily.
 */
async function keepAlive() {
  let accounts = [];
  try {
    accounts = await WhatsappAccount.find({
      isActive: true,
      status: { $ne: 'disconnected' },
    }).select('+accessToken');
  } catch (err) {
    logger.warn(`[WA_KEEPALIVE] Could not load WhatsApp accounts: ${err.message}`);
    return { checked: 0, repaired: 0, failed: 0 };
  }

  let repaired = 0;
  let failed = 0;

  for (const account of accounts) {
    if (!account.wabaId) continue;

    try {
      const token = safeDecrypt(account.accessToken);
      if (!token) {
        failed++;
        logger.warn(`[WA_KEEPALIVE] Account ${account._id} has no usable access token`);
        continue;
      }

      const service = new WhatsAppService(token, account.phoneNumberId);
      await service.subscribeApp(account.wabaId);
      repaired++;
    } catch (err) {
      failed++;
      logger.warn(`[WA_KEEPALIVE] Could not re-subscribe WABA ${account.wabaId} for account ${account._id}: ${err.message}`, {
        service: 'whatsappWebhookKeepAlive',
        provider: 'whatsapp',
        stage: 'keepalive_subscribe',
      });
    }
  }

  if (accounts.length > 0) {
    logger.info(`[WA_KEEPALIVE] Webhook subscription check complete: ${accounts.length} account(s), ${repaired} repaired, ${failed} failed`);
  }

  return { checked: accounts.length, repaired, failed };
}

// Daily at 02:30, plus once shortly after boot so a deploy repairs itself.
cron.schedule('30 2 * * *', () => {
  keepAlive().catch((err) => logger.error(`[WA_KEEPALIVE] Cron failed: ${err.message}`));
});

const startupTimer = setTimeout(() => {
  keepAlive().catch((err) => logger.error(`[WA_KEEPALIVE] Startup repair failed: ${err.message}`));
}, 45000);
if (typeof startupTimer.unref === 'function') startupTimer.unref();

module.exports = { keepAlive };
