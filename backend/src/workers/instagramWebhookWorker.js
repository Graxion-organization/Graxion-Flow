const { Worker, UnrecoverableError } = require('bullmq');
const { redis, redisConfig, isRedisReady } = require('../config/redis');
const logger = require('../utils/logger');
const { IG_WEBHOOK_QUEUE_NAME, enqueueInstagramWebhook } = require('../queues/instagramQueue');
const InstagramWebhookEvent = require('../models/InstagramWebhookEvent');
const InstagramActionLog = require('../models/InstagramActionLog');
const InstagramService = require('../services/instagramService');
const AIService = require('../services/aiService');
const Agent = require('../models/Agent');
const Conversation = require('../models/Conversation');
const User = require('../models/User');
const SystemSetting = require('../models/SystemSetting');
const { emitToUser, emitNotification } = require('../utils/socket');
const rateLimitService = require('../services/rateLimitService');
const creditHelper = require('../utils/creditHelper');
const { generateSpeech, deleteTempAudio, transcribeAudio, convertAudioToVideo } = require('../utils/audioHelper');
const CloudinaryService = require('../services/cloudinaryService');
const os = require('os');
const path = require('path');
const { checkKeywordMatch } = require('../utils/keywordMatcher');

const ACQUIRE_LOCK_SCRIPT = `
  if redis.call("SET", KEYS[1], ARGV[1], "NX", "EX", ARGV[2]) then
    return 1
  else
    return 0
  end
`;
const RELEASE_LOCK_SCRIPT = `
  if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
  else
    return 0
  end
`;

async function withLock(lockKey, lockTimeoutSec, fn) {
  // If Redis is offline or not ready, execute fn directly without blocking!
  if (!isRedisReady()) {
    return await fn();
  }

  const token = Math.random().toString(36).substring(2);
  let acquired = false;
  
  try {
    for (let i = 0; i < 3; i++) {
      const evalPromise = redis.eval(ACQUIRE_LOCK_SCRIPT, 1, lockKey, token, lockTimeoutSec);
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Lock timeout')), 1000));
      acquired = await Promise.race([evalPromise, timeoutPromise]);
      if (acquired) break;
      await new Promise(res => setTimeout(res, 400));
    }
  } catch (lockErr) {
    logger.warn(`[InstagramLock] Redis lock bypass (${lockErr.message}), executing directly`);
    return await fn();
  }
  
  if (!acquired) {
    // Lock is actively held by another worker processing this same conversation/event; skip to avoid duplicate AI replies
    logger.info(`[InstagramLock] Lock ${lockKey} is contended by another worker; skipping duplicate execution.`);
    return { skipped: true, reason: 'lock_contended' };
  }
  
  try {
    return await fn();
  } finally {
    try {
      if (isRedisReady()) {
        redis.eval(RELEASE_LOCK_SCRIPT, 1, lockKey, token).catch(() => {});
      }
    } catch (e) {
      logger.error(`Error releasing lock ${lockKey}: ${e.message}`);
    }
  }
}

async function executeActionIdempotent(actionId, webhookEventId, igAccountId, actionType, recipientId, payload, actionFn) {
  try {
    const existingAction = await InstagramActionLog.findOne({ actionId });
    if (existingAction) {
      if (existingAction.status === 'success') {
        logger.info(`[Idempotency] Action ${actionId} already completed. Skipping.`);
        return existingAction.response;
      }
      if (existingAction.status === 'pending') {
         // If it's been pending for more than a minute, assume a crash occurred
         // and retry. A 5-minute threshold made replies feel "very late".
         const ageMs = Date.now() - new Date(existingAction.createdAt).getTime();
         if (ageMs > 60 * 1000) {
            logger.warn(`[Idempotency] Action ${actionId} was stuck pending for >1m. Overwriting and retrying to prevent permanent stall.`);
         } else {
            throw new Error(`Action ${actionId} is already pending. Will retry later.`);
         }
      }
    }

    const actionLog = await InstagramActionLog.findOneAndUpdate(
      { actionId },
      {
        $set: {
          webhookEventId,
          instagramAccountId: igAccountId,
          actionType,
          recipientId,
          payload,
          status: 'pending',
          createdAt: new Date() // Reset timestamp if overwriting
        }
      },
      { upsert: true, new: true }
    );

    const response = await actionFn();

    actionLog.status = 'success';
    actionLog.response = response;
    actionLog.completedAt = new Date();
    await actionLog.save();

    return response;
  } catch (err) {
    logger.error(`Error executing idempotent action ${actionId}: ${err.message}`);
    await InstagramActionLog.updateOne({ actionId }, { $set: { status: 'failed', response: { error: err.message } } });
    
    // Non-retryable Meta Errors
    if (err.message.includes('code 400') || err.message.includes('code 401') || err.message.includes('code 403') || err.message.includes('invalid_token')) {
       throw new UnrecoverableError(`Permanent Instagram API Error: ${err.message}`);
    }
    throw err;
  }
}

