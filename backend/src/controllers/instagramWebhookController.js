const crypto = require('crypto');
const InstagramAccount = require('../models/InstagramAccount');
const Organization = require('../models/Organization');
const InstagramWebhookEvent = require('../models/InstagramWebhookEvent');
const { enqueueInstagramWebhook } = require('../queues/instagramQueue');
const { decodeButtonPayload } = require('../utils/instagramDmHelper');
const logger = require('../utils/logger');
const { redis } = require('../config/redis');
const { resolveUserOrganization } = require('../utils/organizationResolver');

// GET - Meta Webhook Verification
exports.verifyWebhook = (req, res) => {
  const mode = req.query['hub.mode'] || req.query['hub_mode'];
  const token = req.query['hub.verify_token'] || req.query['hub_verify_token'];
  const challenge = req.query['hub.challenge'] || req.query['hub_challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === process.env.INSTAGRAM_VERIFY_TOKEN) {
      logger.info('[INSTAGRAM_WEBHOOK_VERIFIED] Instagram Webhook challenge verified successfully');
      return res.status(200).send(challenge);
    }
    logger.warn('[INSTAGRAM_WEBHOOK_VERIFY_FAILED] Instagram verification token mismatch');
    return res.status(403).send('Verification failed');
  }
  res.status(400).send('Bad request');
};

function normalizeInstagramChangeMessage(value) {
  const senderId = value?.from?.id || value?.sender?.id;
  const messageId = value?.message?.mid || value?.mid;
  const text = value?.message?.text || value?.text;
  const isEcho = value?.message?.is_echo || false;

  if (!senderId || !messageId || !text) return null;

  return {
    sender: { id: senderId },
    message: {
      mid: messageId,
      text,
      is_echo: isEcho,
    },
  };
}

const IN_MEMORY_DEDUP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const IN_MEMORY_DEDUP_MAX_SIZE = 5000;
const inMemoryDedupCache = new Map();

function claimInMemoryDedup(eventId) {
  const now = Date.now();
  const existingExp = inMemoryDedupCache.get(eventId);
  if (existingExp && existingExp > now) {
    return false;
  }
  if (inMemoryDedupCache.size >= IN_MEMORY_DEDUP_MAX_SIZE) {
    for (const [k, exp] of inMemoryDedupCache.entries()) {
      if (exp <= now || inMemoryDedupCache.size >= IN_MEMORY_DEDUP_MAX_SIZE) {
        inMemoryDedupCache.delete(k);
        if (inMemoryDedupCache.size < IN_MEMORY_DEDUP_MAX_SIZE * 0.8) break;
      }
    }
  }
  inMemoryDedupCache.set(eventId, now + IN_MEMORY_DEDUP_TTL_MS);
  return true;
}

