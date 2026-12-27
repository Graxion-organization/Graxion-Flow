const crypto = require('crypto');
const TelegramService = require('../services/telegramService');
const AIService = require('../services/aiService');
const TelegramAccount = require('../models/TelegramAccount');
const Agent = require('../models/Agent');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const Organization = require('../models/Organization');
const logger = require('../utils/logger');
const { emitToUser, emitNotification } = require('../utils/socket');
const { checkKeywordMatch } = require('../utils/keywordMatcher');
const creditHelper = require('../utils/creditHelper');
const { enqueueWebhook } = require('../queues/webhookQueue');

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// In-memory fast deduplication cache for Telegram updates (marked ONLY after DB persistence)
const recentTgMessageIds = new Map();
function hasRecentTgMessage(msgKey) {
  if (!msgKey) return false;
  const now = Date.now();
  if (recentTgMessageIds.size > 3000) {
    for (const [k, time] of recentTgMessageIds.entries()) {
      if (now - time > 1800000) recentTgMessageIds.delete(k);
    }
  }
  return recentTgMessageIds.has(msgKey);
}
function markRecentTgMessage(msgKey) {
  if (!msgKey) return;
  recentTgMessageIds.set(msgKey, Date.now());
}

async function persistAndEmitTelegramReply({ tgAccount, conversation, chatId, content, sentMsg }) {
  if (!conversation || !content) return;
  try {
    const waMessageId = sentMsg?.result?.message_id
      ? `tg:${tgAccount._id}:${chatId}:${sentMsg.result.message_id}`
      : undefined;
    await conversation.addMessage({
      role: 'assistant',
      content: String(content),
      waMessageId,
      type: 'text',
      status: 'sent',
      tokens: 0,
      timestamp: new Date(),
    });
    const updatedMessages = await conversation.getRecentMessages();
    emitToUser(
      tgAccount.user.toString(),
      'conversation_updated',
      {
        conversationId: conversation._id,
        messages: updatedMessages,
        platform: 'telegram',
        status: conversation.status,
        lastMessageAt: conversation.lastMessageAt,
        customerTgId: conversation.customerTgId || String(chatId),
        customerName: conversation.customerName,
      },
      tgAccount.organization?.toString()
    );
  } catch (err) {
    logger.debug(`[TELEGRAM_REPLY_MIRROR_SKIPPED] ${err.message}`);
  }
}