async function handleInstagramDM(event, igAccount, agent) {
  const payload = event.payload;
  const senderId = event.senderId;
  const messageId = event.messageId;
  const replyToMessageId = payload?.message?.reply_to?.mid || null;
  let text = payload?.message?.text;
  const attachments = payload?.message?.attachments;

  let audioUrl = null;
  if (attachments && attachments.length > 0) {
    const audioAttachment = attachments.find(a => a.type === 'audio' || a.type === 'voice');
    if (audioAttachment) audioUrl = audioAttachment.payload?.url;
  }

  logger.info(`[Worker] Processing IG DM from ${senderId}`);

  if (!senderId || !messageId || (!text && !audioUrl)) return;

  const ownAccountIds = new Set(
    [igAccount.igAccountId, igAccount.instagramUserId, igAccount.instagramAppScopedId].filter(Boolean).map(String)
  );
  if (ownAccountIds.has(String(senderId))) {
    logger.info(`Ignored self-DM by the connected account.`);
    return;
  }

  let conversation = await Conversation.findOne({
    organization: igAccount.organization,
    platform: 'instagram',
    customerIgId: senderId,
  }).sort({ createdAt: -1 });

  const igService = InstagramService.fromAccount(igAccount);

  if (!conversation) {
    // Profile lookup is best-effort. A Meta/profile failure must not prevent
    // the customer message from being persisted and answered.
    let profile = null;
    try {
      profile = await igService.getCustomerProfile(senderId);
    } catch (profileErr) {
      logger.warn(`[InstagramWorker] Could not fetch profile for ${senderId}: ${profileErr.message}`);
    }
    const customerName = profile?.name || profile?.username || senderId;

    conversation = await Conversation.create({
      user: igAccount.user,
      organization: igAccount.organization,
      agent: agent ? agent._id : null,
      instagramAccount: igAccount._id,
      platform: 'instagram',
      customerIgId: senderId,
      customerName: customerName,
      customerUsername: profile?.username || '',
      status: 'active',
      lastMessageAt: event.providerTimestamp || new Date(),
    });
  } else {
    if (conversation.status === 'closed') {
      conversation.status = 'active';
      await conversation.addMessage({
        role: 'system',
        content: 'System: Conversation session was reset/reopened.',
        timestamp: event.providerTimestamp || new Date(),
      });
    }
  }

  await rateLimitService.recordWebhook(igAccount.user, 'instagram');

  let userMessageText = text;
  let isAudioRequest = false;

  if (audioUrl) {
    try {
      const tempAudioPath = path.join(os.tmpdir(), `incoming_ig_${messageId}.ogg`);
      await igService.downloadMedia(audioUrl, tempAudioPath);
      userMessageText = await transcribeAudio(tempAudioPath);
      await deleteTempAudio(tempAudioPath);
      isAudioRequest = true;
      text = userMessageText; 
    } catch (sttError) {
      logger.error(`Failed to transcribe incoming IG audio: ${sttError.message}`);
      const audioErrorText = "Sorry, I couldn't properly hear your audio message. Could you please send it as text?";
      const audioErrSend = await executeActionIdempotent(
        `ig_action_err_${event._id}`, event._id, igAccount._id, 'send_text', senderId, {},
        () => igService.sendTextMessage(igAccount.igAccountId, senderId, audioErrorText)
      );
      if (audioErrSend) {
        await conversation.addMessage({
          role: 'assistant',
          content: audioErrorText,
          waMessageId: audioErrSend?.message_id || `ig_action_err_${event._id}`,
          type: 'text',
          status: 'sent',
          timestamp: new Date(),
        }).catch(() => {});
        const errMsgs = await conversation.getRecentMessages();
        emitToUser(igAccount.user.toString(), 'conversation_updated', {
          conversationId: conversation._id,
          messages: errMsgs,
          platform: 'instagram',
          customerIgId: senderId,
          customerName: conversation.customerName,
        }, igAccount.organization?.toString());
      }
      return;
    }
  }

  if (conversation.status === 'human_handoff') {
    await conversation.addMessage({
      role: 'user',
      content: isAudioRequest ? userMessageText : (text || '[Audio Message]'),
      waMessageId: messageId,
      replyToMessageId: replyToMessageId,
      type: isAudioRequest ? 'audio' : 'text',
      media: isAudioRequest ? { url: audioUrl } : undefined,
      timestamp: event.providerTimestamp || new Date(),
    });
    conversation.lastMessageAt = event.providerTimestamp || new Date();
    conversation.isRead = false;
    await conversation.save();

    const handoffMsgs = await conversation.getRecentMessages();
    emitToUser(igAccount.user.toString(), 'conversation_updated', {
      conversationId: conversation._id,
      messages: handoffMsgs,
      platform: 'instagram',
      customerIgId: senderId,
      customerName: conversation.customerName,
    }, igAccount.organization?.toString());
    return;
  }

  if (agent && AIService.shouldHandoffToHuman(text, agent.humanHandoffKeywords)) {
    conversation.status = 'human_handoff';
    await conversation.addMessage({
      role: 'user',
      content: text || '[Audio Message]',
      waMessageId: messageId,
      replyToMessageId: replyToMessageId,
      type: 'text',
      timestamp: event.providerTimestamp || new Date(),
    });
    await conversation.addMessage({
      role: 'system',
      content: 'System: 🔴 HUMAN HANDOFF REQUESTED. Email notification sent to admin.',
      timestamp: new Date(),
    });
    conversation.lastMessageAt = event.providerTimestamp || new Date();
    conversation.isRead = false;
    await conversation.save();

    const handoffMsgs = await conversation.getRecentMessages();
    emitToUser(igAccount.user.toString(), 'conversation_updated', {
      conversationId: conversation._id,
      messages: handoffMsgs,
      platform: 'instagram',
      customerIgId: senderId,
      customerName: conversation.customerName,
    }, igAccount.organization?.toString());

    emitNotification(igAccount.user.toString(), {
      type: 'human_handoff',
      title: 'Human Handoff Requested',
      message: `Instagram: ${conversation.customerName || senderId} requested human support.`,
      conversationId: conversation._id,
      platform: 'instagram',
    }, igAccount.organization?.toString());
    
    const handoffReplyText = agent.humanHandoffMessage || "Connecting you to a human agent.";
    const handoffSend = await executeActionIdempotent(
      `ig_action_handoff_${event._id}`, event._id, igAccount._id, 'send_text', senderId, {},
      () => igService.sendTextMessage(igAccount.igAccountId, senderId, handoffReplyText)
    );
    if (handoffSend) {
      await conversation.addMessage({
        role: 'assistant',
        content: handoffReplyText,
        waMessageId: handoffSend?.message_id || `ig_action_handoff_${event._id}`,
        type: 'text',
        status: 'sent',
        timestamp: new Date(),
      }).catch(() => {});
      const updatedHandoffMsgs = await conversation.getRecentMessages();
      emitToUser(igAccount.user.toString(), 'conversation_updated', {
        conversationId: conversation._id,
        messages: updatedHandoffMsgs,
        platform: 'instagram',
        status: conversation.status,
        customerIgId: senderId,
        customerName: conversation.customerName,
      }, igAccount.organization?.toString());
    }
    return;
  }

  let msgCount = 0;
  if (isRedisReady() && typeof redis.incr === 'function') {
    try {
      const loopKey = `bot_loop_ig:${conversation._id}`;
      msgCount = await redis.incr(loopKey);
      if (msgCount === 1) await redis.expire(loopKey, 60);
    } catch (e) {}
  }
  
  if (msgCount > 10) {
    if (conversation.status !== 'human_handoff') {
      conversation.status = 'human_handoff';
      await conversation.addMessage({
        role: 'system',
        content: 'System: 🔴 AUTOMATIC BOT LOOP DETECTED. Rate limit exceeded (>10 messages per minute). AI Agent has been paused for safety.',
        timestamp: new Date(),
      });
      await conversation.save();
    }
    return;
  }

  // GUARANTEED CUSTOMER MESSAGE PERSISTENCE IN INBOX
  await conversation.addMessage({
    role: 'user',
    content: text || '[Audio Message]',
    waMessageId: messageId,
    replyToMessageId: replyToMessageId,
    type: 'text',
    timestamp: event.providerTimestamp || new Date(),
  });
  conversation.lastMessageAt = event.providerTimestamp || new Date();
  conversation.isRead = false;
  await conversation.save();

  // REAL-TIME ZERO-LATENCY INBOX BROADCAST (WITH ACTUAL PERSISTED MESSAGES)
  const currentMessages = await conversation.getRecentMessages();
  emitToUser(igAccount.user.toString(), 'conversation_updated', {
    conversationId: conversation._id,
    messages: currentMessages,
    platform: 'instagram',
    customerIgId: senderId,
    customerName: conversation.customerName,
    customerUsername: conversation.customerUsername,
  }, igAccount.organization?.toString());

  emitNotification(igAccount.user.toString(), {
    type: 'new_message',
    title: 'New Instagram Message',
    message: `${conversation.customerName || senderId}: ${(text || '[Audio Message]').slice(0, 60)}`,
    conversationId: conversation._id,
    platform: 'instagram',
  }, igAccount.organization?.toString());

  // Batching Coalescing Check: If there are newer events waiting in the DB, skip AI generation now.
  const newerEvent = await InstagramWebhookEvent.findOne({
    instagramAccountId: igAccount._id,
    senderId,
    status: { $in: ['queued', 'processing', 'received'] },
    providerTimestamp: { $gt: event.providerTimestamp }
  });

  if (newerEvent) {
    logger.info(`[Worker] Found newer pending event for ${senderId}. Skipping AI generation for event ${event._id} to allow batching.`);
    return; 
  }

  if (!igAccount.messengerBotEnabled && !agent) {
    logger.info('[INSTAGRAM_BOT_DISABLED] Messenger bot is disabled and no agent active; message preserved in inbox for manual reply', {
      conversationId: conversation._id,
      senderId,
    });
    return;
  }

  const isAllowed = await rateLimitService.checkAndRecordApiCall(igAccount.user, 'instagram');
  if (!isAllowed) {
    await conversation.addMessage({ role: 'system', content: 'System: 🔴 Message limit exceeded.', timestamp: new Date() });
    return;
  }

  const wantsVoice = isVoiceRequest(text) || isAudioRequest;

  await executeActionIdempotent(`ig_action_typingon_${event._id}`, event._id, igAccount._id, 'typing_on', senderId, {},
    () => igService.sendAction(igAccount.igAccountId, senderId, 'typing_on')
  );

  const matchedTrigger = await checkKeywordMatch(igAccount.organization, text, 'instagram', 'DM', agent?._id);
  if (matchedTrigger && matchedTrigger.action === 'SEND_MESSAGE') {
    let sentMsg;
    const shouldQuote = Math.random() > 0.5;
    const targetMessageId = shouldQuote ? messageId : null;
    
    sentMsg = await executeActionIdempotent(`ig_action_kw_${event._id}`, event._id, igAccount._id, 'send_keyword', senderId, {}, async () => {
      let msg;
      if (matchedTrigger.mediaType === 'image' && matchedTrigger.mediaUrl) {
        msg = await igService.sendImageMessage(igAccount.igAccountId, senderId, matchedTrigger.mediaUrl);
      } else if (matchedTrigger.mediaType === 'video' && matchedTrigger.mediaUrl) {
        msg = await igService.sendVideoMessage(igAccount.igAccountId, senderId, matchedTrigger.mediaUrl);
      } else if (matchedTrigger.mediaType === 'audio' && matchedTrigger.mediaUrl) {
        msg = await igService.sendAudioMessage(igAccount.igAccountId, senderId, matchedTrigger.mediaUrl);
      } else {
        msg = await igService.sendTextMessage(igAccount.igAccountId, senderId, matchedTrigger.response, targetMessageId);
      }
      if (matchedTrigger.mediaType !== 'none' && matchedTrigger.response) {
        await igService.sendTextMessage(igAccount.igAccountId, senderId, matchedTrigger.response, targetMessageId);
      }
      return msg;
    });

    await conversation.addMessage({
      role: 'assistant',
      content: matchedTrigger.response || '[Media Sent]',
      waMessageId: sentMsg?.message_id || sentMsg?.id || messageId,
      replyToMessageId: targetMessageId,
      type: matchedTrigger.mediaType !== 'none' ? matchedTrigger.mediaType : 'text',
      media: matchedTrigger.mediaUrl ? { url: matchedTrigger.mediaUrl } : null,
      status: 'sent',
      timestamp: new Date()
    });

    conversation.totalMessages = (conversation.totalMessages || 0) + 2;
    conversation.lastMessageAt = new Date();
    await conversation.save().catch((saveErr) => {
      logger.warn(`[InstagramWorker] Could not persist keyword reply counters: ${saveErr.message}`);
    });
    
    await executeActionIdempotent(`ig_action_typingoff_${event._id}`, event._id, igAccount._id, 'typing_off', senderId, {},
      () => igService.sendAction(igAccount.igAccountId, senderId, 'typing_off')
    );
    return; 
  }

  const contextWindow = agent ? agent.contextWindow : 10;
  const contextMessages = (await conversation.getRecentMessages(20))
    .filter((m) => m.role !== 'system')
    .slice(-(contextWindow * 2))
    .map((m) => ({ role: m.role, content: m.content }));
    
  const currentText = contextMessages.length > 0 ? contextMessages[contextMessages.length - 1].content : '';

  const tempAgent = agent || {
      _id: `ig_dm_${igAccount._id}`,
      systemPrompt: igAccount.messengerBotPrompt || "You are a helpful assistant. Reply to this Instagram message in a friendly way. Keep it short.",
      temperature: 0.7,
      contextWindow: 10,
      aiProvider: 'openai',
      model: 'gpt-4o-mini'
  };

  const aiResult = await AIService.generate(tempAgent, contextMessages.slice(0, -1), currentText, 'instagram', false, '', '', `ig:${conversation._id}`);
  if (!aiResult || !aiResult.content) return;

  const cleanReply = AIService.sanitizeForPlatform(aiResult.content, 'instagram');
  if (cleanReply.toLowerCase().includes('experiencing some technical difficulties') || cleanReply.toLowerCase().includes('currently unable to process')) return;

  let sentMsg;
  let audioSent = false;
  const audioSetting = await SystemSetting.findOne({ key: 'instagram_audio_enabled' });
  const instagramAudioEnabled = audioSetting ? audioSetting.value : true;

  if (wantsVoice && instagramAudioEnabled) {
    try {
      const localAudioPath = await generateSpeech(cleanReply, agent?.language || agent?.responseLanguage || 'en-US');
      const tempVideoPath = localAudioPath.replace('.mp3', '.mp4');
      await convertAudioToVideo(localAudioPath, tempVideoPath);
      const uploadResult = await CloudinaryService.upload(tempVideoPath, { resource_type: 'video', folder: 'instagram_tts' });

      sentMsg = await executeActionIdempotent(`ig_action_voice_${event._id}`, event._id, igAccount._id, 'send_voice', senderId, {},
        () => igService.sendVideoMessage(igAccount.igAccountId, senderId, uploadResult.url)
      );
      audioSent = true;

      await deleteTempAudio(localAudioPath);
      await deleteTempAudio(tempVideoPath);
    } catch (audioError) {
      logger.error(`Error in IG TTS flow: ${audioError.message}`);
    }
  }

  if (!wantsVoice || !audioSent || !instagramAudioEnabled) {
    const shouldQuote = Math.random() > 0.5;
    sentMsg = await executeActionIdempotent(`ig_action_reply_${event._id}`, event._id, igAccount._id, 'send_reply', senderId, {},
      () => igService.sendTextMessage(igAccount.igAccountId, senderId, cleanReply || "I am currently unable to process that request.", shouldQuote ? messageId : null)
    );
  }

  await conversation.addMessage({
    role: 'assistant',
    content: cleanReply,
    waMessageId: sentMsg?.message_id || sentMsg?.id || messageId,
    replyToMessageId: null,
    type: 'text',
    status: 'sent',
    tokens: aiResult.tokensUsed,
    responseTime: aiResult.responseTime,
    timestamp: new Date()
  });

  conversation.totalMessages = (conversation.totalMessages || 0) + 2;
  conversation.totalTokensUsed = (conversation.totalTokensUsed || 0) + (aiResult.tokensUsed || 0);
  conversation.lastMessageAt = new Date();
  await conversation.save().catch((saveErr) => {
    logger.warn(`[InstagramWorker] Could not persist reply counters: ${saveErr.message}`);
  });

  const updatedMessages = await conversation.getRecentMessages();
  emitToUser(igAccount.user.toString(), 'conversation_updated', {
    conversationId: conversation._id,
    messages: updatedMessages,
    platform: 'instagram',
    customerIgId: senderId,
    customerName: conversation.customerName,
  }, igAccount.organization?.toString());
}

