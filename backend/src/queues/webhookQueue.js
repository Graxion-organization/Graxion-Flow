const { Queue, Worker } = require('bullmq');
const { redis, redisConfig } = require('../config/redis');
const logger = require('../utils/logger');
const WebhookLog = require('../models/WebhookLog');

const WEBHOOK_QUEUE_NAME = 'webhook-events';

const webhookQueue = new Queue(WEBHOOK_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 2000,
    },
    removeOnComplete: true,
    removeOnFail: 100,
  }
});

// BullMQ clients are EventEmitters: an unhandled 'error' event (flaky Redis,
// Upstash limits, DNS blip, ...) crashes the whole Node process. Without these
// handlers a single Redis error killed the server while the webhook had already
// been acknowledged to Meta, so the message was never processed.
webhookQueue.on('error', (err) => {
  logger.error(`[BullMQ] Webhook queue connection error: ${err.message}`, {
    service: 'bullmq',
    provider: 'redis',
    queueName: WEBHOOK_QUEUE_NAME,
    stage: 'queue_connection',
  });
});

const { isRedisReady } = require('../config/redis');

/**
 * We export a function that controllers can use to enqueue jobs.
 * If Redis/BullMQ is healthy, it enqueues to BullMQ.
 * If Redis is offline, disconnected, or queue times out, it FALLS BACK IMMEDIATELY
 * to async direct inline processing so that messages and AI replies are NEVER lost!
 */
const extractWebhookMeta = (platform, payload) => {
  const messageIds = [];
  if (Array.isArray(payload?.entry)) {
    for (const entry of payload.entry) {
      for (const change of entry?.changes || []) {
        for (const msg of change?.value?.messages || []) {
          if (msg?.id) messageIds.push(msg.id);
        }
      }
      for (const m of entry?.messaging || []) {
        if (m?.message?.mid) messageIds.push(m.message.mid);
      }
    }
  }
  const uniqueMessageIds = [...new Set(messageIds)];
  let webhookId;
  if (platform === 'telegram') {
    const botKey = String(payload?.botUsername || 'default').toLowerCase().replace(/[^a-z0-9_]/g, '') || 'default';
    if (payload?.update_id !== undefined && payload?.update_id !== null) {
      webhookId = `telegram-${botKey}-u${payload.update_id}`;
    } else if (payload?.callback_query?.id) {
      webhookId = `telegram-${botKey}-cq${payload.callback_query.id}`;
    } else if (payload?.message?.chat?.id && payload?.message?.message_id) {
      webhookId = `telegram-${botKey}-c${payload.message.chat.id}-m${payload.message.message_id}`;
    } else if (payload?.edited_message?.chat?.id && payload?.edited_message?.message_id) {
      webhookId = `telegram-${botKey}-ec${payload.edited_message.chat.id}-m${payload.edited_message.message_id}`;
    } else {
      webhookId = `telegram-${botKey}-evt-${Date.now()}`;
    }
  } else {
    const rawMsgId =
      (uniqueMessageIds.length > 0 ? uniqueMessageIds.join('_') : null) ||
      payload?.message?.message_id ||
      payload?.callback_query?.id ||
      payload?.update_id ||
      payload?.messageId;
    webhookId = rawMsgId
      ? `${platform}-${rawMsgId}`
      : `${platform}-${payload?.entry?.[0]?.id || 'evt'}-${Date.now()}`;
  }
  return { messageIds: uniqueMessageIds, webhookId };
};

const resolveTerminalStatus = (result) => {
  if (!result) return { status: 'PROCESSED', rejectionReason: null };
  if (result.total > 0 && result.persisted === 0 && result.duplicates === 0 && result.failed === 0 && result.skipped > 0) {
    return { status: 'SKIPPED', rejectionReason: result.lastRejectionReason || 'SKIPPED' };
  }
  if (result.failed > 0 && result.persisted === 0 && result.duplicates === 0) {
    return { status: 'FAILED', rejectionReason: result.lastRejectionReason || 'PROCESSING_FAILED' };
  }
  return { status: 'PROCESSED', rejectionReason: null };
};

