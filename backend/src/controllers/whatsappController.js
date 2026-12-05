const WhatsappAccount = require('../models/WhatsappAccount');
const WhatsAppService = require('../services/whatsappService');
const AppError = require('../utils/AppError');
const { encrypt, safeDecrypt } = require('../utils/encryption');
const logger = require('../utils/logger');

// Connect a WhatsApp Business account
exports.connectAccount = async (req, res, next) => {
  try {
    const { phoneNumberId, wabaId, accessToken, displayPhoneNumber, verifiedName } = req.body;

    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization;

    // Check if account already exists
    const existing = await WhatsappAccount.findOne({ phoneNumberId });

    // Check account limit for user plan
    const userAccounts = await WhatsappAccount.countDocuments({
      user: req.user._id,
      isActive: true,
      ...(existing ? { _id: { $ne: existing._id } } : {}),
    });
    const limits = await req.user.getPlanLimits();
    if (!existing && userAccounts >= limits.agents) {
      return next(new AppError(`Your plan allows only ${limits.agents} WhatsApp number(s). Please upgrade.`, 403));
    }

    // Try to verify token with Meta API (optional)
    let metaVerifiedName = verifiedName || '';
    let webhookVerified = false;

    try {
      const waService = new WhatsAppService(accessToken, phoneNumberId);
      const info = await waService.getPhoneNumberInfo();
      metaVerifiedName = info.verified_name || verifiedName || '';
      webhookVerified = true;
      logger.info(`Meta API verified phone: ${phoneNumberId}`);
    } catch (metaErr) {
      const metaStatus = metaErr.response?.status || metaErr.statusCode;
      const metaCode = metaErr.response?.data?.error?.code || metaErr.errorCode;
      const metaMessage = metaErr.response?.data?.error?.message || metaErr.message;
      const isAuthError = metaCode === 190 || [401, 403].includes(metaStatus);
      logger.warn(`Meta API verification failed for ${phoneNumberId}: ${metaMessage}`);
      // Do not save a connection that Meta already rejected: otherwise the UI
      // says "Connected" while every send/receive keeps failing silently.
      if (isAuthError) {
        return next(new AppError(`Meta rejected the WhatsApp access token: ${metaMessage}. Please reconnect the number with a valid token.`, 400));
      }
    }

    const account = await WhatsappAccount.findOneAndUpdate(
      { phoneNumberId },
      {
        user: req.user._id,
        organization: orgId,
        phoneNumberId,
        wabaId,
        accessToken: encrypt(accessToken),
        displayPhoneNumber: displayPhoneNumber || phoneNumberId,
        verifiedName: metaVerifiedName || displayPhoneNumber || 'WhatsApp Business',
        status: 'connected',
        lastVerified: new Date(),
        webhookVerified: true,
        isActive: true,
        errorMessage: undefined,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Make sure Meta delivers inbound messages for this WABA. A missing
    // subscription is the most common reason an inbox silently receives
    // nothing even though sending still works.
    let webhookSubscribed = false;
    try {
      const waService = new WhatsAppService(accessToken, phoneNumberId);
      if (wabaId) {
        const subResult = await waService.subscribeApp(wabaId);
        webhookSubscribed = Boolean(subResult?.success ?? true);
        logger.info(`[WA_SUBSCRIBED] WABA ${wabaId} subscribed to app for inbound webhooks`);
      }
    } catch (subErr) {
      logger.warn(`[WA_SUBSCRIBE_FAILED] Could not subscribe WABA ${wabaId}: ${subErr.message}`);
    }

    const accountObj = account.toObject();
    delete accountObj.accessToken;

    res.status(201).json({
      status: 'success',
      message: 'WhatsApp account connected and verified!',
      data: { account: accountObj, webhookSubscribed },
    });
  } catch (err) {
    logger.error('Connect WA account error:', err);
    next(err);
  }
};

// Get all connected accounts for user
exports.getAccounts = async (req, res, next) => {
  try {
    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization;
    const userId = req.user?._id;

    // Find all active accounts matching current organization, with fallback to user's accounts
    let accounts = await WhatsappAccount.find({
      ...(orgId ? { organization: orgId } : { user: userId }),
      status: { $ne: 'disconnected' },
      isActive: true,
    })
      .select('-accessToken')
      .lean();

    if (accounts.length === 0 && userId) {
      accounts = await WhatsappAccount.find({
        user: userId,
        status: { $ne: 'disconnected' },
        isActive: true,
      })
        .select('-accessToken')
        .lean();
    }

    const normalizedAccounts = accounts.map((acc) => ({
      ...acc,
      status: acc.status === 'pending' && acc.isActive !== false ? 'connected' : (acc.status || 'connected'),
    }));

    res.status(200).json({ status: 'success', results: normalizedAccounts.length, data: { accounts: normalizedAccounts } });
  } catch (err) {
    next(err);
  }
};

// Get single account
exports.getAccount = async (req, res, next) => {
  try {
    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization;
    const account = await WhatsappAccount.findOne({
      _id: req.params.id,
      ...(orgId ? { organization: orgId } : { user: req.user._id })
    }).select('-accessToken');

    if (!account) return next(new AppError('Account not found.', 404));
    res.status(200).json({ status: 'success', data: { account } });
  } catch (err) {
    next(err);
  }
};

// Verify / re-check connection status
exports.verifyConnection = async (req, res, next) => {
  try {
    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization;
    const account = await WhatsappAccount.findOne({
      _id: req.params.id,
      ...(orgId ? { organization: orgId } : { user: req.user._id })
    }).select('+accessToken');

    if (!account) return next(new AppError('Account not found.', 404));

    let waToken;
    try {
      waToken = safeDecrypt(account.accessToken);
    } catch (_) {
      await WhatsappAccount.findByIdAndUpdate(req.params.id, {
        status: 'error',
        errorMessage: 'Stored access token could not be decrypted. Reconnect the account.',
      });
      return next(new AppError('Stored WhatsApp access token could not be decrypted. Please reconnect the account.', 400));
    }
    if (!waToken) return next(new AppError('WhatsApp access token is missing. Please reconnect the account.', 400));

    const waService = new WhatsAppService(waToken, account.phoneNumberId);
    const info = await waService.getPhoneNumberInfo();

    // Repair the webhook subscription while we're here.
    let webhookSubscribed = false;
    try {
      if (account.wabaId) {
        await waService.subscribeApp(account.wabaId);
        webhookSubscribed = true;
      }
    } catch (subErr) {
      logger.warn(`[WA_SUBSCRIBE_FAILED] Verify could not subscribe WABA ${account.wabaId}: ${subErr.message}`);
    }

    account.status = 'connected';
    account.isActive = true;
    account.lastVerified = new Date();
    account.verifiedName = info.verified_name || account.verifiedName;
    account.errorMessage = undefined;
    await account.save();

    const accountObj = account.toObject();
    delete accountObj.accessToken;
    res.status(200).json({ status: 'success', data: { account: accountObj, webhookSubscribed } });
  } catch (err) {
    const isAuthError = err.errorCode === 190 || [401, 403].includes(err.statusCode) || [401, 403].includes(err.response?.status);
    if (isAuthError) {
      await WhatsappAccount.findByIdAndUpdate(req.params.id, {
        status: 'error',
        errorMessage: err.message,
      });
    }
    next(err);
  }
};

// Disconnect / Delete account completely from MongoDB
exports.disconnectAccount = async (req, res, next) => {
  try {
    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization;
    const userId = req.user?._id;

    // Hard delete account from DB so it cleans up workspace completely
    const account = await WhatsappAccount.findOne({
      _id: req.params.id,
      ...(orgId ? { organization: orgId } : { user: userId })
    });

    if (account) {
      await WhatsappAccount.findByIdAndDelete(account._id);
    } else {
      // Clean up any stale records for this ID/user
      await WhatsappAccount.deleteMany({
        ...(orgId ? { _id: req.params.id, organization: orgId } : { _id: req.params.id, user: userId })
      });
    }

    res.status(200).json({ status: 'success', message: 'Account disconnected successfully.' });
  } catch (err) {
    next(err);
  }
};

// Update Business Profile (WA-032)
exports.updateBusinessProfile = async (req, res, next) => {
  try {
    const { address, description, email, websites, about } = req.body;
    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization;

    const account = await WhatsappAccount.findOne({
      _id: req.params.id,
      ...(orgId ? { organization: orgId } : { user: req.user._id })
    }).select('+accessToken');

    if (!account) return next(new AppError('Account not found', 404));

    const waService = new WhatsAppService(safeDecrypt(account.accessToken), account.phoneNumberId);
    
    const payload = {
      messaging_product: 'whatsapp',
      address, description, email, websites, about
    };

    // Clean undefined fields
    Object.keys(payload).forEach(key => payload[key] === undefined && delete payload[key]);

    const response = await waService.client.post(`/${account.phoneNumberId}/whatsapp_business_profile`, payload);
    
    res.status(200).json({ status: 'success', data: { profile: response.data } });
  } catch (err) {
    logger.error('Update Business Profile error:', err.response?.data || err.message);
    next(new AppError('Failed to update business profile on Meta', 500));
  }
};

// Get Quality Rating
exports.getQualityRating = async (req, res, next) => {
  try {
    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization;

    const account = await WhatsappAccount.findOne({
      _id: req.params.id,
      ...(orgId ? { organization: orgId } : { user: req.user._id })
    }).select('+accessToken');

    if (!account) return next(new AppError('Account not found', 404));

    const waService = new WhatsAppService(safeDecrypt(account.accessToken), account.phoneNumberId);
    const info = await waService.getPhoneNumberInfo();

    account.qualityRating = info.quality_rating || 'UNKNOWN';
    await account.save();

    res.status(200).json({
      status: 'success',
      data: {
        qualityRating: info.quality_rating || 'UNKNOWN',
        verifiedName: info.verified_name || account.verifiedName,
        codeVerificationStatus: info.code_verification_status || 'NOT_VERIFIED'
      }
    });
  } catch (err) {
    logger.error('Get Quality Rating error:', err.response?.data || err.message);
    next(new AppError('Failed to fetch quality rating from Meta', 500));
  }
};

/**
 * GET /api/whatsapp/diagnostics
 *
 * One-shot health check for the WhatsApp pipeline. Tells you exactly where the
 * failure is: token missing/undecryptable, Meta rejecting the token, WABA not
 * subscribed (no inbound webhooks), or account not scoped to the organization
 * (nothing visible in the inbox).
 */
exports.getDiagnostics = async (req, res, next) => {
  try {
    const orgId = req.organization?._id || req.user?.currentOrganization || req.user?.organization || null;
    const userId = req.user?._id;

    // Include accounts owned by the user even when they belong to another
    // workspace; otherwise "no WhatsApp account" looks like a webhook bug when
    // the real problem is being in the wrong workspace.
    const accountMap = new Map();
    if (userId) {
      const owned = await WhatsappAccount.find({ user: userId }).select('+accessToken').lean();
      for (const acc of owned) accountMap.set(String(acc._id), acc);
    }
    if (orgId) {
      const scoped = await WhatsappAccount.find({ organization: orgId }).select('+accessToken').lean();
      for (const acc of scoped) accountMap.set(String(acc._id), acc);
    }
    const accounts = Array.from(accountMap.values());

    const verifyTokenConfigured = Boolean(
      process.env.META_WEBHOOK_VERIFY_TOKEN ||
      process.env.WHATSAPP_VERIFY_TOKEN ||
      process.env.META_VERIFY_TOKEN
    );

    const diagnostics = [];

    for (const account of accounts) {
      let tokenStatus = account.accessToken ? 'present' : 'missing';
      let tokenError = null;
      let metaPhone = null;
      let subscription = null;

      let token = null;
      if (account.accessToken) {
        try {
          token = safeDecrypt(account.accessToken);
          tokenStatus = 'decrypted';
        } catch (err) {
          tokenStatus = 'decrypt_failed';
          tokenError = 'ENCRYPTION_KEY does not match the key used to store this token. Reconnect the account.';
        }
      }

      if (token) {
        const waService = new WhatsAppService(token, account.phoneNumberId);
        try {
          const info = await waService.getPhoneNumberInfo();
          metaPhone = {
            verifiedName: info.verified_name,
            displayPhoneNumber: info.display_phone_number,
            qualityRating: info.quality_rating,
            codeVerificationStatus: info.code_verification_status,
            platformType: info.platform_type,
          };
          tokenStatus = 'meta_ok';
        } catch (err) {
          tokenStatus = 'meta_rejected';
          tokenError = err.response?.data?.error?.message || err.message;
        }

        if (account.wabaId) {
          try {
            const sub = await waService.getSubscribedApps(account.wabaId);
            const apps = sub?.data || [];
            subscription = {
              subscribed: apps.length > 0,
              apps: apps.map((a) => ({ whatsapp_business_api_data: a.whatsapp_business_api_data })),
            };
          } catch (err) {
            subscription = {
              subscribed: false,
              error: err.response?.data?.error?.message || err.message,
            };
          }
        }
      }

      const orgMatches = orgId ? String(account.organization) === String(orgId) : null;
      const warnings = [];
      if (orgMatches === false) {
        warnings.push('This WhatsApp number belongs to a different workspace. Switch to that workspace to see its inbox.');
      }
      if (!account.lastWebhookAt) {
        warnings.push('No inbound webhook has ever been received for this number. Check the Meta callback URL + WABA subscription.');
      }
      if (tokenStatus !== 'meta_ok') {
        warnings.push('Meta token is not usable. Reconnect the WhatsApp number.');
      }
      if (subscription && subscription.subscribed === false) {
        warnings.push('The app is not subscribed to this WABA, so Meta will not deliver inbound messages.');
      }

      let verdict = 'HEALTHY';
      if (tokenStatus !== 'meta_ok') verdict = 'TOKEN_PROBLEM';
      else if (subscription && subscription.subscribed === false) verdict = 'WEBHOOK_NOT_SUBSCRIBED';
      else if (orgMatches === false) verdict = 'OTHER_WORKSPACE';

      diagnostics.push({
        accountId: account._id,
        phoneNumberId: account.phoneNumberId,
        wabaId: account.wabaId,
        displayPhoneNumber: account.displayPhoneNumber,
        accountStatus: account.status,
        isActive: account.isActive,
        organization: account.organization || null,
        orgMatchesCurrentWorkspace: orgMatches,
        lastWebhookAt: account.lastWebhookAt || null,
        lastWebhookMessageId: account.lastWebhookMessageId || null,
        tokenStatus,
        tokenError,
        metaPhone,
        wabaSubscription: subscription,
        warnings,
        verdict,
      });
    }

    // Recent inbound webhook processing logs for this user's numbers. This
    // separates "Meta never called us" from "we received it but processing
    // failed" without exposing full payloads.
    let recentWebhookLogs = [];
    try {
      const phoneIds = accounts.map((acc) => acc.phoneNumberId).filter(Boolean);
      if (phoneIds.length > 0) {
        const WebhookLog = require('../models/WebhookLog');
        recentWebhookLogs = await WebhookLog.find({
          platform: 'whatsapp',
          'payload.entry.changes.value.metadata.phone_number_id': { $in: phoneIds },
        })
          .sort({ createdAt: -1 })
          .limit(10)
          .select('eventType status error createdAt processedAt')
          .lean();
      }
    } catch (logErr) {
      recentWebhookLogs = [{ error: `Could not read webhook logs: ${logErr.message}` }];
    }

    res.status(200).json({
      status: 'success',
      data: {
        organizationId: orgId,
        webhookVerifyTokenConfigured: verifyTokenConfigured,
        webhookCallbackUrls: [
          '/api/whatsapp/webhook',
          '/api/webhook',
          '/api/webhooks/whatsapp',
        ],
        accounts: diagnostics,
        recentWebhookLogs,
      },
    });
  } catch (err) {
    next(err);
  }
};
