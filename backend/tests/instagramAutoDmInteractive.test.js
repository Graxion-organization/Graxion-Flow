/**
 * Comprehensive verification suite for Instagram Auto-DM Interactive Buttons,
 * Multiple Button Responses, Meta Template Compliance, Duplicate Prevention,
 * Concurrent User Isolation, Legacy Backward Compatibility, and Admin Logging.
 *
 * Run with: node backend/tests/instagramAutoDmInteractive.test.js
 */
const assert = require('assert');
const Module = require('module');
const path = require('path');

// In-memory mock stores
const commentLogs = new Map();
const actionLogs = new Map();
const webhookEvents = new Map();
const conversations = new Map();
const messages = [];
const automations = new Map();
const adminLogs = [];
const socketEvents = [];
const axiosCalls = [];

let axiosHandler = async () => ({
  status: 200,
  data: { recipient_id: 'ig_user_1', message_id: `mid_${Math.random().toString(36).slice(2, 10)}` },
});

const keyForComment = (org, commentId) => `${String(org)}::${String(commentId)}`;
const makeDoc = (obj, saveFn) => ({
  ...obj,
  toObject() {
    const copy = { ...this };
    delete copy.toObject;
    delete copy.save;
    delete copy.addMessage;
    delete copy.getRecentMessages;
    return copy;
  },
  async save() {
    if (saveFn) return saveFn(this);
    return this;
  },
});

