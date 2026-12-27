const mongoose = require('mongoose');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const Deal = require('../models/Deal');
const Broadcast = require('../models/Broadcast');
const Organization = require('../models/Organization');
const AppError = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');
const WhatsAppService = require('../services/whatsappService');
const TelegramService = require('../services/telegramService');
const InstagramService = require('../services/instagramService');
const FacebookService = require('../services/facebookService');
const CloudinaryService = require('../services/cloudinaryService');
const { emitToUser } = require('../utils/socket');
const { safeDecrypt } = require('../utils/encryption');
const logger = require('../utils/logger');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const tokenDecryptError = () =>
  new AppError('WhatsApp access token could not be decrypted. Please reconnect your WhatsApp account in Integrations.', 400);

// Helper to get consistent base filter for multi-tenancy.
// Legacy conversations created before multi-tenancy have no `organization`;
// they are still included for the owning user so old threads stay visible.
const getBaseFilter = async (req) => {
  if (req.query?.global === 'true' && req.user) {
    const orgs = await Organization.find({ 'members.user': req.user._id, isActive: true }).select('_id');
    const orgIds = orgs.map(org => org._id);
    return { organization: { $in: orgIds } };
  }
  return req.organization
    ? {
        $and: [{
          $or: [
            { organization: req.organization._id },
            { organization: null, user: req.user._id },
          ],
        }],
      }
    : { user: req.user._id };
};

exports.getConversations = async (req, res, next) => {
  try {
    const { status, agentId, platform, page = 1, limit = 20, search } = req.query;
    const filter = await getBaseFilter(req);

    if (status) filter.status = status;
    if (platform) filter.platform = platform;
    if (agentId) filter.agent = agentId;
    if (typeof search === 'string' && search.trim()) {
      const safeRegex = escapeRegex(search.trim().slice(0, 80));
      // Use $and so this does not overwrite the tenancy $and/$or filter.
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { customerPhone: { $regex: safeRegex, $options: 'i' } },
            { customerName: { $regex: safeRegex, $options: 'i' } },
          ],
        },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [conversations, total] = await Promise.all([
      Conversation.find(filter)
        .populate('agent', 'name aiProvider')
        .select('-messages')
        .sort({ lastMessageAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      Conversation.countDocuments(filter),
    ]);

    res.status(200).json({
      status: 'success',
      results: conversations.length,
      total,
      totalPages: Math.ceil(total / limit),
      currentPage: Number(page),
      data: { conversations },
    });
  } catch (err) {
    next(err);
  }
};

exports.getConversation = async (req, res, next) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      ...(await getBaseFilter(req))
    }).populate('agent', 'name aiProvider model');

    if (!conversation) return next(new AppError('Conversation not found.', 404));

    // Mark as read
    if (!conversation.isRead) {
      conversation.isRead = true;
      await conversation.save();
    }

    // Fetch recent messages to maintain frontend compatibility
    const messages = await conversation.getRecentMessages(50);
    const conversationData = conversation.toObject();
    conversationData.messages = messages;

    res.status(200).json({ status: 'success', data: { conversation: conversationData } });
  } catch (err) {
    next(err);
  }
};

