'use strict';

process.env.NODE_ENV = 'test';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef';
process.env.INSTAGRAM_APP_ID = 'ig_test_app_12345';
process.env.INSTAGRAM_APP_SECRET = 'ig_test_secret_67890';
process.env.META_APP_SECRET = 'fb_meta_secret_99999';
process.env.INSTAGRAM_VERIFY_TOKEN = 'graxion_ig_verify_token';
process.env.ENFORCE_WEBHOOK_SIGNATURE = 'true';

const assert = require('assert');
const crypto = require('crypto');
const axios = require('axios');

const authService = require('../src/services/instagramLoginAuthService');
const InstagramService = require('../src/services/instagramService');
const InstagramAccount = require('../src/models/InstagramAccount');
const { verifyMetaSignature } = require('../src/middleware/verifyWebhookSignature');
const instagramWebhookController = require('../src/controllers/instagramWebhookController');
const commentDmEngine = require('../src/services/commentDmEngine');

const originalPost = axios.post;
const originalGet = axios.get;

function restoreAxios() {
  axios.post = originalPost;
  axios.get = originalGet;
}

async function runTests() {
  const results = [];
  const test = async (name, fn) => {
    try {
      await fn();
      results.push({ name, passed: true });
      console.log(`  PASS  ${name}`);
    } catch (err) {
      results.push({ name, passed: false, err });
      console.error(`  FAIL  ${name}\n        ${err.stack || err.message}`);
    } finally {
      restoreAxios();
    }
  };

  console.log('\nRunning Instagram Login Integration Verification Suite...\n');

  await test('1. Schema backward compatibility: facebook_page requires pageId/pageAccessToken, instagram_login does not', async () => {
    const igLoginDoc = new InstagramAccount({
      user: '507f1f77bcf86cd799439011',
      organization: '507f1f77bcf86cd799439012',
      authMethod: 'instagram_login',
      igAccountId: '17841400001234567',
      instagramUserId: '17841400001234567',
      instagramAppScopedId: '998877665544',
      accountType: 'MEDIA_CREATOR',
      igUsername: 'creator_demo',
      instagramAccessToken: authService.encryptInstagramToken('IGQ_LONG_LIVED_TOKEN'),
      grantedScopes: authService.INSTAGRAM_LOGIN_SCOPES,
    });
    await igLoginDoc.validate();
    assert.strictEqual(igLoginDoc.pageId, null);

    const fbDocMissingPage = new InstagramAccount({
      user: '507f1f77bcf86cd799439011',
      organization: '507f1f77bcf86cd799439012',
      igAccountId: '17841400009999999',
    });
    let threw = false;
    try {
      await fbDocMissingPage.validate();
    } catch (e) {
      threw = true;
      assert.ok(e.errors.pageId, 'Expected pageId validation error for facebook_page');
      assert.ok(e.errors.pageAccessToken, 'Expected pageAccessToken validation error for facebook_page');
    }
    assert.strictEqual(threw, true, 'Expected validation error for incomplete facebook_page account');
  });

  await test('2. OAuth authorize URL includes official endpoint, enable_fb_login=0, and all 4 required scopes', async () => {
    const { state, nonce } = authService.createOAuthState({
      userId: 'user1',
      organizationId: 'org1',
      redirectUri: 'https://flow.graxion.in/api/instagram/oauth/callback',
      origin: 'https://flow.graxion.in',
    });

    const authUrl = authService.buildAuthorizeUrl({
      state,
      redirectUri: 'https://flow.graxion.in/api/instagram/oauth/callback',
    });
    const parsed = new URL(authUrl);

    assert.strictEqual(`${parsed.origin}${parsed.pathname}`, 'https://www.instagram.com/oauth/authorize');
    assert.strictEqual(parsed.searchParams.get('enable_fb_login'), '0');
    assert.strictEqual(parsed.searchParams.get('force_authentication'), '1');
    assert.strictEqual(parsed.searchParams.get('client_id'), 'ig_test_app_12345');
    assert.strictEqual(parsed.searchParams.get('response_type'), 'code');
    assert.strictEqual(parsed.searchParams.get('state'), state);

    const scopes = parsed.searchParams.get('scope').split(',');
    for (const required of [
      'instagram_business_basic',
      'instagram_business_manage_messages',
      'instagram_business_manage_comments',
      'instagram_business_content_publish',
    ]) {
      assert.ok(scopes.includes(required), `Missing required scope: ${required}`);
    }

    // Consume valid state + matching cookie
    const valid = authService.consumeOAuthState(state, nonce);
    assert.strictEqual(valid.valid, true);
    assert.strictEqual(valid.data.userId, 'user1');

    // Replay of same state MUST fail
    const replay = authService.consumeOAuthState(state, nonce);
    assert.strictEqual(replay.valid, false);
  });

  await test('3. Browser-bound CSRF rejects missing or mismatched nonce cookie', async () => {
    const s1 = authService.createOAuthState({
      userId: 'u1',
      organizationId: 'o1',
      redirectUri: 'https://example.com/cb',
      origin: 'https://example.com',
    });
    const missingCookie = authService.consumeOAuthState(s1.state, undefined);
    assert.strictEqual(missingCookie.valid, false);

    const s2 = authService.createOAuthState({
      userId: 'u1',
      organizationId: 'o1',
      redirectUri: 'https://example.com/cb',
      origin: 'https://example.com',
    });
    const wrongCookie = authService.consumeOAuthState(s2.state, 'wrong_nonce_value');
    assert.strictEqual(wrongCookie.valid, false);
  });

  await test('4. Short->Long token exchange, profile validation, encryption roundtrip, and token refresh', async () => {
    const calls = [];
    axios.post = async (url, data) => {
      calls.push({ method: 'POST', url, data });
      if (url === 'https://api.instagram.com/oauth/access_token') {
        assert.ok(!String(data).includes('%23_'), 'Trailing #_ should be stripped from code');
        return {
          data: {
            access_token: 'IGQ_SHORT_TOKEN',
            user_id: '17841400001234567',
            permissions: authService.INSTAGRAM_LOGIN_SCOPES,
          },
        };
      }
      if (url.includes('/subscribed_apps')) {
        return { data: { success: true } };
      }
      throw new Error(`Unexpected POST ${url}`);
    };

    axios.get = async (url, cfg) => {
      calls.push({ method: 'GET', url, params: cfg?.params });
      if (url === 'https://graph.instagram.com/access_token') {
        assert.strictEqual(cfg.params.grant_type, 'ig_exchange_token');
        assert.strictEqual(cfg.params.access_token, 'IGQ_SHORT_TOKEN');
        return { data: { access_token: 'IGQ_LONG_60D_TOKEN', token_type: 'bearer', expires_in: 5184000 } };
      }
      if (url.endsWith('/me')) {
        assert.ok(url.startsWith('https://graph.instagram.com/'));
        return {
          data: {
            user_id: '17841400001234567',
            id: '998877665544',
            username: 'graxion_creator',
            name: 'Graxion Creator',
            account_type: 'MEDIA_CREATOR',
            profile_picture_url: 'https://cdn.example.com/pic.jpg',
          },
        };
      }
      if (url === 'https://graph.instagram.com/refresh_access_token') {
        assert.strictEqual(cfg.params.grant_type, 'ig_refresh_token');
        assert.strictEqual(cfg.params.access_token, 'IGQ_LONG_60D_TOKEN');
        return { data: { access_token: 'IGQ_REFRESHED_60D_TOKEN', token_type: 'bearer', expires_in: 5184000 } };
      }
      throw new Error(`Unexpected GET ${url}`);
    };

    const shortRes = await authService.exchangeCodeForShortLivedToken('AUTH_CODE_ABC#_', 'https://flow.graxion.in/api/instagram/oauth/callback');
    assert.strictEqual(shortRes.accessToken, 'IGQ_SHORT_TOKEN');

    const longRes = await authService.exchangeForLongLivedToken(shortRes.accessToken);
    assert.strictEqual(longRes.accessToken, 'IGQ_LONG_60D_TOKEN');
    assert.ok(longRes.tokenExpiry.getTime() > Date.now() + 50 * 86400 * 1000);

    const profile = await authService.fetchInstagramProfile(longRes.accessToken);
    assert.strictEqual(profile.igAccountId, '17841400001234567');
    assert.strictEqual(profile.instagramAppScopedId, '998877665544');
    assert.strictEqual(profile.accountType, 'MEDIA_CREATOR');

    // Encrypt & decrypt roundtrip
    const encrypted = authService.encryptInstagramToken(longRes.accessToken);
    assert.notStrictEqual(encrypted, longRes.accessToken);
    assert.strictEqual(authService.decryptInstagramToken(encrypted), longRes.accessToken);

    // Refresh account token
    let saved = false;
    const mockAccount = {
      authMethod: 'instagram_login',
      igAccountId: profile.igAccountId,
      igUsername: profile.igUsername,
      instagramAccessToken: encrypted,
      tokenExpiry: new Date(Date.now() + 5 * 86400 * 1000), // 5 days left (inside 10d window)
      tokenRefreshedAt: new Date(Date.now() - 48 * 3600 * 1000), // 48h old
      status: 'connected',
      save: async () => { saved = true; },
    };

    const refreshResult = await authService.refreshAccountToken(mockAccount);
    assert.strictEqual(refreshResult.refreshed, true);
    assert.strictEqual(saved, true);
    assert.strictEqual(authService.decryptInstagramToken(mockAccount.instagramAccessToken), 'IGQ_REFRESHED_60D_TOKEN');

    // Subscribe webhooks
    const subRes = await authService.subscribeInstagramWebhooks(profile.igAccountId, 'IGQ_REFRESHED_60D_TOKEN');
    assert.strictEqual(subRes.subscribed, true);
  });

  await test('5. InstagramService routes instagram_login -> graph.instagram.com and facebook_page -> graph.facebook.com', async () => {
    const requestedUrls = [];
    axios.post = async (url, body, cfg) => {
      requestedUrls.push({ method: 'POST', url, body, token: cfg?.params?.access_token });
      if (url.endsWith('/media')) return { data: { id: 'creation_123' } };
      if (url.endsWith('/media_publish')) return { data: { id: 'media_published_456' } };
      return { data: { message_id: 'mid_ok', id: 'reply_ok' } };
    };
    axios.get = async (url, cfg) => {
      requestedUrls.push({ method: 'GET', url, params: cfg?.params });
      if (url.endsWith('/creation_123')) return { data: { status_code: 'FINISHED' } };
      return { data: { data: [{ id: 'item_1' }] } };
    };

    // Instagram Login account (NO pageId)
    const igLoginAccount = {
      authMethod: 'instagram_login',
      igAccountId: '17841400001234567',
      pageId: null,
      instagramAccessToken: authService.encryptInstagramToken('IG_DIRECT_TOKEN'),
    };
    const igSvc = InstagramService.fromAccount(igLoginAccount);
    assert.ok(igSvc.baseUrl.startsWith('https://graph.instagram.com/'));

    await igSvc.sendTextMessage(igLoginAccount.igAccountId, 'cust_1', 'Hello from AI!');
    await igSvc.sendPrivateReply('cmt_999', 'Here is your link!');
    await igSvc.replyToComment(igLoginAccount.igAccountId, 'cmt_999', 'Check your DMs!');
    await igSvc.getConversations();
    await igSvc.getMedia();

    assert.ok(requestedUrls[0].url.endsWith('/me/messages') && requestedUrls[0].url.startsWith('https://graph.instagram.com/'));
    assert.strictEqual(requestedUrls[0].token, 'IG_DIRECT_TOKEN');
    assert.ok(requestedUrls[1].url.endsWith('/me/messages') && requestedUrls[1].url.startsWith('https://graph.instagram.com/'));
    assert.deepStrictEqual(requestedUrls[1].body.recipient, { comment_id: 'cmt_999' });
    assert.ok(requestedUrls[2].url.endsWith('/cmt_999/replies') && requestedUrls[2].url.startsWith('https://graph.instagram.com/'));
    assert.ok(requestedUrls[3].url.endsWith('/me/conversations') && requestedUrls[3].url.startsWith('https://graph.instagram.com/'));
    assert.ok(requestedUrls[4].url.endsWith('/17841400001234567/media') && requestedUrls[4].url.startsWith('https://graph.instagram.com/'));

    // Regression check: Existing Facebook Page account MUST still use graph.facebook.com and pageId
    requestedUrls.length = 0;
    const fbPageAccount = {
      authMethod: 'facebook_page',
      igAccountId: '17841400008888888',
      pageId: '101030000111222',
      pageAccessToken: 'EAA_FB_PAGE_TOKEN',
    };
    const fbSvc = InstagramService.fromAccount(fbPageAccount);
    assert.ok(fbSvc.baseUrl.startsWith('https://graph.facebook.com/'));

    await fbSvc.sendPrivateReply('cmt_fb_1', 'FB Page private reply');
    await fbSvc.getConversations();

    assert.ok(requestedUrls[0].url.startsWith('https://graph.facebook.com/'));
    assert.ok(requestedUrls[0].url.endsWith('/101030000111222/messages'));
    assert.strictEqual(requestedUrls[0].token, 'EAA_FB_PAGE_TOKEN');
    assert.ok(requestedUrls[1].url.startsWith('https://graph.facebook.com/'));
    assert.ok(requestedUrls[1].url.endsWith('/101030000111222/conversations'));
  });

  await test('6. Webhook verification & HMAC signature accepts both INSTAGRAM_APP_SECRET and META_APP_SECRET', async () => {
    // Verify GET challenge
    let statusCode = 0;
    let bodySent = '';
    instagramWebhookController.verifyWebhook(
      {
        query: {
          'hub.mode': 'subscribe',
          'hub.verify_token': 'graxion_ig_verify_token',
          'hub.challenge': 'challenge_abc_123',
        },
      },
      {
        status: (code) => {
          statusCode = code;
          return { send: (val) => { bodySent = val; } };
        },
      }
    );
    assert.strictEqual(statusCode, 200);
    assert.strictEqual(bodySent, 'challenge_abc_123');

    const rawBody = Buffer.from(JSON.stringify({ object: 'instagram', entry: [{ id: '17841400001234567' }] }));

    // Signed with INSTAGRAM_APP_SECRET
    const igSig = 'sha256=' + crypto.createHmac('sha256', process.env.INSTAGRAM_APP_SECRET).update(rawBody).digest('hex');
    await new Promise((resolve, reject) => {
      verifyMetaSignature({ headers: { 'x-hub-signature-256': igSig }, rawBody, originalUrl: '/api/instagram/webhook' }, {}, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    // Signed with META_APP_SECRET (Facebook Login webhook)
    const fbSig = 'sha256=' + crypto.createHmac('sha256', process.env.META_APP_SECRET).update(rawBody).digest('hex');
    await new Promise((resolve, reject) => {
      verifyMetaSignature({ headers: { 'x-hub-signature-256': fbSig }, rawBody, originalUrl: '/api/instagram/webhook' }, {}, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    // Invalid signature rejected
    let rejectedErr = null;
    verifyMetaSignature(
      { headers: { 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) }, rawBody, originalUrl: '/api/instagram/webhook' },
      {},
      (err) => { rejectedErr = err; }
    );
    assert.ok(rejectedErr && rejectedErr.statusCode === 401, 'Invalid webhook signature must return 401');
  });

  await test('7. Comment-to-DM engine webhook subscription & keyword matching for Instagram Login', async () => {
    const subscribedCalls = [];
    axios.post = async (url, body, cfg) => {
      subscribedCalls.push({ url, params: cfg?.params });
      return { data: { success: true } };
    };

    const igLoginAcc = {
      authMethod: 'instagram_login',
      igAccountId: '17841400001234567',
      pageId: null,
      instagramAccessToken: authService.encryptInstagramToken('IG_LOGIN_TOKEN_XYZ'),
    };
    await commentDmEngine.ensurePageWebhookSubscribed(igLoginAcc);
    assert.strictEqual(subscribedCalls.length, 1);
    assert.ok(subscribedCalls[0].url.startsWith('https://graph.instagram.com/'));
    assert.ok(subscribedCalls[0].url.endsWith('/17841400001234567/subscribed_apps'));
    assert.strictEqual(subscribedCalls[0].params.subscribed_fields, 'comments,messages');
    assert.strictEqual(subscribedCalls[0].params.access_token, 'IG_LOGIN_TOKEN_XYZ');

    assert.strictEqual(
      commentDmEngine.doesCommentMatchAutomation({ triggerType: 'KEYWORD', keywords: ['price', 'link'] }, 'Send PRICE please!'),
      true
    );
    assert.strictEqual(
      commentDmEngine.doesCommentMatchAutomation({ triggerType: 'KEYWORD', keywords: ['price'] }, 'Nice photo!'),
      false
    );
  });

  await test('8. Callback HTML uses CSP nonce and never leaks access tokens', async () => {
    const html = authService.renderOAuthCallbackHtml({
      success: true,
      payload: {
        account: authService.sanitizeAccountForClient({
          _id: '123',
          igUsername: 'demo_brand',
          authMethod: 'instagram_login',
          instagramAccessToken: 'SECRET_SHOULD_NOT_APPEAR',
          pageAccessToken: 'FB_SECRET_SHOULD_NOT_APPEAR',
        }),
      },
      targetOrigin: 'https://flow.graxion.in',
      nonce: 'nonce_test_123',
    });

    assert.ok(html.includes('nonce="nonce_test_123"'));
    assert.ok(html.includes('INSTAGRAM_OAUTH_SUCCESS'));
    assert.ok(!html.includes('SECRET_SHOULD_NOT_APPEAR'));
    assert.ok(!html.includes('FB_SECRET_SHOULD_NOT_APPEAR'));
  });

  await test('9. Content publishing (container -> poll -> publish) works via graph.instagram.com for Instagram Login', async () => {
    const calls = [];
    axios.post = async (url, body, cfg) => {
      calls.push({ method: 'POST', url, body, token: cfg?.params?.access_token });
      if (url.endsWith('/media')) return { data: { id: 'container_ig_01' } };
      if (url.endsWith('/media_publish')) return { data: { id: 'published_ig_99' } };
      throw new Error(`Unexpected POST ${url}`);
    };
    axios.get = async (url, cfg) => {
      calls.push({ method: 'GET', url, params: cfg?.params });
      if (url.endsWith('/container_ig_01')) return { data: { status_code: 'FINISHED' } };
      throw new Error(`Unexpected GET ${url}`);
    };

    const igAccount = {
      authMethod: 'instagram_login',
      igAccountId: '17841400001234567',
      pageId: null,
      instagramAccessToken: authService.encryptInstagramToken('IG_PUBLISH_TOKEN'),
    };
    const svc = InstagramService.fromAccount(igAccount);
    // Speed up container polling for unit test
    svc._waitForMediaProcessing = async (creationId) => {
      const res = await axios.get(`${svc.baseUrl}/${creationId}`, {
        params: { fields: 'status_code,status', access_token: svc.accessToken },
      });
      assert.strictEqual(res.data.status_code, 'FINISHED');
      return { state: 'finished', id: creationId };
    };

    const pub = await svc.publishPost({
      caption: 'Launching with Graxion Flow!',
      mediaUrls: ['https://cdn.example.com/photo.jpg'],
      type: 'post',
    });

    assert.strictEqual(pub.success, true);
    assert.strictEqual(pub.id, 'published_ig_99');
    assert.ok(calls[0].url.startsWith('https://graph.instagram.com/') && calls[0].url.endsWith('/17841400001234567/media'));
    assert.ok(calls[1].url.startsWith('https://graph.instagram.com/') && calls[1].url.endsWith('/container_ig_01'));
    assert.ok(calls[2].url.startsWith('https://graph.instagram.com/') && calls[2].url.endsWith('/17841400001234567/media_publish'));
  });

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.\n`);
  process.exit(failed.length > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
