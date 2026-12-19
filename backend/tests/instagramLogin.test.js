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
const instagramQueue = require('../src/queues/instagramQueue');
instagramQueue.enqueueInstagramWebhook = async () => ({ id: 'mock_job' });
const instagramWebhookController = require('../src/controllers/instagramWebhookController');
const instagramController = require('../src/controllers/instagramController');
const instagramLoginController = require('../src/controllers/instagramLoginController');
const FacebookAccount = require('../src/models/FacebookAccount');
const InstagramWebhookEvent = require('../src/models/InstagramWebhookEvent');
const commentDmEngine = require('../src/services/commentDmEngine');

const originalPost = axios.post;
const originalGet = axios.get;
const originalDelete = axios.delete;

function restoreAxios() {
  axios.post = originalPost;
  axios.get = originalGet;
  axios.delete = originalDelete;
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

  await test('10. Reverse switch (instagram_login -> facebook_page) resets authMethod, clears IG token, unsubscribes IG webhook, preserves bot settings, and blocks cross-org hijack', async () => {
    const deleteCalls = [];
    axios.delete = async (url, cfg) => {
      deleteCalls.push({ url, params: cfg?.params });
      return { data: { success: true } };
    };

    const origFindOne = InstagramAccount.findOne;
    try {
      const existingDoc = {
        _id: 'acc_1',
        user: 'user_1',
        organization: 'org_1',
        authMethod: 'instagram_login',
        igAccountId: '17841400001234567',
        instagramUserId: '17841400001234567',
        igUsername: 'brand_demo',
        instagramAccessToken: authService.encryptInstagramToken('IG_OLD_TOKEN_999'),
        grantedScopes: authService.INSTAGRAM_LOGIN_SCOPES,
        tokenExpiry: new Date(Date.now() + 30 * 86400 * 1000),
        commentBotEnabled: true,
        messengerBotEnabled: true,
        commentBotPrompt: 'Custom comment prompt',
        save: async function () { return this; },
      };

      InstagramAccount.findOne = () => ({
        select: async () => existingDoc,
      });

      // Cross-org attempt must throw 409
      let crossOrgErr = null;
      try {
        await instagramController.upsertFacebookPageInstagramAccount({
          userId: 'user_2',
          organizationId: 'org_other',
          igAccountId: '17841400001234567',
          igUsername: 'brand_demo',
          pageId: 'page_999',
          pageAccessToken: 'EAA_NEW_FB_TOKEN',
        });
      } catch (e) {
        crossOrgErr = e;
      }
      assert.ok(crossOrgErr && crossOrgErr.statusCode === 409, 'Cross-org FB reconnect must return 409');
      assert.strictEqual(deleteCalls.length, 0);

      // Same-org reverse transition must switch back cleanly
      const switched = await instagramController.upsertFacebookPageInstagramAccount({
        userId: 'user_1',
        organizationId: 'org_1',
        igAccountId: '17841400001234567',
        igUsername: 'brand_demo',
        pageId: 'page_123',
        pageName: 'Brand FB Page',
        pageAccessToken: 'EAA_NEW_FB_TOKEN',
      });

      assert.strictEqual(switched.authMethod, 'facebook_page');
      assert.strictEqual(switched.pageId, 'page_123');
      assert.strictEqual(switched.pageAccessToken, 'EAA_NEW_FB_TOKEN');
      assert.strictEqual(switched.instagramAccessToken, undefined);
      assert.strictEqual(switched.tokenExpiry, null);
      assert.deepStrictEqual(switched.grantedScopes, []);
      // Existing bot settings preserved
      assert.strictEqual(switched.commentBotEnabled, true);
      assert.strictEqual(switched.messengerBotEnabled, true);
      assert.strictEqual(switched.commentBotPrompt, 'Custom comment prompt');
      // Old Instagram Login webhook unsubscribed
      assert.strictEqual(deleteCalls.length, 1);
      assert.ok(deleteCalls[0].url.startsWith('https://graph.instagram.com/'));
      assert.ok(deleteCalls[0].url.endsWith('/17841400001234567/subscribed_apps'));
      assert.strictEqual(deleteCalls[0].params.access_token, 'IG_OLD_TOKEN_999');
    } finally {
      InstagramAccount.findOne = origFindOne;
    }
  });

  await test('11. Forward switch (facebook_page -> instagram_login) unsubscribes old FB Page webhook only when no active FacebookAccount shares it', async () => {
    const deleteCalls = [];
    axios.post = async (url) => {
      if (url === 'https://api.instagram.com/oauth/access_token') {
        return { data: { access_token: 'SHORT_T', user_id: '17841400005555555', permissions: authService.INSTAGRAM_LOGIN_SCOPES } };
      }
      if (url.includes('/subscribed_apps')) return { data: { success: true } };
      throw new Error(`Unexpected POST ${url}`);
    };
    axios.get = async (url) => {
      if (url === 'https://graph.instagram.com/access_token') {
        return { data: { access_token: 'LONG_T', expires_in: 5184000 } };
      }
      if (url.endsWith('/me')) {
        return { data: { user_id: '17841400005555555', id: 'app_scoped_555', username: 'switch_brand', name: 'Switch Brand', account_type: 'BUSINESS' } };
      }
      throw new Error(`Unexpected GET ${url}`);
    };
    axios.delete = async (url, cfg) => {
      deleteCalls.push({ url, params: cfg?.params });
      return { data: { success: true } };
    };

    const origFindOne = InstagramAccount.findOne;
    const origFbExists = FacebookAccount.exists;
    try {
      const runCallbackWithSharedFb = async (sharedFbExists) => {
        deleteCalls.length = 0;
        const { state, nonce } = authService.createOAuthState({
          userId: 'user_1',
          organizationId: 'org_1',
          redirectUri: 'https://apiflow.graxion.in/api/instagram/oauth/callback',
          origin: 'https://flow.graxion.in',
        });

        const existingFbIgDoc = {
          _id: 'acc_fb_1',
          user: 'user_1',
          organization: 'org_1',
          authMethod: 'facebook_page',
          igAccountId: '17841400005555555',
          igUsername: 'switch_brand',
          pageId: 'fb_page_777',
          pageAccessToken: 'EAA_OLD_PAGE_TOKEN',
          commentBotEnabled: true,
          save: async function () { return this; },
        };

        InstagramAccount.findOne = () => ({ select: async () => existingFbIgDoc });
        FacebookAccount.exists = async () => sharedFbExists;

        let sentHtml = '';
        const res = {
          clearCookie: () => {},
          setHeader: () => {},
          status: () => ({ type: () => ({ send: (h) => { sentHtml = h; } }) }),
        };

        await instagramLoginController.handleCallback(
          {
            query: { code: 'CODE_123', state },
            cookies: { [authService.OAUTH_STATE_COOKIE_NAME]: nonce },
            headers: {},
            get: () => 'apiflow.graxion.in',
          },
          res
        );

        assert.ok(sentHtml.includes('INSTAGRAM_OAUTH_SUCCESS'));
        assert.strictEqual(existingFbIgDoc.authMethod, 'instagram_login');
        assert.strictEqual(existingFbIgDoc.pageId, null);
        assert.strictEqual(existingFbIgDoc.commentBotEnabled, true);
      };

      // Case A: No active FacebookAccount shares pageId -> SHOULD unsubscribe old FB Page webhook
      await runCallbackWithSharedFb(null);
      assert.strictEqual(deleteCalls.length, 1);
      assert.ok(deleteCalls[0].url.startsWith('https://graph.facebook.com/'));
      assert.ok(deleteCalls[0].url.endsWith('/fb_page_777/subscribed_apps'));
      assert.strictEqual(deleteCalls[0].params.access_token, 'EAA_OLD_PAGE_TOKEN');

      // Case B: Active FacebookAccount DOES share pageId -> MUST NOT unsubscribe FB Page webhook
      await runCallbackWithSharedFb({ _id: 'fb_acc_active' });
      assert.strictEqual(deleteCalls.length, 0);
    } finally {
      InstagramAccount.findOne = origFindOne;
      FacebookAccount.exists = origFbExists;
    }
  });

  await test('12. Atomic webhook deduplication drops duplicate deliveries (in-memory & DB unique index)', async () => {
    const origCreate = InstagramWebhookEvent.create;
    let dbCreateAttempts = 0;
    try {
      const createdIds = new Set();
      InstagramWebhookEvent.create = async (doc) => {
        dbCreateAttempts++;
        if (createdIds.has(doc.eventId)) {
          const dupErr = new Error('E11000 duplicate key error');
          dupErr.code = 11000;
          throw dupErr;
        }
        createdIds.add(doc.eventId);
        return { _id: `evt_${dbCreateAttempts}`, ...doc, save: async () => {} };
      };

      const fakeAccount = { _id: 'ig_acc_1', organization: 'org_1' };
      const uniqueMid = `mid_dedup_test_${Date.now()}`;

      // First delivery creates event (in-memory + DB)
      await instagramWebhookController.persistAndEnqueueEvent(
        fakeAccount,
        'message',
        `ig_msg_${uniqueMid}`,
        'sender_1',
        { timestamp: Date.now() },
        { messageId: uniqueMid }
      );
      assert.strictEqual(dbCreateAttempts, 1);

      // Immediate second delivery (e.g. dual webhook from FB Page + IG Login) blocked before DB
      const second = await instagramWebhookController.persistAndEnqueueEvent(
        fakeAccount,
        'message',
        `ig_msg_${uniqueMid}`,
        'sender_1',
        { timestamp: Date.now() },
        { messageId: uniqueMid }
      );
      assert.strictEqual(second?.deduplicated, true);
      assert.strictEqual(second?.layer, 'memory');
      assert.strictEqual(dbCreateAttempts, 1);

      // Simulate multi-instance DB unique collision (fresh eventId not in local memory, already in DB)
      const crossInstanceEventId = `ig_msg_cross_instance_${Date.now()}`;
      createdIds.add(crossInstanceEventId);
      const third = await instagramWebhookController.persistAndEnqueueEvent(
        fakeAccount,
        'message',
        crossInstanceEventId,
        'sender_1',
        { timestamp: Date.now() },
        { messageId: 'cross_mid' }
      );
      assert.strictEqual(third?.deduplicated, true);
      assert.strictEqual(third?.layer, 'db_unique');
    } finally {
      InstagramWebhookEvent.create = origCreate;
    }
  });

  await test('13. Long-lived token exchange & refresh strictly use GET (never POST fallback); /me profile keeps progressive GET fallback', async () => {
    const unsupportedGetError = () => {
      const err = new Error('Request failed with status code 400');
      err.response = {
        status: 400,
        data: {
          error: {
            message: 'Unsupported request - method type: get',
            type: 'IGApiException',
            code: 100,
            fbtrace_id: 'TRACE_TEST_GET_ONLY',
          },
        },
      };
      return err;
    };

    const calls = [];
    axios.get = async (url, cfg) => {
      calls.push({ method: 'GET', url, params: cfg?.params });
      if (url === 'https://graph.instagram.com/access_token') throw unsupportedGetError();
      if (url === 'https://graph.instagram.com/refresh_access_token') throw unsupportedGetError();
      if (url.endsWith('/me')) {
        if (cfg?.params?.fields === 'id,username') {
          return { data: { id: '17841400007777777', username: 'fallback_user' } };
        }
        throw unsupportedGetError();
      }
      throw new Error(`Unexpected GET ${url}`);
    };

    axios.post = async (url) => {
      calls.push({ method: 'POST', url });
      throw new Error(`Unexpected POST ${url} — graph.instagram.com token endpoints must never use POST`);
    };

    // Long-lived token exchange MUST propagate original GET error and NEVER call POST
    let exchangeErr = null;
    try {
      await authService.exchangeForLongLivedToken('  SHORT_IG_TOK  ');
    } catch (err) {
      exchangeErr = err;
    }
    assert.ok(exchangeErr, 'Expected exchangeForLongLivedToken to reject with original Meta GET error');
    assert.strictEqual(exchangeErr.oauthStep, 'long_lived_token_exchange');
    assert.strictEqual(exchangeErr.httpMethod, 'GET');
    assert.strictEqual(exchangeErr.endpoint, 'https://graph.instagram.com/access_token');
    assert.strictEqual(exchangeErr.metaErrorDetails.code, 100);
    assert.strictEqual(exchangeErr.metaErrorDetails.fbtraceId, 'TRACE_TEST_GET_ONLY');
    assert.strictEqual(exchangeErr.metaErrorDetails.message, 'Unsupported request - method type: get');
    assert.strictEqual(calls[0].method, 'GET');
    assert.strictEqual(calls[0].params.grant_type, 'ig_exchange_token');
    assert.strictEqual(calls[0].params.client_secret, process.env.INSTAGRAM_APP_SECRET);
    assert.strictEqual(calls[0].params.access_token, 'SHORT_IG_TOK');

    // Refresh MUST propagate original GET error and NEVER call POST
    let refreshErr = null;
    try {
      await authService.refreshLongLivedToken('  LONG_IG_TOK  ');
    } catch (err) {
      refreshErr = err;
    }
    assert.ok(refreshErr, 'Expected refreshLongLivedToken to reject with original Meta GET error');
    assert.strictEqual(refreshErr.oauthStep, 'token_refresh');
    assert.strictEqual(refreshErr.httpMethod, 'GET');
    assert.strictEqual(refreshErr.endpoint, 'https://graph.instagram.com/refresh_access_token');
    assert.strictEqual(refreshErr.metaErrorDetails.fbtraceId, 'TRACE_TEST_GET_ONLY');
    assert.strictEqual(calls[1].method, 'GET');
    assert.strictEqual(calls[1].params.grant_type, 'ig_refresh_token');
    assert.strictEqual(calls[1].params.access_token, 'LONG_IG_TOK');

    // Zero POST calls allowed for long-lived exchange or refresh
    assert.strictEqual(calls.filter((c) => c.method === 'POST').length, 0);

    // Progressive /me fallback still works via GET
    const profile = await authService.fetchInstagramProfile('VALID_LONG_TOK');
    assert.strictEqual(profile.igAccountId, '17841400007777777');
    assert.strictEqual(profile.igUsername, 'fallback_user');

    const meAttempts = calls.filter((c) => c.method === 'GET' && c.url.endsWith('/me'));
    assert.strictEqual(meAttempts.length, 4);
    assert.strictEqual(meAttempts[2].url, 'https://graph.instagram.com/me');
    assert.strictEqual(meAttempts[3].params.fields, 'id,username');
  });

  await test('14. Callback preserves original GET error guidance (never masks with POST) and never leaks tokens/secrets', async () => {
    const unsupportedGetError = () => {
      const err = new Error('Request failed with status code 400');
      err.response = {
        status: 400,
        data: {
          error: {
            message: 'Unsupported request - method type: get',
            type: 'IGApiException',
            code: 100,
            fbtrace_id: 'TRACE_CB_FAIL',
          },
        },
      };
      return err;
    };

    const invokeCallback = async (failAtStep) => {
      let postToGraphToken = false;
      axios.post = async (url) => {
        if (url === 'https://api.instagram.com/oauth/access_token') {
          return { data: { access_token: 'SHORT_T', user_id: '17841400009999999', permissions: authService.INSTAGRAM_LOGIN_SCOPES } };
        }
        if (url === 'https://graph.instagram.com/access_token') {
          postToGraphToken = true;
          throw new Error('POST MUST NOT BE CALLED on graph.instagram.com/access_token');
        }
        throw new Error(`Unexpected POST ${url}`);
      };
      axios.get = async (url) => {
        if (url === 'https://graph.instagram.com/access_token') {
          if (failAtStep === 'token_exchange') throw unsupportedGetError();
          return { data: { access_token: 'LONG_T', expires_in: 5184000 } };
        }
        if (url.endsWith('/me')) {
          throw unsupportedGetError();
        }
        throw new Error(`Unexpected GET ${url}`);
      };

      const { state, nonce } = authService.createOAuthState({
        userId: 'user_cb',
        organizationId: 'org_cb',
        redirectUri: 'https://apiflow.graxion.in/api/instagram/oauth/callback',
        origin: 'https://flow.graxion.in',
      });

      let sentHtml = '';
      const res = {
        clearCookie: () => {},
        setHeader: () => {},
        status: () => ({ type: () => ({ send: (h) => { sentHtml = h; } }) }),
      };

      await instagramLoginController.handleCallback(
        {
          method: 'GET',
          query: { code: 'CODE_FAIL_TEST', state },
          cookies: { [authService.OAUTH_STATE_COOKIE_NAME]: nonce },
          headers: { 'x-request-id': 'req_ig_test_123' },
          get: () => 'apiflow.graxion.in',
        },
        res
      );
      assert.strictEqual(postToGraphToken, false, 'Must never POST to graph.instagram.com/access_token');
      return sentHtml;
    };

    const profileFailHtml = await invokeCallback('profile_fetch');
    assert.ok(profileFailHtml.includes('INSTAGRAM_OAUTH_ERROR'));
    assert.ok(profileFailHtml.includes('Instagram rejected the profile lookup'));
    assert.ok(profileFailHtml.includes('instagram_business_basic'));
    assert.ok(!profileFailHtml.includes('LONG_T'), 'Must never leak access tokens in popup HTML');

    const tokenFailHtml = await invokeCallback('token_exchange');
    assert.ok(tokenFailHtml.includes('INSTAGRAM_OAUTH_ERROR'));
    assert.ok(tokenFailHtml.includes('GET https://graph.instagram.com/access_token'));
    assert.ok(tokenFailHtml.includes('INSTAGRAM_APP_ID'));
    assert.ok(!tokenFailHtml.includes('SHORT_T'), 'Must never leak short-lived tokens in popup HTML');
    assert.ok(!tokenFailHtml.includes('method type: post'), 'Must never report masked POST error');
  });

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.\n`);
  process.exit(failed.length > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