async function handleInstagramComment(event, igAccount, agent) {
  const payload = event.payload;
  const commentId = event.commentId;
  const text = payload.text;
  const commenterId = event.senderId;
  const commenterUsername = payload?.from?.username || payload?.from?.name || commenterId || 'Unknown';

  if (!text || !commentId) return;
  const ownAccountIds = new Set(
    [igAccount.igAccountId, igAccount.instagramUserId, igAccount.instagramAppScopedId].filter(Boolean).map(String)
  );
  if (ownAccountIds.has(String(commenterId))) return;

  let mediaId = payload?.media?.id;
  const igService = InstagramService.fromAccount(igAccount);

  if (!mediaId && commentId) {
    const commentDetails = await igService.getCommentDetails(commentId);
    if (commentDetails && commentDetails.media) mediaId = commentDetails.media.id;
  }

  if (mediaId) {
    const {
      resolveOrAttachAutomationForMedia,
      processCommentForAutomation,
    } = require('../services/commentDmEngine');

    const postAutomation = await resolveOrAttachAutomationForMedia({
      igAccount,
      mediaId: String(mediaId),
      igService,
    });

    if (postAutomation) {
      await processCommentForAutomation({
        igAccount,
        postAutomation,
        commentId: String(commentId),
        commenterId: String(commenterId || ''),
        commenterUsername,
        commentText: text,
        forceSend: false,
      });
      return;
    }

    const PostAIToggle = require('../models/PostAIToggle');
    const aiToggle = await PostAIToggle.findOne({ platform: 'instagram', accountId: igAccount._id, mediaId });
    if (aiToggle && aiToggle.isAiEnabled === false) {
      return;
    }
  }

  if (!igAccount.commentBotEnabled) return;

  const matchedTrigger = await checkKeywordMatch(igAccount.organization, text, 'instagram', 'COMMENT', agent?._id);
  if (matchedTrigger && matchedTrigger.action === 'SEND_MESSAGE') {
      await executeActionIdempotent(`ig_action_kwreply_${event._id}`, event._id, igAccount._id, 'reply_comment', commenterId, {},
          () => igService.replyToComment(igAccount.igAccountId, commentId, matchedTrigger.response)
      );
      return; 
  }

  const systemPrompt = igAccount.commentBotPrompt || agent?.systemPrompt;
  const fullPrompt = (systemPrompt || "Reply to this Instagram comment.") + "\n\nRules: Keep it short, friendly, and under 2 sentences. Use emojis if appropriate.";

  const tempAgent = { 
    _id: `ig_comment_${igAccount._id}`,
    systemPrompt: fullPrompt,
    temperature: 0.7,
    contextWindow: 1
  };
  
  const aiResult = await AIService.generate(tempAgent, [], text, 'instagram', false, '', '', `ig:comment:${event.commentId || event._id}`);
  if (!aiResult || !aiResult.content) return;
  if (aiResult.content.toLowerCase().includes('experiencing some technical difficulties')) return;

  await executeActionIdempotent(`ig_action_aireply_${event._id}`, event._id, igAccount._id, 'reply_comment', commenterId, {},
      () => igService.replyToComment(igAccount.igAccountId, commentId, aiResult.content)
  );
}