exports.replyToConversation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { message, replyToMessageId } = req.body;
    if (!message) return next(new AppError('Message is required.', 400));

    const populateAccounts = (query) =>
      query
        .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId' })
        .populate({ path: 'telegramAccount', select: '+botToken' })
        .populate({ path: 'instagramAccount', select: '+pageAccessToken +instagramAccessToken authMethod pageId igAccountId instagramUserId instagramAppScopedId' })
        .populate({ path: 'facebookAccount', select: '+pageAccessToken pageId' });

    let conversation = await populateAccounts(
      Conversation.findOne({ _id: id, ...(await getBaseFilter(req)) })
    );

    // Legacy conversations created before multi-tenancy have no organization
    // and would otherwise 404 even though they are visible in the inbox.
    if (!conversation) {
      conversation = await populateAccounts(
        Conversation.findOne({ _id: id, user: req.user._id, organization: null })
      );
      if (conversation && req.organization?._id) {
        conversation.organization = req.organization._id;
        await conversation.save().catch(() => {});
        logger.info('[CONVERSATION_ORG_BACKFILLED] Re-scoped legacy conversation on reply', {
          conversationId: conversation._id,
          organizationId: req.organization._id,
        });
      }
    }

    if (!conversation) return next(new AppError('Conversation not found.', 404));

    let sentMsg;

    if (conversation.platform === 'whatsapp') {
      let waAccount = conversation.whatsappAccount;
      if (!waAccount || !waAccount.accessToken) {
        const WhatsappAccount = require('../models/WhatsappAccount');
        waAccount = await WhatsappAccount.findOne({
          $or: [
            ...(conversation.organization ? [{ organization: conversation.organization }] : []),
            ...(conversation.user ? [{ user: conversation.user }] : []),
          ],
          status: { $ne: 'disconnected' },
          isActive: { $ne: false },
        }).select('+accessToken phoneNumberId');
      }
      if (!waAccount) return next(new AppError('WhatsApp account not connected.', 400));
      let waToken;
      try {
        waToken = safeDecrypt(waAccount.accessToken);
      } catch (_) {
        return next(tokenDecryptError());
      }
      if (!waToken) return next(new AppError('WhatsApp access token is missing. Please reconnect the account.', 400));
      const waService = new WhatsAppService(waToken, waAccount.phoneNumberId);
      sentMsg = await waService.sendTextMessage(conversation.customerPhone, message, replyToMessageId);
    } else if (conversation.platform === 'telegram') {
      let tgAccount = conversation.telegramAccount;
      if (!tgAccount || !tgAccount.botToken) {
        const TelegramAccount = require('../models/TelegramAccount');
        tgAccount = await TelegramAccount.findOne({
          $or: [
            ...(conversation.organization ? [{ organization: conversation.organization }] : []),
            ...(conversation.user ? [{ user: conversation.user }] : []),
          ],
          status: 'connected',
          isActive: true,
        }).select('+botToken');
        if (tgAccount && !conversation.telegramAccount) {
          conversation.telegramAccount = tgAccount._id;
        }
      }
      if (!tgAccount || !tgAccount.botToken) return next(new AppError('Telegram account not connected.', 400));
      const tgService = new TelegramService(tgAccount.botToken);
      const tgOptions = {};
      if (replyToMessageId) {
        const rawReplyId = String(replyToMessageId).split(':').pop();
        const numericReplyId = Number(rawReplyId);
        if (Number.isInteger(numericReplyId) && numericReplyId > 0) {
          tgOptions.reply_to_message_id = numericReplyId;
        }
      }
      sentMsg = await tgService.sendTextMessage(conversation.customerTgId, message, tgOptions);
    } else if (conversation.platform === 'instagram') {
      const igAccount = conversation.instagramAccount;
      if (!igAccount) return next(new AppError('Instagram account not connected.', 400));
      const igService = InstagramService.fromAccount(igAccount);
      sentMsg = await igService.sendTextMessage(igAccount.igAccountId, conversation.customerIgId, message, replyToMessageId);
    } else if (conversation.platform === 'facebook') {
      let fbAccount = conversation.facebookAccount;
      if (!fbAccount) {
        // Fallback: if reference is broken (e.g. integration reconnected), find active account for org
        const FacebookAccount = require('../models/FacebookAccount');
        fbAccount = await FacebookAccount.findOne({ 
          organization: conversation.organization, 
          status: 'connected', 
          isActive: true 
        }).select('+pageAccessToken');
      }
      if (!fbAccount) return next(new AppError('Facebook account not connected.', 400));
      const fbService = new FacebookService(fbAccount.pageAccessToken, fbAccount.pageId);
      sentMsg = await fbService.sendTextMessage(conversation.customerFbId, message, replyToMessageId);
    } else {
      return next(new AppError('Unsupported platform.', 400));
    }

    const tgResultMessageId = sentMsg?.result?.message_id;
    const tgAccountId = conversation.telegramAccount?._id || conversation.telegramAccount;
    const externalMessageId =
      conversation.platform === 'telegram' && tgResultMessageId !== undefined && tgResultMessageId !== null
        ? `tg:${tgAccountId || 'bot'}:${conversation.customerTgId}:${tgResultMessageId}`
        : sentMsg?.messages?.[0]?.id || sentMsg?.message_id || '';

    // Save assistant message
    await conversation.addMessage({
      role: 'assistant',
      content: message,
      waMessageId: externalMessageId,
      replyToMessageId: replyToMessageId || null,
      type: 'text',
      status: 'sent',
      timestamp: new Date(),
    });

    conversation.totalMessages += 1;
    conversation.lastMessageAt = new Date();
    if (conversation.status === 'closed') {
      conversation.status = 'active';
    }
    await conversation.save();

    // Emit to update socket clients
    emitToUser(
      req.user._id.toString(),
      'conversation_updated',
      {
        conversationId: conversation._id,
        messages: await conversation.getRecentMessages(),
        platform: conversation.platform,
        status: conversation.status,
        lastMessageAt: conversation.lastMessageAt,
      },
      conversation.organization?.toString()
    );

    res.status(200).json({ status: 'success', data: { conversation } });
  } catch (err) {
    next(err);
  }
};