// POST - Telegram Webhook Receiver
// Immediately acknowledges HTTP 200 to Telegram, records WebhookLog, and processes
// directly with bounded retry so stalled BullMQ/Redis workers cannot silently drop messages.
exports.receiveMessage = async (req, res) => {
  try {
    const expectedSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    const enforceSecret =
      process.env.ENFORCE_TELEGRAM_WEBHOOK_SECRET === 'true' ||
      (process.env.NODE_ENV === 'production' && process.env.ENFORCE_TELEGRAM_WEBHOOK_SECRET !== 'false');

    if (expectedSecret) {
      const providedSecret = req.headers['x-telegram-bot-api-secret-token'];
      const providedBuf = Buffer.from(typeof providedSecret === 'string' ? providedSecret : '', 'utf8');
      const expectedBuf = Buffer.from(expectedSecret, 'utf8');
      const isValidSecret =
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf);
      if (!isValidSecret) {
        logger.warn('[TELEGRAM_WEBHOOK_UNAUTHORIZED] Invalid or missing x-telegram-bot-api-secret-token header');
        return res.status(401).send('Unauthorized');
      }
    } else if (enforceSecret) {
      logger.error('[TELEGRAM_WEBHOOK_MISCONFIGURED] TELEGRAM_WEBHOOK_SECRET is required in production');
      return res.status(500).send('Webhook secret not configured');
    }

    const rawBotUsername = req.params.botUsername || req.query.botUsername || '';
    const botUsername = String(rawBotUsername).trim().replace(/^@+/, '');
    const payload = {
      ...req.body,
      botUsername,
    };

    const WebhookLog = require('../models/WebhookLog');
    const botKey = String(botUsername || 'default').toLowerCase().replace(/[^a-z0-9_]/g, '') || 'default';
    const webhookId =
      payload?.update_id !== undefined && payload?.update_id !== null
        ? `telegram-${botKey}-u${payload.update_id}`
        : payload?.callback_query?.id
          ? `telegram-${botKey}-cq${payload.callback_query.id}`
          : payload?.message?.chat?.id && payload?.message?.message_id
            ? `telegram-${botKey}-c${payload.message.chat.id}-m${payload.message.message_id}`
            : `telegram-${botKey}-evt-${Date.now()}`;

    const eventType = payload?.callback_query
      ? 'callback_query'
      : payload?.edited_message
        ? 'edited_message'
        : 'message';

    logger.info('[TELEGRAM_WEBHOOK_RECEIVED] Incoming Telegram webhook', {
      botUsername,
      webhookId,
      eventType,
      hasUpdateId: Boolean(payload?.update_id),
      hasMessage: Boolean(payload?.message),
      hasCallbackQuery: Boolean(payload?.callback_query),
    });

    // Respond 200 immediately so Telegram never times out or backs off
    res.status(200).json({ status: 'ok' });

    setImmediate(async () => {
      const logDoc = await WebhookLog.create({
        platform: 'telegram',
        eventType,
        webhookId,
        payload,
        status: 'PENDING',
      }).catch(() => null);

      const maxAttempts = 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          await exports.processWebhookPayload(payload);
          if (logDoc?._id) {
            await WebhookLog.updateOne(
              { _id: logDoc._id },
              { $set: { status: 'PROCESSED', processedAt: new Date(), error: null, rejectionReason: null } }
            ).catch(() => {});
          }
          break;
        } catch (procErr) {
          logger.error(`[TELEGRAM_DIRECT_PROCESS_FAILED] Attempt ${attempt}/${maxAttempts} failed: ${procErr.message}`, {
            webhookId,
            botUsername,
            stack: procErr.stack,
          });
          if (attempt === maxAttempts) {
            if (logDoc?._id) {
              await WebhookLog.updateOne(
                { _id: logDoc._id },
                { $set: { status: 'DEAD_LETTER', error: procErr.message, rejectionReason: 'MAX_RETRIES_EXCEEDED' } }
              ).catch(() => {});
            }
          } else {
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
      }
    });
  } catch (err) {
    logger.error(`[TELEGRAM_WEBHOOK_RECEIVE_FAILED] Failed to accept webhook: ${err.message}`, { stack: err.stack });
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Failed to accept Telegram event' });
    }
  }
};