async function handleInstagramMessageEdit(event, igAccount, agent) {
  const payload = event.payload;
  const editedMid = payload?.message_edit?.mid;
  const igService = InstagramService.fromAccount(igAccount);

  if (!editedMid) return;

  const messageMeta = await igService.resolveMessageSender(editedMid);
  const text = messageMeta?.message;
  const attachments = messageMeta?.attachments?.data;
  const metaSenderId = messageMeta?.from?.id;

  if ((!text && !attachments) || !metaSenderId) return;
  const ownAccountIds = new Set(
    [igAccount.igAccountId, igAccount.instagramUserId, igAccount.instagramAppScopedId].filter(Boolean).map(String)
  );
  if (ownAccountIds.has(String(metaSenderId))) return;

  let formattedAttachments = [];
  if (attachments && attachments.length > 0) {
    formattedAttachments = attachments.map(att => {
      let url = att.file_url || att.video_data?.url || att.image_data?.url;
      let type = 'unknown';
      if (att.mime_type?.includes('audio') || att.video_data) type = 'audio';
      else if (att.image_data) type = 'image';
      return { type: type, payload: { url: url } };
    });
  }

  const simulatedEvent = {
    ...event.toObject(),
    payload: {
      sender: { id: metaSenderId },
      message: {
        mid: editedMid,
        text: text,
        is_echo: false,
        attachments: formattedAttachments.length > 0 ? formattedAttachments : undefined
      }
    },
    senderId: metaSenderId,
    messageId: editedMid
  };

  await handleInstagramDM(simulatedEvent, igAccount, agent);
}