const enqueueWebhook = async (platform, eventType, payload) => {
  let enqueued = false;
  const { messageIds, webhookId } = extractWebhookMeta(platform, payload);
  let webhookLogId = null;

  if (isRedisReady()) {
    try {
      const deterministicJobId = webhookId;

      // If a previous job with this deterministic ID is stuck in 'failed' state,
      // remove it first so duplicate webhook delivery can re-enqueue and resume incomplete processing
      const existingJob = await webhookQueue.getJob(deterministicJobId).catch(() => null);
      if (existingJob) {
        const state = await existingJob.getState().catch(() => null);
        if (state === 'failed') {
          await existingJob.remove().catch(() => {});
        }
      }

      // Create WebhookLog first so worker can update the exact document by _id
      const createdLog = await WebhookLog.create({
        platform,
        eventType,
        webhookId,
        messageIds,
        payload,
        status: 'PENDING',
      }).catch(() => null);
      webhookLogId = createdLog?._id ? String(createdLog._id) : null;

      const addPromise = webhookQueue.add(`${platform}-${eventType}`, {
        platform,
        eventType,
        payload,
        webhookId,
        webhookLogId,
      }, {
        jobId: deterministicJobId
      });

      // 2.5s timeout race so a lagging Redis never hangs the response
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('BullMQ queue timeout')), 2500)
      );

      await Promise.race([addPromise, timeoutPromise]);
      enqueued = true;

    } catch (err) {
      logger.warn(`[BullMQ] Enqueue skipped/failed (${err.message}). Processing inline immediately.`, {
        service: 'webhookQueue',
        provider: platform,
        webhookId,
      });
    }
  }

  // Fallback to inline processing if queue wasn't used or failed
  if (!enqueued) {
    logger.info(`[Webhook Inline] Processing ${platform} (${eventType}) directly inline`, {
      service: 'webhookQueue',
      provider: platform,
      webhookId,
    });
    setImmediate(async () => {
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const opts = {
            throwOnError: true,
            queueName: `${WEBHOOK_QUEUE_NAME}-inline`,
            retryAttempt: attempt
          };
          let result = null;
          if (platform === 'whatsapp') {
            const waController = require('../controllers/webhookController');
            result = await waController.processWebhookPayload(payload, opts);
          } else if (platform === 'instagram') {
            const igController = require('../controllers/instagramWebhookController');
            await igController.processWebhookPayload(payload, opts);
          } else if (platform === 'facebook') {
            const fbController = require('../controllers/facebookWebhookController');
            await fbController.processWebhookPayload(payload, opts);
          } else if (platform === 'telegram') {
            const tgController = require('../controllers/telegramWebhookController');
            await tgController.processWebhookPayload(payload, opts);
          }

          const { status, rejectionReason } = resolveTerminalStatus(result);
          if (webhookLogId) {
            await WebhookLog.updateOne(
              { _id: webhookLogId },
              { $set: { status, rejectionReason, processedAt: new Date(), error: null } }
            ).catch(() => {});
          } else {
            await WebhookLog.create({
              platform,
              eventType,
              webhookId,
              messageIds,
              payload,
              status,
              rejectionReason,
              processedAt: new Date(),
            }).catch(() => {});
          }
          break;
        } catch (inlineErr) {
          logger.error(`[Webhook Inline Error] Attempt ${attempt}/${maxAttempts} failed for ${platform} webhook: ${inlineErr.message}`, {
            service: 'webhookQueue',
            provider: platform,
            webhookId,
            queueName: `${WEBHOOK_QUEUE_NAME}-inline`,
            retryAttempt: attempt,
            stage: 'inline_webhook_worker'
          });
          if (attempt === maxAttempts) {
            if (webhookLogId) {
              await WebhookLog.updateOne(
                { _id: webhookLogId },
                { $set: { status: 'DEAD_LETTER', rejectionReason: 'MAX_INLINE_RETRIES_EXCEEDED', error: inlineErr.message } }
              ).catch(() => {});
            } else {
              await WebhookLog.create({
                platform,
                eventType,
                webhookId,
                messageIds,
                payload,
                status: 'DEAD_LETTER',
                rejectionReason: 'MAX_INLINE_RETRIES_EXCEEDED',
                error: inlineErr.message
              }).catch(() => {});
            }
          } else {
            await new Promise((r) => setTimeout(r, attempt * 1000));
          }
        }
      }
    });
  }
};

