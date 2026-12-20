const crypto = require('crypto');
const axios = require('axios');
const logger = require('../utils/logger');
const { encrypt, safeDecrypt } = require('../utils/encryption');
const { getMetaApiVersion } = require('../utils/metaApi');

const INSTAGRAM_LOGIN_SCOPES = [
  'instagram_business_basic',
  'instagram_business_manage_messages',
  'instagram_business_manage_comments',
  'instagram_business_content_publish',
];

const INSTAGRAM_AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';
const INSTAGRAM_TOKEN_EXCHANGE_URL = 'https://api.instagram.com/oauth/access_token';
const INSTAGRAM_GRAPH_HOST = 'https://graph.instagram.com';

const OAUTH_STATE_COOKIE_NAME = 'ig_oauth_state_nonce';
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_STORED_STATES = 2000;
const MIN_REFRESH_AGE_MS = 24 * 60 * 60 * 1000; // Meta requires tokens to be >= 24h old before refresh
const DEFAULT_LONG_LIVED_TTL_SEC = 60 * 24 * 60 * 60; // 60 days

// Anchor single-use OAuth state map on globalThis so module reloads don't drop in-flight handshakes
const stateStore = globalThis.__graxionIgOAuthStates || new Map();
globalThis.__graxionIgOAuthStates = stateStore;

const cleanEnv = (value) =>
  typeof value === 'string' ? value.trim().replace(/^['"]|['"]$/g, '') : '';

const stripTrailingSlash = (url) => (url ? String(url).trim().replace(/\/+$/, '') : '');

const getInstagramAppConfig = () => {
  const appId = cleanEnv(process.env.INSTAGRAM_APP_ID);
  const appSecret = cleanEnv(process.env.INSTAGRAM_APP_SECRET);
  return {
    appId,
    appSecret,
    isConfigured: Boolean(appId && appSecret),
  };
};

const getInstagramGraphBaseUrl = () => `${INSTAGRAM_GRAPH_HOST}/${getMetaApiVersion()}`;

const getFacebookGraphBaseUrl = () => `https://graph.facebook.com/${getMetaApiVersion()}`;

/**
 * Resolve the exact OAuth callback URI.
 * Uses INSTAGRAM_REDIRECT_URI when explicitly configured; otherwise derives from
 * APP_URL or the incoming request origin so AI Studio dev/shared and production hosts work seamlessly.
 */
const resolveRedirectUri = (req) => {
  const explicit = cleanEnv(process.env.INSTAGRAM_REDIRECT_URI);
  if (explicit) {
    return stripTrailingSlash(explicit);
  }

  const appUrl = stripTrailingSlash(cleanEnv(process.env.APP_URL));
  if (appUrl) {
    return `${appUrl}/api/instagram/oauth/callback`;
  }

  if (req) {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto = forwardedProto ? String(forwardedProto).split(',')[0].trim() : req.protocol || 'https';
    const host = req.headers['x-forwarded-host']
      ? String(req.headers['x-forwarded-host']).split(',')[0].trim()
      : req.get('host');
    if (host) {
      return `${proto}://${host}/api/instagram/oauth/callback`;
    }
  }

  const fallback = stripTrailingSlash(cleanEnv(process.env.FRONTEND_URL)) || 'http://localhost:3000';
  return `${fallback}/api/instagram/oauth/callback`;
};

const resolveRequestOrigin = (req) => {
  const originHeader = req?.headers?.origin;
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    return stripTrailingSlash(originHeader);
  }
  const appUrl = stripTrailingSlash(cleanEnv(process.env.APP_URL));
  if (appUrl) return appUrl;
  const frontendUrl = stripTrailingSlash(cleanEnv(process.env.FRONTEND_URL));
  if (frontendUrl) return frontendUrl;
  if (req) {
    const proto = req.headers['x-forwarded-proto']
      ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
      : req.protocol || 'https';
    const host = req.headers['x-forwarded-host']
      ? String(req.headers['x-forwarded-host']).split(',')[0].trim()
      : req.get('host');
    if (host) return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
};

const sha256Hex = (value) =>
  crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');

const pruneExpiredStates = () => {
  const now = Date.now();
  for (const [key, entry] of stateStore.entries()) {
    if (!entry || entry.expiresAt <= now) {
      stateStore.delete(key);
    }
  }
  // Enforce bounded size (evict oldest entries if over cap)
  while (stateStore.size >= MAX_STORED_STATES) {
    const oldestKey = stateStore.keys().next().value;
    if (!oldestKey) break;
    stateStore.delete(oldestKey);
  }
};

/**
 * Create a single-use CSRF OAuth state bound to a browser-only nonce cookie.
 */
const createOAuthState = ({ userId, organizationId, redirectUri, origin }) => {
  pruneExpiredStates();
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const nonceHash = sha256Hex(nonce);

  stateStore.set(state, {
    userId: String(userId),
    organizationId: String(organizationId),
    redirectUri: String(redirectUri),
    origin: String(origin || ''),
    nonceHash,
    expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
  });

  return { state, nonce };
};

/**
 * Consume and validate a single-use OAuth state and browser-bound nonce cookie in constant time.
 */
const consumeOAuthState = (state, cookieNonce) => {
  if (!state || typeof state !== 'string') {
    return { valid: false, reason: 'Missing OAuth state parameter.' };
  }

  const record = stateStore.get(state);
  // Always delete immediately so state can never be replayed
  stateStore.delete(state);

  if (!record) {
    return { valid: false, reason: 'OAuth session expired or already used. Please try connecting again.' };
  }

  if (Date.now() > record.expiresAt) {
    return { valid: false, reason: 'OAuth login request timed out. Please try connecting again.' };
  }

  if (!cookieNonce || typeof cookieNonce !== 'string') {
    return {
      valid: false,
      reason: 'Browser security cookie missing (third-party cookies may be blocked). Please allow cookies for this site and try again.',
    };
  }

  const expectedBuf = Buffer.from(record.nonceHash, 'hex');
  const receivedBuf = Buffer.from(sha256Hex(cookieNonce), 'hex');

  if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
    return { valid: false, reason: 'OAuth security verification failed. Please retry from Graxion Flow.' };
  }

  return { valid: true, data: record };
};

const getOAuthStateCookieOptions = (req) => {
  const isHttps =
    Boolean(req?.secure) ||
    String(req?.headers?.['x-forwarded-proto'] || '').includes('https') ||
    process.env.NODE_ENV === 'production';

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/api/instagram/oauth',
    maxAge: OAUTH_STATE_TTL_MS,
  };
};

