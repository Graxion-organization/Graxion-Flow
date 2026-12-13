const mongoose = require('mongoose');
const PostAutomation = require('../models/PostAutomation');
const CommentDmLog = require('../models/CommentDmLog');
const InstagramAccount = require('../models/InstagramAccount');
const InstagramService = require('../services/instagramService');
const { resolveAccountCredentials } = require('../services/instagramLoginAuthService');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { emitToUser } = require('../utils/socket');

const {
  composeDmBody,
  sanitizeHttpUrl,
  ensurePageWebhookSubscribed,
  syncAutomationComments,
} = require('../services/commentDmEngine');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

exports.composeDmBody = composeDmBody;

exports.listAutomations = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const { platform = 'instagram', accountId } = req.query;

    const query = { organization: orgId };
    if (platform && ['instagram', 'facebook'].includes(platform)) {
      query.platform = platform;
    }
    if (accountId) {
      if (!mongoose.Types.ObjectId.isValid(accountId)) {
        return next(new AppError('Invalid account ID', 400));
      }
      query.accountId = new mongoose.Types.ObjectId(accountId);
    }

    const automations = await PostAutomation.find(query).sort({ updatedAt: -1 }).lean();

    const mediaIds = automations.map((a) => a.mediaId);
    const statsMatch = {
      organization: new mongoose.Types.ObjectId(orgId),
      ...(query.accountId ? { accountId: query.accountId } : {}),
      ...(mediaIds.length > 0 ? { mediaId: { $in: mediaIds } } : {}),
    };

    const statsRows = mediaIds.length > 0
      ? await CommentDmLog.aggregate([
          { $match: statsMatch },
          {
            $group: {
              _id: '$mediaId',
              total: { $sum: 1 },
              successCount: { $sum: { $cond: [{ $eq: ['$dmStatus', 'success'] }, 1, 0] } },
              failedCount: { $sum: { $cond: [{ $eq: ['$dmStatus', 'failed'] }, 1, 0] } },
              notStartedCount: { $sum: { $cond: [{ $eq: ['$dmStatus', 'not_started'] }, 1, 0] } },
              lastTriggeredAt: { $max: '$updatedAt' },
            },
          },
        ])
      : [];

    const statsMap = new Map(statsRows.map((row) => [row._id, row]));

    const enriched = automations.map((auto) => {
      const s = statsMap.get(auto.mediaId) || {
        total: 0,
        successCount: 0,
        failedCount: 0,
        notStartedCount: 0,
        lastTriggeredAt: null,
      };
      return {
        ...auto,
        runStatus: auto.isActive ? 'active' : 'not_started',
        stats: {
          total: s.total,
          success: s.successCount,
          failed: s.failedCount,
          notStarted: s.notStartedCount,
          lastTriggeredAt: s.lastTriggeredAt,
        },
      };
    });

    res.status(200).json({
      status: 'success',
      data: { automations: enriched },
    });
  } catch (err) {
    logger.error('Error in listAutomations:', err);
    next(err);
  }
};

