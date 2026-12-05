const WhatsappAccount = require('../models/WhatsappAccount');
const WebhookLog = require('../models/WebhookLog');
const Message = require('../models/Message');
const logger = require('../utils/logger');

let isRunning = false;

function extractInboundMessageIds(payload) {
  const ids = [];
  for (const entry of payload?.entry || []) {
    for (const change of entry?.changes || []) {
      for (const message of change?.value?.messages || []) {
        if (message?.id) ids.push(message.id);
      }
    }
  }
  return ids;
}

/**
 * Some webhooks are acknowledged with 200 and logged, but processing returns
 * early (no matching account/organization, legacy conversation bug, etc.).
 * Meta will not retry those, so the messages never reach the inbox.
 *
 * This recovery pass scans recent inbound WhatsApp webhook payloads, finds the
 * ones whose message ID is missing from the Message collection, and replays
 * them in persist-only mode. It is idempotent and safe to run repeatedly:
 * existing messages are skipped, and no late AI replies are sent.
 */
async function recoverMissingMessages({ lookbackDays = 30, limit = 50 } = {}) {
  if (isRunning) return { skipped: true, checked: 0, recovered: 0 };
  isRunning = true;

  try {
    const accounts = await WhatsappAccount.find({ isActive: { $ne: false } })
      .select('phoneNumberId')
      .lean();
    const phoneIds = [...new Set(accounts.map((a) => a.phoneNumberId).filter(Boolean))];

    if (phoneIds.length === 0) {
      return { checked: 0, recovered: 0 };
    }

    const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
    const logs = await WebhookLog.find({
      platform: 'whatsapp',
      createdAt: { $gte: since },
      'payload.entry.changes.value.metadata.phone_number_id': { $in: phoneIds },
      'payload.entry.changes.value.messages.0': { $exists: true },
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    if (logs.length === 0) {
      return { checked: 0, recovered: 0 };
    }

    const webhookController = require('../controllers/webhookController');

    let checked = 0;
    let recovered = 0;
    const processedPayloads = new Set();

    for (const log of logs) {
      const payloadKey = log._id?.toString() || JSON.stringify(log.payload);
      if (processedPayloads.has(payloadKey)) continue;
      processedPayloads.add(payloadKey);

      const ids = extractInboundMessageIds(log.payload);
      if (ids.length === 0) continue;

      const existing = await Message.find({ waMessageId: { $in: ids } })
        .select('waMessageId')
        .lean();
      const existingIds = new Set(existing.map((m) => m.waMessageId));
      const missingIds = ids.filter((id) => !existingIds.has(id));

      checked += ids.length;
      if (missingIds.length === 0) continue;

      try {
        await webhookController.processWebhookPayload(log.payload, {
          skipAI: true,
          recovery: true,
          throwOnError: false,
        });
        recovered += missingIds.length;
        logger.info('[WA_WEBHOOK_RECOVERED] Replayed stored webhook payload', {
          webhookLogId: log._id,
          missingMessageIds: missingIds,
        });

        await WebhookLog.updateOne(
          { _id: log._id },
          { $set: { status: 'PROCESSED', processedAt: new Date(), error: null } }
        ).catch(() => {});
      } catch (err) {
        logger.warn(`[WA_WEBHOOK_RECOVERY_FAILED] Could not replay webhook log ${log._id}: ${err.message}`);
      }
    }

    if (recovered > 0) {
      logger.info(`[WA_WEBHOOK_RECOVERY] Checked ${checked} inbound message(s), recovered ${recovered}`);
    }

    return { checked, recovered };
  } catch (err) {
    logger.warn(`[WA_WEBHOOK_RECOVERY] Recovery pass failed: ${err.message}`);
    return { checked: 0, recovered: 0, error: err.message };
  } finally {
    isRunning = false;
  }
}

module.exports = { recoverMissingMessages };