/**
 * Build the official Meta Instagram API with Instagram Login authorization URL.
 */
const buildAuthorizeUrl = ({ state, redirectUri, scopes = INSTAGRAM_LOGIN_SCOPES }) => {
  const { appId } = getInstagramAppConfig();
  if (!appId) {
    throw new Error('INSTAGRAM_APP_ID is not configured on the server.');
  }

  const params = new URLSearchParams({
    enable_fb_login: '0',
    force_authentication: '1',
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(','),
    state,
  });

  return `${INSTAGRAM_AUTHORIZE_URL}?${params.toString()}`;
};

/**
 * Step 1: Exchange authorization code for a short-lived Instagram User access token (~1 hour).
 */
const exchangeCodeForShortLivedToken = async (rawCode, redirectUri) => {
  const { appId, appSecret } = getInstagramAppConfig();
  if (!appId || !appSecret) {
    throw new Error('INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET must be configured on the server.');
  }

  // Meta may append `#_` to the authorization code in some redirect flows
  const code = String(rawCode || '').trim().replace(/#_$/, '');
  if (!code) {
    throw new Error('Authorization code is missing.');
  }

  const body = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code,
  });

  let response;
  try {
    response = await axios.post(INSTAGRAM_TOKEN_EXCHANGE_URL, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 20000,
    });
  } catch (err) {
    throw attachOAuthStep(err, 'short_lived_token_exchange', {
      httpMethod: 'POST',
      endpoint: INSTAGRAM_TOKEN_EXCHANGE_URL,
    });
  }

  const payload = response.data || {};
  // Instagram Login may return either top-level { access_token, user_id, permissions }
  // or { data: [{ access_token, user_id, permissions }] }
  const tokenRecord = Array.isArray(payload.data) ? payload.data[0] : payload;
  const shortLivedToken =
    typeof tokenRecord?.access_token === 'string' ? tokenRecord.access_token.trim() : '';

  if (!shortLivedToken) {
    const errMsg =
      payload?.error_message ||
      payload?.error?.message ||
      'Instagram did not return a short-lived access token.';
    throw attachOAuthStep(new Error(errMsg), 'short_lived_token_exchange', {
      httpMethod: 'POST',
      endpoint: INSTAGRAM_TOKEN_EXCHANGE_URL,
    });
  }

  const grantedScopes = Array.isArray(tokenRecord.permissions)
    ? tokenRecord.permissions
    : typeof tokenRecord.permissions === 'string'
      ? tokenRecord.permissions.split(/[,\s]+/).filter(Boolean)
      : INSTAGRAM_LOGIN_SCOPES;

  return {
    accessToken: shortLivedToken,
    userId: tokenRecord.user_id ? String(tokenRecord.user_id).trim() : null,
    grantedScopes,
  };
};

