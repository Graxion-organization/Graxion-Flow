const InstagramAccount = require('../models/InstagramAccount');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const axios = require('axios');
const { getMetaApiVersion } = require('../utils/metaApi');
const {
  resolveAccountCredentials,
  subscribeInstagramWebhooks,
  unsubscribeInstagramWebhooks,
  decryptInstagramToken,
  sanitizeAccountForClient,
} = require('../services/instagramLoginAuthService');

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Safely upsert an Instagram account connected via Facebook Page auth.
 * - Prevents cross-organization hijacking.
 * - Cleanly transitions an existing `instagram_login` record back to `facebook_page`
 *   (resets authMethod, clears Instagram Login token/expiry/scopes, unsubscribes old IG Login webhook,
 *    and preserves existing bot settings & conversations).
 */
async function upsertFacebookPageInstagramAccount({
  userId,
  organizationId,
  igAccountId,
  igUsername,
  igName,
  profilePictureUrl,
  pageId,
  pageName,
  fbPagePictureUrl,
  pageAccessToken,
  grantedScopes = [],
}) {
  let existing = await InstagramAccount.findOne({
    $or: [
      { igAccountId },
      { instagramUserId: igAccountId },
      { instagramAppScopedId: igAccountId },
    ],
  }).select('+instagramAccessToken +pageAccessToken');

  if (!existing && igUsername) {
    existing = await InstagramAccount.findOne({
      organization: organizationId,
      igUsername: new RegExp(`^${escapeRegex(igUsername)}$`, 'i'),
    }).select('+instagramAccessToken +pageAccessToken');
  }

  if (existing && existing.organization && String(existing.organization) !== String(organizationId)) {
    throw new AppError(
      'This Instagram account is already connected to another Graxion Flow workspace. Disconnect it there first before reconnecting.',
      409
    );
  }

  const wasInstagramLogin = existing?.authMethod === 'instagram_login';
  const previousIgToken = wasInstagramLogin && existing?.instagramAccessToken
    ? decryptInstagramToken(existing.instagramAccessToken)
    : '';
  const previousIgId = existing?.igAccountId || existing?.instagramUserId || null;

  const updateFields = {
    user: userId,
    organization: organizationId,
    authMethod: 'facebook_page',
    igAccountId,
    igUsername: igUsername || existing?.igUsername || 'Instagram Account',
    ...(igName !== undefined && { igName }),
    ...(profilePictureUrl !== undefined && { profilePictureUrl }),
    pageId,
    ...(pageName !== undefined && { pageName }),
    ...(fbPagePictureUrl !== undefined && { fbPagePictureUrl }),
    pageAccessToken,
    instagramAccessToken: undefined,
    grantedScopes: Array.isArray(grantedScopes) ? grantedScopes : [],
    tokenExpiry: null,
    tokenRefreshedAt: null,
    lastValidatedAt: new Date(),
    status: 'connected',
    errorMessage: '',
    isActive: true,
  };

  let account;
  if (existing) {
    Object.assign(existing, updateFields);
    account = await existing.save();
  } else {
    account = await InstagramAccount.create(updateFields);
  }

  if (wasInstagramLogin && previousIgId && previousIgToken) {
    await unsubscribeInstagramWebhooks(previousIgId, previousIgToken);
  }

  return account;
}

exports.upsertFacebookPageInstagramAccount = upsertFacebookPageInstagramAccount;

