const axios = require('axios');
const PostAutomation = require('../models/PostAutomation');
const CommentDmLog = require('../models/CommentDmLog');
const InstagramAccount = require('../models/InstagramAccount');
const InstagramService = require('./instagramService');
const {
  resolveAccountCredentials,
  subscribeInstagramWebhooks,
} = require('./instagramLoginAuthService');
const logger = require('../utils/logger');
const { emitToUser } = require('../utils/socket');
const { getMetaApiVersion } = require('../utils/metaApi');

// In-memory lock to prevent webhook + live poller + manual sync from ever double-sending the same comment
const activeCommentLocks = new Set();
let livePollerTimer = null;
let isPollCycleRunning = false;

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

const composeDmBody = (automation) => {
  let msg = (automation?.dmMessage || '').trim();
  if (automation?.hasButton) {
    const extraParts = [];
    if (automation.buttonNextMessage && automation.buttonNextMessage.trim()) {
      extraParts.push(automation.buttonNextMessage.trim());
    }
    const safeLink = sanitizeHttpUrl(automation.buttonNextLink);
    if (safeLink) {
      const label = (automation.buttonText || 'Open Link').trim();
      extraParts.push(`${label}: ${safeLink}`);
    }
    if (extraParts.length > 0) {
      msg = `${msg}\n\n${extraParts.join('\n')}`;
    }
  }
  return msg;
};

const doesCommentMatchAutomation = (automation, commentText) => {
  if (!automation) return false;
  if (automation.triggerType === 'ALL_COMMENTS') return true;
  if (automation.triggerType === 'KEYWORD' && Array.isArray(automation.keywords) && automation.keywords.length > 0) {
    const lowerText = String(commentText || '').toLowerCase().trim();
    return automation.keywords.some((kw) => {
      const cleanKw = String(kw || '').toLowerCase().trim();
      return cleanKw && lowerText.includes(cleanKw);
    });
  }
  return false;
};

const ensurePageWebhookSubscribed = async (igAccount) => {
  if (!igAccount) return;
  const creds = resolveAccountCredentials(igAccount);
  if (!creds.accessToken) return;

  if (creds.authMethod === 'instagram_login') {
    await subscribeInstagramWebhooks(creds.igAccountId, creds.accessToken);
    return;
  }

  if (!igAccount.pageId) return;
  try {
    const apiVersion = getMetaApiVersion();
    await axios.post(`https://graph.facebook.com/${apiVersion}/${igAccount.pageId}/subscribed_apps`, null, {
      params: {
        subscribed_fields: 'messages,messaging_postbacks,feed',
        access_token: creds.accessToken,
      },
      timeout: 10000,
    });
  } catch (err) {
    logger.debug(`[CommentDmEngine] Webhook subscription check skipped for page ${igAccount.pageId}: ${err.response?.data?.error?.message || err.message}`);
  }
};

const emitCommentDmUpdate = (igAccount, logDoc) => {
  if (!igAccount?.user || !logDoc) return;
  try {
    emitToUser(
      igAccount.user.toString(),
      'comment_dm_updated',
      { log: logDoc, accountId: igAccount._id.toString() },
      igAccount.organization?.toString()
    );
  } catch (err) {
    logger.debug(`[CommentDmEngine] Socket emit skipped: ${err.message}`);
  }
};

const upsertCommentDmLog = async ({ igAccount, mediaId, commentId, commenterId, commenterUsername, commentText, fields }) => {
  const logDoc = await CommentDmLog.findOneAndUpdate(
    { organization: igAccount.organization, commentId },
    {
      $set: {
        platform: 'instagram',
        accountId: igAccount._id,
        mediaId: String(mediaId || 'unknown'),
        commenterId: String(commenterId || ''),
        commenterUsername: String(commenterUsername || 'instagram_user'),
        commentText: String(commentText || ''),
        ...fields,
      },
    },
    { upsert: true, new: true }
  ).lean();

  emitCommentDmUpdate(igAccount, logDoc);
  return logDoc;
};

/**
 * Process a single Instagram comment against a PostAutomation rule.
 * Safe against concurrent webhook + poller execution via activeCommentLocks & DB idempotency.
 */