const getMetaErrorDetails = (err) => {
  const errObj = err?.response?.data?.error || {};
  const message = err?.response?.data?.error_message || errObj.message || err?.message || '';
  return {
    status: err?.response?.status || null,
    code: errObj.code ?? err?.response?.data?.code ?? null,
    subcode: errObj.error_subcode ?? null,
    type: errObj.type || err?.response?.data?.error_type || null,
    fbtraceId: errObj.fbtrace_id || null,
    message: String(message),
  };
};

const isUnsupportedGetMethodError = (err) => {
  const { message } = getMetaErrorDetails(err);
  return /unsupported request\s*-\s*method type:\s*get/i.test(message);
};

const isRetryableProfileFieldError = (err) => {
  const { code, message } = getMetaErrorDetails(err);
  return (
    code === 100 ||
    isUnsupportedGetMethodError(err) ||
    /nonexisting field|invalid field|unsupported get request/i.test(message)
  );
};

const attachOAuthStep = (err, step, requestMeta = {}) => {
  if (err && typeof err === 'object') {
    err.oauthStep = step;
    if (requestMeta.httpMethod) err.httpMethod = requestMeta.httpMethod;
    if (requestMeta.endpoint) err.endpoint = requestMeta.endpoint;
    err.metaErrorDetails = getMetaErrorDetails(err);
  }
  return err;
};

/**
 * Step 2: Exchange short-lived token for a 60-day long-lived Instagram User access token.
 * Per official Meta Instagram API with Instagram Login documentation, this endpoint
 * strictly requires GET https://graph.instagram.com/access_token with query parameters:
 * grant_type=ig_exchange_token, client_secret, access_token.
 * POST is intentionally NOT attempted because Meta rejects POST on this endpoint with
 * code=100 "Unsupported request - method type: post".
 */
const exchangeForLongLivedToken = async (shortLivedToken) => {
  const endpoint = `${INSTAGRAM_GRAPH_HOST}/access_token`;
  const { appSecret } = getInstagramAppConfig();
  if (!appSecret) {
    throw attachOAuthStep(
      new Error('INSTAGRAM_APP_SECRET is not configured on the server.'),
      'long_lived_token_exchange',
      { httpMethod: 'GET', endpoint }
    );
  }

  const token = typeof shortLivedToken === 'string' ? shortLivedToken.trim() : '';
  if (!token) {
    throw attachOAuthStep(
      new Error('Short-lived Instagram access token is missing.'),
      'long_lived_token_exchange',
      { httpMethod: 'GET', endpoint }
    );
  }

  const params = {
    grant_type: 'ig_exchange_token',
    client_secret: appSecret,
    access_token: token,
  };

  let response;
  try {
    response = await axios.get(endpoint, {
      params,
      timeout: 20000,
    });
  } catch (err) {
    throw attachOAuthStep(err, 'long_lived_token_exchange', {
      httpMethod: 'GET',
      endpoint,
    });
  }

  const data = response.data || {};
  const longLivedToken = typeof data.access_token === 'string' ? data.access_token.trim() : '';
  if (!longLivedToken) {
    const errMsg =
      data?.error_message ||
      data?.error?.message ||
      'Instagram did not return a long-lived access token.';
    throw attachOAuthStep(new Error(errMsg), 'long_lived_token_exchange', {
      httpMethod: 'GET',
      endpoint,
    });
  }

  const expiresIn = Number(data.expires_in) || DEFAULT_LONG_LIVED_TTL_SEC;
  return {
    accessToken: longLivedToken,
    tokenType: data.token_type || 'bearer',
    expiresIn,
    tokenExpiry: new Date(Date.now() + expiresIn * 1000),
  };
};