async function persistAndEnqueueEvent(igAccount, eventType, eventId, senderId, payload, extras = {}) {
  try {
    if (!claimInMemoryDedup(eventId)) {
      logger.info(`[DEDUPLICATION_LOCAL_HIT] Duplicate Instagram event ${eventId} dropped by in-memory lock.`);
      return { deduplicated: true, layer: 'memory' };
    }

    try {
      const { isRedisReady } = require('../config/redis');
      if (isRedisReady() && typeof redis.set === 'function') {
        const isNew = await redis.set(`ig_dedup_${eventId}`, '1', 'EX', 3600, 'NX');
        if (!isNew) {
          logger.info(`[DEDUPLICATION_REDIS_HIT] Duplicate Instagram event ${eventId} dropped by Redis lock.`);
          return { deduplicated: true, layer: 'redis' };
        }
      }
    } catch (redisErr) {
      logger.warn(`[Webhook Controller] Redis dedup skipped/failed for ${eventId}: ${redisErr.message}`);
    }

    // Atomic insert guarded by unique index { provider: 1, eventId: 1 }.
    // Prevents dual-delivery race conditions (e.g., Facebook Page + Instagram Login webhook overlap)
    // even when Redis is offline or two deliveries arrive while status is still 'queued'.
    let event;
    try {
      event = await InstagramWebhookEvent.create({
        provider: 'instagram',
        eventId,
        eventType,
        organizationId: igAccount.organization,
        instagramAccountId: igAccount._id,
        senderId,
        payload,
        providerTimestamp: new Date(payload.timestamp || Date.now()),
        status: 'queued',
        ...extras,
      });
    } catch (createErr) {
      if (createErr && (createErr.code === 11000 || createErr.code === 11001)) {
        logger.info(`[DEDUPLICATION_DB_UNIQUE_HIT] Event ${eventId} already persisted in DB. Skipping duplicate.`);
        return { deduplicated: true, layer: 'db_unique' };
      }
      throw createErr;
    }

    if (eventType === 'comment' || eventType === 'postback' || eventType === 'quick_reply') {
      // Direct server processing without BullMQ latency for comments and interactive button taps.
      // Atomic DB claim ensures duplicate webhook deliveries never execute twice.
      const { processWebhookEvent } = require('../workers/instagramWebhookWorker');
      
      event.status = 'processing';
      event.processingStartedAt = new Date();
      event.attempts = (event.attempts || 0) + 1;
      await event.save();

      event.instagramAccountId = igAccount; 

      processWebhookEvent(event)
        .then(async () => {
          event.status = 'processed';
          event.processedAt = new Date();
          await event.save();
          logger.info(`[INSTAGRAM_INLINE_SUCCESS] ${eventType} event ${eventId} processed successfully.`);
        })
        .catch(async (err) => {
          logger.error(`[INSTAGRAM_INLINE_FAILED] ${eventType} event ${eventId} failed: ${err.message}`);
          try {
            event.status = 'queued';
            event.lastError = err.message;
            await event.save();
            await enqueueInstagramWebhook(event._id, {
              organizationId: igAccount.organization,
              instagramAccountId: igAccount._id,
            });
            logger.info(`[INSTAGRAM_INLINE_RETRY_ENQUEUED] Queued failed ${eventType} event ${eventId} to BullMQ for retry.`);
          } catch (retryErr) {
            logger.warn(`[INSTAGRAM_INLINE_RETRY_FAILED] Could not enqueue ${eventId} for retry (${retryErr.message}). Marking failed.`);
            event.status = 'failed';
            event.lastError = err.message;
            event.failedAt = new Date();
            await event.save().catch(() => {});
          }
        });
      
      return { deduplicated: false, eventId, eventType };
    }

    try {
      await enqueueInstagramWebhook(event._id, {
        organizationId: igAccount.organization,
        instagramAccountId: igAccount._id,
      });
      logger.info(`[BULLMQ_ENQUEUED] Enqueued Instagram event ${eventId} to BullMQ queue`);
    } catch (enqueueErr) {
      logger.warn(`[BULLMQ_ENQUEUE_FALLBACK] BullMQ enqueue failed for ${eventId} (${enqueueErr.message}). Processing inline immediately.`);
      setImmediate(async () => {
        try {
          const { processWebhookEvent } = require('../workers/instagramWebhookWorker');
          await processWebhookEvent(event);
          event.status = 'processed';
          event.processedAt = new Date();
          await event.save();
          logger.info(`[INSTAGRAM_INLINE_FALLBACK_SUCCESS] Event ${eventId} processed successfully inline.`);
        } catch (procErr) {
          logger.error(`[INSTAGRAM_INLINE_FALLBACK_FAILED] Event ${eventId} failed: ${procErr.message}`);
        }
      });
    }
    
  } catch (err) {
    logger.error(`[INSTAGRAM_PERSIST_ERROR] Failed to persist event ${eventId}: ${err.message}`);
    throw err;
  }
}