const originalLoad = Module._load;
Module._load = function mockedLoad(request, parent, isMain) {
  if (request === 'axios') {
    return {
      post: async (url, body, config) => {
        axiosCalls.push({ method: 'POST', url, body, config });
        return axiosHandler(url, body, config);
      },
      get: async (url, config) => {
        axiosCalls.push({ method: 'GET', url, config });
        return { data: { data: [] } };
      },
      delete: async () => ({ data: { success: true } }),
    };
  }
  if (request === 'mongoose') {
    return {
      Types: { ObjectId: { isValid: (v) => /^[a-f\d]{24}$/i.test(String(v || '')) } },
      Schema: function Schema() {},
      model: () => ({}),
    };
  }
  if (request === '../utils/logger' || request === './utils/logger') {
    return {
      info: () => {},
      warn: () => {},
      debug: () => {},
      error: (msg, meta) => {
        adminLogs.push({ level: 'error', msg, meta });
      },
      recordAdminLog: (msg, meta, severity) => {
        adminLogs.push({ level: severity, msg, meta });
      },
    };
  }
  if (request === '../utils/socket' || request === './utils/socket') {
    return {
      emitToUser: (userId, event, payload) => socketEvents.push({ userId, event, payload }),
      emitNotification: () => {},
    };
  }
  if (request === '../utils/metaApi' || request === './utils/metaApi') {
    return { getMetaApiVersion: () => 'v21.0' };
  }
  if (request === './instagramLoginAuthService' || request === '../services/instagramLoginAuthService') {
    return {
      resolveAccountCredentials: (acc) => ({
        accessToken: acc?.instagramAccessToken || acc?.pageAccessToken || 'mock_token',
        pageId: acc?.pageId || 'page_123',
        igAccountId: acc?.igAccountId || 'ig_biz_1',
        authMethod: acc?.authMethod || 'instagram_login',
      }),
      subscribeInstagramWebhooks: async () => ({ subscribed: true }),
    };
  }
  if (request === '../models/PostAutomation') {
    return {
      findOne: (query) => {
        const doc = automations.get(String(query._id)) || null;
        const matched = doc && String(doc.organization) === String(query.organization) && String(doc.accountId) === String(query.accountId)
          ? doc
          : null;
        return { lean: async () => (matched ? { ...matched } : null) };
      },
      updateOne: async (query, update) => {
        const doc = automations.get(String(query._id));
        if (doc && query['buttons.buttonId'] && update.$inc?.['buttons.$.clickCount']) {
          const btn = doc.buttons.find((b) => b.buttonId === query['buttons.buttonId']);
          if (btn) btn.clickCount = (btn.clickCount || 0) + update.$inc['buttons.$.clickCount'];
        }
        return { modifiedCount: 1 };
      },
    };
  }
  if (request === '../models/CommentDmLog') {
    return {
      findOne: (query) => {
        let found = null;
        if (query.commentId) {
          found = commentLogs.get(keyForComment(query.organization, query.commentId)) || null;
        } else if (query.commenterId) {
          for (const row of commentLogs.values()) {
            if (
              String(row.organization) === String(query.organization) &&
              String(row.commenterId) === String(query.commenterId) &&
              String(row.automationId) === String(query.automationId)
            ) {
              found = row;
              break;
            }
          }
        }
        const wrapped = found
          ? makeDoc(found, async (d) => {
              commentLogs.set(keyForComment(d.organization, d.commentId), { ...d.toObject() });
              return d;
            })
          : null;
        return {
          lean: async () => (found ? { ...found } : null),
          sort: () => Promise.resolve(wrapped),
        };
      },
      findOneAndUpdate: (query, update, opts = {}) => {
        const k = keyForComment(query.organization, query.commentId);
        const existing = commentLogs.get(k);

        // Enforce atomic lock / status guard used by claimCommentForSending
        if (existing && query.dmStatus?.$nin?.includes(existing.dmStatus)) {
          const err = new Error('Already succeeded');
          err.code = 11000;
          return { lean: async () => { throw err; } };
        }
        if (existing && query.$or && existing.dmStatus === 'processing') {
          const cutoff = query.$or.find((c) => c.processingLockAt?.$lte)?.processingLockAt?.$lte;
          if (existing.processingLockAt && cutoff && new Date(existing.processingLockAt) > new Date(cutoff)) {
            const err = new Error('Already locked');
            err.code = 11000;
            return { lean: async () => { throw err; } };
          }
        }

        if (!existing && !opts.upsert) {
          return { lean: async () => null };
        }

        const next = {
          ...(existing || { organization: query.organization, commentId: query.commentId, attempts: 0, buttonClicks: [] }),
          ...(update.$set || {}),
        };
        if (update.$inc?.attempts) {
          next.attempts = (next.attempts || 0) + update.$inc.attempts;
        }
        commentLogs.set(k, next);
        return { lean: async () => ({ ...next }) };
      },
    };
  }
  if (request === '../models/InstagramActionLog') {
    return {
      findOne: (query) => {
        const doc = actionLogs.get(query.actionId) || null;
        return { lean: async () => (doc ? { ...doc } : null) };
      },
      findOneAndUpdate: async (query, update) => {
        const existing = actionLogs.get(query.actionId);
        if (existing && existing.status === 'pending') {
          const err = new Error('Duplicate pending action');
          err.code = 11000;
          throw err;
        }
        const next = { actionId: query.actionId, ...(existing || {}), ...(update.$set || {}) };
        actionLogs.set(query.actionId, next);
        return next;
      },
      updateOne: async (query, update) => {
        const existing = actionLogs.get(query.actionId) || { actionId: query.actionId };
        actionLogs.set(query.actionId, { ...existing, ...(update.$set || {}) });
        return { modifiedCount: 1 };
      },
    };
  }
  if (request === '../models/Conversation') {
    const attachMethods = (conv) => ({
      ...conv,
      async addMessage(data) {
        if (data.waMessageId) {
          const dup = messages.find(
            (m) => m.conversationId === conv._id && m.waMessageId === data.waMessageId && m.role === data.role
          );
          if (dup) return dup;
        }
        const msg = { _id: `m_${messages.length + 1}`, conversationId: conv._id, ...data };
        messages.push(msg);
        return msg;
      },
      async getRecentMessages() {
        return messages.filter((m) => m.conversationId === conv._id);
      },
    });
    return {
      findOne: (query) => ({
        sort: async () => {
          const found = conversations.get(`${query.organization}::${query.customerIgId}`);
          return found ? attachMethods(found) : null;
        },
      }),
      create: async (data) => {
        const doc = { _id: `conv_${conversations.size + 1}`, ...data };
        conversations.set(`${data.organization}::${data.customerIgId}`, doc);
        return attachMethods(doc);
      },
    };
  }
  if (request === '../models/InstagramAccount') return {};
  return originalLoad.apply(this, arguments);
};

const helper = require(path.resolve(__dirname, '../src/utils/instagramDmHelper.js'));
const engine = require(path.resolve(__dirname, '../src/services/commentDmEngine.js'));

const ORG_ID = '65f000000000000000000001';
const USER_ID = '65f000000000000000000002';
const ACC_ID = '65f000000000000000000003';
const AUTO_ID = '65f000000000000000000004';

const igAccount = {
  _id: ACC_ID,
  organization: ORG_ID,
  user: USER_ID,
  igAccountId: 'ig_biz_1',
  igUsername: 'graxion_flow',
  authMethod: 'instagram_login',
  instagramAccessToken: 'mock_token',
};