exports.listLogs = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const { accountId, mediaId, status = 'all', search = '', limit = 100 } = req.query;

    const baseQuery = { organization: new mongoose.Types.ObjectId(orgId) };
    if (accountId) {
      if (!mongoose.Types.ObjectId.isValid(accountId)) {
        return next(new AppError('Invalid account ID', 400));
      }
      baseQuery.accountId = new mongoose.Types.ObjectId(accountId);
    }
    if (mediaId && typeof mediaId === 'string' && mediaId.trim()) {
      baseQuery.mediaId = mediaId.trim();
    }

    const filteredQuery = { ...baseQuery };
    if (['success', 'failed', 'not_started'].includes(status)) {
      filteredQuery.dmStatus = status;
    }

    const trimmedSearch = typeof search === 'string' ? search.trim() : '';
    if (trimmedSearch) {
      const safeRegex = escapeRegex(trimmedSearch);
      filteredQuery.$or = [
        { commenterUsername: { $regex: safeRegex, $options: 'i' } },
        { commentText: { $regex: safeRegex, $options: 'i' } },
        { mediaCaption: { $regex: safeRegex, $options: 'i' } },
        { reason: { $regex: safeRegex, $options: 'i' } },
      ];
    }

    const clampedLimit = Math.min(250, Math.max(1, parseInt(limit, 10) || 100));

    const [logs, summaryAgg] = await Promise.all([
      CommentDmLog.find(filteredQuery)
        .sort({ updatedAt: -1 })
        .limit(clampedLimit)
        .lean(),
      CommentDmLog.aggregate([
        { $match: baseQuery },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            success: { $sum: { $cond: [{ $eq: ['$dmStatus', 'success'] }, 1, 0] } },
            failed: { $sum: { $cond: [{ $eq: ['$dmStatus', 'failed'] }, 1, 0] } },
            notStarted: { $sum: { $cond: [{ $eq: ['$dmStatus', 'not_started'] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const summary = summaryAgg[0] || { total: 0, success: 0, failed: 0, notStarted: 0 };

    res.status(200).json({
      status: 'success',
      data: {
        logs,
        summary: {
          total: summary.total || 0,
          success: summary.success || 0,
          failed: summary.failed || 0,
          notStarted: summary.notStarted || 0,
        },
      },
    });
  } catch (err) {
    logger.error('Error in listLogs:', err);
    next(err);
  }
};

exports.saveAutomation = async (req, res, next) => {
  try {
    const {
      platform = 'instagram',
      accountId,
      mediaId,
      mediaCaption = '',
      mediaThumbnail = '',
      mediaType = '',
      triggerType,
      keywords,
      dmMessage,
      commentReply,
      isActive,
      hasButton,
      buttonText,
      buttonNextMessage,
      buttonNextLink,
    } = req.body;

    if (!platform || !accountId || !mediaId || !triggerType || !dmMessage || !commentReply) {
      return next(new AppError('Missing required fields', 400));
    }
    if (!mongoose.Types.ObjectId.isValid(accountId)) {
      return next(new AppError('Invalid account ID', 400));
    }
    if (!['instagram', 'facebook'].includes(platform)) {
      return next(new AppError('Unsupported platform', 400));
    }
    if (!['ALL_COMMENTS', 'KEYWORD'].includes(triggerType)) {
      return next(new AppError('Invalid trigger type', 400));
    }

    if (platform === 'instagram') {
      const ownsAccount = await InstagramAccount.exists({
        _id: accountId,
        organization: req.organization._id,
      });
      if (!ownsAccount) {
        return next(new AppError('Instagram account not found in this organization', 404));
      }
    }

    const cleanKeywords = Array.isArray(keywords)
      ? keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 50)
      : [];

    const safeNextLink = sanitizeHttpUrl(buttonNextLink);
    if (buttonNextLink && buttonNextLink.trim() && !safeNextLink) {
      return next(new AppError('Button link must be a valid http:// or https:// URL', 400));
    }

    const safeThumb = sanitizeHttpUrl(mediaThumbnail);

    let automation = await PostAutomation.findOne({
      organization: req.organization._id,
      platform,
      accountId,
      mediaId: String(mediaId).trim(),
    });

    if (automation) {
      automation.triggerType = triggerType;
      automation.keywords = cleanKeywords;
      automation.dmMessage = String(dmMessage).trim();
      automation.commentReply = String(commentReply).trim();
      automation.isActive = isActive !== undefined ? Boolean(isActive) : automation.isActive;
      automation.hasButton = Boolean(hasButton);
      automation.buttonText = typeof buttonText === 'string' ? buttonText.trim().slice(0, 80) : '';
      automation.buttonNextMessage = typeof buttonNextMessage === 'string' ? buttonNextMessage.trim() : '';
      automation.buttonNextLink = safeNextLink;
      if (typeof mediaCaption === 'string' && mediaCaption.trim()) automation.mediaCaption = mediaCaption.trim().slice(0, 300);
      if (safeThumb) automation.mediaThumbnail = safeThumb;
      if (typeof mediaType === 'string' && mediaType.trim()) automation.mediaType = mediaType.trim().slice(0, 40);
      await automation.save();
    } else {
      automation = await PostAutomation.create({
        organization: req.organization._id,
        platform,
        accountId,
        mediaId: String(mediaId).trim(),
        mediaCaption: typeof mediaCaption === 'string' ? mediaCaption.trim().slice(0, 300) : '',
        mediaThumbnail: safeThumb,
        mediaType: typeof mediaType === 'string' ? mediaType.trim().slice(0, 40) : '',
        triggerType,
        keywords: cleanKeywords,
        dmMessage: String(dmMessage).trim(),
        commentReply: String(commentReply).trim(),
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        hasButton: Boolean(hasButton),
        buttonText: typeof buttonText === 'string' ? buttonText.trim().slice(0, 80) : '',
        buttonNextMessage: typeof buttonNextMessage === 'string' ? buttonNextMessage.trim() : '',
        buttonNextLink: safeNextLink,
      });
    }

    if (automation.isActive && platform === 'instagram') {
      const autoPlain = automation.toObject();
      setImmediate(async () => {
        try {
          const igAcc = await InstagramAccount.findOne({
            _id: automation.accountId,
            organization: req.organization._id,
          }).select('+pageAccessToken +instagramAccessToken');
          if (igAcc) await ensurePageWebhookSubscribed(igAcc);
          await syncAutomationComments(autoPlain, { lookbackHours: 48, retryNotStarted: true });
        } catch (bgErr) {
          logger.warn(`[saveAutomation] Background Comment-to-DM sync warning: ${bgErr.message}`);
        }
      });
    }

    res.status(200).json({
      status: 'success',
      data: automation,
    });
  } catch (err) {
    logger.error('Error in saveAutomation:', err);
    next(err);
  }
};

exports.toggleAutomation = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid automation ID', 400));
    }

    const automation = await PostAutomation.findOne({
      _id: req.params.id,
      organization: req.organization._id,
    });
    if (!automation) return next(new AppError('Post automation not found', 404));

    automation.isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : !automation.isActive;
    await automation.save();

    let syncSummary = null;
    if (automation.isActive && automation.platform === 'instagram') {
      try {
        const igAcc = await InstagramAccount.findOne({
          _id: automation.accountId,
          organization: req.organization._id,
        }).select('+pageAccessToken +instagramAccessToken');
        if (igAcc) await ensurePageWebhookSubscribed(igAcc);
        syncSummary = await syncAutomationComments(automation.toObject(), {
          lookbackHours: 168,
          retryNotStarted: true,
        });
      } catch (syncErr) {
        logger.warn(`[toggleAutomation] Sync warning: ${syncErr.message}`);
      }
    }

    res.status(200).json({
      status: 'success',
      data: automation,
      sync: syncSummary,
    });
  } catch (err) {
    logger.error('Error in toggleAutomation:', err);
    next(err);
  }
};

exports.startAllAndSync = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const { accountId } = req.body || {};

    const query = {
      organization: orgId,
      platform: 'instagram',
    };

    if (accountId) {
      if (!mongoose.Types.ObjectId.isValid(accountId)) {
        return next(new AppError('Invalid account ID', 400));
      }
      const igAcc = await InstagramAccount.findOne({
        _id: accountId,
        organization: orgId,
      }).select('+pageAccessToken +instagramAccessToken');
      if (!igAcc) {
        return next(new AppError('Instagram account not found in this organization', 404));
      }
      await ensurePageWebhookSubscribed(igAcc);
      query.accountId = igAcc._id;
    }

    // Activate any paused/not-started post automations
    const updateRes = await PostAutomation.updateMany(
      { ...query, isActive: { $ne: true } },
      { $set: { isActive: true } }
    );

    const activeAutomations = await PostAutomation.find({ ...query, isActive: true }).lean();

    const totals = {
      activatedCount: updateRes.modifiedCount || 0,
      totalActive: activeAutomations.length,
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
    };

    for (const auto of activeAutomations) {
      try {
        const r = await syncAutomationComments(auto, { lookbackHours: 168, retryNotStarted: true });
        totals.processed += r.processed;
        totals.sent += r.sent;
        totals.failed += r.failed;
        totals.skipped += r.skipped;
      } catch (syncErr) {
        logger.warn(`[startAllAndSync] Sync failed for automation ${auto._id}: ${syncErr.message}`);
      }
    }

    res.status(200).json({
      status: 'success',
      data: totals,
    });
  } catch (err) {
    logger.error('Error in startAllAndSync:', err);
    next(err);
  }
};