// Process payload from BullMQ Worker or direct queue fallback
exports.processWebhookPayload = async (payload) => {
  let conversation = null;
  let tgAccount = null;

  try {
    const botUsername = payload?.botUsername;

    // Isolated Form Bot dispatcher: intercepts ONLY Form Bot callbacks, trigger commands,
    // or active Form Bot sessions. All normal messages continue untouched below.
    try {
      const formBotWebhookHandler = require('../telegram/form-bot/handlers/formBotWebhookHandler');
      const formBotResult = await formBotWebhookHandler.tryHandleUpdate(payload);
      if (formBotResult?.handled) {
        logger.info('[FORM_BOT_HANDLED] Telegram update handled by Form Bot module', {
          botUsername,
          duplicate: Boolean(formBotResult.duplicate),
        });
        return;
      }
    } catch (formBotErr) {
      logger.error(`[FORM_BOT_DISPATCH_ERROR] Isolated Form Bot error (continuing normal bot flow): ${formBotErr.message}`);
    }

    const parsed = TelegramService.parseWebhookMessage(payload);
    if (!parsed || (!parsed.text && !parsed.contact && !parsed.media && !parsed.fallbackText)) {
      logger.info('[TELEGRAM_WEBHOOK_IGNORED] Non-message or unsupported update type', { reason: 'UNSUPPORTED_TYPE' });
      return;
    }

    const { messageId, chatId, fromId, fromName, fromUsername, text, contact, type: msgType, media, fallbackText, timestamp } = parsed;

    logger.info('[TELEGRAM_MESSAGE_PARSED] Parsed Telegram update', {
      messageId,
      chatId,
      fromId,
      botUsername,
      type: msgType || 'text',
    });

    // 1. Find Telegram Account FIRST (case-insensitive username match) so deduplication is scoped properly
    if (botUsername) {
      const botRegex = new RegExp(`^${escapeRegex(botUsername)}$`, 'i');
      tgAccount = await TelegramAccount.findOne({
        botUsername: botRegex,
        status: 'connected',
        isActive: true,
      }).select('+botToken');

      if (!tgAccount) {
        tgAccount = await TelegramAccount.findOne({ botUsername: botRegex }).select('+botToken');
      }
    }

    // Fallback: match by connected active account
    if (!tgAccount) {
      tgAccount = await TelegramAccount.findOne({ status: 'connected', isActive: true }).select('+botToken');
    }

    if (!tgAccount) {
      logger.warn('[ACCOUNT_NOT_FOUND] No active Telegram account found for webhook', { botUsername, reason: 'ACCOUNT_NOT_FOUND' });
      return;
    }

    logger.info('[ACCOUNT_MATCHED] Telegram account matched', {
      accountId: tgAccount._id,
      botUsername: tgAccount.botUsername,
      organizationId: tgAccount.organization,
    });

    // Globally unique Telegram message key scoped per bot account + chat + message_id
    // (Telegram message_id starts at 1 in every private chat and is NOT globally unique!)
    const scopedTgMsgId = `tg:${tgAccount._id}:${chatId}:${messageId}`;
    if (hasRecentTgMessage(scopedTgMsgId)) {
      logger.info('[DEDUPLICATION_MEMORY_HIT] Duplicate Telegram message in memory cache', { scopedTgMsgId });
      return;
    }

    // Verify Organization is active
    const org = await Organization.findOne({ _id: tgAccount.organization, isActive: { $ne: false } });
    if (!org) {
      logger.warn('[ORGANIZATION_INACTIVE] Organization suspended or inactive for TG account', {
        orgId: tgAccount.organization,
        reason: 'ORG_INACTIVE',
      });
      return;
    }

    // 2. Resolve Active Agent (Flexible routing with fallbacks)
    let agent = await Agent.findOne({ telegramAccount: tgAccount._id, isActive: true }) ||
                await Agent.findOne({ organization: tgAccount.organization, platforms: 'telegram', isActive: true }) ||
                await Agent.findOne({ organization: tgAccount.organization, platform: { $in: ['telegram', 'both', 'all'] }, isActive: true }) ||
                await Agent.findOne({ organization: tgAccount.organization, isActive: true }) ||
                await Agent.findOne({ user: tgAccount.user, isActive: true });

    // 3. Find or Create Conversation (needed before conversation-scoped DB deduplication)
    conversation = await Conversation.findOne({
      organization: tgAccount.organization,
      platform: 'telegram',
      customerTgId: fromId.toString(),
    }).sort({ createdAt: -1 });

    if (!conversation) {
      conversation = await Conversation.create({
        user: tgAccount.user,
        organization: tgAccount.organization,
        agent: agent?._id || undefined,
        telegramAccount: tgAccount._id,
        platform: 'telegram',
        customerTgId: fromId.toString(),
        customerUsername: fromUsername || '',
        customerName: fromName || fromUsername || fromId.toString(),
        customerPhone: contact?.phone_number || '',
        status: 'active',
        lastMessageAt: new Date(timestamp ? timestamp * 1000 : Date.now()),
      });
      logger.info('[CONVERSATION_CREATED] New Telegram conversation created', {
        conversationId: conversation._id,
        customerTgId: fromId.toString(),
        hasAgent: Boolean(agent),
      });
    } else {
      logger.info('[CONVERSATION_FOUND] Existing Telegram conversation matched', { conversationId: conversation._id });
      if (conversation.status === 'closed') {
        conversation.status = 'active';
      }
      if (conversation.telegramAccount?.toString() !== tgAccount._id.toString()) {
        conversation.telegramAccount = tgAccount._id;
      }
      if (!conversation.agent && agent?._id) {
        conversation.agent = agent._id;
      }
      if (fromName && !conversation.customerName) conversation.customerName = fromName;
      if (fromUsername && !conversation.customerUsername) conversation.customerUsername = fromUsername;
      if (contact?.phone_number) conversation.customerPhone = contact.phone_number;
    }

    // 4. Conversation-scoped DB deduplication (supports both new namespaced ID and legacy bare message_id)
    const candidateIds = [scopedTgMsgId];
    if (messageId !== undefined && messageId !== null && String(messageId).trim() !== '') {
      candidateIds.push(String(messageId));
    }
    const existingMessage = await Message.findOne({
      conversationId: conversation._id,
      role: 'user',
      waMessageId: { $in: candidateIds },
    });
    if (existingMessage) {
      markRecentTgMessage(scopedTgMsgId);
      logger.info('[DEDUPLICATION_DB_HIT] Duplicate Telegram message already in this conversation', {
        conversationId: conversation._id,
        scopedTgMsgId,
      });
      return;
    }

    // 5. GUARANTEED PERSISTENCE OF CUSTOMER MESSAGE BEFORE AI CHECKS
    const userContent =
      text ||
      fallbackText ||
      (contact ? `[Contact Shared: ${contact.phone_number}]` : '[Telegram message received]');
    const persistedMsg = await conversation.addMessage({
      role: 'user',
      content: userContent,
      waMessageId: scopedTgMsgId,
      type: msgType || (contact ? 'contacts' : 'text'),
      media: media || undefined,
      timestamp: new Date(timestamp ? timestamp * 1000 : Date.now()),
    });
    conversation.lastMessageAt = new Date();
    conversation.isRead = false;
    await conversation.save();

    // Mark in-memory dedup ONLY after successful persistence
    markRecentTgMessage(scopedTgMsgId);

    logger.info('[CUSTOMER_MESSAGE_PERSISTED] Customer message saved to database', {
      conversationId: conversation._id,
      messageDbId: persistedMsg?._id,
      waMessageId: scopedTgMsgId,
    });

    // 6. REAL-TIME INBOX BROADCAST (WITH ACTUAL PERSISTED MESSAGES)
    const currentMessages = await conversation.getRecentMessages();
    emitToUser(tgAccount.user.toString(), 'conversation_updated', {
      conversationId: conversation._id,
      messages: currentMessages,
      platform: 'telegram',
      status: conversation.status,
      isRead: false,
      lastMessageAt: conversation.lastMessageAt,
      customerTgId: fromId.toString(),
      customerUsername: conversation.customerUsername || fromUsername,
      customerName: conversation.customerName || fromName,
      customerPhone: conversation.customerPhone || contact?.phone_number || '',
    }, tgAccount.organization?.toString());

    emitNotification(tgAccount.user.toString(), {
      type: 'new_message',
      title: '✈️ New Telegram Message',
      message: `${conversation.customerName || fromName || fromUsername || fromId}: ${userContent.slice(0, 60)}${userContent.length > 60 ? '…' : ''}`,
      conversationId: conversation._id,
      platform: 'telegram',
    }, tgAccount.organization?.toString());

    const tgService = new TelegramService(tgAccount.botToken);

    // 7. Handle Contact Sharing
    if (contact) {
      logger.info(`[CONTACT_SHARED] Handled contact share for Telegram user ${fromId}`);
      const contactReply = "Thank you! Your phone number has been verified. How can we assist you today?";
      const sentContact = await tgService.sendTextMessage(chatId, contactReply).catch(() => null);
      await persistAndEmitTelegramReply({ tgAccount, conversation, chatId, content: contactReply, sentMsg: sentContact });
      return;
    }

    // 8. Handle /start Command
    if (text === '/start') {
      const welcomeMsg = agent?.greetingMessage || "Welcome! Please let us know how we can help you today.";
      const sentWelcome = await tgService.sendTextMessage(chatId, welcomeMsg, {
        reply_markup: {
          keyboard: [[{ text: "📱 Share Mobile Number", request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        }
      }).catch(() => null);
      if (sentWelcome?.result?.message_id) {
        await conversation.addMessage({
          role: 'assistant',
          content: welcomeMsg,
          waMessageId: `tg:${tgAccount._id}:${chatId}:${sentWelcome.result.message_id}`,
          type: 'text',
          status: 'sent',
          tokens: 0,
        }).catch(() => {});
        const welcomeMessages = await conversation.getRecentMessages();
        emitToUser(tgAccount.user.toString(), 'conversation_updated', {
          conversationId: conversation._id,
          messages: welcomeMessages,
          platform: 'telegram',
          status: conversation.status,
          lastMessageAt: conversation.lastMessageAt,
        }, tgAccount.organization?.toString());
      }
      return;
    }

    // Non-text media without text/caption is safely persisted in Inbox above; skip AI reply
    if (!text) {
      logger.info('[TELEGRAM_MEDIA_PERSISTED] Non-text Telegram message saved to Inbox without AI reply', {
        conversationId: conversation._id,
        type: msgType,
      });
      return;
    }

    // 9. Check Human Handoff State
    if (conversation.status === 'human_handoff') {
      logger.info('[HUMAN_HANDOFF_ACTIVE] Conversation is in human handoff; message preserved in inbox', {
        conversationId: conversation._id,
        reason: 'HUMAN_HANDOFF_ACTIVE',
      });
      return;
    }

    // 10. Check Human Handoff Keywords
    if (agent && AIService.shouldHandoffToHuman(text, agent.humanHandoffKeywords)) {
      logger.info('[HUMAN_HANDOFF_TRIGGERED] Human handoff requested via keywords', { conversationId: conversation._id });
      conversation.status = 'human_handoff';
      await conversation.addMessage({
        role: 'system',
        content: 'System: Human handoff requested. Awaiting human agent response.',
        timestamp: new Date(),
      });
      await conversation.save();

      const handoffMessages = await conversation.getRecentMessages();
      emitToUser(tgAccount.user.toString(), 'conversation_updated', {
        conversationId: conversation._id,
        messages: handoffMessages,
        platform: 'telegram',
      }, tgAccount.organization?.toString());

      emitNotification(tgAccount.user.toString(), {
        type: 'human_handoff',
        title: 'Human Handoff Requested',
        message: `Telegram: ${conversation.customerName || fromName || fromUsername || fromId} requested human support.`,
        conversationId: conversation._id,
        platform: 'telegram',
      }, tgAccount.organization?.toString());

      const handoffMsg = agent.humanHandoffMessage || "Connecting you to a human agent. Please hold on...";
      const sentHandoff = await tgService.sendTextMessage(chatId, handoffMsg).catch(() => null);
      await persistAndEmitTelegramReply({ tgAccount, conversation, chatId, content: handoffMsg, sentMsg: sentHandoff });
      return;
    }

    // 11. Check Agent Eligibility
    if (!agent) {
      logger.warn('[ROUTING_NO_AGENT] No active agent configured or routed; customer message safely preserved in inbox for manual reply', {
        conversationId: conversation._id,
        organizationId: tgAccount.organization,
        reason: 'NO_ACTIVE_AGENT',
      });
      return;
    }

    logger.info('[AGENT_SELECTED] Active agent eligible for Telegram conversation', {
      agentId: agent._id,
      agentName: agent.name,
    });

    // 12. Check User Credits and Plan Limits
    let creditCost = 1;
    const user = await User.findById(tgAccount.user).select('+usage +subscription');
    if (user) {
      const Plan = require('../models/Plan');
      const userPlan = await Plan.findOne({ code: user.subscription?.plan || 'free' });
      creditCost = userPlan ? userPlan.agentMsgCreditCost : 1;

      if ((user.subscription?.credits ?? 0) < creditCost) {
        logger.warn('[CREDIT_LIMIT_REACHED] User out of credits for Telegram AI response; message preserved for manual reply', {
          userId: user._id,
          reason: 'INSUFFICIENT_CREDITS',
        });
        emitNotification(tgAccount.user.toString(), {
          type: 'system_alert',
          title: 'AI Credits Exhausted',
          message: 'Telegram AI response paused: insufficient credits. Please recharge.',
          conversationId: conversation._id,
          platform: 'telegram',
        }, tgAccount.organization?.toString());
        return;
      }

      const limits = await user.getPlanLimits();
      if (user.usage?.messagesThisMonth >= limits.messages) {
        logger.warn('[PLAN_LIMIT_REACHED] User hit monthly message limit; message preserved for manual reply', {
          userId: user._id,
          reason: 'MONTHLY_LIMIT_EXCEEDED',
        });
        return;
      }
      logger.info('[CREDIT_CHECK_PASSED] User has sufficient credits and quota for Telegram AI response');
    }

    // 13. Check Business Hours
    const withinHours = AIService.isWithinBusinessHours(agent.businessHours);
    if (!withinHours && agent.outOfHoursMessage) {
      logger.info('[OUT_OF_HOURS] Telegram message received outside business hours', { conversationId: conversation._id });
      const sentOoh = await tgService.sendTextMessage(chatId, agent.outOfHoursMessage).catch(() => null);
      await persistAndEmitTelegramReply({ tgAccount, conversation, chatId, content: agent.outOfHoursMessage, sentMsg: sentOoh });
      return;
    }

    // 14. Check Keyword Triggers
    const matchedTrigger = await checkKeywordMatch(tgAccount.organization, text, 'telegram', 'DM', agent._id);
    if (matchedTrigger && matchedTrigger.action === 'SEND_MESSAGE') {
      logger.info(`[KEYWORD_TRIGGER_MATCHED] Matched keyword trigger ${matchedTrigger._id} for Telegram user ${fromId}`);
      let sentMsg;
      try {
        if (matchedTrigger.mediaType === 'image' && matchedTrigger.mediaUrl) {
          sentMsg = await tgService.sendPhoto(chatId, matchedTrigger.mediaUrl, matchedTrigger.response);
        } else if (matchedTrigger.mediaType === 'video' && matchedTrigger.mediaUrl) {
          sentMsg = await tgService.sendVideo(chatId, matchedTrigger.mediaUrl, matchedTrigger.response);
        } else {
          sentMsg = await tgService.sendTextMessage(chatId, matchedTrigger.response);
        }

        await conversation.addMessage({
          role: 'assistant',
          content: matchedTrigger.response || '[Media Sent]',
          waMessageId: sentMsg?.result?.message_id
            ? `tg:${tgAccount._id}:${chatId}:${sentMsg.result.message_id}`
            : undefined,
          type: matchedTrigger.mediaType !== 'none' ? matchedTrigger.mediaType : 'text',
          media: matchedTrigger.mediaUrl ? { url: matchedTrigger.mediaUrl } : null,
          status: 'sent',
          tokens: 0,
        });

        logger.info('[KEYWORD_REPLY_PERSISTED] Telegram keyword response sent and saved to inbox');
        const updatedMessages = await conversation.getRecentMessages();
        emitToUser(tgAccount.user.toString(), 'conversation_updated', {
          conversationId: conversation._id,
          messages: updatedMessages,
          platform: 'telegram',
        }, tgAccount.organization?.toString());
      } catch (triggerErr) {
        logger.error(`[KEYWORD_SEND_FAILED] Failed to send Telegram keyword response: ${triggerErr.message}`);
      }
      return;
    }

    // 15. Context Preparation & AI Generation
    const contextMessages = (await conversation.getRecentMessages(20))
      .filter((m) => m.role !== 'system')
      .slice(-(agent.contextWindow * 2))
      .map((m) => ({ role: m.role, content: m.content }));

    // Send typing indicator
    await tgService.sendAction(chatId, 'typing').catch(() => {});
    emitToUser(tgAccount.user.toString(), 'ai_typing', { conversationId: conversation._id, isTyping: true }, tgAccount.organization?.toString());

    logger.info('[AI_ORCHESTRATION_STARTED] Starting AI response generation for Telegram', {
      conversationId: conversation._id,
      agentId: agent._id,
      contextCount: contextMessages.length,
    });

    let aiResult = null;
    try {
      aiResult = await AIService.generate(agent, contextMessages.slice(0, -1), text, 'telegram', false, '', '', `tg:${conversation._id}`);
    } catch (aiErr) {
      logger.error(`[AI_ORCHESTRATION_FAILED] AIService error for Telegram: ${aiErr.message}`, {
        conversationId: conversation._id,
        reason: 'AI_ORCHESTRATION_ERROR',
      });
    } finally {
      emitToUser(tgAccount.user.toString(), 'ai_typing', { conversationId: conversation._id, isTyping: false }, tgAccount.organization?.toString());
    }

    if (!aiResult || !aiResult.content) {
      logger.warn('[AI_GENERATION_EMPTY] AI returned empty or null content for Telegram message; message preserved without fabricating reply', {
        conversationId: conversation._id,
        reason: 'EMPTY_AI_RESPONSE',
      });
      return;
    }

    const cleanReply = AIService.sanitizeForPlatform(aiResult.content, 'telegram') || "Sorry, I am unable to process that right now.";

    // 16. Outbound Send to Telegram API
    let sentMsg = null;
    let sendFailed = false;
    try {
      sentMsg = await tgService.sendTextMessage(chatId, cleanReply);
      logger.info('[TELEGRAM_SEND_SUCCESS] Outbound message sent to Telegram API', {
        messageId: sentMsg?.result?.message_id,
        chatId,
      });
    } catch (sendErr) {
      sendFailed = true;
      const sanitizedStatus = sendErr.response?.status || sendErr.status || 500;
      const sanitizedCode = sendErr.response?.data?.error_code || 'TELEGRAM_ERROR';
      const sanitizedMsg = sendErr.response?.data?.description || sendErr.message;
      logger.error('[TELEGRAM_SEND_FAILED] Telegram Send API failed', {
        status: sanitizedStatus,
        errorCode: sanitizedCode,
        errorMessage: sanitizedMsg,
        conversationId: conversation._id,
      });
    }

    // 17. PERSIST ASSISTANT REPLY ONLY IF SEND SUCCEEDED
    if (!sendFailed && sentMsg) {
      const assistantMsg = await conversation.addMessage({
        role: 'assistant',
        content: cleanReply,
        waMessageId: sentMsg?.result?.message_id
          ? `tg:${tgAccount._id}:${chatId}:${sentMsg.result.message_id}`
          : undefined,
        type: 'text',
        status: 'sent',
        tokens: aiResult.tokensUsed || 0,
        responseTime: aiResult.responseTime || 0,
      });

      conversation.totalMessages = (conversation.totalMessages || 0) + 2;
      conversation.totalTokensUsed = (conversation.totalTokensUsed || 0) + (aiResult.tokensUsed || 0);
      conversation.lastMessageAt = new Date();
      conversation.isRead = false;
      await conversation.save();

      logger.info('[ASSISTANT_REPLY_PERSISTED] Telegram assistant reply saved to database', {
        conversationId: conversation._id,
        messageId: assistantMsg?._id,
      });

      // Real-time inbox update with both messages
      const updatedMessages = await conversation.getRecentMessages();
      emitToUser(tgAccount.user.toString(), 'conversation_updated', {
        conversationId: conversation._id,
        messages: updatedMessages,
        platform: 'telegram',
        customerTgId: fromId.toString(),
        customerUsername: conversation.customerUsername,
        customerName: conversation.customerName,
      }, tgAccount.organization?.toString());

      emitNotification(tgAccount.user.toString(), {
        type: 'new_message',
        title: '✈️ New Telegram Message',
        message: `${conversation.customerName || fromName || fromUsername || fromId}: ${userContent.slice(0, 60)}${userContent.length > 60 ? '…' : ''}`,
        conversationId: conversation._id,
        platform: 'telegram',
      }, tgAccount.organization?.toString());

      // Deduct credits & log transaction (guard-blocked replies are free)
      if (!aiResult.blocked) {
        await creditHelper.deductCredits(tgAccount.user, creditCost).catch(() => {});
        await creditHelper.logTransaction({
          userId: tgAccount.user,
          type: 'deduction',
          amount: creditCost,
          description: `AI Agent: Telegram reply to ${fromName || fromUsername || fromId}`,
          metadata: { conversationId: conversation._id, platform: 'telegram' },
        }).catch(() => {});
      }

      // Update agent stats
      await Agent.findByIdAndUpdate(agent._id, {
        $inc: {
          'stats.totalMessages': 2,
          'stats.totalConversations': conversation.totalMessages === 2 ? 1 : 0,
        },
      }).catch(() => {});

      logger.info(`[PIPELINE_COMPLETE] Telegram AI reply cycle completed for ${fromId}`);
    } else if (sendFailed) {
      logger.warn('[ASSISTANT_REPLY_SKIPPED] Telegram assistant reply not persisted because API send failed. Customer message remains intact for manual reply.', {
        conversationId: conversation._id,
      });
    }

  } catch (err) {
    if (conversation?._id && tgAccount?.user) {
      emitToUser(tgAccount.user.toString(), 'ai_typing', { conversationId: conversation._id, isTyping: false }, tgAccount.organization?.toString());
    }
    logger.error(`[TELEGRAM_PIPELINE_ERROR] Error processing Telegram webhook task: ${err.message}`, { stack: err.stack });
    throw err;
  }
};