exports.closeConversation = async (req, res, next) => {
  try {
    const conversation = await Conversation.findOneAndUpdate(
      { _id: req.params.id, ...(await getBaseFilter(req)) },
      { status: 'closed', resolvedAt: new Date() },
      { new: true }
    );
    if (!conversation) return next(new AppError('Conversation not found.', 404));

    await conversation.addMessage({
      role: 'system',
      content: 'System: Conversation closed.',
      timestamp: new Date(),
    });
    await conversation.save();

    res.status(200).json({ status: 'success', data: { conversation } });
  } catch (err) {
    next(err);
  }
};

exports.toggleStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['active', 'human_handoff', 'closed'].includes(status)) {
      return next(new AppError('Invalid status.', 400));
    }

    const conversation = await Conversation.findOneAndUpdate(
      { _id: req.params.id, ...(await getBaseFilter(req)) },
      { status },
      { new: true }
    );

    if (!conversation) return next(new AppError('Conversation not found.', 404));

    // Add a system message to indicate status change
    const statusLabel = status === 'active' ? 'AI Agent' : status === 'human_handoff' ? 'Human Agent' : 'Closed';
    await conversation.addMessage({
      role: 'system',
      content: `System: Conversation assigned to ${statusLabel}.`,
      timestamp: new Date(),
    });
    await conversation.save();

    res.status(200).json({ status: 'success', data: { conversation } });
  } catch (err) {
    next(err);
  }
};