function isVoiceRequest(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return lower.includes('send voice') || lower.includes('voice message') || lower.includes('send audio') || lower.includes('voice note');
}

async function handleInstagramButtonClick(event, igAccount) {
  const payloadString =
    event.postbackPayload ||
    event.payload?.postback?.payload ||
    event.payload?.message?.quick_reply?.payload ||
    '';
  const senderId = event.senderId || event.payload?.sender?.id;

  const { handleInstagramButtonInteraction } = require('../services/commentDmEngine');
  return await handleInstagramButtonInteraction({
    event,
    igAccount,
    senderId,
    payloadString,
    eventType: event.eventType === 'quick_reply' ? 'quick_reply' : 'postback',
  });
}

async function processWebhookEvent(event) {
    const igAccount = event.instagramAccountId;
    let agent = await Agent.findOne({ instagramAccount: igAccount._id, isActive: true }) ||
                await Agent.findOne({ organization: igAccount.organization, platforms: 'instagram', isActive: true }) ||
                await Agent.findOne({ organization: igAccount.organization, platform: { $in: ['instagram', 'both', 'all'] }, isActive: true }) ||
                await Agent.findOne({ organization: igAccount.organization, isActive: true }) ||
                await Agent.findOne({ user: igAccount.user, isActive: true });
    
    if (event.eventType === 'postback' || event.eventType === 'quick_reply') {
        const result = await handleInstagramButtonClick(event, igAccount);
        // If quick_reply payload wasn't an Auto-DM button, fall back gracefully to normal DM handling
        if (!result?.handled && event.eventType === 'quick_reply' && event.payload?.message?.text) {
            await handleInstagramDM(event, igAccount, agent);
        }
    } else if (event.eventType === 'message') {
        await handleInstagramDM(event, igAccount, agent);
    } else if (event.eventType === 'message_edit') {
        await handleInstagramMessageEdit(event, igAccount, agent);
    } else if (event.eventType === 'comment') {
        await handleInstagramComment(event, igAccount, agent);
    } else {
        logger.warn(`[InstagramWorker] Unknown event type: ${event.eventType}`);
    }
}