/**
 * Refresh an existing long-lived Instagram User access token for another 60 days.
 * Per official Meta documentation, this endpoint strictly requires
 * GET https://graph.instagram.com/refresh_access_token with grant_type=ig_refresh_token.
 * Note: Meta requires tokens to be at least 24 hours old and not yet expired.
 */
const refreshLongLivedToken = async (currentToken) => {
  const endpoint = `${INSTAGRAM_GRAPH_HOST}/refresh_access_token`;
  const token = typeof currentToken === 'string' ? currentToken.trim() : '';
  if (!token) {
    throw attachOAuthStep(
      new Error('Current Instagram access token is missing.'),
      'token_refresh',
      { httpMethod: 'GET', endpoint }
    );
  }

  const params = {
    grant_type: 'ig_refresh_token',
    access_token: token,
  };

  let response;
  try {
    response = await axios.get(endpoint, {
      params,
      timeout: 20000,
    });
  } catch (err) {
    throw attachOAuthStep(err, 'token_refresh', {
      httpMethod: 'GET',
      endpoint,
    });
  }

  const data = response.data || {};
  const refreshedToken = typeof data.access_token === 'string' ? data.access_token.trim() : '';
  if (!refreshedToken) {
    const errMsg =
      data?.error_message ||
      data?.error?.message ||
      'Instagram did not return a refreshed access token.';
    throw attachOAuthStep(new Error(errMsg), 'token_refresh', {
      httpMethod: 'GET',
      endpoint,
    });
  }

  const expiresIn = Number(data.expires_in) || DEFAULT_LONG_LIVED_TTL_SEC;
  return {
    accessToken: refreshedToken,
    tokenType: data.token_type || 'bearer',
    expiresIn,
    tokenExpiry: new Date(Date.now() + expiresIn * 1000),
  };
};

/**
 * Fetch the authenticated Instagram Professional (Business or Creator) profile.
 * Retries with reduced field sets and unversioned /me if Meta rejects optional fields or versioned GET.
 */
const fetchInstagramProfile = async (accessToken) => {
  const baseUrl = getInstagramGraphBaseUrl();
  const attempts = [
    {
      label: 'versioned_full',
      url: `${baseUrl}/me`,
      fields: 'user_id,id,username,name,account_type,profile_picture_url,followers_count,media_count',
    },
    {
      label: 'versioned_core',
      url: `${baseUrl}/me`,
      fields: 'user_id,id,username,name,account_type,profile_picture_url',
    },
    {
      label: 'unversioned_core',
      url: `${INSTAGRAM_GRAPH_HOST}/me`,
      fields: 'user_id,id,username,name,account_type,profile_picture_url',
    },
    {
      label: 'unversioned_minimal',
      url: `${INSTAGRAM_GRAPH_HOST}/me`,
      fields: 'id,username',
    },
  ];

  let response = null;
  let lastErr = null;
  let lastEndpoint = attempts[0].url;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    lastEndpoint = attempt.url;
    try {
      response = await axios.get(attempt.url, {
        params: {
          fields: attempt.fields,
          access_token: accessToken,
        },
        timeout: 20000,
      });
      if (i > 0) {
        logger.info(`[InstagramLogin] Profile fetch succeeded on fallback strategy: ${attempt.label}`, {
          service: 'instagram',
          provider: 'meta',
          stage: 'profile_fetch',
          httpMethod: 'GET',
          endpoint: attempt.url,
          strategy: attempt.label,
        });
      }
      break;
    } catch (err) {
      lastErr = err;
      const details = getMetaErrorDetails(err);
      const canRetry = i < attempts.length - 1 && isRetryableProfileFieldError(err);
      if (!canRetry) {
        throw attachOAuthStep(err, 'profile_fetch', {
          httpMethod: 'GET',
          endpoint: attempt.url,
        });
      }
      logger.warn(
        `[InstagramLogin] Profile fetch attempt "${attempt.label}" failed (${details.code || details.status}: ${details.message}); trying fallback.`,
        {
          service: 'instagram',
          provider: 'meta',
          stage: 'profile_fetch',
          httpMethod: 'GET',
          endpoint: attempt.url,
          statusCode: details.status,
          errorCode: details.code,
          subcode: details.subcode,
          fbtraceId: details.fbtraceId,
          strategy: attempt.label,
        }
      );
    }
  }

  if (!response) {
    throw attachOAuthStep(lastErr || new Error('Failed to fetch Instagram profile.'), 'profile_fetch', {
      httpMethod: 'GET',
      endpoint: lastEndpoint,
    });
  }

  const profile = response.data || {};
  const igAccountId = String(profile.user_id || profile.id || '').trim();
  const appScopedId = profile.id ? String(profile.id).trim() : igAccountId;

  if (!igAccountId) {
    throw attachOAuthStep(
      new Error('Failed to resolve Instagram account ID from profile response.'),
      'profile_fetch',
      { httpMethod: 'GET', endpoint: lastEndpoint }
    );
  }

  const rawType = String(profile.account_type || '').toUpperCase();
  if (rawType && rawType === 'PERSONAL') {
    throw attachOAuthStep(
      new Error(
        'Only Instagram Professional (Business or Creator) accounts are supported. Switch your Instagram account to Business or Creator in the Instagram app and try again.'
      ),
      'profile_fetch'
    );
  }

  return {
    igAccountId,
    instagramUserId: profile.user_id ? String(profile.user_id).trim() : igAccountId,
    instagramAppScopedId: appScopedId,
    igUsername: profile.username || '',
    igName: profile.name || profile.username || 'Instagram Account',
    accountType: rawType || 'BUSINESS',
    profilePictureUrl: profile.profile_picture_url || '',
    followersCount: profile.followers_count,
    mediaCount: profile.media_count,
  };
};