exports.getDashboardStats = async (req, res, next) => {
  try {
    const baseFilter = await getBaseFilter(req);
    const userId = req.user._id;
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfWeek = new Date(now.setDate(now.getDate() - now.getDay()));

    const [
      totalConversations,
      activeConversations,
      monthlyConversations,
      unreadCount,
      weeklyMessages,
      avgResponseTime,
      platformBreakdown,
      handoffCount,
      activeBroadcasts,
      dealsData,
      topAgents,
      recentDeals
    ] = await Promise.all([
      Conversation.countDocuments(baseFilter),
      Conversation.countDocuments({ ...baseFilter, status: 'active' }),
      Conversation.countDocuments({ ...baseFilter, createdAt: { $gte: startOfMonth } }),
      Conversation.countDocuments({ ...baseFilter, isRead: false }),
      Conversation.aggregate([
        { $match: { ...baseFilter, createdAt: { $gte: startOfWeek } } },
        { $group: { _id: null, total: { $sum: '$totalMessages' } } },
      ]),
      Conversation.aggregate([
        { $match: baseFilter },
        { $unwind: '$messages' },
        { $match: { 'messages.role': 'assistant', 'messages.responseTime': { $exists: true } } },
        { $group: { _id: null, avg: { $avg: '$messages.responseTime' } } },
      ]),
      Conversation.aggregate([
        { $match: baseFilter },
        { $group: { _id: '$platform', count: { $sum: 1 } } },
      ]),
      Conversation.countDocuments({ ...baseFilter, status: 'human_handoff' }),
      Broadcast.countDocuments({ ...baseFilter, status: 'IN_PROGRESS' }),
      Deal.aggregate([
        { $match: baseFilter },
        { $group: { _id: null, totalPipelineValue: { $sum: '$amount' }, dealsCount: { $sum: 1 } } }
      ]),
      Conversation.aggregate([
        { $match: baseFilter },
        { $group: { _id: '$agent', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 3 },
        { $lookup: { from: 'agents', localField: '_id', foreignField: '_id', as: 'agentInfo' } },
        { $unwind: { path: '$agentInfo', preserveNullAndEmptyArrays: true } }
      ]),
      Deal.find(baseFilter).sort({ createdAt: -1 }).limit(3).lean()
    ]);

    // Daily message count for last 7 days
    const dailyStats = await Conversation.aggregate([
      { $match: { ...baseFilter, lastMessageAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$lastMessageAt' } }, count: { $sum: '$totalMessages' } } },
      { $sort: { _id: 1 } },
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        totalConversations,
        activeConversations,
        monthlyConversations,
        unreadCount,
        weeklyMessages: weeklyMessages[0]?.total || 0,
        avgResponseTime: Math.round(avgResponseTime[0]?.avg || 0),
        dailyStats,
        platformBreakdown: platformBreakdown.map((p) => ({ platform: p._id || 'whatsapp', count: p.count })),
        handoffCount,
        activeBroadcasts,
        pipelineValue: dealsData[0]?.totalPipelineValue || 0,
        dealsCount: dealsData[0]?.dealsCount || 0,
        topAgents: topAgents.map(a => ({
          name: a.agentInfo?.name || 'Unknown Agent',
          count: a.count
        })),
        recentDeals,
        usage: {
          messagesThisMonth: req.user.usage?.messagesThisMonth || 0,
          limit: (await req.user.getPlanLimits()).messages,
          plan: req.user.subscription?.plan,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

// ─── LEAD INTELLIGENCE DASHBOARD ─────────────────────────────────────────────
exports.getLeadsDashboard = async (req, res, next) => {
  try {
    const { platform, status, search, page = 1, limit = 20 } = req.query;
    const leadIntelligenceService = require('../services/leadIntelligenceService');
    const baseFilter = await getBaseFilter(req);

    const result = await leadIntelligenceService.queryLeads({
      baseFilter,
      platform,
      status,
      search,
      page,
      limit
    });

    res.status(200).json({
      status: 'success',
      total: result.total,
      totalPages: result.totalPages,
      currentPage: result.page,
      data: {
        leads: result.leads,
        summary: result.summary,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.getConversationTemplates = async (req, res, next) => {
  try {
    const { id } = req.params;
    const conversation = await Conversation.findOne({ _id: id, ...(await getBaseFilter(req)) })
      .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId wabaId' });

    if (!conversation) return next(new AppError('Conversation not found.', 404));
    if (conversation.platform !== 'whatsapp') {
      return res.status(200).json({ status: 'success', data: { templates: [] } });
    }

    const waAccount = conversation.whatsappAccount;
    if (!waAccount) return next(new AppError('WhatsApp account not connected.', 400));

    let waToken;
    try {
      waToken = safeDecrypt(waAccount.accessToken);
    } catch (_) {
      return next(tokenDecryptError());
    }
    if (!waToken) return next(new AppError('WhatsApp access token is missing. Please reconnect the account.', 400));
    const waService = new WhatsAppService(waToken, waAccount.phoneNumberId);
    
    let templates = [];
    try {
      if (waAccount.wabaId) {
        const result = await waService.getMessageTemplates(waAccount.wabaId);
        templates = result.data || [];
      }
    } catch (err) {
      logger.warn(`Could not fetch templates from Meta API: ${err.message}. Returning defaults.`);
      // Default fallback templates
      templates = [
        {
          name: 'hello_world',
          language: 'en_US',
          category: 'UTILITY',
          components: [
            { type: 'BODY', text: 'Hello! Thank you for contacting us. We wanted to follow up on your last message.' }
          ]
        },
        {
          name: 'utility_notification',
          language: 'en_US',
          category: 'UTILITY',
          components: [
            { type: 'BODY', text: 'Hi, this is a message from our team regarding your query. Please reply to resume the conversation.' }
          ]
        }
      ];
    }

    res.status(200).json({ status: 'success', data: { templates } });
  } catch (err) {
    next(err);
  }
};

exports.sendTemplateReply = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { templateName, languageCode, components } = req.body;
    if (!templateName) return next(new AppError('Template name is required.', 400));

    const conversation = await Conversation.findOne({ _id: id, ...(await getBaseFilter(req)) })
      .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId' });

    if (!conversation) return next(new AppError('Conversation not found.', 404));
    if (conversation.platform !== 'whatsapp') {
      return next(new AppError('Templates are only supported for WhatsApp conversations.', 400));
    }

    const waAccount = conversation.whatsappAccount;
    if (!waAccount) return next(new AppError('WhatsApp account not connected.', 400));

    let waToken;
    try {
      waToken = safeDecrypt(waAccount.accessToken);
    } catch (_) {
      return next(tokenDecryptError());
    }
    if (!waToken) return next(new AppError('WhatsApp access token is missing. Please reconnect the account.', 400));
    const waService = new WhatsAppService(waToken, waAccount.phoneNumberId);
    
    const lang = languageCode || 'en_US';
    const comp = components || [];

    const Template = require('../models/Template');
    const templateDoc = await Template.findOne({ name: templateName, organization: conversation.organization });
    const category = templateDoc ? templateDoc.category : 'UTILITY';

    const sentMsg = await waService.sendTemplateMessage(
      conversation.customerPhone,
      templateName,
      lang,
      comp,
      category
    );

    // Save assistant message in conversation
    const displayContent = `[Template Message: ${templateName}]`;
    await conversation.addMessage({
      role: 'assistant',
      content: displayContent,
      waMessageId: sentMsg?.messages?.[0]?.id || '',
      type: 'text',
      status: 'sent',
      timestamp: new Date(),
    });

    conversation.totalMessages += 1;
    conversation.lastMessageAt = new Date();
    await conversation.save();

    // Emit socket event
    emitToUser(req.user._id.toString(), 'conversation_updated', {
      conversationId: conversation._id,
      messages: await conversation.getRecentMessages(),
    });

    res.status(200).json({ status: 'success', data: { conversation } });
  } catch (err) {
    next(err);
  }
};

exports.createConversationTemplate = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, category, language, bodyText } = req.body;

    if (!name || !category || !language || !bodyText) {
      return next(new AppError('All fields (name, category, language, bodyText) are required.', 400));
    }

    // Validate name format: lowercase alphanumeric and underscores only
    const nameRegex = /^[a-z0-9_]+$/;
    if (!nameRegex.test(name)) {
      return next(new AppError('Template name must contain only lowercase alphanumeric characters and underscores.', 400));
    }

    const conversation = await Conversation.findOne({ _id: id, ...(await getBaseFilter(req)) })
      .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId wabaId' });

    if (!conversation) return next(new AppError('Conversation not found.', 404));
    if (conversation.platform !== 'whatsapp') {
      return next(new AppError('Templates are only supported for WhatsApp conversations.', 400));
    }

    const waAccount = conversation.whatsappAccount;
    if (!waAccount) return next(new AppError('WhatsApp account not connected.', 400));
    if (!waAccount.wabaId) return next(new AppError('WhatsApp Business Account ID (WABA ID) is missing.', 400));

    let waToken;
    try {
      waToken = safeDecrypt(waAccount.accessToken);
    } catch (_) {
      return next(tokenDecryptError());
    }
    if (!waToken) return next(new AppError('WhatsApp access token is missing. Please reconnect the account.', 400));
    const waService = new WhatsAppService(waToken, waAccount.phoneNumberId);

    const templateData = {
      name,
      category,
      language,
      components: [
        {
          type: 'BODY',
          text: bodyText
        }
      ]
    };

    const result = await waService.createMessageTemplate(waAccount.wabaId, templateData);

    res.status(201).json({
      status: 'success',
      data: {
        template: result
      }
    });
  } catch (err) {
    next(err);
  }
};




exports.getMessages = async (req, res) => {
  try {
    const baseFilter = await getBaseFilter(req);
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      ...baseFilter
    }).select('_id').lean();

    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    const Message = require('../models/Message');
    const messages = await Message.find({ conversationId: conversation._id })
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit);

    // Return in chronological order for frontend
    res.status(200).json({ success: true, data: messages.reverse() });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.addTag = catchAsync(async (req, res, next) => {
  const { tag } = req.body;
  const conversation = await Conversation.findOneAndUpdate(
    { _id: req.params.id, organization: (req.organization?._id || req.user?.currentOrganization) },
    { $addToSet: { tags: tag } },
    { new: true }
  );
  if (!conversation) return next(new AppError('Conversation not found', 404));
  res.status(200).json({ status: 'success', data: { tags: conversation.tags } });
});

exports.removeTag = catchAsync(async (req, res, next) => {
  const { tag } = req.params;
  const conversation = await Conversation.findOneAndUpdate(
    { _id: req.params.id, organization: (req.organization?._id || req.user?.currentOrganization) },
    { $pull: { tags: tag } },
    { new: true }
  );
  if (!conversation) return next(new AppError('Conversation not found', 404));
  res.status(200).json({ status: 'success', data: { tags: conversation.tags } });
});

const SAFE_INLINE_MIME_PREFIXES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/', 'video/', 'application/pdf'];

const sanitizeServedMimeType = (mimeType) => {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (!base || base === 'image/svg+xml' || base === 'text/html' || base.includes('javascript')) {
    return 'application/octet-stream';
  }
  if (SAFE_INLINE_MIME_PREFIXES.some((prefix) => base === prefix || base.startsWith(prefix))) {
    return base;
  }
  return 'application/octet-stream';
};

const isCloudinaryEnabled = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/aac',
  'audio/amr',
  'audio/wav',
  'audio/webm',
  'video/mp4',
  'video/3gpp',
  'video/webm',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
]);

async function resolveWhatsAppAccountForConversation(conversation) {
  let waAccount = conversation.whatsappAccount;
  if (!waAccount || !waAccount.accessToken) {
    const WhatsappAccount = require('../models/WhatsappAccount');
    waAccount = await WhatsappAccount.findOne({
      $or: [
        ...(conversation.organization ? [{ organization: conversation.organization }] : []),
        ...(conversation.user ? [{ user: conversation.user }] : []),
      ],
      status: { $ne: 'disconnected' },
      isActive: { $ne: false },
    }).select('+accessToken phoneNumberId');
  }
  return waAccount;
}

/**
 * Authenticated backend proxy for WhatsApp media assets (stickers, audio/voice notes,
 * GIFs, images, videos, documents). Keeps Meta access tokens strictly server-side,
 * enforces workspace ownership and message membership, and prevents SSRF.
 */
exports.getConversationMedia = async (req, res, next) => {
  try {
    const { id, mediaId } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return next(new AppError('Invalid conversation ID.', 400));
    }
    if (!mediaId || !/^[A-Za-z0-9_-]{3,128}$/.test(String(mediaId))) {
      return next(new AppError('Invalid media ID.', 400));
    }

    const baseFilter = await getBaseFilter(req);
    let conversation = await Conversation.findOne({ _id: id, ...baseFilter })
      .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId' });

    if (!conversation) {
      conversation = await Conversation.findOne({ _id: id, user: req.user._id, organization: null })
        .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId' });
    }
    if (!conversation) {
      return next(new AppError('Conversation not found.', 404));
    }

    // Verify this mediaId actually belongs to a message in this conversation
    const linkedMessage = await Message.findOne({
      conversationId: conversation._id,
      $or: [
        { 'media.id': mediaId },
        { 'media.audioId': mediaId },
        { 'media.imageId': mediaId },
        { 'media.videoId': mediaId },
        { 'media.stickerId': mediaId },
        { 'media.documentId': mediaId },
      ],
    }).select('_id media type').lean();

    if (!linkedMessage) {
      return next(new AppError('Media not found in this conversation.', 404));
    }

    const waAccount = await resolveWhatsAppAccountForConversation(conversation);
    if (!waAccount) {
      return next(new AppError('WhatsApp account not connected.', 400));
    }

    let waToken;
    try {
      waToken = safeDecrypt(waAccount.accessToken);
    } catch (_) {
      return next(tokenDecryptError());
    }
    if (!waToken) {
      return next(new AppError('WhatsApp access token is missing.', 400));
    }

    const waService = new WhatsAppService(waToken, waAccount.phoneNumberId);
    const details = await waService.getMediaDetails(mediaId);
    if (!details?.url) {
      return next(new AppError('WhatsApp media is no longer available.', 404));
    }

    const { stream, status, headers } = await waService.downloadMediaStream(
      details.url,
      req.headers.range
    );

    const contentType = sanitizeServedMimeType(
      details.mimeType || headers['content-type'] || linkedMessage?.media?.mimeType
    );

    res.status(status === 206 ? 206 : 200);
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (headers['content-length']) {
      res.setHeader('Content-Length', headers['content-length']);
    }
    if (headers['content-range']) {
      res.setHeader('Content-Range', headers['content-range']);
    }
    if (headers['accept-ranges']) {
      res.setHeader('Accept-Ranges', headers['accept-ranges']);
    }

    stream.on('error', (streamErr) => {
      logger.warn(`[MEDIA_PROXY_STREAM_ERROR] ${streamErr.message}`);
      if (!res.headersSent) {
        res.status(502).json({ status: 'error', message: 'Failed to stream media.' });
      } else {
        res.end();
      }
    });

    stream.pipe(res);
  } catch (err) {
    next(err);
  }
};

/**
 * Send an outbound WhatsApp media reply (image, sticker, audio/voice note, GIF/video, document)
 * from the Inbox, persist it to MongoDB, and broadcast via Socket.IO.
 */
exports.replyWithMedia = async (req, res, next) => {
  let tempFilePath = null;
  let uploadedTempFilePath = null;
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return next(new AppError('Invalid conversation ID.', 400));
    }

    const rawUpload = req.files?.file
      ? (Array.isArray(req.files.file) ? req.files.file[0] : req.files.file)
      : req.file || null;

    if (!rawUpload) {
      return next(new AppError('Please attach a media file to send.', 400));
    }

    if (rawUpload.tempFilePath) {
      uploadedTempFilePath = rawUpload.tempFilePath;
    }

    const fileSize = Number(rawUpload.size || 0);
    if (rawUpload.truncated || fileSize > 16 * 1024 * 1024) {
      return next(new AppError('File exceeds the 16 MB WhatsApp media limit.', 400));
    }

    let fileBuffer = null;
    if (rawUpload.tempFilePath) {
      fileBuffer = await fs.promises.readFile(rawUpload.tempFilePath);
    } else if (Buffer.isBuffer(rawUpload.data)) {
      fileBuffer = rawUpload.data;
    } else if (Buffer.isBuffer(rawUpload.buffer)) {
      fileBuffer = rawUpload.buffer;
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return next(new AppError('Uploaded file is empty.', 400));
    }

    const rawMime = String(rawUpload.mimetype || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_UPLOAD_MIMES.has(rawMime)) {
      return next(new AppError(`Unsupported file type (${rawMime || 'unknown'}).`, 400));
    }

    const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 1024) : '';
    const replyToMessageId = typeof req.body?.replyToMessageId === 'string' ? req.body.replyToMessageId.trim() : null;
    const requestedType = typeof req.body?.mediaType === 'string' ? req.body.mediaType.trim().toLowerCase() : '';
    const isGifFlag = req.body?.isGif === 'true' || req.body?.isGif === true || rawMime === 'image/gif';
    const safeFilename = path.basename(rawUpload.name || rawUpload.originalname || 'attachment').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);

    const baseFilter = await getBaseFilter(req);
    let conversation = await Conversation.findOne({ _id: id, ...baseFilter })
      .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId' });
    if (!conversation) {
      conversation = await Conversation.findOne({ _id: id, user: req.user._id, organization: null })
        .populate({ path: 'whatsappAccount', select: '+accessToken phoneNumberId' });
    }
    if (!conversation) {
      return next(new AppError('Conversation not found.', 404));
    }
    if (conversation.platform !== 'whatsapp') {
      return next(new AppError('Media attachments in this reply bar are currently supported for WhatsApp conversations.', 400));
    }

    const waAccount = await resolveWhatsAppAccountForConversation(conversation);
    if (!waAccount) {
      return next(new AppError('WhatsApp account not connected.', 400));
    }
    let waToken;
    try {
      waToken = safeDecrypt(waAccount.accessToken);
    } catch (_) {
      return next(tokenDecryptError());
    }
    if (!waToken) {
      return next(new AppError('WhatsApp access token is missing. Please reconnect the account.', 400));
    }

    const waService = new WhatsAppService(waToken, waAccount.phoneNumberId);

    // Determine WhatsApp Cloud API message type
    let waType = 'document';
    if (rawMime === 'image/webp' || requestedType === 'sticker') {
      waType = 'sticker';
    } else if (rawMime === 'image/gif') {
      // WhatsApp Cloud API delivers GIFs as looping MP4 videos (does not accept raw image/gif uploads)
      waType = 'video';
    } else if (rawMime.startsWith('image/')) {
      waType = 'image';
    } else if (rawMime.startsWith('audio/')) {
      waType = 'audio';
    } else if (rawMime.startsWith('video/')) {
      waType = 'video';
    }

    let permanentUrl = null;
    let cloudinaryPublicId = null;
    let metaMediaId = null;
    let sentMsg = null;

    // Optional durable Cloudinary upload (also converts GIF -> MP4 for WhatsApp delivery!)
    if (isCloudinaryEnabled()) {
      try {
        let uploadSourcePath = uploadedTempFilePath;
        if (!uploadSourcePath) {
          const ext = path.extname(safeFilename).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
          tempFilePath = path.join(os.tmpdir(), `wa_out_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
          await fs.promises.writeFile(tempFilePath, fileBuffer);
          uploadSourcePath = tempFilePath;
        }
        const resourceType =
          waType === 'image' || waType === 'sticker'
            ? 'image'
            : waType === 'audio' || waType === 'video'
              ? 'video'
              : 'raw';
        const uploadResult = await CloudinaryService.upload(uploadSourcePath, {
          resource_type: rawMime === 'image/gif' ? 'image' : resourceType,
          folder: 'whatsapp_inbox_media',
        });
        permanentUrl = uploadResult?.url || null;
        cloudinaryPublicId = uploadResult?.public_id || null;
      } catch (cloudErr) {
        logger.warn(`[OUTBOUND_MEDIA_CLOUDINARY_FAILED] Proceeding with Meta upload: ${cloudErr.message}`);
      }
    }

    if (rawMime === 'image/gif') {
      if (permanentUrl && permanentUrl.includes('/image/upload/')) {
        // Cloudinary automatically converts uploaded GIFs to WhatsApp-compatible MP4 via .mp4 URL
        const mp4Url = permanentUrl.replace(/\.gif(\?.*)?$/i, '.mp4$1');
        sentMsg = await waService.sendVideoMessage(conversation.customerPhone, mp4Url, caption, replyToMessageId);
      } else {
        return next(
          new AppError(
            'WhatsApp requires GIFs to be sent as MP4 or via Cloudinary storage. Please upload an MP4 GIF or configure Cloudinary.',
            400
          )
        );
      }
    } else {
      const uploaded = await waService.uploadMediaToMeta(
        fileBuffer,
        rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime,
        fileBuffer.length,
        safeFilename
      );
      metaMediaId = uploaded?.id || null;
      if (!metaMediaId) {
        return next(new AppError('Failed to upload media to WhatsApp.', 502));
      }
      sentMsg = await waService.sendMediaById(
        conversation.customerPhone,
        waType,
        metaMediaId,
        { caption, filename: safeFilename },
        replyToMessageId
      );
    }

    const fallbackTextMap = {
      image: '[Image sent]',
      sticker: '[Sticker sent]',
      audio: '[Audio sent]',
      video: isGifFlag ? '[GIF sent]' : '[Video sent]',
      document: `[Document: ${safeFilename}]`,
    };

    const mediaPayload = {
      type: waType,
      id: metaMediaId,
      url: permanentUrl,
      mimeType: rawMime,
      filename: safeFilename,
      caption: caption || null,
      isVoice: waType === 'audio',
      isAnimated: waType === 'sticker' || isGifFlag,
      isGif: Boolean(isGifFlag),
      cloudinaryPublicId,
      requiresProxy: !permanentUrl && Boolean(metaMediaId),
    };

    await conversation.addMessage({
      role: 'assistant',
      content: caption || fallbackTextMap[waType] || '[Media sent]',
      waMessageId: sentMsg?.messages?.[0]?.id || '',
      replyToMessageId: replyToMessageId || null,
      type: waType,
      media: mediaPayload,
      status: 'sent',
      timestamp: new Date(),
    });

    conversation.totalMessages = (conversation.totalMessages || 0) + 1;
    conversation.lastMessageAt = new Date();
    if (conversation.status === 'closed') {
      conversation.status = 'active';
    }
    await conversation.save();

    const updatedMessages = await conversation.getRecentMessages();
    emitToUser(
      req.user._id.toString(),
      'conversation_updated',
      {
        conversationId: conversation._id,
        messages: updatedMessages,
        platform: 'whatsapp',
        customerPhone: conversation.customerPhone,
        customerName: conversation.customerName,
      },
      conversation.organization?.toString()
    );

    res.status(200).json({
      status: 'success',
      data: {
        conversation,
        messages: updatedMessages,
      },
    });
  } catch (err) {
    next(err);
  } finally {
    if (tempFilePath) {
      await fs.promises.unlink(tempFilePath).catch(() => {});
    }
    if (uploadedTempFilePath) {
      await fs.promises.unlink(uploadedTempFilePath).catch(() => {});
    }
  }
};
