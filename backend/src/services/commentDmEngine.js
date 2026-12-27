const axios = require('axios');
const PostAutomation = require('../models/PostAutomation');
const CommentDmLog = require('../models/CommentDmLog');
const InstagramAccount = require('../models/InstagramAccount');
const InstagramActionLog = require('../models/InstagramActionLog');
const Conversation = require('../models/Conversation');
const InstagramService = require('./instagramService');
const {
  resolveAccountCredentials,
  subscribeInstagramWebhooks,
} = require('./instagramLoginAuthService');
const {
  sanitizeHttpUrl,
  normalizeAutomationButtons,
  buildInteractiveDmPlan,
  buildButtonResponseMessage,
  decodeButtonPayload,
  isMetaDeliveryConfirmed,
} = require('../utils/instagramDmHelper');
const logger = require('../utils/logger');
const { emitToUser } = require('../utils/socket');
const { getMetaApiVersion } = require('../utils/metaApi');

// In-memory lock (fast local guard) + atomic MongoDB lock (cross-process guard)
const activeCommentLocks = new Set();
const PROCESSING_LOCK_TTL_MS = 90 * 1000;
let livePollerTimer = null;
let isPollCycleRunning = false;
let lastDefaultDiscoveryAt = 0;
const FUTURE_REELS_MEDIA_ID = PostAutomation.FUTURE_REELS_MEDIA_ID || '__future_reels__';
const DEFAULT_DISCOVERY_INTERVAL_MS = 60 * 1000;

/**
 * Returns the initial DM message text WITHOUT merging button responses or links into plain text.
 * Interactive buttons are sent via official Meta templates by buildInteractiveDmPlan().
 */
const composeDmBody = (automation) => {
  return String(automation?.dmMessage || '').trim();
};