async function processCommentForAutomation({
  igAccount,
  postAutomation,
  commentId,
  commenterId = '',
  commenterUsername = 'instagram_user',
  commentText = '',
  forceSend = false,
}) {
  if (!igAccount || !postAutomation || !commentId) {
    return { status: 'skipped' };
  }

  const lockKey = `${igAccount.organization}:${commentId}`;
  if (activeCommentLocks.has(lockKey)) {
    return { status: 'locked' };
  }
  activeCommentLocks.add(lockKey);

  try {
    const existingLog = await CommentDmLog.findOne({
      organization: igAccount.organization,
      commentId,
    }).lean();

    // Never double-send a DM that already succeeded
    if (existingLog && existingLog.dmStatus === 'success') {
      return { status: 'already_sent', log: existingLog };
    }

    if (!forceSend && !postAutomation.isActive) {
      const log = await upsertCommentDmLog({
        igAccount,
        mediaId: postAutomation.mediaId,
        commentId,
        commenterId,
        commenterUsername,
        commentText,
        fields: {
          automationId: postAutomation._id,
          mediaCaption: postAutomation.mediaCaption || '',
          mediaThumbnail: postAutomation.mediaThumbnail || '',
          dmStatus: 'not_started',
          commentReplyStatus: existingLog?.commentReplyStatus || 'not_started',
          reason: 'Automation is paused (not started)',
        },
      });
      return { status: 'not_started', log };
    }

    if (!forceSend && !doesCommentMatchAutomation(postAutomation, commentText)) {
      const log = await upsertCommentDmLog({
        igAccount,
        mediaId: postAutomation.mediaId,
        commentId,
        commenterId,
        commenterUsername,
        commentText,
        fields: {
          automationId: postAutomation._id,
          mediaCaption: postAutomation.mediaCaption || '',
          mediaThumbnail: postAutomation.mediaThumbnail || '',
          dmStatus: 'not_started',
          commentReplyStatus: existingLog?.commentReplyStatus || 'not_started',
          reason: `Comment did not match keywords (${(postAutomation.keywords || []).join(', ')})`,
        },
      });
      return { status: 'not_started', log };
    }

    const dmBody = composeDmBody(postAutomation);
    const igService = InstagramService.fromAccount(igAccount);

    let dmStatus = 'failed';
    let dmReason = 'No DM message configured';
    let commentReplyStatus = existingLog?.commentReplyStatus || 'not_started';
    const nextAttempts = (existingLog?.attempts || 0) + 1;

    if (dmBody) {
      try {
        await igService.sendPrivateReply(commentId, dmBody);
        dmStatus = 'success';
        dmReason = 'DM sent successfully';
      } catch (dmErr) {
        dmStatus = 'failed';
        dmReason = dmErr.response?.data?.error?.message || dmErr.message || 'Meta API failed to send DM';
        logger.error(`[CommentDmEngine] Private reply failed for comment ${commentId}: ${dmReason}`);
      }
    }

    if (postAutomation.commentReply && commentReplyStatus !== 'success') {
      try {
        await igService.replyToComment(igAccount.igAccountId, commentId, postAutomation.commentReply);
        commentReplyStatus = 'success';
      } catch (replyErr) {
        commentReplyStatus = 'failed';
        logger.error(`[CommentDmEngine] Public comment reply failed for comment ${commentId}: ${replyErr.message}`);
      }
    }

    const finalLog = await upsertCommentDmLog({
      igAccount,
      mediaId: postAutomation.mediaId,
      commentId,
      commenterId,
      commenterUsername,
      commentText,
      fields: {
        automationId: postAutomation._id,
        mediaCaption: postAutomation.mediaCaption || '',
        mediaThumbnail: postAutomation.mediaThumbnail || '',
        dmStatus,
        commentReplyStatus,
        reason: dmReason,
        dmMessageSent: dmStatus === 'success' ? dmBody : '',
        attempts: nextAttempts,
        lastAttemptAt: new Date(),
      },
    });

    return { status: dmStatus, log: finalLog };
  } finally {
    activeCommentLocks.delete(lockKey);
  }
}

/**
 * Sync recent Instagram comments for an active PostAutomation and immediately send DMs + replies
 * for any unanswered / not_started comments.
 */