const instagramWebhookWorker = new Worker(IG_WEBHOOK_QUEUE_NAME, async (job) => {
  const { webhookEventId, instagramAccountId } = job.data;
  logger.info(`[InstagramWorker] Triggered by job ${job.id} for event ${webhookEventId}`);

  let triggerEvent;
  try {
    triggerEvent = await InstagramWebhookEvent.findById(webhookEventId);
    if (!triggerEvent) {
      // Allow brief 500ms delay in case of database replica/write delay
      await new Promise((resolve) => setTimeout(resolve, 500));
      triggerEvent = await InstagramWebhookEvent.findById(webhookEventId);
      if (!triggerEvent) {
        logger.warn(`[InstagramWorker] Webhook event ${webhookEventId} not found in DB. Dropping orphaned job ${job.id}.`);
        return;
      }
    }

    if (triggerEvent.status === 'processed') {
      logger.info(`[InstagramWorker] Event ${webhookEventId} already processed by a previous batch. Skipping.`);
      return;
    }

    const senderId = triggerEvent.senderId || triggerEvent.commentId || 'global';
    const lockKey = `ig:conversation:lock:${instagramAccountId}:${senderId}`;
    
    // Lock TTL to 300s (5 minutes) to safely handle long AI generation and OpenRouter fallbacks
    await withLock(lockKey, 300, async () => {
      
      // P0 Fix: Find ONLY queued/retrying events (never re-claim actively processing events!)
      // and atomically transition each event to 'processing' before executing to prevent duplicates.
      const pendingEvents = await InstagramWebhookEvent.find({
        instagramAccountId,
        senderId: triggerEvent.senderId, // Matches either the DM sender or the commenter
        status: { $in: ['queued', 'retrying'] }
      }).sort({ providerTimestamp: 1 }).populate({ path: 'instagramAccountId', select: '+pageAccessToken +instagramAccessToken' });
      
      if (pendingEvents.length === 0) return;

      for (const candidate of pendingEvents) {
        const claimed = await InstagramWebhookEvent.findOneAndUpdate(
          {
            _id: candidate._id,
            status: { $in: ['queued', 'retrying'] },
          },
          {
            $set: { status: 'processing', processingStartedAt: new Date() },
            $inc: { attempts: 1 },
          },
          { new: true }
        ).populate({ path: 'instagramAccountId', select: '+pageAccessToken +instagramAccessToken' });

        if (!claimed) {
          logger.info(`[InstagramWorker] Event ${candidate._id} already claimed by another worker. Skipping duplicate.`);
          continue;
        }

        try {
          await processWebhookEvent(claimed);

          claimed.status = 'processed';
          claimed.processedAt = new Date();
          await claimed.save();
          logger.info(`[InstagramWorker] Event ${claimed._id} processed successfully in batch.`);
        } catch (eventErr) {
          logger.error(`[InstagramWorker] Failed processing event ${claimed._id} in batch: ${eventErr.message}`);
          claimed.status = 'retrying';
          claimed.lastError = eventErr.message;
          await claimed.save();
          throw eventErr; // Rethrow to let BullMQ handle retry for this batch
        }
      }
    });

  } catch (err) {
    if (err.message.includes('LOCK_ACQUIRE_FAILED')) {
       logger.warn(`[InstagramWorker] Lock failed for sender, throwing to retry backoff.`);
       throw err; 
    }
    logger.error(`[InstagramWorker] Job ${job.id} failed: ${err.message}`, err);
    throw err;
  }
}, {
  connection: redis,
  concurrency: 10,
});