const recordInstagramAdminEvent = (message, metadata = {}, severity = 'INFO') => {
  try {
    if (typeof logger.recordAdminLog === 'function') {
      logger.recordAdminLog(message, {
        service: 'instagram',
        provider: 'meta',
        severity,
        ...metadata,
      }, severity);
    }
  } catch (err) {
    logger.debug(`[CommentDmEngine] Admin log write skipped: ${err.message}`);
  }
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const COMMENT_DM_USER_COOLDOWN_MS = (() => {
  const parsed = parseInt(process.env.COMMENT_DM_USER_COOLDOWN_MS, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10 * 60 * 1000; // 10 min default
})();

const doesCommentMatchAutomation = (automation, commentText) => {
  if (!automation) return false;
  if (automation.triggerType === 'ALL_COMMENTS') return true;
  if (automation.triggerType === 'KEYWORD' && Array.isArray(automation.keywords) && automation.keywords.length > 0) {
    const lowerText = String(commentText || '').toLowerCase().trim();
    if (!lowerText) return false;
    return automation.keywords.some((kw) => {
      const cleanKw = String(kw || '').toLowerCase().trim();
      if (!cleanKw) return false;
      // Use word boundaries for ASCII alphanumeric keywords so "hi" does not match "this" or "shirt"
      if (/^[a-z0-9\s]+$/i.test(cleanKw)) {
        const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(cleanKw)}(?:$|[^a-z0-9])`, 'i');
        return pattern.test(lowerText);
      }
      // Keep substring match for Unicode/Hindi/emoji keywords
      return lowerText.includes(cleanKw);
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

/**
 * Persist an outbound Instagram Auto-DM (initial private reply, retry, or test DM)
 * into the Inbox Conversation/Message collections and emit a live socket update.
 * Non-blocking: failures are logged and never interrupt DM sending or status logging.
 */
async function mirrorAutoDmToInbox({
  igAccount,
  recipientId,
  recipientName = '',
  content,
  messageId = '',
  deliveryFormat = 'text',
  buttons = [],
  automationId = null,
  commentId = '',
  isTest = false,
}) {
  if (!igAccount?.organization || !recipientId || !content) return null;

  const cleanRecipientId = String(recipientId).trim();
  const cleanContent = String(content).trim();
  if (!cleanRecipientId || !cleanContent) return null;

  try {
    let conversation = await Conversation.findOne({
      organization: igAccount.organization,
      platform: 'instagram',
      customerIgId: cleanRecipientId,
    }).sort({ createdAt: -1 });

    const cleanName = String(recipientName || '').trim();
    if (!conversation) {
      conversation = await Conversation.create({
        user: igAccount.user,
        organization: igAccount.organization,
        instagramAccount: igAccount._id,
        platform: 'instagram',
        customerIgId: cleanRecipientId,
        customerName: cleanName || cleanRecipientId,
        status: 'active',
        lastMessageAt: new Date(),
      });
    } else {
      let dirty = false;
      if (!conversation.instagramAccount && igAccount._id) {
        conversation.instagramAccount = igAccount._id;
        dirty = true;
      }
      // Avoid overwriting an existing real display name with a raw numeric ID
      if (
        cleanName &&
        cleanName !== cleanRecipientId &&
        (!conversation.customerName || conversation.customerName === cleanRecipientId)
      ) {
        conversation.customerName = cleanName;
        dirty = true;
      }
      if (dirty) {
        await conversation.save().catch(() => {});
      }
    }

    const isInteractive = Boolean(
      deliveryFormat && deliveryFormat !== 'text' && deliveryFormat !== 'text_fallback'
    );
    const normalizedBtns = Array.isArray(buttons)
      ? buttons
          .filter((b) => b && b.title)
          .map((b) => ({
            title: b.title,
            actionType: b.actionType,
            url: b.url || undefined,
          }))
      : [];

    const now = new Date();
    await conversation.addMessage({
      role: 'assistant',
      content: cleanContent,
      waMessageId: messageId ? String(messageId) : undefined,
      type: isInteractive ? 'interactive' : 'text',
      status: 'sent',
      media: {
        interactiveType: deliveryFormat || 'text',
        isAutoDm: true,
        isTest: Boolean(isTest),
        automationId: automationId ? String(automationId) : undefined,
        commentId: commentId ? String(commentId) : undefined,
        buttons: normalizedBtns,
      },
      timestamp: now,
    });

    // Keep totalMessages in sync alongside messageCount updated inside addMessage()
    const currentTotal = Number(conversation.totalMessages);
    conversation.totalMessages = (Number.isFinite(currentTotal) ? currentTotal : 0) + 1;
    conversation.lastMessageAt = now;
    await conversation.save().catch(() => {});

    const recentMessages = await conversation.getRecentMessages();
    if (igAccount.user) {
      emitToUser(
        igAccount.user.toString(),
        'conversation_updated',
        {
          conversationId: conversation._id,
          messages: recentMessages,
          platform: 'instagram',
          status: conversation.status,
          lastMessageAt: conversation.lastMessageAt,
          customerIgId: cleanRecipientId,
          customerName: conversation.customerName,
        },
        igAccount.organization?.toString()
      );
    }

    return conversation;
  } catch (err) {
    logger.debug(`[CommentDmEngine] Could not mirror Auto-DM to inbox: ${err.message}`);
    return null;
  }
}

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
 * Atomically claim a comment for sending so concurrent webhook + poller + retry
 * executions across one or more server instances can NEVER double-send the same DM.
 */
const claimCommentForSending = async ({ igAccount, postAutomation, commentId, commenterId, commenterUsername, commentText }) => {
  const now = new Date();
  const staleLockCutoff = new Date(Date.now() - PROCESSING_LOCK_TTL_MS);

  try {
    const claimed = await CommentDmLog.findOneAndUpdate(
      {
        organization: igAccount.organization,
        commentId,
        dmStatus: { $nin: ['success'] },
        $or: [
          { dmStatus: { $ne: 'processing' } },
          { processingLockAt: null },
          { processingLockAt: { $lte: staleLockCutoff } },
        ],
      },
      {
        $set: {
          platform: 'instagram',
          accountId: igAccount._id,
          automationId: postAutomation._id,
          mediaId: String(postAutomation.mediaId || 'unknown'),
          mediaCaption: postAutomation.mediaCaption || '',
          mediaThumbnail: postAutomation.mediaThumbnail || '',
          commenterId: String(commenterId || ''),
          commenterUsername: String(commenterUsername || 'instagram_user'),
          commentText: String(commentText || ''),
          dmStatus: 'processing',
          processingLockAt: now,
          lastAttemptAt: now,
        },
        $inc: { attempts: 1 },
      },
      { upsert: true, new: true }
    ).lean();

    return { acquired: true, log: claimed };
  } catch (err) {
    // Duplicate key error means another concurrent worker just inserted & claimed this comment
    if (err && (err.code === 11000 || err.code === 11001)) {
      return { acquired: false, log: null };
    }
    throw err;
  }
};

/**
 * Send an automation's initial DM using official Meta interactive formats (Button Template /
 * Generic Template / Quick Replies) with strict delivery confirmation & zero fake text buttons.
 */
async function sendAutomationInitialDm({ igService, igAccount, commentId, postAutomation }) {
  const plan = buildInteractiveDmPlan(postAutomation);
  const baseText = composeDmBody(postAutomation);
  const rejectedFormats = [];

  const sendResult = await igService.sendPrivateReply(
    commentId,
    plan.format === 'text' ? baseText : plan,
    {
      allowFallbackToPlainText: true,
      plainTextFallback: baseText,
      onMetaFormatRejected: (info) => {
        rejectedFormats.push(info);
        recordInstagramAdminEvent(
          `[Instagram Auto-DM] Meta rejected ${info.format} format for comment ${commentId}: ${info.errorMessage}`,
          {
            workspaceId: igAccount.organization,
            userId: igAccount.user,
            stage: 'auto_dm_template_rejected',
            errorCode: info.errorCode,
            statusCode: info.statusCode,
            responseBody: info.responseBody,
            commentId,
            automationId: postAutomation._id,
            format: info.format,
          },
          'WARNING'
        );
      },
    }
  );

  const confirmation = isMetaDeliveryConfirmed(sendResult);
  if (!confirmation.confirmed) {
    throw new Error('Meta API did not confirm DM delivery (missing message_id/recipient_id).');
  }

  return {
    sendResult,
    confirmation,
    deliveryFormat: sendResult.deliveryFormat || plan.format,
    fallbackUsed: Boolean(sendResult.fallbackUsed),
    buttonsSentCount: sendResult.deliveryFormat === 'text_fallback' ? 0 : plan.buttons.length,
    rejectedFormats,
  };
}

/**
 * Process a single Instagram comment against a PostAutomation rule.
 * Safe against concurrent webhook + poller + manual retry execution via local lock + atomic DB claim.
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
          processingLockAt: null,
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
          processingLockAt: null,
          commentReplyStatus: existingLog?.commentReplyStatus || 'not_started',
          reason: `Comment did not match keywords (${(postAutomation.keywords || []).join(', ')})`,
        },
      });
      return { status: 'not_started', log };
    }

    // Per-user cooldown prevents one commenter from triggering spam DMs/replies on the same automation
    if (!forceSend && COMMENT_DM_USER_COOLDOWN_MS > 0) {
      const userFilter = commenterId
        ? { commenterId: String(commenterId) }
        : commenterUsername && commenterUsername !== 'instagram_user'
          ? { commenterUsername: String(commenterUsername) }
          : null;

      if (userFilter) {
        const cooldownCutoff = new Date(Date.now() - COMMENT_DM_USER_COOLDOWN_MS);
        const recentSent = await CommentDmLog.findOne({
          organization: igAccount.organization,
          automationId: postAutomation._id,
          commentId: { $ne: commentId },
          dmStatus: 'success',
          lastAttemptAt: { $gte: cooldownCutoff },
          ...userFilter,
        }).select('_id').lean();

        if (recentSent) {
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
              processingLockAt: null,
              commentReplyStatus: existingLog?.commentReplyStatus || 'not_started',
              reason: `Skipped due to per-user cooldown (${Math.round(COMMENT_DM_USER_COOLDOWN_MS / 60000)}m)`,
            },
          });
          return { status: 'cooldown', log };
        }
      }
    }

    // Atomic DB claim prevents duplicate DMs across concurrent webhook/poller/process invocations
    const claim = await claimCommentForSending({
      igAccount,
      postAutomation,
      commentId,
      commenterId,
      commenterUsername,
      commentText,
    });
    if (!claim.acquired) {
      return { status: 'locked' };
    }

    const dmBody = composeDmBody(postAutomation);
    const igService = InstagramService.fromAccount(igAccount);

    let dmStatus = 'failed';
    let dmReason = 'No DM message configured';
    let metaMessageId = '';
    let deliveryFormat = '';
    let buttonsSentCount = 0;
    let resolvedCommenterId = String(commenterId || '');
    let commentReplyStatus = existingLog?.commentReplyStatus || 'not_started';

    if (dmBody) {
      try {
        const outcome = await sendAutomationInitialDm({
          igService,
          igAccount,
          commentId,
          postAutomation,
        });
        dmStatus = 'success';
        metaMessageId = outcome.confirmation.messageId;
        deliveryFormat = outcome.deliveryFormat;
        buttonsSentCount = outcome.buttonsSentCount;
        if (!resolvedCommenterId && outcome.confirmation.recipientId) {
          resolvedCommenterId = String(outcome.confirmation.recipientId);
        }
        dmReason = outcome.fallbackUsed
          ? `DM sent via ${outcome.deliveryFormat} fallback`
          : `DM sent successfully (${outcome.deliveryFormat})`;

        await mirrorAutoDmToInbox({
          igAccount,
          recipientId: outcome.confirmation.recipientId || resolvedCommenterId,
          recipientName: commenterUsername,
          content: dmBody,
          messageId: outcome.confirmation.messageId,
          deliveryFormat: outcome.deliveryFormat,
          buttons: normalizeAutomationButtons(postAutomation),
          automationId: postAutomation._id,
          commentId,
          isTest: false,
        });
      } catch (dmErr) {
        dmStatus = 'failed';
        const metaErr = dmErr.response?.data?.error;
        dmReason = InstagramService.formatPrivateReplyError(dmErr, igAccount.authMethod);
        logger.error(`[CommentDmEngine] Private reply failed for comment ${commentId}: ${dmReason}`, {
          service: 'instagram',
          provider: 'meta',
          stage: 'comment_dm_send',
          workspaceId: igAccount.organization,
          userId: igAccount.user,
          authMethod: igAccount.authMethod || 'facebook_page',
          pageId: igAccount.pageId || null,
          errorCode: metaErr?.code,
          statusCode: dmErr.response?.status,
          responseBody: dmErr.response?.data,
          commentId,
          automationId: postAutomation._id,
        });
      }
    }

    if (postAutomation.commentReply && commentReplyStatus !== 'success') {
      try {
        await igService.replyToComment(igAccount.igAccountId, commentId, postAutomation.commentReply);
        commentReplyStatus = 'success';
      } catch (replyErr) {
        commentReplyStatus = 'failed';
        logger.error(`[CommentDmEngine] Public comment reply failed for comment ${commentId}: ${replyErr.message}`, {
          service: 'instagram',
          provider: 'meta',
          stage: 'comment_public_reply',
          workspaceId: igAccount.organization,
          userId: igAccount.user,
          commentId,
          automationId: postAutomation._id,
        });
      }
    }

    const finalLog = await upsertCommentDmLog({
      igAccount,
      mediaId: postAutomation.mediaId,
      commentId,
      commenterId: resolvedCommenterId,
      commenterUsername,
      commentText,
      fields: {
        automationId: postAutomation._id,
        mediaCaption: postAutomation.mediaCaption || '',
        mediaThumbnail: postAutomation.mediaThumbnail || '',
        dmStatus,
        processingLockAt: null,
        commentReplyStatus,
        reason: dmReason,
        dmMessageSent: dmStatus === 'success' ? dmBody : '',
        metaMessageId,
        deliveryFormat,
        buttonsSentCount,
        lastAttemptAt: new Date(),
      },
    });

    return { status: dmStatus, log: finalLog };
  } finally {
    activeCommentLocks.delete(lockKey);
  }
}

/**
 * Handle a single Instagram interactive button tap (postback or quick_reply).
 * Executes ONLY the clicked button's configured action, with strict idempotency & admin logging.
 */
async function handleInstagramButtonInteraction({
  event,
  igAccount,
  senderId,
  payloadString,
  eventType = 'postback',
}) {
  const decoded = decodeButtonPayload(payloadString);
  if (!decoded) {
    logger.info(`[CommentDmEngine] Ignoring unrecognized IG button payload format (event=${event?.eventId || 'unknown'}).`);
    return { handled: false, reason: 'unrecognized_payload' };
  }

  const { automationId, buttonId } = decoded;
  if (!senderId || !igAccount) {
    return { handled: false, reason: 'missing_sender_or_account' };
  }

  const automation = await PostAutomation.findOne({
    _id: automationId,
    organization: igAccount.organization,
    accountId: igAccount._id,
  }).lean();

  if (!automation) {
    logger.warn(`[CommentDmEngine] Button click for missing/unauthorized automation ${automationId}`);
    recordInstagramAdminEvent(
      `[Instagram Button] Automation ${automationId} not found for button ${buttonId}`,
      {
        workspaceId: igAccount.organization,
        userId: igAccount.user,
        stage: 'button_interaction',
        buttonId,
        automationId,
        eventType,
        senderId,
      },
      'WARNING'
    );
    return { handled: false, reason: 'automation_not_found' };
  }

  const buttons = normalizeAutomationButtons(automation);
  const button = buttons.find((b) => b.buttonId === buttonId);
  if (!button) {
    logger.warn(`[CommentDmEngine] Button ${buttonId} not found in automation ${automationId}`);
    recordInstagramAdminEvent(
      `[Instagram Button] Button ${buttonId} not found in automation ${automationId}`,
      {
        workspaceId: igAccount.organization,
        userId: igAccount.user,
        stage: 'button_interaction',
        buttonId,
        automationId,
        eventType,
        senderId,
      },
      'WARNING'
    );
    return { handled: false, reason: 'button_not_found' };
  }

  const actionId = `ig_action_btn_${event?.eventId || `${senderId}_${Date.now()}`}_${buttonId}`;
  const existingAction = await InstagramActionLog.findOne({ actionId }).lean();
  if (existingAction && existingAction.status === 'success') {
    logger.info(`[CommentDmEngine] Duplicate button action ${actionId} already completed. Skipping.`);
    return { handled: true, deduplicated: true, buttonId, automationId };
  }

  const responsePlan = buildButtonResponseMessage(button);
  if (!responsePlan) {
    logger.warn(`[CommentDmEngine] Button ${button.title} (${buttonId}) has no response or URL configured.`);
    return { handled: true, status: 'no_action_configured', buttonId, automationId };
  }

  // Claim action atomically in InstagramActionLog
  try {
    await InstagramActionLog.findOneAndUpdate(
      { actionId },
      {
        $set: {
          webhookEventId: event?._id || null,
          instagramAccountId: igAccount._id,
          actionType: `button_${button.actionType}`,
          recipientId: senderId,
          payload: { automationId, buttonId, buttonTitle: button.title, eventType },
          status: 'pending',
          createdAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );
  } catch (claimErr) {
    if (claimErr && (claimErr.code === 11000 || claimErr.code === 11001)) {
      return { handled: true, deduplicated: true, buttonId, automationId };
    }
    throw claimErr;
  }

  const igService = InstagramService.fromAccount(igAccount);
  let sendResult = null;
  let metaMessageId = '';
  let deliveryFormat = responsePlan.format;
  let status = 'failed';
  let errorMessage = '';

  try {
    sendResult = await igService.sendButtonResponse(senderId, responsePlan, {
      allowFallbackToPlainText: false, // keep official web_url button integrity
      onMetaFormatRejected: (info) => {
        recordInstagramAdminEvent(
          `[Instagram Button] Meta rejected ${info.format} for button "${button.title}": ${info.errorMessage}`,
          {
            workspaceId: igAccount.organization,
            userId: igAccount.user,
            stage: 'button_template_rejected',
            errorCode: info.errorCode,
            statusCode: info.statusCode,
            responseBody: info.responseBody,
            automationId,
            buttonId,
            senderId,
          },
          'ERROR'
        );
      },
    });
    const confirmation = isMetaDeliveryConfirmed(sendResult);
    if (!confirmation.confirmed) {
      throw new Error('Meta API did not confirm button response delivery.');
    }
    status = 'success';
    metaMessageId = confirmation.messageId;
    deliveryFormat = sendResult.deliveryFormat || responsePlan.format;
  } catch (err) {
    status = 'failed';
    const metaErr = err.response?.data?.error;
    errorMessage = metaErr?.message || err.message || 'Meta API failed to send button response';
    logger.error(`[CommentDmEngine] Button response failed for "${button.title}" (${buttonId}): ${errorMessage}`, {
      service: 'instagram',
      provider: 'meta',
      stage: 'button_response_send',
      workspaceId: igAccount.organization,
      userId: igAccount.user,
      errorCode: metaErr?.code,
      statusCode: err.response?.status,
      responseBody: err.response?.data,
      automationId,
      buttonId,
      senderId,
    });
  }

  await InstagramActionLog.updateOne(
    { actionId },
    {
      $set: {
        status,
        response: status === 'success'
          ? { message_id: metaMessageId, deliveryFormat, confirmed: true }
          : { error: errorMessage },
        completedAt: new Date(),
      },
    }
  );

  // Admin audit log for button interaction event
  recordInstagramAdminEvent(
    `[Instagram Button Click] "${button.title}" (${button.actionType}) -> ${status}`,
    {
      workspaceId: igAccount.organization,
      userId: igAccount.user,
      stage: 'button_interaction',
      automationId,
      buttonId,
      buttonTitle: button.title,
      actionType: button.actionType,
      eventType,
      deliveryFormat,
      metaMessageId,
      status,
      senderId,
      ...(errorMessage ? { errorMessage } : {}),
    },
    status === 'success' ? 'INFO' : 'ERROR'
  );

  // Increment click count on PostAutomation button subdoc
  if (status === 'success') {
    PostAutomation.updateOne(
      { _id: automation._id, 'buttons.buttonId': buttonId },
      { $inc: { 'buttons.$.clickCount': 1 } }
    ).catch((incErr) => {
      logger.debug(`[CommentDmEngine] Could not increment clickCount: ${incErr.message}`);
    });
  }

  // Record click inside matching CommentDmLog if this user came from a comment-to-DM
  try {
    const matchedLog = await CommentDmLog.findOne({
      organization: igAccount.organization,
      accountId: igAccount._id,
      automationId: automation._id,
      commenterId: String(senderId),
    }).sort({ createdAt: -1 });

    if (matchedLog) {
      const clickEventId = String(event?.eventId || actionId);
      const alreadyLogged = (matchedLog.buttonClicks || []).some((c) => c.eventId === clickEventId);
      if (!alreadyLogged) {
        matchedLog.buttonClicks.push({
          buttonId,
          buttonTitle: button.title,
          actionType: button.actionType,
          eventId: clickEventId,
          clickedAt: new Date(),
          responseStatus: status,
          metaMessageId,
        });
        await matchedLog.save();
        emitCommentDmUpdate(igAccount, matchedLog.toObject());
      }
    }
  } catch (logErr) {
    logger.debug(`[CommentDmEngine] Could not append buttonClick to CommentDmLog: ${logErr.message}`);
  }

  // Mirror the button interaction + response into the Inbox conversation
  try {
    let conversation = await Conversation.findOne({
      organization: igAccount.organization,
      platform: 'instagram',
      customerIgId: String(senderId),
    }).sort({ createdAt: -1 });

    if (!conversation) {
      conversation = await Conversation.create({
        user: igAccount.user,
        organization: igAccount.organization,
        instagramAccount: igAccount._id,
        platform: 'instagram',
        customerIgId: String(senderId),
        customerName: String(senderId),
        status: 'active',
        lastMessageAt: event?.providerTimestamp || new Date(),
      });
    }

    await conversation.addMessage({
      role: 'user',
      content: button.title,
      waMessageId: event?.messageId || event?.eventId || undefined,
      type: eventType === 'quick_reply' ? 'button' : 'interactive',
      media: {
        interactiveType: eventType,
        buttonId,
        buttonTitle: button.title,
        actionType: button.actionType,
        automationId: String(automation._id),
      },
      timestamp: event?.providerTimestamp || new Date(),
    });

    if (status === 'success') {
      await conversation.addMessage({
        role: 'assistant',
        content: responsePlan.responseText || button.title,
        waMessageId: metaMessageId || `ig_btn_resp_${actionId}`,
        type: responsePlan.hasUrlButton ? 'interactive' : 'text',
        status: 'sent',
        media: responsePlan.hasUrlButton
          ? {
              interactiveType: 'button_template',
              buttonId,
              url: responsePlan.url,
              buttonTitle: button.urlButtonTitle || button.title,
            }
          : undefined,
        timestamp: new Date(),
      });
    }

    const recentMessages = await conversation.getRecentMessages();
    if (igAccount.user) {
      emitToUser(
        igAccount.user.toString(),
        'conversation_updated',
        {
          conversationId: conversation._id,
          messages: recentMessages,
          platform: 'instagram',
          customerIgId: String(senderId),
          customerName: conversation.customerName,
        },
        igAccount.organization?.toString()
      );
    }
  } catch (convErr) {
    logger.debug(`[CommentDmEngine] Could not record button click in conversation: ${convErr.message}`);
  }

  return {
    handled: true,
    status,
    buttonId,
    buttonTitle: button.title,
    actionType: button.actionType,
    automationId: String(automation._id),
    deliveryFormat,
    metaMessageId,
    ...(errorMessage ? { error: errorMessage } : {}),
  };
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
      // Skip already succeeded, actively processing, or already failed (failed rows are retried manually by user)
      if (existing.dmStatus === 'success' || existing.dmStatus === 'failed' || existing.dmStatus === 'processing') {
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
 * Checks whether an Instagram media item qualifies for an active "Next Reels" default rule.
 * Enforces activatedAt timestamp guard so older posts never get accidental auto-DMs.
 */
function isMediaEligibleForDefaultRule(defaultRule, mediaDetails) {
  if (!defaultRule || !defaultRule.isActive) return false;
  if (defaultRule.scope !== 'future_reels' && defaultRule.mediaId !== FUTURE_REELS_MEDIA_ID) return false;

  const productType = String(mediaDetails?.media_product_type || '').toUpperCase();
  const mediaType = String(mediaDetails?.media_type || '').toUpperCase();

  // Never auto-attach to ephemeral Stories
  if (productType === 'STORY') return false;

  if (defaultRule.applyToMediaTypes !== 'ALL') {
    const isReelOrVideo = productType === 'REELS' || mediaType === 'VIDEO';
    if (!isReelOrVideo) return false;
  }

  if (defaultRule.activatedAt) {
    if (!mediaDetails?.timestamp) return false;
    const postedMs = new Date(mediaDetails.timestamp).getTime();
    const activatedMs = new Date(defaultRule.activatedAt).getTime();
    // 60s cushion for minor clock skew between Instagram API and server clock
    if (!Number.isFinite(postedMs) || postedMs < activatedMs - 60000) return false;
  }

  return true;
}

/**
 * Returns the exact post-specific rule for mediaId, or auto-attaches the account's active
 * "Next Reels" default rule if the media qualifies (published after activation).
 * Priority: Post-specific/custom rule > Future-reels default rule > null.
 */
async function resolveOrAttachAutomationForMedia({ igAccount, mediaId, mediaDetails = null, igService = null }) {
  if (!igAccount || !mediaId) return null;
  const cleanMediaId = String(mediaId).trim();
  if (!cleanMediaId || cleanMediaId === FUTURE_REELS_MEDIA_ID) return null;

  const existing = await PostAutomation.findOne({
    organization: igAccount.organization,
    platform: 'instagram',
    accountId: igAccount._id,
    mediaId: cleanMediaId,
    scope: { $ne: 'future_reels' },
  });
  if (existing) return existing;

  const defaultRule = await PostAutomation.findOne({
    organization: igAccount.organization,
    platform: 'instagram',
    accountId: igAccount._id,
    scope: 'future_reels',
    isActive: true,
  }).lean();
  if (!defaultRule) return null;

  let resolvedDetails = mediaDetails;
  if (!resolvedDetails && igService && typeof igService.getMediaDetails === 'function') {
    resolvedDetails = await igService.getMediaDetails(cleanMediaId);
  }
  if (!isMediaEligibleForDefaultRule(defaultRule, resolvedDetails)) {
    return null;
  }

  const freshButtons = (Array.isArray(defaultRule.buttons) ? defaultRule.buttons : []).map((b, idx) => ({
    buttonId: b.buttonId,
    title: b.title,
    actionType: b.actionType,
    responseMessage: b.responseMessage || '',
    url: b.url || '',
    urlButtonTitle: b.urlButtonTitle || '',
    order: idx,
    clickCount: 0,
  }));

  const safeThumb = sanitizeHttpUrl(resolvedDetails?.thumbnail_url || resolvedDetails?.media_url || '');
  const caption = typeof resolvedDetails?.caption === 'string'
    ? resolvedDetails.caption.trim().slice(0, 300)
    : '';
  const mType = String(resolvedDetails?.media_product_type || resolvedDetails?.media_type || 'REELS').slice(0, 40);

  const rawResult = await PostAutomation.findOneAndUpdate(
    {
      organization: igAccount.organization,
      platform: 'instagram',
      accountId: igAccount._id,
      mediaId: cleanMediaId,
    },
    {
      $setOnInsert: {
        organization: igAccount.organization,
        platform: 'instagram',
        accountId: igAccount._id,
        mediaId: cleanMediaId,
        ruleName: defaultRule.ruleName || '',
        scope: 'post',
        sourceTemplateId: defaultRule._id,
        isCustomized: false,
        mediaCaption: caption,
        mediaThumbnail: safeThumb,
        mediaType: mType,
        triggerType: defaultRule.triggerType,
        keywords: Array.isArray(defaultRule.keywords) ? defaultRule.keywords : [],
        dmMessage: defaultRule.dmMessage,
        commentReply: defaultRule.commentReply,
        isActive: true,
        templateType: defaultRule.templateType || 'auto',
        buttons: freshButtons,
        hasButton: Boolean(defaultRule.hasButton),
        buttonText: defaultRule.buttonText || '',
        buttonNextMessage: defaultRule.buttonNextMessage || '',
        buttonNextLink: defaultRule.buttonNextLink || '',
      },
    },
    { upsert: true, new: true, includeResultMetadata: true }
  );

  const attached = rawResult?.value || rawResult;
  const wasInserted = rawResult?.lastErrorObject
    ? rawResult.lastErrorObject.updatedExisting === false
    : false;

  if (wasInserted && attached?._id && igAccount.user) {
    try {
      emitToUser(
        igAccount.user.toString(),
        'post_automation_attached',
        { accountId: igAccount._id.toString(), mediaId: cleanMediaId, automationId: attached._id.toString() },
        igAccount.organization?.toString()
      );
    } catch (emitErr) {
      logger.debug(`[CommentDmEngine] Attachment socket emit skipped: ${emitErr.message}`);
    }
  }

  return attached;
}

/**
 * Fallback discovery: periodically checks recent media for accounts that have an active
 * "Next Reels" default rule, so new reels auto-attach even if a webhook is delayed.
 */
async function discoverNewMediaForDefaultRules() {
  const now = Date.now();
  if (now - lastDefaultDiscoveryAt < DEFAULT_DISCOVERY_INTERVAL_MS) return;
  lastDefaultDiscoveryAt = now;

  try {
    const defaultRules = await PostAutomation.find({
      platform: 'instagram',
      scope: 'future_reels',
      isActive: true,
    })
      .sort({ updatedAt: -1 })
      .limit(Math.max(20, parseInt(process.env.DEFAULT_RULE_DISCOVERY_LIMIT, 10) || 100))
      .lean();

    if (defaultRules.length === 0) return;

    for (const rule of defaultRules) {
      try {
        const igAccount = await InstagramAccount.findOne({
          _id: rule.accountId,
          organization: rule.organization,
          isActive: true,
        }).select('+pageAccessToken +instagramAccessToken');
        if (!igAccount) continue;

        const igService = InstagramService.fromAccount(igAccount);
        const recentMedia = await igService.getMedia();
        const mediaList = Array.isArray(recentMedia) ? recentMedia.slice(0, 15) : [];

        for (const item of mediaList) {
          if (!item?.id || !isMediaEligibleForDefaultRule(rule, item)) continue;
          await resolveOrAttachAutomationForMedia({
            igAccount,
            mediaId: String(item.id),
            mediaDetails: item,
            igService,
          });
        }
      } catch (ruleErr) {
        logger.debug(`[CommentDmEngine] Default rule discovery skipped for ${rule._id}: ${ruleErr.message}`);
      }
    }
  } catch (err) {
    logger.debug(`[CommentDmEngine] Default rule discovery cycle failed: ${err.message}`);
  }
}

/**
 * Background live poller: checks all active Comment-to-DM posts every 20 seconds so even if Meta
 * delays or drops an Instagram comment webhook, comments still receive DMs + replies immediately.
 */
async function pollActiveCommentAutomations() {
  if (isPollCycleRunning) return;
  isPollCycleRunning = true;

  try {
    await discoverNewMediaForDefaultRules();

    const activeAutomations = await PostAutomation.find({
      platform: 'instagram',
      isActive: true,
      mediaId: { $ne: FUTURE_REELS_MEDIA_ID },
      scope: { $ne: 'future_reels' },
    })
      .sort({ updatedAt: -1 })
      .limit(Math.max(50, parseInt(process.env.COMMENT_DM_POLL_LIMIT, 10) || 200))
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
  sendAutomationInitialDm,
  mirrorAutoDmToInbox,
  handleInstagramButtonInteraction,
  recordInstagramAdminEvent,
  processCommentForAutomation,
  syncAutomationComments,
  isMediaEligibleForDefaultRule,
  resolveOrAttachAutomationForMedia,
  pollActiveCommentAutomations,
  startCommentDmLiveEngine,
};