exports.deleteAutomation = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid automation ID', 400));
    }
    const deleted = await PostAutomation.findOneAndDelete({
      _id: req.params.id,
      organization: req.organization._id,
    });
    if (!deleted) return next(new AppError('Post automation not found', 404));

    res.status(200).json({ status: 'success', data: null });
  } catch (err) {
    logger.error('Error in deleteAutomation:', err);
    next(err);
  }
};

exports.retryLog = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.logId)) {
      return next(new AppError('Invalid log ID', 400));
    }

    const logDoc = await CommentDmLog.findOne({
      _id: req.params.logId,
      organization: req.organization._id,
    });
    if (!logDoc) return next(new AppError('Comment DM log not found', 404));

    const igAccount = await InstagramAccount.findOne({
      _id: logDoc.accountId,
      organization: req.organization._id,
    }).select('+pageAccessToken +instagramAccessToken');

    const igCreds = resolveAccountCredentials(igAccount);
    if (!igAccount || !igCreds.accessToken) {
      return next(new AppError('Connected Instagram account or access token not found', 404));
    }

    const automation = logDoc.automationId
      ? await PostAutomation.findOne({ _id: logDoc.automationId, organization: req.organization._id })
      : await PostAutomation.findOne({
          organization: req.organization._id,
          platform: 'instagram',
          accountId: igAccount._id,
          mediaId: logDoc.mediaId,
        });

    if (!automation || !automation.dmMessage) {
      return next(new AppError('No Comment-to-DM rule found for this post. Configure Auto-DM first.', 400));
    }

    const igService = InstagramService.fromAccount(igAccount);
    const dmBody = composeDmBody(automation);

    logDoc.attempts = (logDoc.attempts || 0) + 1;
    logDoc.lastAttemptAt = new Date();
    logDoc.automationId = automation._id;

    try {
      await igService.sendPrivateReply(logDoc.commentId, dmBody);
      logDoc.dmStatus = 'success';
      logDoc.dmMessageSent = dmBody;
      logDoc.reason = 'DM sent successfully';
    } catch (dmErr) {
      logDoc.dmStatus = 'failed';
      logDoc.reason = dmErr.response?.data?.error?.message || dmErr.message || 'Meta API failed to send DM';
    }

    if (automation.commentReply && logDoc.commentReplyStatus !== 'success') {
      try {
        await igService.replyToComment(igAccount.igAccountId, logDoc.commentId, automation.commentReply);
        logDoc.commentReplyStatus = 'success';
      } catch (replyErr) {
        logDoc.commentReplyStatus = 'failed';
      }
    }

    await logDoc.save();

    if (igAccount.user) {
      emitToUser(
        igAccount.user.toString(),
        'comment_dm_updated',
        { log: logDoc.toObject(), accountId: igAccount._id.toString() },
        req.organization._id.toString()
      );
    }

    res.status(200).json({
      status: 'success',
      data: { log: logDoc },
    });
  } catch (err) {
    logger.error('Error in retryLog:', err);
    next(err);
  }
};

exports.getAutomation = async (req, res, next) => {
  try {
    const { platform, accountId, mediaId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(accountId)) {
      return next(new AppError('Invalid account ID', 400));
    }

    const automation = await PostAutomation.findOne({
      organization: req.organization._id,
      platform,
      accountId,
      mediaId,
    });

    res.status(200).json({
      status: 'success',
      data: automation || null,
    });
  } catch (err) {
    logger.error('Error in getAutomation:', err);
    next(err);
  }
};