exports.connectAccount = async (req, res, next) => {
  try {
    const { igAccountId, pageId, pageAccessToken, igUsername } = req.body;
    const apiVersion = getMetaApiVersion();

    if (!igAccountId || !pageId || !pageAccessToken) {
      return next(new AppError('igAccountId, pageId, and pageAccessToken are required', 400));
    }

    // Verify token by making a dummy request to Graph API
    try {
      await axios.get(`https://graph.facebook.com/${apiVersion}/${igAccountId}`, {
        params: { access_token: pageAccessToken }
      });
    } catch (err) {
      return next(new AppError('Invalid Access Token or Instagram Account ID', 400));
    }

    const account = await upsertFacebookPageInstagramAccount({
      userId: req.user._id,
      organizationId: req.organization._id,
      igAccountId,
      igUsername,
      pageId,
      pageAccessToken,
    });

    // Automatically subscribe the page to the app's webhooks
    try {
      await axios.post(`https://graph.facebook.com/${apiVersion}/${pageId}/subscribed_apps`, null, {
        params: {
          subscribed_fields: 'messages,messaging_postbacks,comments',
          access_token: pageAccessToken
        }
      });
      logger.info(`Successfully subscribed page ${pageId} to webhooks.`);
    } catch (err) {
      logger.warn(`Failed to auto-subscribe page ${pageId} to webhooks. You may need to do it manually in the Meta App Dashboard.`);
    }

    const accountObj = sanitizeAccountForClient(account);

    res.status(200).json({
      status: 'success',
      message: 'Instagram account connected successfully and page subscribed to webhooks.',
      data: { account: accountObj },
    });
  } catch (err) {
    next(err);
  }
};