instagramWebhookWorker.on('error', (err) => {
  logger.error(`[InstagramWorker] Worker connection error: ${err.message}`, {
    service: 'bullmq',
    provider: 'redis',
    queueName: IG_WEBHOOK_QUEUE_NAME,
    stage: 'worker_connection',
  });
});

instagramWebhookWorker.on('failed', async (job, err) => {
  logger.error(`[InstagramWorker] Job ${job.id} completely failed after retries: ${err.message}`);
  try {
    const { webhookEventId } = job.data;
    const trigger = await InstagramWebhookEvent.findById(webhookEventId);
    if (!trigger) return;

    // Do not mark only the trigger event. Other events for the same sender are
    // left in 'processing'/'retrying' and used to get stranded forever.
    const related = await InstagramWebhookEvent.find({
      instagramAccountId: trigger.instagramAccountId,
      senderId: trigger.senderId,
      status: { $in: ['queued', 'processing', 'retrying'] },
    }).limit(50);

    for (const event of related) {
      if ((event.attempts || 0) >= 10) {
        event.status = 'failed';
        event.failedAt = new Date();
        event.lastError = err.message;
      } else {
        event.status = 'queued';
        event.lastError = err.message;
      }
      await event.save();
    }

    if (related.length === 0) {
      await InstagramWebhookEvent.findByIdAndUpdate(trigger._id, {
        status: 'failed',
        failedAt: new Date(),
        lastError: err.message,
      });
    }
  } catch (dbErr) {
    logger.error(`[InstagramWorker] Failed to update event status to failed: ${dbErr.message}`);
  }
});