// Initialize the worker that actually processes the webhooks
const webhookWorker = new Worker(WEBHOOK_QUEUE_NAME, async (job) => {
  const { platform, eventType, payload, webhookLogId, webhookId } = job.data;
  const retryAttempt = (job.attemptsMade || 0) + 1;
  const maxAttempts = job.opts?.attempts || 3;

  logger.info(`[BullMQ] Processing webhook for ${platform} (${eventType}) [Job: ${job.id}, Attempt: ${retryAttempt}]`, {
    service: 'webhookQueue',
    provider: platform,
    webhookId: webhookId || job.id,
    jobId: job.id ? String(job.id) : undefined,
    retryAttempt,
  });

  try {
    const workerOptions = {
      throwOnError: true,
      jobId: job.id,
      queueName: WEBHOOK_QUEUE_NAME,
      retryAttempt
    };

    let result = null;
    // Import controllers dynamically to avoid circular dependencies
    if (platform === 'whatsapp') {
      const waController = require('../controllers/webhookController');
      result = await waController.processWebhookPayload(payload, workerOptions);
    } else if (platform === 'instagram') {
      const igController = require('../controllers/instagramWebhookController');
      await igController.processWebhookPayload(payload, workerOptions);
    } else if (platform === 'facebook') {
      const fbController = require('../controllers/facebookWebhookController');
      await fbController.processWebhookPayload(payload, workerOptions);
    } else if (platform === 'telegram') {
      const tgController = require('../controllers/telegramWebhookController');
      await tgController.processWebhookPayload(payload, workerOptions);
    }

    const { status, rejectionReason } = resolveTerminalStatus(result);
    const filter = webhookLogId
      ? { _id: webhookLogId }
      : { platform, eventType, 'payload.entry': payload.entry };

    await WebhookLog.updateOne(
      filter,
      { $set: { status, rejectionReason, processedAt: new Date(), error: null } }
    ).catch(() => {});

  } catch (err) {
    const isFinalAttempt = retryAttempt >= maxAttempts;
    logger.error(`[BullMQ] Webhook processing failed for ${platform}: ${err.message}`, {
      service: 'webhookQueue',
      provider: platform,
      webhookId: webhookId || job.id,
      queueName: WEBHOOK_QUEUE_NAME,
      jobId: job.id ? String(job.id) : undefined,
      retryAttempt,
      status: isFinalAttempt ? 'DEAD_LETTER' : 'FAILED',
      stage: 'worker_processing',
      stack: err.stack
    });

    const filter = webhookLogId
      ? { _id: webhookLogId }
      : { platform, eventType, 'payload.entry': payload.entry };

    await WebhookLog.updateOne(
      filter,
      {
        $set: {
          status: isFinalAttempt ? 'DEAD_LETTER' : 'FAILED',
          rejectionReason: isFinalAttempt ? 'MAX_QUEUE_RETRIES_EXCEEDED' : 'WORKER_ERROR',
          error: err.message,
        },
      }
    ).catch(() => {});
    throw err; // Trigger BullMQ retry
  }
}, {
  connection: redis,
  concurrency: 5, // Process 5 webhooks concurrently
  stalledInterval: 300000, // Reduced for Upstash limits
  metrics: { maxDataPoints: 0 }
});

webhookWorker.on('failed', (job, err) => {
  logger.error(`[BullMQ] Job ${job?.id} failed: ${err.message}`, {
    service: 'webhookQueue',
    provider: job?.data?.platform || 'internal',
    queueName: WEBHOOK_QUEUE_NAME,
    jobId: job?.id ? String(job.id) : undefined,
    retryAttempt: job?.attemptsMade || 1,
    stage: 'job_failed_event'
  });
});

webhookWorker.on('error', (err) => {
  logger.error(`[BullMQ] Webhook worker error: ${err.message}`, {
    service: 'bullmq',
    provider: 'redis',
    queueName: WEBHOOK_QUEUE_NAME,
    stage: 'worker_connection',
  });
});

const closeWebhookQueue = async () => {
  await Promise.allSettled([
    webhookWorker.close(),
    webhookQueue.close(),
  ]);
};

module.exports = {
  webhookQueue,
  webhookWorker,
  enqueueWebhook,
  closeWebhookQueue,
};
