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
  sendAutomationInitialDm,
  mirrorAutoDmToInbox,
  recordInstagramAdminEvent,
} = require('../services/commentDmEngine');

const {
  normalizeAutomationButtons,
  validateAndNormalizeButtonsInput,
  buildInteractiveDmPlan,
  buildButtonResponseMessage,
  isMetaDeliveryConfirmed,
  META_LIMITS,
} = require('../utils/instagramDmHelper');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

exports.composeDmBody = composeDmBody;

const FUTURE_REELS_MEDIA_ID = PostAutomation.FUTURE_REELS_MEDIA_ID || '__future_reels__';

const cloneButtonsFresh = (buttons = []) =>
  (Array.isArray(buttons) ? buttons : []).map((b, idx) => ({
    buttonId: b.buttonId,
    title: b.title,
    actionType: b.actionType,
    responseMessage: b.responseMessage || '',
    url: b.url || '',
    urlButtonTitle: b.urlButtonTitle || '',
    order: idx,
    clickCount: 0,
  }));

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

    const realMediaIds = automations
      .filter((a) => a.mediaId !== FUTURE_REELS_MEDIA_ID)
      .map((a) => a.mediaId);
    const statsMatch = {
      organization: new mongoose.Types.ObjectId(orgId),
      ...(query.accountId ? { accountId: query.accountId } : {}),
      ...(realMediaIds.length > 0 ? { mediaId: { $in: realMediaIds } } : {}),
    };

    const statsRows = realMediaIds.length > 0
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

    // Track how many posts inherit from each template/default rule
    const linkedCountsMap = new Map();
    automations.forEach((a) => {
      if (a.sourceTemplateId && a.mediaId !== FUTURE_REELS_MEDIA_ID) {
        const key = String(a.sourceTemplateId);
        const cur = linkedCountsMap.get(key) || { total: 0, customized: 0 };
        cur.total += 1;
        if (a.isCustomized) cur.customized += 1;
        linkedCountsMap.set(key, cur);
      }
    });

    const enriched = automations.map((auto) => {
      const s = statsMap.get(auto.mediaId) || {
        total: 0,
        successCount: 0,
        failedCount: 0,
        notStartedCount: 0,
        lastTriggeredAt: null,
      };
      const normalizedButtons = normalizeAutomationButtons(auto);
      const totalButtonClicks = normalizedButtons.reduce((acc, b) => acc + (b.clickCount || 0), 0);
      const linkStats = linkedCountsMap.get(String(auto._id)) || { total: 0, customized: 0 };
      const isFutureDefault = auto.scope === 'future_reels' || auto.mediaId === FUTURE_REELS_MEDIA_ID;
      return {
        ...auto,
        scope: isFutureDefault ? 'future_reels' : 'post',
        applyToMediaTypes: auto.applyToMediaTypes === 'ALL' ? 'ALL' : 'REELS_ONLY',
        buttons: normalizedButtons,
        templateType: auto.templateType || 'auto',
        totalButtonClicks,
        linkedCount: linkStats.total,
        customizedCount: linkStats.customized,
        linkedNonCustomCount: Math.max(0, linkStats.total - linkStats.customized),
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

    // Pin default future-reels rule at the top
    enriched.sort((a, b) => {
      if (a.scope === 'future_reels' && b.scope !== 'future_reels') return -1;
      if (b.scope === 'future_reels' && a.scope !== 'future_reels') return 1;
      return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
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
      ruleName = '',
      scope = 'post',
      applyToMediaTypes = 'REELS_ONLY',
      syncLinkedNonCustom = false,
      mediaCaption = '',
      mediaThumbnail = '',
      mediaType = '',
      triggerType,
      keywords,
      dmMessage,
      commentReply,
      isActive,
      templateType = 'auto',
      buttons,
      testRecipientId = '',
      hasButton,
      buttonText,
      buttonNextMessage,
      buttonNextLink,
    } = req.body;

    const validScope = scope === 'future_reels' || String(mediaId || '').trim() === FUTURE_REELS_MEDIA_ID
      ? 'future_reels'
      : 'post';
    const effectiveMediaId = validScope === 'future_reels'
      ? FUTURE_REELS_MEDIA_ID
      : String(mediaId || '').trim();
    const validApplyTo = applyToMediaTypes === 'ALL' ? 'ALL' : 'REELS_ONLY';
    const cleanRuleName = typeof ruleName === 'string' ? ruleName.trim().slice(0, 120) : '';

    if (!platform || !accountId || !effectiveMediaId || !triggerType || !dmMessage || !commentReply) {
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

    const validTemplateType = ['auto', 'button_template', 'quick_reply'].includes(templateType)
      ? templateType
      : 'auto';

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

    if (triggerType === 'KEYWORD' && cleanKeywords.length === 0) {
      return next(new AppError('Add at least one keyword when trigger type is set to specific keywords.', 400));
    }

    // Validate & normalize buttons[] (or migrate legacy single-button input)
    let normalizedButtons = [];
    if (Array.isArray(buttons)) {
      const { buttons: validated, errors } = validateAndNormalizeButtonsInput(
        buttons,
        META_LIMITS.QUICK_REPLY_MAX
      );
      if (errors.length > 0) {
        return next(new AppError(errors[0], 400));
      }
      normalizedButtons = validated;
    } else if (hasButton) {
      const safeLegacyLink = sanitizeHttpUrl(buttonNextLink);
      if (buttonNextLink && String(buttonNextLink).trim() && !safeLegacyLink) {
        return next(new AppError('Button link must be a valid http:// or https:// URL', 400));
      }
      const legacyTitle = typeof buttonText === 'string' ? buttonText.trim().slice(0, META_LIMITS.BUTTON_TITLE_MAX) : '';
      const legacyMsg = typeof buttonNextMessage === 'string' ? buttonNextMessage.trim() : '';
      if (legacyTitle || legacyMsg || safeLegacyLink) {
        normalizedButtons = normalizeAutomationButtons({
          hasButton: true,
          buttonText: legacyTitle || 'Learn More',
          buttonNextMessage: legacyMsg,
          buttonNextLink: safeLegacyLink,
        });
      }
    }

    // Sync legacy single-button fields from first button for backward compatibility
    const firstBtn = normalizedButtons[0] || null;
    const syncedHasButton = normalizedButtons.length > 0;
    const syncedButtonText = firstBtn ? firstBtn.title : '';
    const syncedButtonNextMessage = firstBtn ? firstBtn.responseMessage : '';
    const syncedButtonNextLink = firstBtn ? firstBtn.url : '';
    const safeTestRecipient = typeof testRecipientId === 'string'
      ? testRecipientId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
      : '';

    const safeThumb = sanitizeHttpUrl(mediaThumbnail);

    let automation = await PostAutomation.findOne({
      organization: req.organization._id,
      platform,
      accountId,
      mediaId: effectiveMediaId,
    });

    if (automation) {
      const wasActive = Boolean(automation.isActive);
      // Snapshot behavior fields BEFORE mutation so linked-post customization is detected accurately
      const prevTriggerType = automation.triggerType;
      const prevKeywords = Array.isArray(automation.keywords)
        ? automation.keywords.map((k) => String(k).trim().toLowerCase())
        : [];
      const prevDmMessage = String(automation.dmMessage || '').trim();
      const prevCommentReply = String(automation.commentReply || '').trim();
      const prevTemplateType = automation.templateType || 'auto';
      const prevBtnsSig = JSON.stringify(
        (automation.buttons || []).map((b) => [
          b.buttonId,
          b.title,
          b.actionType,
          b.responseMessage || '',
          b.url || '',
          b.urlButtonTitle || '',
        ])
      );

      // Preserve historical clickCount for existing buttons matched by buttonId
      const existingClicks = new Map(
        (automation.buttons || []).map((b) => [b.buttonId, b.clickCount || 0])
      );
      normalizedButtons = normalizedButtons.map((b, idx) => ({
        ...b,
        order: idx,
        clickCount: existingClicks.get(b.buttonId) ?? b.clickCount ?? 0,
      }));

      automation.ruleName = cleanRuleName;
      automation.scope = validScope;
      automation.applyToMediaTypes = validScope === 'future_reels' ? validApplyTo : automation.applyToMediaTypes || 'REELS_ONLY';
      automation.triggerType = triggerType;
      automation.keywords = cleanKeywords;
      automation.dmMessage = String(dmMessage).trim();
      automation.commentReply = String(commentReply).trim();
      automation.isActive = isActive !== undefined ? Boolean(isActive) : automation.isActive;
      automation.templateType = validTemplateType;
      automation.buttons = normalizedButtons;
      automation.testRecipientId = safeTestRecipient || automation.testRecipientId || '';
      automation.hasButton = syncedHasButton;
      automation.buttonText = syncedButtonText;
      automation.buttonNextMessage = syncedButtonNextMessage;
      automation.buttonNextLink = syncedButtonNextLink;

      if (validScope === 'future_reels') {
        if (!automation.activatedAt || (!wasActive && automation.isActive)) {
          automation.activatedAt = automation.isActive ? new Date() : automation.activatedAt;
        }
        automation.mediaCaption = cleanRuleName || 'Auto-Apply to Next Reels';
        automation.mediaType = validApplyTo === 'ALL' ? 'ALL POSTS' : 'REELS ONLY';
      } else {
        if (automation.sourceTemplateId) {
          const nextKeywords = cleanKeywords.map((k) => String(k).trim().toLowerCase());
          const nextBtnsSig = JSON.stringify(
            normalizedButtons.map((b) => [
              b.buttonId,
              b.title,
              b.actionType,
              b.responseMessage || '',
              b.url || '',
              b.urlButtonTitle || '',
            ])
          );
          const behaviorChanged =
            prevTriggerType !== triggerType ||
            prevKeywords.join('|') !== nextKeywords.join('|') ||
            prevDmMessage !== String(dmMessage).trim() ||
            prevCommentReply !== String(commentReply).trim() ||
            prevTemplateType !== validTemplateType ||
            prevBtnsSig !== nextBtnsSig;
          if (behaviorChanged) {
            automation.isCustomized = true;
          }
        }
        if (typeof mediaCaption === 'string' && mediaCaption.trim()) automation.mediaCaption = mediaCaption.trim().slice(0, 300);
        if (safeThumb) automation.mediaThumbnail = safeThumb;
        if (typeof mediaType === 'string' && mediaType.trim()) automation.mediaType = mediaType.trim().slice(0, 40);
      }
      await automation.save();
    } else {
      const nextIsActive = isActive !== undefined ? Boolean(isActive) : true;
      automation = await PostAutomation.create({
        organization: req.organization._id,
        platform,
        accountId,
        mediaId: effectiveMediaId,
        ruleName: cleanRuleName,
        scope: validScope,
        applyToMediaTypes: validApplyTo,
        activatedAt: validScope === 'future_reels' && nextIsActive ? new Date() : null,
        sourceTemplateId: null,
        isCustomized: false,
        mediaCaption: validScope === 'future_reels'
          ? (cleanRuleName || 'Auto-Apply to Next Reels')
          : (typeof mediaCaption === 'string' ? mediaCaption.trim().slice(0, 300) : ''),
        mediaThumbnail: validScope === 'future_reels' ? '' : safeThumb,
        mediaType: validScope === 'future_reels'
          ? (validApplyTo === 'ALL' ? 'ALL POSTS' : 'REELS ONLY')
          : (typeof mediaType === 'string' ? mediaType.trim().slice(0, 40) : ''),
        triggerType,
        keywords: cleanKeywords,
        dmMessage: String(dmMessage).trim(),
        commentReply: String(commentReply).trim(),
        isActive: nextIsActive,
        templateType: validTemplateType,
        buttons: normalizedButtons,
        testRecipientId: safeTestRecipient,
        hasButton: syncedHasButton,
        buttonText: syncedButtonText,
        buttonNextMessage: syncedButtonNextMessage,
        buttonNextLink: syncedButtonNextLink,
      });
    }

    let syncedLinkedCount = 0;
    if (validScope === 'future_reels' && syncLinkedNonCustom) {
      const linkedPosts = await PostAutomation.find({
        organization: req.organization._id,
        platform,
        accountId,
        sourceTemplateId: automation._id,
        mediaId: { $ne: FUTURE_REELS_MEDIA_ID },
        isCustomized: { $ne: true },
      });
      for (const linked of linkedPosts) {
        const linkedClicks = new Map(
          (linked.buttons || []).map((b) => [b.buttonId, b.clickCount || 0])
        );
        linked.triggerType = automation.triggerType;
        linked.keywords = [...automation.keywords];
        linked.dmMessage = automation.dmMessage;
        linked.commentReply = automation.commentReply;
        linked.templateType = automation.templateType;
        linked.buttons = (automation.buttons || []).map((b, idx) => ({
          buttonId: b.buttonId,
          title: b.title,
          actionType: b.actionType,
          responseMessage: b.responseMessage || '',
          url: b.url || '',
          urlButtonTitle: b.urlButtonTitle || '',
          order: idx,
          clickCount: linkedClicks.get(b.buttonId) ?? 0,
        }));
        linked.hasButton = automation.hasButton;
        linked.buttonText = automation.buttonText;
        linked.buttonNextMessage = automation.buttonNextMessage;
        linked.buttonNextLink = automation.buttonNextLink;
        if (cleanRuleName) linked.ruleName = cleanRuleName;
        await linked.save();
        syncedLinkedCount += 1;
      }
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
          if (autoPlain.mediaId !== FUTURE_REELS_MEDIA_ID && autoPlain.scope !== 'future_reels') {
            await syncAutomationComments(autoPlain, { lookbackHours: 48, retryNotStarted: true });
          }
        } catch (bgErr) {
          logger.warn(`[saveAutomation] Background Comment-to-DM sync warning: ${bgErr.message}`);
        }
      });
    }

    res.status(200).json({
      status: 'success',
      data: automation,
      syncedLinkedCount,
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

    const wasActive = Boolean(automation.isActive);
    automation.isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : !automation.isActive;
    const isFutureDefault = automation.scope === 'future_reels' || automation.mediaId === FUTURE_REELS_MEDIA_ID;
    if (isFutureDefault && !wasActive && automation.isActive) {
      automation.activatedAt = new Date();
    }
    await automation.save();

    let syncSummary = null;
    if (automation.isActive && automation.platform === 'instagram') {
      try {
        const igAcc = await InstagramAccount.findOne({
          _id: automation.accountId,
          organization: req.organization._id,
        }).select('+pageAccessToken +instagramAccessToken');
        if (igAcc) await ensurePageWebhookSubscribed(igAcc);
        if (!isFutureDefault) {
          syncSummary = await syncAutomationComments(automation.toObject(), {
            lookbackHours: 168,
            retryNotStarted: true,
          });
        }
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

    // Activate any paused/not-started post automations (never auto-resume global future_reels default rule with a stale activatedAt)
    const updateRes = await PostAutomation.updateMany(
      {
        ...query,
        isActive: { $ne: true },
        mediaId: { $ne: FUTURE_REELS_MEDIA_ID },
        scope: { $ne: 'future_reels' },
      },
      { $set: { isActive: true } }
    );

    const activeAutomations = await PostAutomation.find({
      ...query,
      isActive: true,
      mediaId: { $ne: FUTURE_REELS_MEDIA_ID },
      scope: { $ne: 'future_reels' },
    }).lean();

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

exports.applyAutomationToMedia = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid automation ID', 400));
    }

    const source = await PostAutomation.findOne({
      _id: req.params.id,
      organization: req.organization._id,
    }).lean();

    if (!source) {
      return next(new AppError('Source automation not found', 404));
    }

    const { mediaItems = [], overwriteExisting = false } = req.body || {};
    if (!Array.isArray(mediaItems) || mediaItems.length === 0) {
      return next(new AppError('Select at least one post or reel to apply this rule to.', 400));
    }

    const cleanedItems = mediaItems
      .filter((m) => m && m.id !== undefined && m.id !== null)
      .map((m) => ({
        id: String(m.id).trim(),
        caption: typeof m.caption === 'string' ? m.caption.trim().slice(0, 300) : '',
        thumbnail: sanitizeHttpUrl(m.thumbnail_url || m.media_url || m.mediaThumbnail || ''),
        mediaType: typeof (m.media_type || m.mediaType) === 'string'
          ? String(m.media_type || m.mediaType).trim().slice(0, 40)
          : '',
      }))
      .filter((m) => m.id && m.id !== FUTURE_REELS_MEDIA_ID && m.id !== String(source.mediaId))
      .slice(0, 50);

    if (cleanedItems.length === 0) {
      return next(new AppError('No valid target reels/posts selected.', 400));
    }

    const templateId = source.scope === 'future_reels'
      ? source._id
      : (source.sourceTemplateId || source._id);

    const existingRows = await PostAutomation.find({
      organization: req.organization._id,
      platform: source.platform,
      accountId: source.accountId,
      mediaId: { $in: cleanedItems.map((m) => m.id) },
    });
    const existingMap = new Map(existingRows.map((row) => [String(row.mediaId), row]));

    let appliedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const toSync = [];

    for (const item of cleanedItems) {
      const existing = existingMap.get(item.id);
      if (existing) {
        if (!overwriteExisting) {
          skippedCount += 1;
          continue;
        }
        const existingClicks = new Map(
          (existing.buttons || []).map((b) => [b.buttonId, b.clickCount || 0])
        );
        existing.ruleName = source.ruleName || existing.ruleName || '';
        existing.scope = 'post';
        existing.sourceTemplateId = templateId;
        existing.isCustomized = false;
        existing.triggerType = source.triggerType;
        existing.keywords = Array.isArray(source.keywords) ? [...source.keywords] : [];
        existing.dmMessage = source.dmMessage;
        existing.commentReply = source.commentReply;
        existing.isActive = Boolean(source.isActive);
        existing.templateType = source.templateType || 'auto';
        existing.buttons = (Array.isArray(source.buttons) ? source.buttons : []).map((b, idx) => ({
          buttonId: b.buttonId,
          title: b.title,
          actionType: b.actionType,
          responseMessage: b.responseMessage || '',
          url: b.url || '',
          urlButtonTitle: b.urlButtonTitle || '',
          order: idx,
          clickCount: existingClicks.get(b.buttonId) ?? 0,
        }));
        existing.hasButton = Boolean(source.hasButton);
        existing.buttonText = source.buttonText || '';
        existing.buttonNextMessage = source.buttonNextMessage || '';
        existing.buttonNextLink = source.buttonNextLink || '';
        if (item.caption) existing.mediaCaption = item.caption;
        if (item.thumbnail) existing.mediaThumbnail = item.thumbnail;
        if (item.mediaType) existing.mediaType = item.mediaType;
        await existing.save();
        updatedCount += 1;
        if (existing.isActive && source.platform === 'instagram') {
          toSync.push(existing.toObject());
        }
      } else {
        const created = await PostAutomation.create({
          organization: req.organization._id,
          platform: source.platform,
          accountId: source.accountId,
          mediaId: item.id,
          ruleName: source.ruleName || '',
          scope: 'post',
          sourceTemplateId: templateId,
          isCustomized: false,
          mediaCaption: item.caption,
          mediaThumbnail: item.thumbnail,
          mediaType: item.mediaType,
          triggerType: source.triggerType,
          keywords: Array.isArray(source.keywords) ? [...source.keywords] : [],
          dmMessage: source.dmMessage,
          commentReply: source.commentReply,
          isActive: Boolean(source.isActive),
          templateType: source.templateType || 'auto',
          buttons: cloneButtonsFresh(source.buttons),
          hasButton: Boolean(source.hasButton),
          buttonText: source.buttonText || '',
          buttonNextMessage: source.buttonNextMessage || '',
          buttonNextLink: source.buttonNextLink || '',
        });
        appliedCount += 1;
        if (created.isActive && source.platform === 'instagram') {
          toSync.push(created.toObject());
        }
      }
    }

    if (toSync.length > 0) {
      setImmediate(async () => {
        try {
          const igAcc = await InstagramAccount.findOne({
            _id: source.accountId,
            organization: req.organization._id,
          }).select('+pageAccessToken +instagramAccessToken');
          if (igAcc) await ensurePageWebhookSubscribed(igAcc);
          for (const autoPlain of toSync.slice(0, 10)) {
            await syncAutomationComments(autoPlain, { lookbackHours: 48, retryNotStarted: true }).catch(() => {});
          }
        } catch (bgErr) {
          logger.warn(`[applyAutomationToMedia] Background sync warning: ${bgErr.message}`);
        }
      });
    }

    res.status(200).json({
      status: 'success',
      data: {
        appliedCount,
        updatedCount,
        skippedCount,
        totalAffected: appliedCount + updatedCount,
      },
    });
  } catch (err) {
    logger.error('Error in applyAutomationToMedia:', err);
    next(err);
  }
};

exports.retryLog = async (req, res, next) => {
  const RETRY_LOCK_TTL_MS = 90 * 1000;
  let claimedLog = null;
  let finalized = false;

  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.logId)) {
      return next(new AppError('Invalid log ID', 400));
    }

    const existingLog = await CommentDmLog.findOne({
      _id: req.params.logId,
      organization: req.organization._id,
    });
    if (!existingLog) return next(new AppError('Comment DM log not found', 404));

    if (existingLog.dmStatus === 'success') {
      return next(new AppError('DM has already been sent for this comment.', 400));
    }

    const igAccount = await InstagramAccount.findOne({
      _id: existingLog.accountId,
      organization: req.organization._id,
    }).select('+pageAccessToken +instagramAccessToken');

    const igCreds = resolveAccountCredentials(igAccount);
    if (!igAccount || !igCreds.accessToken) {
      return next(new AppError('Connected Instagram account or access token not found', 404));
    }

    const automation = existingLog.automationId
      ? await PostAutomation.findOne({ _id: existingLog.automationId, organization: req.organization._id })
      : await PostAutomation.findOne({
          organization: req.organization._id,
          platform: 'instagram',
          accountId: igAccount._id,
          mediaId: existingLog.mediaId,
        });

    if (!automation || !automation.dmMessage) {
      return next(new AppError('No Comment-to-DM rule found for this post. Configure Auto-DM first.', 400));
    }

    // Atomically claim the log row so double-clicks or concurrent retries cannot double-send DMs
    const now = new Date();
    const staleLockCutoff = new Date(Date.now() - RETRY_LOCK_TTL_MS);
    claimedLog = await CommentDmLog.findOneAndUpdate(
      {
        _id: existingLog._id,
        organization: req.organization._id,
        dmStatus: { $nin: ['success'] },
        $or: [
          { dmStatus: { $ne: 'processing' } },
          { processingLockAt: null },
          { processingLockAt: { $lte: staleLockCutoff } },
        ],
      },
      {
        $set: {
          dmStatus: 'processing',
          processingLockAt: now,
          lastAttemptAt: now,
          automationId: automation._id,
        },
        $inc: { attempts: 1 },
      },
      { new: true }
    );

    if (!claimedLog) {
      return next(new AppError('DM is already sent or currently being processed for this comment.', 409));
    }

    const igService = InstagramService.fromAccount(igAccount);
    const dmBody = composeDmBody(automation);

    try {
      const outcome = await sendAutomationInitialDm({
        igService,
        igAccount,
        commentId: claimedLog.commentId,
        postAutomation: automation,
      });
      claimedLog.dmStatus = 'success';
      claimedLog.processingLockAt = null;
      claimedLog.dmMessageSent = dmBody;
      claimedLog.metaMessageId = outcome.confirmation.messageId;
      claimedLog.deliveryFormat = outcome.deliveryFormat;
      claimedLog.buttonsSentCount = outcome.buttonsSentCount;
      claimedLog.reason = outcome.fallbackUsed
        ? `DM sent via ${outcome.deliveryFormat} fallback`
        : `DM sent successfully (${outcome.deliveryFormat})`;

      await mirrorAutoDmToInbox({
        igAccount,
        recipientId: outcome.confirmation.recipientId || claimedLog.commenterId,
        recipientName: claimedLog.commenterUsername,
        content: dmBody,
        messageId: outcome.confirmation.messageId,
        deliveryFormat: outcome.deliveryFormat,
        buttons: normalizeAutomationButtons(automation),
        automationId: automation._id,
        commentId: claimedLog.commentId,
        isTest: false,
      });
    } catch (dmErr) {
      claimedLog.dmStatus = 'failed';
      claimedLog.processingLockAt = null;
      const metaErr = dmErr.response?.data?.error;
      claimedLog.reason = InstagramService.formatPrivateReplyError(dmErr, igAccount.authMethod);
      logger.error(`[retryLog] Failed private reply for comment ${claimedLog.commentId}: ${claimedLog.reason}`, {
        service: 'instagram',
        provider: 'meta',
        stage: 'retry_comment_dm',
        workspaceId: req.organization._id,
        userId: req.user?._id,
        authMethod: igAccount.authMethod || 'facebook_page',
        pageId: igAccount.pageId || null,
        errorCode: metaErr?.code,
        statusCode: dmErr.response?.status,
        responseBody: dmErr.response?.data,
        commentId: claimedLog.commentId,
        automationId: automation._id,
      });
    }

    if (automation.commentReply && claimedLog.commentReplyStatus !== 'success') {
      try {
        await igService.replyToComment(igAccount.igAccountId, claimedLog.commentId, automation.commentReply);
        claimedLog.commentReplyStatus = 'success';
      } catch (replyErr) {
        claimedLog.commentReplyStatus = 'failed';
      }
    }

    await claimedLog.save();
    finalized = true;

    if (igAccount.user) {
      emitToUser(
        igAccount.user.toString(),
        'comment_dm_updated',
        { log: claimedLog.toObject(), accountId: igAccount._id.toString() },
        req.organization._id.toString()
      );
    }

    res.status(200).json({
      status: 'success',
      data: { log: claimedLog },
    });
  } catch (err) {
    if (claimedLog && !finalized) {
      await CommentDmLog.updateOne(
        { _id: claimedLog._id, dmStatus: 'processing' },
        { $set: { dmStatus: 'failed', processingLockAt: null, reason: err.message || 'Retry failed unexpectedly' } }
      ).catch(() => {});
    }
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
    }).lean();

    if (!automation) {
      return res.status(200).json({
        status: 'success',
        data: null,
      });
    }

    res.status(200).json({
      status: 'success',
      data: {
        ...automation,
        templateType: automation.templateType || 'auto',
        buttons: normalizeAutomationButtons(automation),
      },
    });
  } catch (err) {
    logger.error('Error in getAutomation:', err);
    next(err);
  }
};