async function syncAutomationComments(automation, { lookbackHours = 24, retryNotStarted = true } = {}) {
  const result = { processed: 0, sent: 0, failed: 0, skipped: 0 };
  if (!automation || !automation.isActive || automation.platform !== 'instagram') {
    return result;
  }

  const igAccount = await InstagramAccount.findOne({
    _id: automation.accountId,
    organization: automation.organization,
    isActive: true,
  }).select('+pageAccessToken +instagramAccessToken');

  const creds = resolveAccountCredentials(igAccount);
  if (!igAccount || !creds.accessToken) {
    return result;
  }

  const igService = InstagramService.fromAccount(igAccount);

  let comments = [];
  try {
    comments = (await igService.getMediaComments(automation.mediaId)) || [];
  } catch (err) {
    logger.warn(`[CommentDmEngine] Could not fetch comments for media ${automation.mediaId}: ${err.message}`);
    return result;
  }

  if (!Array.isArray(comments) || comments.length === 0) {
    return result;
  }

  const cutoffMs = Date.now() - lookbackHours * 60 * 60 * 1000;
  const ownUsername = String(igAccount.igUsername || '').toLowerCase();

  // Fetch existing logs for these comments in one query
  const commentIds = comments.map((c) => String(c.id)).filter(Boolean);
  const existingLogs = await CommentDmLog.find({
    organization: igAccount.organization,
    commentId: { $in: commentIds },
  }).lean();
  const logMap = new Map(existingLogs.map((l) => [String(l.commentId), l]));

  for (const comment of comments) {
    if (!comment?.id || !comment?.text) continue;
    const commentId = String(comment.id);
    const commenterUsername = comment.username || comment.from?.username || 'instagram_user';
    const commenterId = comment.from?.id || '';

    // Never reply to the business account's own comments
    if (ownUsername && String(commenterUsername).toLowerCase() === ownUsername) {
      result.skipped++;
      continue;
    }

    const existing = logMap.get(commentId);
    if (existing) {
      // Skip already succeeded or already failed (failed rows are retried manually by user)
      if (existing.dmStatus === 'success' || existing.dmStatus === 'failed') {
        result.skipped++;
        continue;
      }
      // If previously not_started (e.g. automation was paused), only process now if it matches!
      if (!retryNotStarted || !doesCommentMatchAutomation(automation, comment.text)) {
        result.skipped++;
        continue;
      }
    } else {
      // Skip comments older than lookback window so enabling on an old post doesn't spam ancient comments
      const commentTime = comment.timestamp ? new Date(comment.timestamp).getTime() : Date.now();
      if (!Number.isNaN(commentTime) && commentTime < cutoffMs) {
        result.skipped++;
        continue;
      }

      // Skip comments that already received a public reply from this account before tracking existed
      const replies = comment.replies?.data || [];
      const alreadyRepliedByOwner = ownUsername && replies.some(
        (r) => String(r.username || '').toLowerCase() === ownUsername
      );
      if (alreadyRepliedByOwner) {
        result.skipped++;
        continue;
      }
    }

    const outcome = await processCommentForAutomation({
      igAccount,
      postAutomation: automation,
      commentId,
      commenterId,
      commenterUsername,
      commentText: comment.text,
      forceSend: false,
    });

    result.processed++;
    if (outcome.status === 'success') result.sent++;
    else if (outcome.status === 'failed') result.failed++;
    else result.skipped++;
  }

  return result;
}

/**
 * Background live poller: checks all active Comment-to-DM posts every 20 seconds so even if Meta
 * delays or drops an Instagram comment webhook, comments still receive DMs + replies immediately.
 */
async function pollActiveCommentAutomations() {
  if (isPollCycleRunning) return;
  isPollCycleRunning = true;

  try {
    const activeAutomations = await PostAutomation.find({
      platform: 'instagram',
      isActive: true,
    })
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();

    if (activeAutomations.length === 0) return;

    for (const auto of activeAutomations) {
      try {
        await syncAutomationComments(auto, { lookbackHours: 24, retryNotStarted: true });
      } catch (autoErr) {
        logger.warn(`[CommentDmEngine] Poll error for automation ${auto._id}: ${autoErr.message}`);
      }
    }
  } catch (err) {
    logger.error(`[CommentDmEngine] Live poll cycle failed: ${err.message}`);
  } finally {
    isPollCycleRunning = false;
  }
}

function startCommentDmLiveEngine() {
  if (livePollerTimer) return;
  logger.info('[CommentDmEngine] Starting live Comment-to-DM sync engine (20s interval)...');

  // Initial warm-up 10 seconds after server start
  const startupTimer = setTimeout(() => {
    pollActiveCommentAutomations().catch(() => {});
  }, 10000);
  if (typeof startupTimer.unref === 'function') startupTimer.unref();

  livePollerTimer = setInterval(() => {
    pollActiveCommentAutomations().catch(() => {});
  }, 20000);
  if (typeof livePollerTimer.unref === 'function') livePollerTimer.unref();
}

module.exports = {
  composeDmBody,
  sanitizeHttpUrl,
  doesCommentMatchAutomation,
  ensurePageWebhookSubscribed,
  processCommentForAutomation,
  syncAutomationComments,
  pollActiveCommentAutomations,
  startCommentDmLiveEngine,
};
