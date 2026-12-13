const cron = require('node-cron');
const WhatsappAccount = require('../models/WhatsappAccount');
const InstagramAccount = require('../models/InstagramAccount');
const { refreshAccountToken } = require('../services/instagramLoginAuthService');
const logger = require('../utils/logger');

const REFRESH_WINDOW_DAYS = 10;

/**
 * Proactively refresh Instagram Login 60-day long-lived tokens before expiration.
 * Only targets accounts with authMethod === 'instagram_login' so Facebook Page tokens
 * remain completely untouched.
 */
async function refreshExpiringInstagramLoginTokens() {
  logger.info('[CRON] Checking Instagram Login token expirations...');
  const summary = { checked: 0, refreshed: 0, expired: 0, failed: 0 };

  try {
    const threshold = new Date(Date.now() + REFRESH_WINDOW_DAYS * 24 * 60 * 60 * 1000);

    const accounts = await InstagramAccount.find({
      authMethod: 'instagram_login',
      isActive: true,
      status: { $ne: 'disconnected' },
      $or: [
        { tokenExpiry: { $lte: threshold } },
        { tokenExpiry: null },
      ],
    }).select('+instagramAccessToken');

    summary.checked = accounts.length;
    if (accounts.length === 0) {
      logger.info('[CRON] No Instagram Login tokens require refresh right now.');
      return summary;
    }

    for (const account of accounts) {
      try {
        const res = await refreshAccountToken(account, {
          force: false,
          refreshWindowDays: REFRESH_WINDOW_DAYS,
        });
        if (res.refreshed) summary.refreshed += 1;
        else if (res.expired) summary.expired += 1;
      } catch (err) {
        summary.failed += 1;
        logger.error(
          `[CRON] Failed to refresh Instagram Login token for @${account.igUsername || account.igAccountId}: ${err.message}`
        );
      }
    }

    logger.info('[CRON] Instagram Login token refresh completed', summary);
    return summary;
  } catch (err) {
    logger.error(`[CRON] Instagram Login token refresh sweep failed: ${err.message}`);
    return summary;
  }
}

// Run daily at 3:00 AM to keep 60-day Instagram Login tokens continuously fresh
cron.schedule('0 3 * * *', () => {
  refreshExpiringInstagramLoginTokens();
});

// Existing weekly WhatsApp token expiration check (Sunday at 2:00 AM)
cron.schedule('0 2 * * 0', async () => {
  logger.info('[CRON] Checking Meta token expirations');
  try {
    const threshold = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // Expires within 7 days
    
    const accounts = await WhatsappAccount.find({
      status: 'connected',
      tokenExpiresAt: { $lt: threshold }
    });

    // In a real scenario, you'd hit Facebook Graph API to swap for a new long-lived token
    logger.info(`[CRON] Found ${accounts.length} tokens nearing expiration.`);
  } catch (err) {
    logger.error(`[CRON] Token refresh failed: ${err.message}`);
  }
});

module.exports = {
  refreshExpiringInstagramLoginTokens,
};