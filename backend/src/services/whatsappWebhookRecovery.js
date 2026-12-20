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

const MAX_RECOVERY_ATTEMPTS = Number(process.env.WA_WEBHOOK_MAX_RECOVERY_ATTEMPTS) || 3;

/**
 * Some webhooks are acknowledged with 200 and logged, but processing returns
 * early (no matching account/organization, transient error, etc.).
 * Meta will not retry those, so the messages never reach the inbox.
 *
 * This recovery pass scans ONLY non-terminal (`PENDING` / `FAILED`) inbound
 * WhatsApp webhook logs within the lookback window, deduplicates message IDs
 * across logs, replays missing messages in persist-only mode, caps retries,
 * and transitions permanently unsupported or exhausted entries to terminal
 * statuses (`SKIPPED` / `DEAD_LETTER`) so infinite replay loops cannot occur.
 */
async function recoverMissingMessages({ lookbackDays = 7, limit = 50 } = {}) {
  if (isRunning) return { skipped: true, checked: 0, recovered: 0, deadLettered: 0, permanentlySkipped: 0 };
  isRunning = true;

  try {
    const accounts = await WhatsappAccount.find({ isActive: { $ne: false } })
      .select('phoneNumberId')
      .lean();
    const phoneIds = [...new Set(accounts.map((a) => a.phoneNumberId).filter(Boolean))];

    if (phoneIds.length === 0) {
      return { checked: 0, recovered: 0, deadLettered: 0, permanentlySkipped: 0 };
    }

    const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
    const logs = await WebhookLog.find({
      platform: 'whatsapp',
      status: { $in: ['PENDING', 'FAILED'] },
      createdAt: { $gte: since },
      'payload.entry.changes.value.metadata.phone_number_id': { $in: phoneIds },
      'payload.entry.changes.value.messages.0': { $exists: true },
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    if (logs.length === 0) {
      return { checked: 0, recovered: 0, deadLettered: 0, permanentlySkipped: 0 };
    }

    const webhookController = require('../controllers/webhookController');

    let checked = 0;
    let recovered = 0;
    let deadLettered = 0;
    let permanentlySkipped = 0;
    const seenMessageIds = new Set();

    for (const log of logs) {
      const ids = extractInboundMessageIds(log.payload);
      if (ids.length === 0) {
        await WebhookLog.updateOne(
          { _id: log._id },
          {
            $set: {
              status: 'SKIPPED',
              rejectionReason: 'NO_MESSAGE_IDS',
              processedAt: new Date(),
            },
          }
        ).catch(() => {});
        permanentlySkipped += 1;
        continue;
      }

      const uniqueIds = [...new Set(ids)];
      const existing = await Message.find({ waMessageId: { $in: uniqueIds } })
        .select('waMessageId')
        .lean();
      const existingIds = new Set(existing.map((m) => m.waMessageId));
      const missingIds = uniqueIds.filter((id) => !existingIds.has(id));

      checked += uniqueIds.length;

      if (missingIds.length === 0) {
        // Already persisted in Message collection — close this log cleanly
        await WebhookLog.updateOne(
          { _id: log._id },
          {
            $set: {
              status: 'PROCESSED',
              processedAt: new Date(),
              error: null,
              messageIds: uniqueIds,
            },
          }
        ).catch(() => {});
        continue;
      }

      // Deduplicate across multiple WebhookLog records containing the same wamid
      const alreadyHandledInPass = missingIds.every((id) => seenMessageIds.has(id));
      if (alreadyHandledInPass) {
        await WebhookLog.updateOne(
          { _id: log._id },
          {
            $set: {
              status: 'SKIPPED',
              rejectionReason: 'DUPLICATE_IN_RECOVERY_PASS',
              processedAt: new Date(),
              messageIds: uniqueIds,
            },
          }
        ).catch(() => {});
        permanentlySkipped += 1;
        continue;
      }
      missingIds.forEach((id) => seenMessageIds.add(id));

      // Enforce dead-letter retry limit
      const nextAttempts = (Number(log.recoveryAttempts) || 0) + 1;
      if (nextAttempts > MAX_RECOVERY_ATTEMPTS) {
        await WebhookLog.updateOne(
          { _id: log._id },
          {
            $set: {
              status: 'DEAD_LETTER',
              rejectionReason: 'MAX_RECOVERY_ATTEMPTS_EXCEEDED',
              lastRecoveryAt: new Date(),
              messageIds: uniqueIds,
            },
          }
        ).catch(() => {});
        deadLettered += 1;
        logger.warn('[WA_WEBHOOK_DEAD_LETTER] Exhausted recovery attempts for stored webhook payload', {
          service: 'whatsappWebhookRecovery',
          provider: 'whatsapp',
          webhookLogId: log._id,
          missingMessageIds: missingIds,
          recoveryAttempts: log.recoveryAttempts || 0,
        });
        continue;
      }

      try {
        const result = await webhookController.processWebhookPayload(log.payload, {
          skipAI: true,
          recovery: true,
          throwOnError: false,
        });

        const afterExisting = await Message.find({ waMessageId: { $in: missingIds } })
          .select('waMessageId')
          .lean();
        const afterExistingIds = new Set(afterExisting.map((m) => m.waMessageId));
        const actuallyRecoveredIds = missingIds.filter((id) => afterExistingIds.has(id));
        const stillMissingIds = missingIds.filter((id) => !afterExistingIds.has(id));

        const unsupportedOnly =
          stillMissingIds.length > 0 &&
          result &&
          Array.isArray(result.unsupportedIds) &&
          stillMissingIds.every((id) => result.unsupportedIds.includes(id));

        if (stillMissingIds.length === 0) {
          recovered += actuallyRecoveredIds.length;
          logger.info('[WA_WEBHOOK_RECOVERED] Replayed stored webhook payload into inbox', {
            service: 'whatsappWebhookRecovery',
            provider: 'whatsapp',
            webhookLogId: log._id,
            recoveredMessageIds: actuallyRecoveredIds,
            recoveryAttempts: nextAttempts,
          });

          await WebhookLog.updateOne(
            { _id: log._id },
            {
              $set: {
                status: 'PROCESSED',
                processedAt: new Date(),
                lastRecoveryAt: new Date(),
                recoveryAttempts: nextAttempts,
                error: null,
                rejectionReason: null,
                messageIds: uniqueIds,
              },
            }
          ).catch(() => {});
        } else if (unsupportedOnly) {
          permanentlySkipped += 1;
          logger.info('[WA_WEBHOOK_RECOVERY_SKIPPED] Stored webhook contains permanently unsupported message type(s)', {
            service: 'whatsappWebhookRecovery',
            provider: 'whatsapp',
            webhookLogId: log._id,
            unsupportedMessageIds: stillMissingIds,
            reason: 'UNSUPPORTED_TYPE',
          });

          await WebhookLog.updateOne(
            { _id: log._id },
            {
              $set: {
                status: 'SKIPPED',
                rejectionReason: 'UNSUPPORTED_TYPE',
                processedAt: new Date(),
                lastRecoveryAt: new Date(),
                recoveryAttempts: nextAttempts,
                messageIds: uniqueIds,
              },
            }
          ).catch(() => {});
        } else if (nextAttempts >= MAX_RECOVERY_ATTEMPTS) {
          deadLettered += 1;
          logger.warn('[WA_WEBHOOK_DEAD_LETTER] Moving unrecoverable webhook payload to dead-letter status', {
            service: 'whatsappWebhookRecovery',
            provider: 'whatsapp',
            webhookLogId: log._id,
            missingMessageIds: stillMissingIds,
            recoveryAttempts: nextAttempts,
          });

          await WebhookLog.updateOne(
            { _id: log._id },
            {
              $set: {
                status: 'DEAD_LETTER',
                rejectionReason: result?.lastRejectionReason || 'UNRECOVERABLE_AFTER_RETRIES',
                lastRecoveryAt: new Date(),
                recoveryAttempts: nextAttempts,
                messageIds: uniqueIds,
              },
            }
          ).catch(() => {});
        } else {
          await WebhookLog.updateOne(
            { _id: log._id },
            {
              $set: {
                status: 'FAILED',
                rejectionReason: result?.lastRejectionReason || 'NOT_PERSISTED_AFTER_REPLAY',
                lastRecoveryAt: new Date(),
                recoveryAttempts: nextAttempts,
                messageIds: uniqueIds,
              },
            }
          ).catch(() => {});
        }
      } catch (err) {
        const finalStatus = nextAttempts >= MAX_RECOVERY_ATTEMPTS ? 'DEAD_LETTER' : 'FAILED';
        if (finalStatus === 'DEAD_LETTER') deadLettered += 1;
        await WebhookLog.updateOne(
          { _id: log._id },
          {
            $set: {
              status: finalStatus,
              error: err.message,
              rejectionReason: finalStatus === 'DEAD_LETTER' ? 'MAX_RECOVERY_ATTEMPTS_EXCEEDED' : 'REPLAY_ERROR',
              lastRecoveryAt: new Date(),
              recoveryAttempts: nextAttempts,
              messageIds: uniqueIds,
            },
          }
        ).catch(() => {});
        logger.warn(`[WA_WEBHOOK_RECOVERY_FAILED] Could not replay webhook log ${log._id} (attempt ${nextAttempts}/${MAX_RECOVERY_ATTEMPTS}): ${err.message}`, {
          service: 'whatsappWebhookRecovery',
          provider: 'whatsapp',
          webhookLogId: log._id,
          status: finalStatus,
        });
      }
    }

    if (recovered > 0 || deadLettered > 0 || permanentlySkipped > 0) {
      logger.info(
        `[WA_WEBHOOK_RECOVERY] Checked ${checked} inbound message(s), recovered ${recovered}, skipped ${permanentlySkipped}, dead-lettered ${deadLettered}`,
        {
          service: 'whatsappWebhookRecovery',
          provider: 'whatsapp',
          checked,
          recovered,
          permanentlySkipped,
          deadLettered,
        }
      );
    }

    return { checked, recovered, deadLettered, permanentlySkipped };
  } catch (err) {
    logger.warn(`[WA_WEBHOOK_RECOVERY] Recovery pass failed: ${err.message}`);
    return { checked: 0, recovered: 0, deadLettered: 0, permanentlySkipped: 0, error: err.message };
  } finally {
    isRunning = false;
  }
}

module.exports = { recoverMissingMessages, MAX_RECOVERY_ATTEMPTS };