/**
 * Sweeper: rescue events that were never enqueued, got stuck in processing, or
 * exhausted BullMQ retries. Runs every 2 minutes so a failed batch delays a
 * reply by minutes rather than never.
 */
async function sweepStalledInstagramEvents() {
  try {
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);

    const stalledEvents = await InstagramWebhookEvent.find({
      status: { $in: ['queued', 'processing', 'retrying'] },
      $or: [
        { processingStartedAt: { $lte: twoMinutesAgo } },
        { receivedAt: { $lte: twoMinutesAgo }, processingStartedAt: null },
      ],
    }).limit(50);

    for (const event of stalledEvents) {
      if ((event.attempts || 0) >= 10) {
        event.status = 'failed';
        event.failedAt = new Date();
        await event.save();
        logger.error(`[InstagramWorker] Event ${event._id} failed permanently after ${event.attempts} attempts`);
        continue;
      }

      logger.warn(`[InstagramWorker] Sweeping stalled event ${event._id} (status=${event.status}, attempts=${event.attempts || 0}). Re-enqueuing.`);
      event.status = 'retrying';
      await event.save();

      await enqueueInstagramWebhook(event._id, {
        organizationId: event.organizationId,
        instagramAccountId: event.instagramAccountId,
      });
    }
  } catch (err) {
    logger.error(`[InstagramWorker] Sweeper cron failed: ${err.message}`);
  }
}

const instagramSweepInterval = setInterval(sweepStalledInstagramEvents, 2 * 60 * 1000);
if (typeof instagramSweepInterval.unref === 'function') instagramSweepInterval.unref();
// Run once shortly after boot so a restart immediately rescues stuck events.
const instagramSweepStartupTimer = setTimeout(sweepStalledInstagramEvents, 30000);
if (typeof instagramSweepStartupTimer.unref === 'function') instagramSweepStartupTimer.unref();

const stopInstagramSweeper = () => {
  clearInterval(instagramSweepInterval);
  clearTimeout(instagramSweepStartupTimer);
};

module.exports = {
  instagramWebhookWorker,
  processWebhookEvent,
  stopInstagramSweeper
};