/**
 * Preview the exact Meta interactive API payload (dry run) or send a real test Auto-DM
 * to a specified Instagram-scoped recipient ID (IGSID).
 */
exports.testAutomation = async (req, res, next) => {
  try {
    const {
      accountId,
      dmMessage,
      templateType = 'auto',
      buttons = [],
      mediaThumbnail = '',
      recipientId = '',
      automationId = null,
      buttonId = null,
    } = req.body || {};

    if (!accountId || !mongoose.Types.ObjectId.isValid(accountId)) {
      return next(new AppError('Valid Instagram accountId is required.', 400));
    }
    if (!dmMessage || !String(dmMessage).trim()) {
      return next(new AppError('DM message content is required to test.', 400));
    }

    const { buttons: normalizedButtons, errors } = validateAndNormalizeButtonsInput(
      Array.isArray(buttons) ? buttons : [],
      META_LIMITS.QUICK_REPLY_MAX
    );
    if (errors.length > 0) {
      return next(new AppError(errors[0], 400));
    }

    const previewAutomation = {
      _id: automationId && mongoose.Types.ObjectId.isValid(automationId) ? automationId : 'preview',
      dmMessage: String(dmMessage).trim(),
      templateType: ['auto', 'button_template', 'quick_reply'].includes(templateType) ? templateType : 'auto',
      buttons: normalizedButtons,
      mediaThumbnail: sanitizeHttpUrl(mediaThumbnail),
    };

    const plan = buildInteractiveDmPlan(previewAutomation);
    const buttonPayloads = normalizedButtons.map((btn) => ({
      buttonId: btn.buttonId,
      title: btn.title,
      actionType: btn.actionType,
      responsePlan: buildButtonResponseMessage(btn),
    }));

    const cleanRecipient = String(recipientId || '').trim();
    // Dry-run payload preview mode when no recipientId is supplied
    if (!cleanRecipient) {
      return res.status(200).json({
        status: 'success',
        mode: 'preview',
        data: {
          format: plan.format,
          fallbackFormat: plan.fallbackFormat || null,
          initialPayload: plan.message,
          buttonPayloads,
          metaLimits: META_LIMITS,
        },
      });
    }

    // Live test send mode (requires recipient IGSID from a real recent Instagram DM thread)
    const igAccount = await InstagramAccount.findOne({
      _id: accountId,
      organization: req.organization._id,
      isActive: true,
    }).select('+pageAccessToken +instagramAccessToken');

    const creds = resolveAccountCredentials(igAccount);
    if (!igAccount || !creds.accessToken) {
      return next(new AppError('Connected Instagram account or valid access token not found.', 404));
    }

    const igService = InstagramService.fromAccount(igAccount);
    let targetPlan = plan;
    let testTargetLabel = 'initial_dm';

    if (buttonId) {
      const targetBtn = normalizedButtons.find((b) => b.buttonId === String(buttonId));
      if (!targetBtn) {
        return next(new AppError('Selected button not found in configuration.', 404));
      }
      const btnResp = buildButtonResponseMessage(targetBtn);
      if (!btnResp) {
        return next(new AppError('Selected button has no response or URL configured.', 400));
      }
      targetPlan = btnResp;
      testTargetLabel = `button:${targetBtn.title}`;
    }

    try {
      const sendResult = await igService.sendInteractiveMessage(
        { id: cleanRecipient },
        targetPlan,
        {
          allowFallbackToPlainText: false,
          onMetaFormatRejected: (info) => {
            recordInstagramAdminEvent(
              `[Instagram Test DM] Meta rejected ${info.format}: ${info.errorMessage}`,
              {
                workspaceId: req.organization._id,
                userId: req.user?._id,
                stage: 'auto_dm_test_rejected',
                errorCode: info.errorCode,
                statusCode: info.statusCode,
                responseBody: info.responseBody,
              },
              'WARNING'
            );
          },
        }
      );

      const confirmation = isMetaDeliveryConfirmed(sendResult);
      if (!confirmation.confirmed) {
        return res.status(502).json({
          status: 'fail',
          message: 'Meta API did not confirm delivery of the test DM.',
        });
      }

      const deliveredRecipientId = confirmation.recipientId || cleanRecipient;
      const deliveredFormat = sendResult.deliveryFormat || targetPlan.format;
      const deliveredContent = buttonId
        ? String(targetPlan.responseText || targetPlan.text || dmMessage).trim()
        : String(dmMessage).trim();

      await mirrorAutoDmToInbox({
        igAccount,
        recipientId: deliveredRecipientId,
        content: deliveredContent,
        messageId: confirmation.messageId,
        deliveryFormat: deliveredFormat,
        buttons: buttonId ? [] : normalizedButtons,
        automationId: automationId && mongoose.Types.ObjectId.isValid(automationId) ? automationId : null,
        isTest: true,
      });

      return res.status(200).json({
        status: 'success',
        mode: 'sent',
        data: {
          confirmed: true,
          testTarget: testTargetLabel,
          deliveryFormat: deliveredFormat,
          fallbackUsed: Boolean(sendResult.fallbackUsed),
          messageId: confirmation.messageId,
          recipientId: deliveredRecipientId,
        },
      });
    } catch (sendErr) {
      const metaErr = sendErr.response?.data?.error;
      const errMsg = metaErr?.message || sendErr.message || 'Meta API rejected test DM';
      logger.error(`[testAutomation] Test DM failed: ${errMsg}`, {
        service: 'instagram',
        provider: 'meta',
        stage: 'auto_dm_test_send',
        workspaceId: req.organization._id,
        userId: req.user?._id,
        errorCode: metaErr?.code,
        statusCode: sendErr.response?.status,
        responseBody: sendErr.response?.data,
      });
      return res.status(502).json({
        status: 'fail',
        message: `Meta API error: ${errMsg}`,
        code: metaErr?.code || null,
      });
    }
  } catch (err) {
    logger.error('Error in testAutomation:', err);
    next(err);
  }
};