async function runTests() {
  // TEST 1: Validation, URL safety, Telegram shorthand, and legacy migration
  const { buttons: badBtns, errors: badErrors } = helper.validateAndNormalizeButtonsInput([
    { title: 'Unsafe', actionType: 'open_url', url: 'javascript:alert(1)' },
  ]);
  assert.strictEqual(badBtns.length, 0);
  assert.ok(badErrors.length === 1, 'Unsafe javascript: URL must be rejected');

  const { buttons: tgBtns, errors: tgErrors } = helper.validateAndNormalizeButtonsInput([
    { title: 'Join Telegram', actionType: 'open_telegram', url: '@graxion_community', responseMessage: 'Welcome! Tap below to join:' },
  ]);
  assert.strictEqual(tgErrors.length, 0);
  assert.strictEqual(tgBtns[0].url, 'https://t.me/graxion_community', 'Telegram @handle should normalize cleanly');

  const { errors: tooLongErrs } = helper.validateAndNormalizeButtonsInput([
    { title: 'This Title Is Far Too Long For Meta', actionType: 'send_message', responseMessage: 'Hi' },
  ]);
  assert.ok(tooLongErrs.length === 1, 'Button titles > 20 chars must be rejected');

  const legacyButtons = helper.normalizeAutomationButtons({
    hasButton: true,
    buttonText: 'Get Offer',
    buttonNextMessage: 'Here is your discount code!',
    buttonNextLink: 'https://graxion.com/offer',
  });
  assert.strictEqual(legacyButtons.length, 1);
  assert.strictEqual(legacyButtons[0].title, 'Get Offer');
  assert.strictEqual(legacyButtons[0].responseMessage, 'Here is your discount code!');
  assert.strictEqual(legacyButtons[0].url, 'https://graxion.com/offer');

  // TEST 2: 1-button DM uses official Button Template, NOT merged plain text
  const oneBtnAuto = {
    _id: AUTO_ID,
    dmMessage: 'Thanks for commenting!',
    buttons: [{ buttonId: 'b1', title: 'Open Site', actionType: 'open_url', url: 'https://graxion.com', responseMessage: '' }],
  };
  const oneBtnPlan = helper.buildInteractiveDmPlan(oneBtnAuto);
  assert.strictEqual(oneBtnPlan.format, 'button_template');
  assert.strictEqual(oneBtnPlan.message.attachment.type, 'template');
  assert.strictEqual(oneBtnPlan.message.attachment.payload.template_type, 'button');
  assert.strictEqual(oneBtnPlan.message.attachment.payload.buttons[0].type, 'web_url');
  assert.strictEqual(oneBtnPlan.message.attachment.payload.buttons[0].url, 'https://graxion.com/');
  assert.strictEqual(engine.composeDmBody(oneBtnAuto), 'Thanks for commenting!', 'Initial DM must NOT merge button URLs as plain text');

  // TEST 3: 3-button DM (Register Now, Join Telegram, Contact Support)
  const multiAuto = {
    _id: AUTO_ID,
    organization: ORG_ID,
    accountId: ACC_ID,
    mediaId: 'media_101',
    triggerType: 'ALL_COMMENTS',
    keywords: [],
    isActive: true,
    dmMessage: 'Thank you for your interest! ❤️\nHow would you like to get started?',
    commentReply: 'Sent you a DM!',
    templateType: 'auto',
    buttons: [
      {
        buttonId: 'btn_register',
        title: 'Register Now',
        actionType: 'send_message',
        responseMessage: 'Complete your registration in 2 minutes using the link below.',
        url: 'https://graxion.com/register',
        urlButtonTitle: 'Register Now',
        order: 0,
        clickCount: 0,
      },
      {
        buttonId: 'btn_telegram',
        title: 'Join Telegram',
        actionType: 'open_telegram',
        responseMessage: 'Tap below to join our official Telegram channel for live updates.',
        url: 'https://t.me/graxion_official',
        urlButtonTitle: 'Open Telegram',
        order: 1,
        clickCount: 0,
      },
      {
        buttonId: 'btn_support',
        title: 'Contact Support',
        actionType: 'open_custom_link',
        responseMessage: 'Our team is happy to help! Reach us directly here.',
        url: 'https://graxion.com/support',
        urlButtonTitle: 'Contact Support',
        order: 2,
        clickCount: 0,
      },
    ],
  };
  automations.set(AUTO_ID, multiAuto);

  const multiPlan = helper.buildInteractiveDmPlan(multiAuto);
  assert.strictEqual(multiPlan.format, 'button_template');
  assert.strictEqual(multiPlan.message.attachment.payload.buttons.length, 3);
  multiPlan.message.attachment.payload.buttons.forEach((b) => {
    assert.strictEqual(b.type, 'postback', 'Buttons with separate responseMessage should use postback so clicking triggers only that response');
  });

  // TEST 4: >3 buttons with URL uses official Generic Template carousel
  const fourBtnPlan = helper.buildInteractiveDmPlan({
    _id: AUTO_ID,
    dmMessage: 'Choose an option:',
    buttons: [
      { buttonId: 'b1', title: 'Site', actionType: 'open_url', url: 'https://a.com', responseMessage: '' },
      { buttonId: 'b2', title: 'Telegram', actionType: 'open_telegram', url: 'https://t.me/demo', responseMessage: '' },
      { buttonId: 'b3', title: 'Info', actionType: 'send_message', responseMessage: 'Here is info' },
      { buttonId: 'b4', title: 'Help', actionType: 'send_message', responseMessage: 'Here is help' },
    ],
  });
  assert.strictEqual(fourBtnPlan.format, 'generic_template');
  assert.strictEqual(fourBtnPlan.message.attachment.payload.elements.length, 2);

  // TEST 5: Comment-to-DM sends ONCE even when webhook + poller race concurrently
  axiosCalls.length = 0;
  axiosHandler = async (url, body) => {
    // Simulate Meta network latency to expose race conditions
    await new Promise((r) => setTimeout(r, 25));
    return { status: 200, data: { recipient_id: 'cmt_1', message_id: 'mid_initial_1' } };
  };
  const [resA, resB] = await Promise.all([
    engine.processCommentForAutomation({
      igAccount,
      postAutomation: multiAuto,
      commentId: 'cmt_1',
      commenterId: 'user_A',
      commenterUsername: 'alice',
      commentText: 'Interested!',
    }),
    engine.processCommentForAutomation({
      igAccount,
      postAutomation: multiAuto,
      commentId: 'cmt_1',
      commenterId: 'user_A',
      commenterUsername: 'alice',
      commentText: 'Interested!',
    }),
  ]);
  const statuses = [resA.status, resB.status].sort();
  assert.deepStrictEqual(statuses, ['locked', 'success'], 'Concurrent duplicate comment must only send ONCE');
  const dmCalls = axiosCalls.filter((c) => c.url.endsWith('/messages'));
  assert.strictEqual(dmCalls.length, 1, 'Meta /messages endpoint must be called exactly once');
  assert.strictEqual(dmCalls[0].body.message.attachment.payload.template_type, 'button');

  // Replaying same comment after success must return already_sent without calling Meta
  const resReplay = await engine.processCommentForAutomation({
    igAccount,
    postAutomation: multiAuto,
    commentId: 'cmt_1',
    commenterId: 'user_A',
    commenterUsername: 'alice',
    commentText: 'Interested!',
  });
  assert.strictEqual(resReplay.status, 'already_sent');
  assert.strictEqual(axiosCalls.filter((c) => c.url.endsWith('/messages')).length, 1);

  // TEST 6: Multiple users clicking DIFFERENT buttons simultaneously -> isolated responses!
  axiosCalls.length = 0;
  const [clickReg, clickTg, clickSup] = await Promise.all([
    engine.handleInstagramButtonInteraction({
      event: { _id: 'ev_1', eventId: 'ig_pb_1', providerTimestamp: new Date() },
      igAccount,
      senderId: 'user_A',
      payloadString: helper.encodeButtonPayload(AUTO_ID, 'btn_register'),
      eventType: 'postback',
    }),
    engine.handleInstagramButtonInteraction({
      event: { _id: 'ev_2', eventId: 'ig_pb_2', providerTimestamp: new Date() },
      igAccount,
      senderId: 'user_B',
      payloadString: helper.encodeButtonPayload(AUTO_ID, 'btn_telegram'),
      eventType: 'postback',
    }),
    engine.handleInstagramButtonInteraction({
      event: { _id: 'ev_3', eventId: 'ig_pb_3', providerTimestamp: new Date() },
      igAccount,
      senderId: 'user_C',
      payloadString: helper.encodeButtonPayload(AUTO_ID, 'btn_support'),
      eventType: 'postback',
    }),
  ]);
  assert.strictEqual(clickReg.status, 'success');
  assert.strictEqual(clickTg.status, 'success');
  assert.strictEqual(clickSup.status, 'success');

  const regCall = axiosCalls.find((c) => c.body.recipient.id === 'user_A');
  const tgCall = axiosCalls.find((c) => c.body.recipient.id === 'user_B');
  const supCall = axiosCalls.find((c) => c.body.recipient.id === 'user_C');
  assert.ok(regCall.body.message.attachment.payload.text.includes('registration'));
  assert.strictEqual(regCall.body.message.attachment.payload.buttons[0].url, 'https://graxion.com/register');
  assert.ok(tgCall.body.message.attachment.payload.text.includes('Telegram channel'));
  assert.strictEqual(tgCall.body.message.attachment.payload.buttons[0].url, 'https://t.me/graxion_official');
  assert.ok(supCall.body.message.attachment.payload.text.includes('happy to help'));
  assert.strictEqual(supCall.body.message.attachment.payload.buttons[0].url, 'https://graxion.com/support');

  // TEST 7: Duplicate button click webhook is strictly deduplicated
  const callCountBeforeDup = axiosCalls.length;
  const dupClick = await engine.handleInstagramButtonInteraction({
    event: { _id: 'ev_1', eventId: 'ig_pb_1', providerTimestamp: new Date() },
    igAccount,
    senderId: 'user_A',
    payloadString: helper.encodeButtonPayload(AUTO_ID, 'btn_register'),
    eventType: 'postback',
  });
  assert.strictEqual(dupClick.deduplicated, true);
  assert.strictEqual(axiosCalls.length, callCountBeforeDup, 'Duplicate postback event must NOT re-send DM');

  // Verify clickCount incremented properly on PostAutomation buttons
  assert.strictEqual(automations.get(AUTO_ID).buttons[0].clickCount, 1);
  assert.strictEqual(automations.get(AUTO_ID).buttons[1].clickCount, 1);
  assert.strictEqual(automations.get(AUTO_ID).buttons[2].clickCount, 1);

  // Verify button click appended to matching CommentDmLog for user_A
  const aliceLog = commentLogs.get(keyForComment(ORG_ID, 'cmt_1'));
  assert.strictEqual(aliceLog.buttonClicks.length, 1);
  assert.strictEqual(aliceLog.buttonClicks[0].buttonId, 'btn_register');

  // Verify admin logs recorded button interactions
  const buttonAdminLogs = adminLogs.filter((l) => l.meta?.stage === 'button_interaction');
  assert.ok(buttonAdminLogs.length >= 3, 'Admin logs should record all button click events');

  // TEST 8: Button Template rejected on comment_id -> falls back cleanly to Quick Replies!
  axiosCalls.length = 0;
  axiosHandler = async (url, body) => {
    if (body.message?.attachment?.payload?.template_type === 'button') {
      const err = new Error('Button template not supported for private reply');
      err.response = { status: 400, data: { error: { code: 100, message: 'Button template not supported for private reply' } } };
      throw err;
    }
    return { status: 200, data: { recipient_id: 'cmt_fb', message_id: 'mid_qr_fallback' } };
  };
  const fbRes = await engine.processCommentForAutomation({
    igAccount,
    postAutomation: multiAuto,
    commentId: 'cmt_fb',
    commenterId: 'user_D',
    commenterUsername: 'dave',
    commentText: 'Send info!',
  });
  assert.strictEqual(fbRes.status, 'success');
  assert.strictEqual(fbRes.log.deliveryFormat, 'quick_reply', 'Must fall back to official Quick Replies, not plain text');
  assert.strictEqual(fbRes.log.metaMessageId, 'mid_qr_fallback');
  assert.ok(adminLogs.some((l) => l.meta?.stage === 'auto_dm_template_rejected'));

  // TEST 9: Unconfirmed Meta response (missing message_id & recipient_id) MUST NOT be marked success
  axiosHandler = async () => ({ status: 200, data: {} });
  const unconfirmedRes = await engine.processCommentForAutomation({
    igAccount,
    postAutomation: multiAuto,
    commentId: 'cmt_unconf',
    commenterId: 'user_E',
    commenterUsername: 'eve',
    commentText: 'Hi!',
  });
  assert.strictEqual(unconfirmedRes.status, 'failed', 'Unconfirmed Meta response must be marked failed');
  assert.strictEqual(unconfirmedRes.log.dmStatus, 'failed');

  console.log('ALL INSTAGRAM AUTO-DM INTERACTIVE, TEMPLATE, DEDUP, CONCURRENCY & ADMIN-LOG ASSERTIONS PASSED');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