/**
 * Subscribe an Instagram Login Professional account to webhooks (messages & comments).
 */
const subscribeInstagramWebhooks = async (igUserId, accessToken) => {
  if (!igUserId || !accessToken) {
    return { subscribed: false, error: 'Missing igUserId or accessToken' };
  }

  const baseUrl = getInstagramGraphBaseUrl();
  const fieldSets = ['comments,messages,messaging_postbacks', 'comments,messages'];

  let lastError = null;
  for (const fields of fieldSets) {
    try {
      const response = await axios.post(
        `${baseUrl}/${igUserId}/subscribed_apps`,
        null,
        {
          params: {
            subscribed_fields: fields,
            access_token: accessToken,
          },
          timeout: 15000,
        }
      );
      logger.info(`[InstagramLogin] Subscribed IG account ${igUserId} to webhooks (${fields}).`);
      return { subscribed: true, fields, data: response.data };
    } catch (err) {
      const msg = err.response?.data?.error?.message || err.message;
      lastError = msg;
      logger.warn(`[InstagramLogin] Webhook subscription attempt (${fields}) warning for ${igUserId}: ${msg}`);
    }
  }

  return { subscribed: false, error: lastError };
};

/**
 * Unsubscribe an Instagram Login Professional account from webhooks when switching back to Facebook Page auth.
 * Best-effort and non-throwing so auth transitions are never blocked by Meta API hiccups.
 */
const unsubscribeInstagramWebhooks = async (igUserId, accessToken) => {
  if (!igUserId || !accessToken) {
    return { unsubscribed: false, reason: 'missing_credentials' };
  }

  const baseUrl = getInstagramGraphBaseUrl();
  try {
    const response = await axios.delete(`${baseUrl}/${igUserId}/subscribed_apps`, {
      params: { access_token: accessToken },
      timeout: 15000,
    });
    logger.info(`[InstagramLogin] Unsubscribed IG account ${igUserId} from Instagram Login webhooks.`);
    return { unsubscribed: true, data: response.data };
  } catch (err) {
    const msg = err.response?.data?.error?.message || err.message;
    logger.warn(`[InstagramLogin] Webhook unsubscribe warning for ${igUserId}: ${msg}`);
    return { unsubscribed: false, error: msg };
  }
};

/**
 * Encrypt / decrypt Instagram Login tokens securely using AES-256-GCM.
 */
const encryptInstagramToken = (plainToken) => {
  if (!plainToken) return '';
  return encrypt(String(plainToken));
};

const decryptInstagramToken = (storedToken) => {
  if (!storedToken) return '';
  return safeDecrypt(String(storedToken));
};

/**
 * Unified credential resolver for both `facebook_page` and `instagram_login` accounts.
 * Keeps authentication-specific token handling & Graph API host selection isolated here.
 */