exports.autoConnect = async (req, res, next) => {
  try {
    const { accessToken } = req.body;
    if (!accessToken) return next(new AppError('Facebook access token is required', 400));

    const apiVersion = getMetaApiVersion();
    let finalUserToken = accessToken;

    // Dedicated Meta App ID and App Secret from environment variables
    const appId = (process.env.META_APP_ID || '').trim().replace(/^['"]|['"]$/g, '');
    const appSecret = (process.env.META_APP_SECRET || '').trim().replace(/^['"]|['"]$/g, '');

    // Exchange short-lived User token for long-lived User token
    // This ensures that the Page Access Tokens we fetch next are NON-EXPIRING
    if (appId && appSecret) {
      try {
        const tokenExchangeRes = await axios.get(`https://graph.facebook.com/${apiVersion}/oauth/access_token`, {
          params: {
            grant_type: 'fb_exchange_token',
            client_id: appId,
            client_secret: appSecret,
            fb_exchange_token: accessToken,
          }
        });
        if (tokenExchangeRes.data && tokenExchangeRes.data.access_token) {
          finalUserToken = tokenExchangeRes.data.access_token;
          logger.info('Successfully generated long-lived access token for Instagram');
        }
      } catch (err) {
        const errorMsg = err.response?.data?.error?.message || err.message;
        logger.error(`Failed to get long-lived Instagram token: ${errorMsg}`);
        return next(new AppError(`Failed to generate long-lived Instagram token: ${errorMsg}. Please ensure META_APP_ID and META_APP_SECRET are set correctly in backend .env file.`, 400));
      }
    } else {
      return next(new AppError('Server is missing META_APP_ID or META_APP_SECRET environment variables in backend .env file.', 500));
    }
    
    // 1. Get Facebook Pages using the (now long-lived) token
    const pagesResponse = await axios.get(`https://graph.facebook.com/${apiVersion}/me/accounts`, {
      params: { access_token: finalUserToken, fields: 'id,name,access_token,category,picture{url}' }
    });

    const pages = pagesResponse.data.data;
    if (!pages || pages.length === 0) {
      return next(new AppError('No Facebook Pages found for this account. Ensure you selected a Facebook Page linked to your Instagram account in the popup, and that your token has business_management permissions if the page is in a Business Manager.', 404));
    }

    // Best-effort check of granted permissions so missing messaging scopes are caught immediately
    let grantedScopes = [];
    let missingPermissions = [];
    try {
      const permRes = await axios.get(`https://graph.facebook.com/${apiVersion}/me/permissions`, {
        params: { access_token: finalUserToken },
        timeout: 15000,
      });
      const permRows = Array.isArray(permRes.data?.data) ? permRes.data.data : [];
      grantedScopes = permRows
        .filter((row) => row.status === 'granted' && row.permission)
        .map((row) => row.permission);
      if (grantedScopes.length > 0) {
        const requiredForPrivateReply = ['pages_messaging', 'instagram_manage_messages'];
        missingPermissions = requiredForPrivateReply.filter((scope) => !grantedScopes.includes(scope));
        if (missingPermissions.length > 0) {
          logger.warn(`[InstagramAutoConnect] Connected token is missing required permission(s): ${missingPermissions.join(', ')}`, {
            service: 'instagram',
            provider: 'meta',
            stage: 'auto_connect_permissions',
            workspaceId: req.organization._id,
            userId: req.user?._id,
            missingPermissions,
          });
        }
      }
    } catch (permErr) {
      logger.warn(`[InstagramAutoConnect] Could not verify /me/permissions: ${permErr.response?.data?.error?.message || permErr.message}`);
    }

    const connectedAccounts = [];

    // 2. For each page, check for Instagram Business Account
    for (const page of pages) {
      try {
        const pageDetails = await axios.get(`https://graph.facebook.com/${apiVersion}/${page.id}`, {
          params: { 
            fields: 'instagram_business_account,name',
            access_token: page.access_token 
          }
        });

        const igBusinessAccount = pageDetails.data.instagram_business_account;

        if (igBusinessAccount) {
          const igAccountId = igBusinessAccount.id;
          
          // 3. Get IG Username and Profile Details
          let igUsername = page.name || 'Instagram Account';
          let igName = '';
          let profilePictureUrl = '';
          try {
            const igDetails = await axios.get(`https://graph.facebook.com/${apiVersion}/${igAccountId}`, {
              params: {
                fields: 'username,name,profile_picture_url',
                access_token: page.access_token
              }
            });
            if (igDetails.data.username) igUsername = igDetails.data.username;
            if (igDetails.data.name) igName = igDetails.data.name;
            if (igDetails.data.profile_picture_url) profilePictureUrl = igDetails.data.profile_picture_url;
          } catch (err) {
            logger.warn(`Could not fetch details for IG Account ${igAccountId}`);
          }

          // Save to DB (handles both fresh FB Page connections and clean switch from Instagram Login)
          const fbPagePictureUrl = page.picture?.data?.url || '';
          const account = await upsertFacebookPageInstagramAccount({
            userId: req.user._id,
            organizationId: req.organization._id,
            igAccountId,
            igUsername,
            igName,
            profilePictureUrl,
            pageId: page.id,
            pageName: page.name || 'Facebook Page',
            fbPagePictureUrl,
            pageAccessToken: page.access_token,
            grantedScopes,
          });
          
          connectedAccounts.push(account);

          // Automatically subscribe the page to the app's webhooks
          try {
            await axios.post(`https://graph.facebook.com/${apiVersion}/${page.id}/subscribed_apps`, null, {
              params: {
                subscribed_fields: 'messages,messaging_postbacks,feed',
                access_token: page.access_token
              }
            });
            logger.info(`Successfully subscribed page ${page.id} to webhooks.`);
          } catch (err) {
            logger.warn(`Failed to auto-subscribe page ${page.id} to webhooks. Error: ${err.response?.data?.error?.message || err.message}`);
          }
        }
      } catch (err) {
        if (err.statusCode === 409) {
          return next(err);
        }
        logger.error(`Error processing page ${page.id}: ${err.message}`);
      }
    }

    if (connectedAccounts.length === 0) {
      return next(new AppError('No connected Instagram Professional Accounts found on your Facebook Pages. Please link your Instagram account to a Facebook page first.', 404));
    }

    const cleanAccounts = connectedAccounts.map((acc) => sanitizeAccountForClient(acc));

    res.status(200).json({
      status: 'success',
      message:
        missingPermissions.length > 0
          ? `Connected ${connectedAccounts.length} Instagram account(s), but missing permission(s): ${missingPermissions.join(', ')}. Reconnect and grant all messaging permissions for Auto-DM private replies.`
          : `Successfully connected ${connectedAccounts.length} Instagram account(s).`,
      data: { accounts: cleanAccounts, missingPermissions, grantedScopes },
    });
  } catch (err) {
    next(err);
  }
};

exports.getAllAccounts = async (req, res, next) => {
  try {
    const accounts = await InstagramAccount.find({ organization: req.organization._id }).sort('-createdAt');
    res.status(200).json({
      status: 'success',
      data: { accounts },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/instagram/diagnostics
 * Shows account token validity, workspace ownership, and recent DM event
 * processing states so a stuck/late Instagram reply can be pinpointed.
 */
exports.getDiagnostics = async (req, res, next) => {
  try {
    const orgId = req.organization?._id || req.user?.currentOrganization || null;
    const userId = req.user?._id;
    const apiVersion = getMetaApiVersion();

    const accountMap = new Map();
    if (userId) {
      const owned = await InstagramAccount.find({ user: userId }).select('+pageAccessToken +instagramAccessToken').lean();
      for (const acc of owned) accountMap.set(String(acc._id), acc);
    }
    if (orgId) {
      const scoped = await InstagramAccount.find({ organization: orgId }).select('+pageAccessToken +instagramAccessToken').lean();
      for (const acc of scoped) accountMap.set(String(acc._id), acc);
    }
    const accounts = Array.from(accountMap.values());

    const diagnostics = [];
    for (const account of accounts) {
      const creds = resolveAccountCredentials(account);
      let tokenStatus = creds.accessToken ? 'present' : 'missing';
      let tokenError = null;
      let profile = null;

      if (creds.accessToken) {
        try {
          const profileEndpoint =
            creds.authMethod === 'instagram_login'
              ? `${creds.baseUrl}/me`
              : `https://graph.facebook.com/${apiVersion}/${account.igAccountId}`;
          const profileFields =
            creds.authMethod === 'instagram_login'
              ? 'user_id,id,username,name,account_type'
              : 'username,name';
          const r = await axios.get(profileEndpoint, {
            params: { fields: profileFields, access_token: creds.accessToken },
            timeout: 15000,
          });
          profile = r.data;
          tokenStatus = 'meta_ok';
        } catch (err) {
          tokenStatus = 'meta_rejected';
          tokenError = err.response?.data?.error?.message || err.message;
        }
      }

      diagnostics.push({
        accountId: account._id,
        authMethod: creds.authMethod,
        accountType: account.accountType || null,
        tokenExpiry: account.tokenExpiry || null,
        igAccountId: account.igAccountId,
        igUsername: account.igUsername,
        pageId: account.pageId,
        status: account.status,
        isActive: account.isActive,
        messengerBotEnabled: account.messengerBotEnabled,
        commentBotEnabled: account.commentBotEnabled,
        organization: account.organization || null,
        orgMatchesCurrentWorkspace: orgId ? String(account.organization) === String(orgId) : null,
        tokenStatus,
        tokenError,
        metaProfile: profile,
      });
    }

    const accountIds = accounts.map((a) => a._id);
    let events = [];
    let statusCounts = {};
    if (accountIds.length > 0) {
      const InstagramWebhookEvent = require('../models/InstagramWebhookEvent');
      events = await InstagramWebhookEvent.find({ instagramAccountId: { $in: accountIds } })
        .sort({ receivedAt: -1 })
        .limit(20)
        .select('eventType status attempts lastError providerTimestamp receivedAt processingStartedAt processedAt')
        .lean();

      statusCounts = events.reduce((acc, e) => {
        acc[e.status] = (acc[e.status] || 0) + 1;
        return acc;
      }, {});
    }

    res.status(200).json({
      status: 'success',
      data: {
        organizationId: orgId,
        webhookCallbackUrl: '/api/instagram/webhook',
        accounts: diagnostics,
        recentEvents: events,
        eventStatusCounts: statusCounts,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.disconnectAccount = async (req, res, next) => {
  try {
    const account = await InstagramAccount.findOneAndDelete({
      _id: req.params.id,
      organization: req.organization._id,
    });

    if (!account) return next(new AppError('Account not found', 404));

    res.status(204).json({ status: 'success', data: null });
  } catch (err) {
    next(err);
  }
};

exports.updateBotSettings = async (req, res, next) => {
  try {
    const { commentBotEnabled, commentBotPrompt, messengerBotEnabled, messengerBotPrompt } = req.body;
    const account = await InstagramAccount.findOneAndUpdate(
      { _id: req.params.id, organization: req.organization._id },
      { 
        ...(commentBotEnabled !== undefined && { commentBotEnabled }),
        ...(commentBotPrompt !== undefined && { commentBotPrompt }),
        ...(messengerBotEnabled !== undefined && { messengerBotEnabled }),
        ...(messengerBotPrompt !== undefined && { messengerBotPrompt })
      },
      { new: true, runValidators: true }
    ).select('+pageAccessToken +instagramAccessToken');

    if (!account) return next(new AppError('Account not found', 404));

    // Force refresh Meta Webhook subscription to ensure 'comments' field is active
    if (commentBotEnabled) {
      try {
        const creds = resolveAccountCredentials(account);
        if (creds.authMethod === 'instagram_login') {
          await subscribeInstagramWebhooks(creds.igAccountId, creds.accessToken);
        } else if (account.pageId && creds.accessToken) {
          const apiVersion = getMetaApiVersion();
          await axios.post(`https://graph.facebook.com/${apiVersion}/${account.pageId}/subscribed_apps`, null, {
            params: {
              subscribed_fields: 'messages,messaging_postbacks,feed',
              access_token: creds.accessToken
            }
          });
          logger.info(`Force-refreshed webhook subscription for page ${account.pageId}`);
        }
      } catch (err) {
        logger.warn(`Failed to refresh Meta subscription: ${err.response?.data?.error?.message || err.message}`);
      }
    }

    const accountObj = sanitizeAccountForClient(account);

    res.status(200).json({
      status: 'success',
      message: 'Bot settings updated successfully',
      data: { account: accountObj },
    });
  } catch (err) {
    next(err);
  }
};

// --- User-Facing Instagram Manual Tools ---

exports.getUserInstagramAccounts = async (req, res, next) => {
  try {
    const accounts = await InstagramAccount.find({ 
      organization: req.organization._id, 
      isActive: true 
    });
    res.status(200).json({ status: 'success', data: { accounts } });
  } catch (err) {
    next(err);
  }
};

exports.getUserInstagramMedia = async (req, res, next) => {
  try {
    const InstagramService = require('../services/instagramService');
    const account = await InstagramAccount.findOne({
      _id: req.params.accountId,
      organization: req.organization._id
    }).select('+pageAccessToken +instagramAccessToken');
    if (!account) return res.status(404).json({status:'fail', message:'Account not found'});
    
    const igService = InstagramService.fromAccount(account);
    const media = await igService.getMedia();
    res.status(200).json({ status: 'success', data: { media } });
  } catch (err) {
    next(err);
  }
};

exports.getUserInstagramComments = async (req, res, next) => {
  try {
    const InstagramService = require('../services/instagramService');
    const account = await InstagramAccount.findOne({
      _id: req.params.accountId,
      organization: req.organization._id
    }).select('+pageAccessToken +instagramAccessToken');
    if (!account) return res.status(404).json({status:'fail', message:'Account not found'});
    
    const igService = InstagramService.fromAccount(account);
    const comments = await igService.getMediaComments(req.params.mediaId);
    res.status(200).json({ status: 'success', data: { comments } });
  } catch (err) {
    next(err);
  }
};

exports.getUserInstagramStats = async (req, res, next) => {
  try {
    const InstagramService = require('../services/instagramService');
    const account = await InstagramAccount.findOne({
      _id: req.params.accountId,
      organization: req.organization._id
    }).select('+pageAccessToken +instagramAccessToken');
    if (!account) return res.status(404).json({status:'fail', message:'Account not found'});

    const igService = InstagramService.fromAccount(account);
    const mediaList = await igService.getMedia();
    let totalPosts = mediaList.length;
    let totalComments = 0;
    let pendingComments = 0;
    const recentMedia = mediaList.slice(0, 20);

    for (const media of recentMedia) {
      try {
        const comments = await igService.getMediaComments(media.id);
        totalComments += comments.length;
        const unanswered = comments.filter(c => 
          c.username !== account.igUsername && (!c.replies || !c.replies.data || c.replies.data.length === 0)
        );
        pendingComments += unanswered.length;
      } catch (e) {
        logger.error('Error fetching comments for media in stats:', e.message);
      }
    }

    res.status(200).json({ 
      status: 'success', 
      data: { postsAnalyzed: recentMedia.length, totalComments, pendingComments } 
    });
  } catch (err) {
    next(err);
  }
};

exports.sendUserInstagramComment = async (req, res, next) => {
  try {
    const { accountId, targetId, text, type } = req.body;
    const InstagramService = require('../services/instagramService');
    const account = await InstagramAccount.findOne({
      _id: accountId,
      organization: req.organization._id
    }).select('+pageAccessToken +instagramAccessToken');
    if (!account) return res.status(404).json({status:'fail', message:'Account not found'});
    
    const igService = InstagramService.fromAccount(account);
    let result;
    if (type === 'media') {
      result = await igService.postComment(targetId, text);
    } else {
      result = await igService.replyToComment(account.igAccountId, targetId, text);
    }
    res.status(200).json({ status: 'success', data: { result } });
  } catch (err) {
    next(err);
  }
};

exports.triggerUserInstagramWorker = async (req, res, next) => {
  try {
    const { processUnansweredDMs } = require('../jobs/instagramWorker');
    processUnansweredDMs(); // Optional: can be refactored to only run for specific user's accounts
    res.status(200).json({ status: 'success', message: 'Instagram worker triggered successfully' });
  } catch (err) {
    next(err);
  }
};

exports.aiUserAutoReplyPost = async (req, res, next) => {
  try {
    const { accountId, mediaId } = req.body;
    const InstagramService = require('../services/instagramService');
    const AIService = require('../services/aiService');
    const User = require('../models/User');
    const { getIo } = require('../utils/socket');
    
    const account = await InstagramAccount.findOne({
      _id: accountId,
      organization: req.organization._id
    }).select('+pageAccessToken +instagramAccessToken');
    if (!account) return res.status(404).json({status:'fail', message:'Account not found'});

    const user = await User.findById(account.user);
    if (!user || user.subscription.credits <= 0) return res.status(400).json({status:'fail', message:'Insufficient credits'});

    const igService = InstagramService.fromAccount(account);
    const comments = await igService.getMediaComments(mediaId);

    const pendingComments = comments.filter(c => 
      c.username !== account.igUsername && (!c.replies || !c.replies.data || c.replies.data.length === 0)
    );

    const total = pendingComments.length;
    let processed = 0;

    try { getIo().emit('ig_auto_reply_progress', { mediaId, processed, total, status: 'started' }); } catch(e){}

    (async () => {
      for (const comment of pendingComments) {
        try {
          const agentMock = {
            systemPrompt: account.commentBotPrompt || "You are a helpful assistant.",
            aiProvider: 'openai',
            model: 'gpt-4o-mini',
            temperature: 0.7,
            maxTokens: 500
          };

          const aiResponse = await AIService.generate(agentMock, [], comment.text, 'instagram');
          if (aiResponse && aiResponse.content) {
            await new Promise(r => setTimeout(r, 1500));
            await igService.replyToComment(account.igAccountId, comment.id, aiResponse.content);
            await User.findByIdAndUpdate(account.user, { $inc: { 'subscription.credits': -1, 'usage.totalMessages': 1 } });
          }
        } catch(e) {
          logger.error('AI Auto Reply Comment Error:', e.message);
        }
        processed++;
        try { getIo().emit('ig_auto_reply_progress', { mediaId, processed, total, status: 'processing' }); } catch(e){}
      }
      try { getIo().emit('ig_auto_reply_progress', { mediaId, processed, total, status: 'completed' }); } catch(e){}
    })();

    res.status(200).json({ status: 'success', message: 'AI Auto-Reply started in background for this post', totalPending: total });
  } catch (err) {
    next(err);
  }
};
