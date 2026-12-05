const { Queue } = require('bullmq');
const { redis } = require('../config/redis');
const logger = require('../utils/logger');
const InstagramWebhookEvent = require('../models/InstagramWebhookEvent');

const IG_WEBHOOK_QUEUE_NAME = 'instagram-webhooks';

const instagramWebhookQueue = new Queue(IG_WEBHOOK_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 3000,
    },
    removeOnComplete: true, // we keep track of completion in MongoDB
    removeOnFail: 100, // keep the last 100 failed jobs for debugging in Redis, but we also save them in MongoDB
  }
});

// Prevent an unhandled Redis/BullMQ error from crashing the whole server
instagramWebhookQueue.on('error', (err) => {
  logger.error(`[BullMQ] Instagram webhook queue connection error: ${err.message}`, {
    service: 'bullmq',
    provider: 'redis',
    queueName: IG_WEBHOOK_QUEUE_NAME,
    stage: 'queue_connection',
  });
});

const enqueueInstagramWebhook = async (webhookEventId, metadata) => {
  const jobId = `ig-job-${webhookEventId}`;
  try {
    // If a previous job with this deterministic ID exhausted its retries, BullMQ
    // keeps it in the failed set; adding the same jobId then becomes a no-op and
    // the event never runs again. Remove failed/completed jobs before re-adding.
    const existingJob = await instagramWebhookQueue.getJob(jobId).catch(() => null);
    if (existingJob) {
      const state = await existingJob.getState().catch(() => null);
      if (state === 'failed' || state === 'completed') {
        await existingJob.remove().catch(() => {});
      }
    }

    await instagramWebhookQueue.add(
      `ig-webhook-${webhookEventId}`,
      {
        webhookEventId,
        organizationId: metadata.organizationId,
        instagramAccountId: metadata.instagramAccountId,
      },
      { jobId }
    );
  } catch (err) {
    logger.error(`[BullMQ] Failed to enqueue Instagram webhook event ${webhookEventId}: ${err.message}`);
    throw err;
  }
};

module.exports = {
  IG_WEBHOOK_QUEUE_NAME,
  instagramWebhookQueue,
  enqueueInstagramWebhook
};