const resolveAccountCredentials = (account) => {
  if (!account) {
    return {
      authMethod: 'facebook_page',
      accessToken: '',
      baseUrl: getFacebookGraphBaseUrl(),
      pageId: null,
      igAccountId: null,
    };
  }

  const authMethod = account.authMethod === 'instagram_login' ? 'instagram_login' : 'facebook_page';

  if (authMethod === 'instagram_login') {
    const rawStored = account.instagramAccessToken || account.pageAccessToken || '';
    const accessToken = decryptInstagramToken(rawStored);
    return {
      authMethod: 'instagram_login',
      accessToken,
      baseUrl: getInstagramGraphBaseUrl(),
      pageId: null,
      igAccountId: account.igAccountId || account.instagramUserId || account.instagramAppScopedId || null,
    };
  }

  return {
    authMethod: 'facebook_page',
    accessToken: account.pageAccessToken ? safeDecrypt(account.pageAccessToken) : '',
    baseUrl: getFacebookGraphBaseUrl(),
    pageId: account.pageId || null,
    igAccountId: account.igAccountId || null,
  };
};

/**
 * Check if an Instagram Login token should be refreshed and perform the refresh.
 */
const refreshAccountToken = async (account, { force = false, refreshWindowDays = 10 } = {}) => {
  if (!account || account.authMethod !== 'instagram_login') {
    return { refreshed: false, reason: 'not_instagram_login' };
  }

  const currentToken = decryptInstagramToken(account.instagramAccessToken);
  if (!currentToken) {
    return { refreshed: false, reason: 'missing_token' };
  }

  const now = Date.now();
  const expiryMs = account.tokenExpiry ? new Date(account.tokenExpiry).getTime() : 0;

  if (expiryMs && expiryMs <= now) {
    account.status = 'error';
    account.errorMessage = 'Instagram access token expired. Please reconnect with Instagram.';
    if (typeof account.save === 'function') {
      await account.save();
    }
    return { refreshed: false, expired: true, reason: 'token_already_expired' };
  }

  const lastRefreshedMs = account.tokenRefreshedAt
    ? new Date(account.tokenRefreshedAt).getTime()
    : account.createdAt
      ? new Date(account.createdAt).getTime()
      : 0;

  const isOldEnough = !lastRefreshedMs || now - lastRefreshedMs >= MIN_REFRESH_AGE_MS;
  const windowMs = refreshWindowDays * 24 * 60 * 60 * 1000;
  const isWithinWindow = !expiryMs || expiryMs - now <= windowMs;

  if (!force && !isWithinWindow) {
    return { refreshed: false, reason: 'not_due_yet', tokenExpiry: account.tokenExpiry };
  }

  if (!isOldEnough && !force) {
    return { refreshed: false, reason: 'token_too_new_for_meta_refresh', tokenExpiry: account.tokenExpiry };
  }

  try {
    const refreshed = await refreshLongLivedToken(currentToken);
    account.instagramAccessToken = encryptInstagramToken(refreshed.accessToken);
    account.tokenExpiry = refreshed.tokenExpiry;
    account.tokenRefreshedAt = new Date();
    account.lastValidatedAt = new Date();
    account.status = 'connected';
    account.errorMessage = '';

    if (typeof account.save === 'function') {
      await account.save();
    }

    logger.info(
      `[InstagramLogin] Refreshed long-lived token for @${account.igUsername || account.igAccountId}; new expiry ${refreshed.tokenExpiry.toISOString()}`
    );

    return {
      refreshed: true,
      tokenExpiry: refreshed.tokenExpiry,
      expiresIn: refreshed.expiresIn,
    };
  } catch (err) {
    const metaCode = err.response?.data?.error?.code;
    const metaMsg = err.response?.data?.error?.message || err.message;
    logger.error(`[InstagramLogin] Token refresh failed for ${account.igAccountId}: ${metaMsg}`);

    if (metaCode === 190 || metaCode === 104 || err.response?.status === 401) {
      account.status = 'error';
      account.errorMessage = 'Instagram token expired or revoked. Please reconnect with Instagram.';
      if (typeof account.save === 'function') {
        await account.save().catch(() => {});
      }
    }

    throw new Error(`Instagram token refresh failed: ${metaMsg}`);
  }
};

/**
 * Build a minimal, safe HTML page for the popup OAuth callback.
 * Sends non-sensitive status via window.opener.postMessage (never sends tokens).
 */