// Process raw webhook payload (called by receiveMessage and BullMQ worker)
exports.processWebhookPayload = async (body) => {
  if (!body || body.object !== 'instagram' || !Array.isArray(body.entry)) {
    logger.info('[INSTAGRAM_WEBHOOK_IGNORED] Non-Instagram payload object', { object: body?.object });
    return;
  }

  let successCount = 0;

  for (const entry of body.entry) {
    const igAccountId = entry.id;
    const changes = entry.changes;
    const messaging = entry.messaging;

    if (!igAccountId || igAccountId === '0') continue;

    // Match by igAccountId, Instagram Login user/app-scoped ID, OR connected Facebook Page ID
    const accountLookupQuery = {
      $or: [
        { igAccountId },
        { instagramUserId: igAccountId },
        { instagramAppScopedId: igAccountId },
        { pageId: igAccountId },
      ],
    };

    let igAccount = await InstagramAccount.findOne({
      ...accountLookupQuery,
      status: 'connected',
      isActive: true,
    }).select('+pageAccessToken +instagramAccessToken');

    if (!igAccount) {
      igAccount = await InstagramAccount.findOne(accountLookupQuery).select('+pageAccessToken +instagramAccessToken');
    }

    if (!igAccount) {
      logger.warn(`[ACCOUNT_NOT_FOUND] No matching Instagram account found for webhook entry ID: ${igAccountId}. Ignoring event to prevent cross-account routing.`);
      continue;
    }

    logger.info('[ACCOUNT_MATCHED] Instagram account matched', {
      accountId: igAccount._id,
      authMethod: igAccount.authMethod || 'facebook_page',
      igAccountId: igAccount.igAccountId,
      pageId: igAccount.pageId,
      organizationId: igAccount.organization,
    });

    // Legacy/multi-tenancy repair: an account without owner/organization used to
    // be skipped here, so its DMs never reached the inbox.
    if (!igAccount.user) {
      try {
        const currentOrg = igAccount.organization
          ? await Organization.findById(igAccount.organization).select('owner').lean()
          : null;
        const ownerId = currentOrg?.owner || (await resolveUserOrganization(igAccount.user));
        if (ownerId) {
          igAccount.user = ownerId;
          await InstagramAccount.updateOne({ _id: igAccount._id }, { $set: { user: ownerId, organization: igAccount.organization || undefined } });
          logger.info('[INSTAGRAM_ACCOUNT_OWNER_BACKFILLED] Backfilled missing account owner', {
            accountId: igAccount._id,
            userId: ownerId,
          });
        }
      } catch (ownerErr) {
        logger.warn(`[INSTAGRAM_ACCOUNT_OWNER_BACKFILL_FAILED] ${ownerErr.message}`);
      }
    }

    if (!igAccount.organization && igAccount.user) {
      const resolvedOrg = await resolveUserOrganization(igAccount.user);
      if (resolvedOrg) {
        igAccount.organization = resolvedOrg;
        await InstagramAccount.updateOne({ _id: igAccount._id }, { $set: { organization: resolvedOrg } });
      }
    }

    if (!igAccount.user || !igAccount.organization) {
      logger.error('[INSTAGRAM_ACCOUNT_MISSING_SCOPE] Instagram account has no user/organization; cannot persist conversation', {
        accountId: igAccount._id,
        igAccountId: igAccount.igAccountId,
      });
      continue;
    }

    const org = await Organization.findOne({ _id: igAccount.organization, isActive: { $ne: false } });
    if (!org) {
      logger.warn(`[ORGANIZATION_INACTIVE] Organization ${igAccount.organization} inactive. Skipping.`);
      continue;
    }

    if (messaging) {
      for (const event of messaging) {
        if (event.postback && event.postback.payload) {
          const senderId = event.sender?.id;
          const postbackPayload = String(event.postback.payload);
          const mid = event.postback.mid || '';
          const ts = event.timestamp || '';
          const hash = crypto
            .createHash('sha1')
            .update(`${igAccount._id}:${senderId}:${postbackPayload}:${mid || ts}`)
            .digest('hex')
            .slice(0, 16);
          const eventId = mid ? `ig_pb_${mid}` : `ig_pb_${hash}`;
          const decoded = decodeButtonPayload(postbackPayload);
          if (senderId) {
            await persistAndEnqueueEvent(igAccount, 'postback', eventId, senderId, event, {
              messageId: mid || undefined,
              postbackPayload,
              buttonId: decoded?.buttonId || undefined,
              automationId: decoded?.automationId && /^[a-f\d]{24}$/i.test(decoded.automationId)
                ? decoded.automationId
                : undefined,
            });
            successCount++;
          }
        } else if (event.message && event.message.quick_reply && event.message.quick_reply.payload && !event.message.is_echo) {
          const messageId = event.message.mid;
          const senderId = event.sender?.id;
          const qrPayload = String(event.message.quick_reply.payload);
          const decoded = decodeButtonPayload(qrPayload);
          if (senderId && messageId) {
            const eventType = decoded ? 'quick_reply' : 'message';
            const eventId = decoded ? `ig_qr_${messageId}` : `ig_msg_${messageId}`;
            await persistAndEnqueueEvent(igAccount, eventType, eventId, senderId, event, {
              messageId,
              postbackPayload: qrPayload,
              buttonId: decoded?.buttonId || undefined,
              automationId: decoded?.automationId && /^[a-f\d]{24}$/i.test(decoded.automationId)
                ? decoded.automationId
                : undefined,
            });
            successCount++;
          }
        } else if (event.message && !event.message.is_echo) {
          const messageId = event.message.mid;
          const senderId = event.sender?.id;
          if (messageId && senderId) {
            await persistAndEnqueueEvent(igAccount, 'message', `ig_msg_${messageId}`, senderId, event, { messageId });
            successCount++;
          }
        } else if (event.message_edit) {
          const messageId = event.message_edit.mid;
          const senderId = event.sender?.id || "unknown"; 
          if (messageId) {
            await persistAndEnqueueEvent(igAccount, 'message_edit', `ig_edit_${messageId}_${event.message_edit.num_edit || 0}`, senderId, event, { messageId });
            successCount++;
          }
        }
      }
    }

    if (changes) {
      for (const change of changes) {
        if (change.field === 'comments' && change.value) {
          const commentId = change.value.id;
          const commenterId = change.value.from?.id || change.value.from?.username || 'unknown';
          if (commentId) {
            await persistAndEnqueueEvent(igAccount, 'comment', `ig_cmt_${commentId}`, commenterId, change.value, { commentId });
            successCount++;
          }
        } else if (change.field === 'messages' && change.value) {
          const dmEvent = normalizeInstagramChangeMessage(change.value);
          if (dmEvent && !dmEvent.message.is_echo) {
            const messageId = dmEvent.message.mid;
            const senderId = dmEvent.sender.id;
            if (messageId && senderId) {
              await persistAndEnqueueEvent(igAccount, 'message', `ig_msg_${messageId}`, senderId, dmEvent, { messageId });
              successCount++;
            }
          }
        }
      }
    }
  }

  return successCount;
};

// POST - Receive incoming Instagram Webhooks
exports.receiveMessage = async (req, res) => {
  logger.info(`[INSTAGRAM_WEBHOOK_RECEIVED] Incoming Instagram webhook: ${req.method} ${req.originalUrl}`);

  try {
    await exports.processWebhookPayload(req.body);
    return res.status(200).send('EVENT_RECEIVED');
  } catch (err) {
    logger.error(`[INSTAGRAM_WEBHOOK_ERROR] Instagram webhook processing error: ${err.message}`, { stack: err.stack });
    if (err.name === 'MongoError' || err.name === 'MongooseError' || err.message.includes('Mongo')) {
      return res.status(500).send('DB_ERROR');
    }
    return res.status(200).send('EVENT_RECEIVED_WITH_ERRORS');
  }
};

exports.persistAndEnqueueEvent = persistAndEnqueueEvent;
