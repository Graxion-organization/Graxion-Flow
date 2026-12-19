const crypto = require('crypto');
const axios = require('axios');
const mongoose = require('mongoose');
const InstagramAccount = require('../models/InstagramAccount');
const FacebookAccount = require('../models/FacebookAccount');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { getMetaApiVersion } = require('../utils/metaApi');
const { safeDecrypt } = require('../utils/encryption');
const {
  INSTAGRAM_LOGIN_SCOPES,
  OAUTH_STATE_COOKIE_NAME,
  getInstagramAppConfig,
  resolveRedirectUri,
  resolveRequestOrigin,
  createOAuthState,
  consumeOAuthState,
  getOAuthStateCookieOptions,
  buildAuthorizeUrl,
  exchangeCodeForShortLivedToken,
  exchangeForLongLivedToken,
  fetchInstagramProfile,
  subscribeInstagramWebhooks,
  encryptInstagramToken,
  refreshAccountToken,
  renderOAuthCallbackHtml,
  sanitizeAccountForClient,
  getMetaErrorDetails,
  isUnsupportedGetMethodError,
} = require('../services/instagramLoginAuthService');

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sendPopupCallbackResponse = (res, { success, payload, targetOrigin }) => {
  const nonce = crypto.randomBytes(16).toString('base64');
  // Preserve window.opener across cross-origin OAuth redirect and permit only our nonce'd script
  res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`
  );
  res.status(200).type('html').send(
    renderOAuthCallbackHtml({
      success,
      payload,
      targetOrigin,
      fallbackPath: success ? '/app/instagram?connected=instagram_login' : '/app/instagram?error=instagram_login',
      nonce,
    })
  );
};

/**
 * GET /api/instagram/oauth/config
 * Returns non-sensitive readiness info for Instagram Login in the UI.
 */
exports.getOAuthConfig = async (req, res, next) => {
  try {
    const { isConfigured } = getInstagramAppConfig();
    res.status(200).json({
      status: 'success',
      data: {
        instagramLoginConfigured: isConfigured,
        scopes: INSTAGRAM_LOGIN_SCOPES,
        redirectUri: resolveRedirectUri(req),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/instagram/oauth/authorize-url
 * Authenticated endpoint that generates a browser-bound CSRF state, sets an HttpOnly nonce cookie,
 * and returns the official Instagram API with Instagram Login authorization URL for popup OAuth.
 */
exports.getAuthorizeUrl = async (req, res, next) => {
  try {
    const { isConfigured } = getInstagramAppConfig();
    if (!isConfigured) {
      return next(
        new AppError(
          'Instagram Login is not configured on this server yet. Please set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET in backend environment variables.',
          503
        )
      );
    }

    const redirectUri = resolveRedirectUri(req);
    const origin = resolveRequestOrigin(req);

    const { state, nonce } = createOAuthState({
      userId: req.user._id,
      organizationId: req.organization._id,
      redirectUri,
      origin,
    });

    res.cookie(OAUTH_STATE_COOKIE_NAME, nonce, getOAuthStateCookieOptions(req));

    const url = buildAuthorizeUrl({
      state,
      redirectUri,
      scopes: INSTAGRAM_LOGIN_SCOPES,
    });

    res.status(200).json({
      status: 'success',
      data: {
        url,
        redirectUri,
        scopes: INSTAGRAM_LOGIN_SCOPES,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/instagram/oauth/callback (and /callback/)
 * Public OAuth callback invoked by Instagram redirect inside the popup window.
 * Validates single-use CSRF state + browser nonce cookie, exchanges short->long-lived tokens,
 * fetches Professional account profile, encrypts and stores credentials, and subscribes webhooks.
 */
exports.handleCallback = async (req, res) => {
  const defaultOrigin = resolveRequestOrigin(req);
  const clearCookieOpts = { ...getOAuthStateCookieOptions(req), maxAge: 0 };

  try {
    const { code, state, error, error_reason: errorReason, error_description: errorDescription } = req.query || {};
    const cookieNonce = req.cookies?.[OAUTH_STATE_COOKIE_NAME];

    // Always clear the single-use nonce cookie once the callback hits
    res.clearCookie(OAUTH_STATE_COOKIE_NAME, clearCookieOpts);

    if (error) {
      const friendlyError =
        errorReason === 'user_denied'
          ? 'Instagram authorization was cancelled.'
          : errorDescription || error || 'Instagram authorization failed.';
      logger.warn(`[InstagramLogin] OAuth denied/error: ${friendlyError}`);
      return sendPopupCallbackResponse(res, {
        success: false,
        payload: { error: friendlyError },
        targetOrigin: defaultOrigin,
      });
    }

    const stateResult = consumeOAuthState(state, cookieNonce);
    if (!stateResult.valid) {
      logger.warn(`[InstagramLogin] OAuth state validation failed: ${stateResult.reason}`);
      return sendPopupCallbackResponse(res, {
        success: false,
        payload: { error: stateResult.reason },
        targetOrigin: defaultOrigin,
      });
    }

    const { userId, organizationId, redirectUri, origin } = stateResult.data;
    const targetOrigin = origin || defaultOrigin;

    if (!code) {
      return sendPopupCallbackResponse(res, {
        success: false,
        payload: { error: 'Missing authorization code from Instagram.' },
        targetOrigin,
      });
    }

    // 1. Exchange code -> short-lived token
    let shortTokenData;
    try {
      shortTokenData = await exchangeCodeForShortLivedToken(code, redirectUri);
    } catch (stepErr) {
      stepErr.oauthStep = stepErr.oauthStep || 'short_lived_token_exchange';
      throw stepErr;
    }

    // 2. Exchange short-lived token -> 60-day long-lived token
    const longTokenData = await exchangeForLongLivedToken(shortTokenData.accessToken);

    // 3. Fetch Instagram Professional account profile
    const profile = await fetchInstagramProfile(longTokenData.accessToken);

    // 4. Prevent hijacking an Instagram account already connected to a different organization
    let existing = await InstagramAccount.findOne({
      $or: [
        { igAccountId: profile.igAccountId },
        ...(profile.instagramUserId ? [{ instagramUserId: profile.instagramUserId }] : []),
        ...(profile.instagramAppScopedId ? [{ instagramAppScopedId: profile.instagramAppScopedId }] : []),
      ],
    }).select('+pageAccessToken +instagramAccessToken');

    // Same-org username fallback prevents duplicate cards if Meta returns an app-scoped ID
    // that differs from a previously stored Facebook-Page IG business ID
    if (!existing && profile.igUsername) {
      existing = await InstagramAccount.findOne({
        organization: organizationId,
        igUsername: new RegExp(`^${escapeRegex(profile.igUsername)}$`, 'i'),
      }).select('+pageAccessToken +instagramAccessToken');
    }

    if (existing && existing.organization && String(existing.organization) !== String(organizationId)) {
      return sendPopupCallbackResponse(res, {
        success: false,
        payload: {
          error: 'This Instagram account is already connected to another Graxion Flow workspace. Disconnect it there first before reconnecting.',
        },
        targetOrigin,
      });
    }

    const previousAuthMethod = existing?.authMethod || 'facebook_page';
    const previousPageId = existing?.pageId || null;
    const previousPageToken = existing?.pageAccessToken ? safeDecrypt(existing.pageAccessToken) : '';

    // 5. Encrypt long-lived token and persist/upsert without clobbering existing bot settings
    const encryptedToken = encryptInstagramToken(longTokenData.accessToken);
    const now = new Date();

    const updateFields = {
      user: userId,
      organization: organizationId,
      authMethod: 'instagram_login',
      igAccountId: profile.igAccountId,
      instagramUserId: profile.instagramUserId,
      instagramAppScopedId: profile.instagramAppScopedId,
      accountType: profile.accountType,
      igUsername: profile.igUsername || existing?.igUsername || 'instagram_user',
      igName: profile.igName || existing?.igName || '',
      profilePictureUrl: profile.profilePictureUrl || existing?.profilePictureUrl || '',
      instagramAccessToken: encryptedToken,
      grantedScopes: shortTokenData.grantedScopes,
      tokenExpiry: longTokenData.tokenExpiry,
      tokenRefreshedAt: now,
      lastValidatedAt: now,
      status: 'connected',
      errorMessage: '',
      isActive: true,
    };

    let account;
    if (existing) {
      // Clear Facebook Page credentials only when transitioning an existing record to Instagram Login
      Object.assign(existing, updateFields, {
        pageId: null,
        pageName: null,
        fbPagePictureUrl: null,
        pageAccessToken: undefined,
      });
      account = await existing.save();
    } else {
      account = await InstagramAccount.create(updateFields);
    }

    // 6. If transitioned from Facebook Page auth, unsubscribe the old FB Page webhook
    // ONLY when no active FacebookAccount integration shares that same Facebook Page
    if (existing && previousAuthMethod !== 'instagram_login' && previousPageId && previousPageToken) {
      try {
        const sharedFbPage = await FacebookAccount.exists({
          pageId: previousPageId,
          status: 'connected',
          isActive: true,
        });
        if (!sharedFbPage) {
          const apiVersion = getMetaApiVersion();
          await axios.delete(`https://graph.facebook.com/${apiVersion}/${previousPageId}/subscribed_apps`, {
            params: { access_token: previousPageToken },
            timeout: 15000,
          });
          logger.info(
            `[InstagramLogin] Unsubscribed previous Facebook Page ${previousPageId} webhooks after switching @${account.igUsername} to Instagram Login.`
          );
        } else {
          logger.info(
            `[InstagramLogin] Kept Facebook Page ${previousPageId} webhooks active because an active FacebookAccount uses it; duplicate IG events are deduplicated automatically.`
          );
        }
      } catch (unsubErr) {
        logger.warn(
          `[InstagramLogin] Could not unsubscribe previous Facebook Page ${previousPageId} webhooks: ${unsubErr.response?.data?.error?.message || unsubErr.message}`
        );
      }
    }

    // 7. Subscribe the Instagram account to webhooks (messages & comments)
    const webhookSub = await subscribeInstagramWebhooks(profile.igAccountId, longTokenData.accessToken);

    const safeAccount = sanitizeAccountForClient(account);

    logger.info(
      `[InstagramLogin] Connected @${safeAccount.igUsername} (${safeAccount.igAccountId}) via Instagram Login for org ${organizationId}`
    );

    return sendPopupCallbackResponse(res, {
      success: true,
      payload: {
        account: safeAccount,
        webhookSubscribed: webhookSub.subscribed,
        message: `Connected @${safeAccount.igUsername || 'Instagram'} via Instagram Login.`,
      },
      targetOrigin,
    });
  } catch (err) {
    const details = err.metaErrorDetails || getMetaErrorDetails(err);
    const step = err.oauthStep || 'unknown';
    logger.error(
      `[InstagramLogin] Callback error at step="${step}" (status=${details.status}, code=${details.code}, subcode=${details.subcode}, type=${details.type}, fbtrace_id=${details.fbtraceId}): ${details.message}`
    );

    let userFacingError = details.message || 'Failed to complete Instagram Login. Please try again.';
    if (isUnsupportedGetMethodError(err)) {
      userFacingError =
        step === 'profile_fetch'
          ? 'Instagram rejected the profile lookup (Unsupported request - method type: get). Make sure this account is a Professional (Business/Creator) account, add it as an Instagram Tester (or ensure instagram_business_basic is approved/Live in Meta App Dashboard), and verify INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET are from the Instagram API setup.'
          : 'Instagram rejected the token exchange (Unsupported request - method type: get). Please verify that INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET match your Instagram App (under Instagram > API setup with Instagram login) and that the account is added as an Instagram Tester or the app is Live with approved permissions.';
    }

    return sendPopupCallbackResponse(res, {
      success: false,
      payload: {
        error: userFacingError,
      },
      targetOrigin: defaultOrigin,
    });
  }
};

/**
 * POST /api/instagram/oauth/:id/refresh
 * On-demand token refresh for an Instagram Login connected account.
 */
exports.refreshToken = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid Instagram account ID', 400));
    }

    const account = await InstagramAccount.findOne({
      _id: req.params.id,
      organization: req.organization._id,
    }).select('+instagramAccessToken');

    if (!account) {
      return next(new AppError('Instagram account not found', 404));
    }

    if (account.authMethod !== 'instagram_login') {
      return next(
        new AppError(
          'Token refresh is only required for accounts connected via Instagram Login. Facebook Page connections use non-expiring page tokens.',
          400
        )
      );
    }

    const result = await refreshAccountToken(account, { force: true });
    if (result.expired) {
      return next(new AppError('Instagram access token has already expired. Please reconnect with Instagram.', 401));
    }

    res.status(200).json({
      status: 'success',
      message: 'Instagram Login token refreshed for another 60 days.',
      data: {
        account: sanitizeAccountForClient(account),
        tokenExpiry: result.tokenExpiry,
      },
    });
  } catch (err) {
    next(err);
  }
};