const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const renderOAuthCallbackHtml = ({ success, payload, targetOrigin, fallbackPath = '/app/instagram', nonce }) => {
  const safeOrigin = targetOrigin && /^https?:\/\//i.test(targetOrigin) ? targetOrigin : '*';
  const safeFallback =
    targetOrigin && /^https?:\/\//i.test(targetOrigin)
      ? `${stripTrailingSlash(targetOrigin)}${fallbackPath}`
      : fallbackPath;

  const messageObject = success
    ? { type: 'INSTAGRAM_OAUTH_SUCCESS', ...payload }
    : { type: 'INSTAGRAM_OAUTH_ERROR', error: payload?.error || 'Instagram connection failed.' };

  // Escape `<` to prevent script-tag breakout when embedding JSON in inline script
  const serializedMessage = JSON.stringify(messageObject).replace(/</g, '\\u003c');
  const serializedOrigin = JSON.stringify(safeOrigin).replace(/</g, '\\u003c');
  const serializedFallback = JSON.stringify(safeFallback).replace(/</g, '\\u003c');

  const title = success ? 'Instagram Connected' : 'Instagram Connection Failed';
  const subtitle = success
    ? 'Your Instagram Professional account is now connected to Graxion Flow. This window will close automatically.'
    : escapeHtml(payload?.error || 'Unable to complete Instagram authentication. You can close this window and try again.');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Graxion Flow</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; box-sizing: border-box; }
    .card { max-width: 420px; width: 100%; background: #1e293b; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 28px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.35); }
    .badge { width: 52px; height: 52px; border-radius: 9999px; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: 700; background: ${success ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.16)'}; color: ${success ? '#34d399' : '#f87171'}; }
    h1 { font-size: 18px; margin: 0 0 8px; font-weight: 700; }
    p { font-size: 13px; color: #cbd5e1; line-height: 1.5; margin: 0 0 20px; }
    button { background: #FF6A00; color: #fff; border: 0; padding: 10px 18px; border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${success ? '✓' : '!'}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${subtitle}</p>
    <button id="close-btn" type="button">Return to Graxion Flow</button>
  </div>
  <script nonce="${escapeHtml(nonce)}">
    (function () {
      var msg = ${serializedMessage};
      var targetOrigin = ${serializedOrigin};
      var fallbackUrl = ${serializedFallback};
      function finish() {
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, targetOrigin);
            window.close();
            return;
          }
        } catch (e) {}
        window.location.replace(fallbackUrl);
      }
      var btn = document.getElementById('close-btn');
      if (btn) btn.addEventListener('click', finish);
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, targetOrigin);
          setTimeout(function () { window.close(); }, ${success ? 450 : 1800});
        } else if (${success ? 'true' : 'false'}) {
          setTimeout(function () { window.location.replace(fallbackUrl); }, 900);
        }
      } catch (e) {}
    })();
  </script>
</body>
</html>`;
};

const sanitizeAccountForClient = (account) => {
  if (!account) return null;
  const obj = typeof account.toObject === 'function' ? account.toObject() : { ...account };
  delete obj.pageAccessToken;
  delete obj.instagramAccessToken;
  return obj;
};

module.exports = {
  INSTAGRAM_LOGIN_SCOPES,
  INSTAGRAM_AUTHORIZE_URL,
  INSTAGRAM_TOKEN_EXCHANGE_URL,
  INSTAGRAM_GRAPH_HOST,
  OAUTH_STATE_COOKIE_NAME,
  getInstagramAppConfig,
  getInstagramGraphBaseUrl,
  getFacebookGraphBaseUrl,
  resolveRedirectUri,
  resolveRequestOrigin,
  createOAuthState,
  consumeOAuthState,
  getOAuthStateCookieOptions,
  buildAuthorizeUrl,
  exchangeCodeForShortLivedToken,
  exchangeForLongLivedToken,
  refreshLongLivedToken,
  fetchInstagramProfile,
  subscribeInstagramWebhooks,
  unsubscribeInstagramWebhooks,
  encryptInstagramToken,
  decryptInstagramToken,
  resolveAccountCredentials,
  refreshAccountToken,
  renderOAuthCallbackHtml,
  sanitizeAccountForClient,
  getMetaErrorDetails,
  isUnsupportedGetMethodError,
};
