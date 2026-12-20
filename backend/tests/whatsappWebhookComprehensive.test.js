'use strict';

/**
 * Comprehensive WhatsApp Webhook Parsing, Normalization, Recovery & Stability Test Suite.
 * Runnable directly via Node (`node backend/tests/whatsappWebhookComprehensive.test.js`)
 * or Jest-compatible assertions.
 */

const assert = require('assert');
const Module = require('module');

process.env.NODE_ENV = 'test';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET = 'test-jwt-secret';

const origLoad = Module._load;

function makeMetaEnvelope(messages, { phoneNumberId = '1287057241156685', wabaId = '9988776655', contactName = 'Test User' } = {}) {
  const from = messages[0]?.from || '919306425708';
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: wabaId,
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '919999999999', phone_number_id: phoneNumberId },
              contacts: [{ profile: { name: contactName }, wa_id: from }],
              messages,
            },
          },
        ],
      },
    ],
  };
}

async function runTests() {
  const logs = [];
  const mockLogger = {
    info: (msg, meta) => logs.push({ level: 'info', msg, meta }),
    warn: (msg, meta) => logs.push({ level: 'warn', msg, meta }),
    error: (msg, meta) => logs.push({ level: 'error', msg, meta }),
  };

  const savedMessages = [];
  const webhookLogUpdates = [];
  let mockWebhookLogs = [];
  const conversationsByPhone = new Map();

  const mockMessageModel = {
    findOne: async ({ waMessageId }) => savedMessages.find((m) => m.waMessageId === waMessageId) || null,
    find: ({ waMessageId }) => ({
      select: () => ({
        lean: async () => {
          const ids = waMessageId?.$in || [];
          return savedMessages.filter((m) => ids.includes(m.waMessageId));
        },
      }),
    }),
    findOneAndUpdate: async () => null,
  };

  const mockWebhookLogModel = {
    find: (query) => {
      const allowedStatuses = query?.status?.$in || null;
      const filtered = mockWebhookLogs.filter((l) => !allowedStatuses || allowedStatuses.includes(l.status));
      return {
        sort: () => ({
          limit: () => ({
            lean: async () => filtered,
          }),
        }),
      };
    },
    updateOne: async (filter, update) => {
      webhookLogUpdates.push({ filter, update });
      const target = mockWebhookLogs.find((l) => String(l._id) === String(filter._id));
      if (target && update?.$set) Object.assign(target, update.$set);
      return { modifiedCount: target ? 1 : 0 };
    },
    create: async (doc) => {
      const created = { _id: `wl_${mockWebhookLogs.length + 1}`, ...doc };
      mockWebhookLogs.push(created);
      return created;
    },
  };

  const mockAccount = {
    _id: 'acc_1',
    phoneNumberId: '1287057241156685',
    user: 'user_1',
    organization: 'org_1',
    status: 'connected',
    isActive: true,
    accessToken: 'EAAG_TEST_TOKEN_SECRET',
  };

  const mockWhatsappAccountModel = {
    findOne: () => ({ select: async () => mockAccount }),
    find: () => ({ select: () => ({ lean: async () => [mockAccount] }) }),
    updateOne: async () => ({}),
  };

  const mockAgent = {
    _id: 'agent_1',
    name: 'Test Agent',
    isActive: true,
    contextWindow: 10,
    businessHours: { enabled: false },
    humanHandoffKeywords: [],
  };

  let aiCalls = 0;

  Module._load = function (request) {
    if (request === 'axios') {
      return {
        create: () => ({
          post: async () => ({ data: { messages: [{ id: `wamid.out_${Date.now()}` }] } }),
          get: async () => ({ data: {} }),
        }),
        get: async () => ({ data: {} }),
      };
    }
    if (request === 'form-data') return class FormData {};
    if (request === 'winston') return {};
    if (request === 'mongoose') return { Schema: class {}, model: () => ({}), Types: { ObjectId: { isValid: () => true } } };
    if (request.endsWith('/utils/logger') || request === './logger') return mockLogger;
    if (request.endsWith('/utils/encryption')) return { safeDecrypt: (v) => v, encrypt: (v) => v };
    if (request.endsWith('/utils/organizationResolver')) return { ensureAccountOrganization: async () => 'org_1' };
    if (request.endsWith('/utils/socket')) return { emitToUser: () => {}, emitNotification: () => {} };
    if (request.endsWith('/utils/creditHelper')) return { deductCredits: async () => {}, logTransaction: async () => {} };
    if (request.endsWith('/utils/audioHelper')) return { generateSpeech: async () => '', deleteTempAudio: async () => {}, transcribeAudio: async () => 'transcribed secret voice' };
    if (request.endsWith('/utils/keywordMatcher')) return { checkKeywordMatch: async () => null };
    if (request.endsWith('/queues/webhookQueue')) return { enqueueWebhook: async () => {} };
    if (request.endsWith('/services/cloudinaryService')) return { upload: async () => ({ url: 'https://cdn.example.com/a', public_id: 'p1' }) };
    if (request.endsWith('/services/conversationPricingService')) return { processPricingWebhook: async () => {} };
    if (request.endsWith('/services/dealAutomationService')) return { analyzeAndAutoUpdateDeal: async () => {} };
    if (request.endsWith('/services/flowEngine')) return { handleIncomingMessage: async () => false };
    if (request.endsWith('/services/aiService')) {
      return {
        shouldHandoffToHuman: () => false,
        isWithinBusinessHours: () => true,
        sanitizeForWhatsApp: (s) => s,
      };
    }
    if (request.endsWith('/services/orchestrationEngine')) {
      return {
        execute: async () => {
          aiCalls += 1;
          return { content: 'AI reply ok', tokensUsed: 10, responseTime: 50, agent: mockAgent };
        },
      };
    }
    if (request.endsWith('/models/WhatsappAccount')) return mockWhatsappAccountModel;
    if (request.endsWith('/models/WebhookLog')) return mockWebhookLogModel;
    if (request.endsWith('/models/Message')) return mockMessageModel;
    if (request.endsWith('/models/Conversation')) {
      return {
        findOne: ({ customerPhone }) => ({
          sort: async () => conversationsByPhone.get(customerPhone) || null,
        }),
        create: async (doc) => {
          const conv = {
            _id: `conv_${conversationsByPhone.size + 1}`,
            ...doc,
            messageCount: 0,
            totalMessages: 0,
            totalTokensUsed: 0,
            save: async () => {},
            addMessage: async (m) => {
              const record = {
                _id: `msg_${savedMessages.length + 1}`,
                conversationId: `conv_${conversationsByPhone.size + 1}`,
                ...m,
                save: async () => {},
              };
              savedMessages.push(record);
              conv.messageCount += 1;
              return record;
            },
            getRecentMessages: async () => savedMessages.filter((m) => m.conversationId === conv._id),
          };
          conversationsByPhone.set(doc.customerPhone, conv);
          return conv;
        },
        findById: async () => null,
      };
    }
    if (request.endsWith('/models/Agent')) {
      return {
        findOne: async () => mockAgent,
        find: async () => [mockAgent],
        findByIdAndUpdate: async () => mockAgent,
      };
    }
    if (request.endsWith('/models/User')) {
      return {
        findById: () => ({
          select: async () => ({
            _id: 'user_1',
            subscription: { plan: 'pro', credits: 100 },
            usage: { messagesThisMonth: 1 },
            getPlanLimits: async () => ({ messages: 1000 }),
          }),
        }),
      };
    }
    if (request.endsWith('/models/Plan')) return { findOne: async () => ({ agentMsgCreditCost: 1 }) };
    if (request.endsWith('/models/Contact')) return { findOne: async () => null };
    if (request.endsWith('/models/Template')) return { findOneAndUpdate: async () => null };
    if (request.endsWith('/models/BroadcastMessage')) return { findOne: async () => null };
    if (request.endsWith('/models/Broadcast')) return { findByIdAndUpdate: async () => null };
    return origLoad.apply(this, arguments);
  };

  const WhatsAppService = require('../src/services/whatsappService');
  const webhookController = require('../src/controllers/webhookController');
  const { recoverMissingMessages, MAX_RECOVERY_ATTEMPTS } = require('../src/services/whatsappWebhookRecovery');

  const sampleMessages = [
    { from: '919306425708', id: 'wamid.text_1', timestamp: '1700000001', type: 'text', text: { body: 'SENSITIVE_USER_TEXT_123' } },
    { from: '919306425708', id: 'wamid.img_1', timestamp: '1700000002', type: 'image', image: { id: 'media_img_1', mime_type: 'image/jpeg', sha256: 'sha_img', caption: 'Product photo' } },
    { from: '919306425708', id: 'wamid.aud_1', timestamp: '1700000003', type: 'audio', audio: { id: 'media_aud_1', mime_type: 'audio/ogg; codecs=opus', sha256: 'sha_aud', voice: true } },
    { from: '919306425708', id: 'wamid.vid_1', timestamp: '1700000004', type: 'video', video: { id: 'media_vid_1', mime_type: 'video/mp4', sha256: 'sha_vid', caption: 'Demo clip' } },
    { from: '919306425708', id: 'wamid.doc_1', timestamp: '1700000005', type: 'document', document: { id: 'media_doc_1', mime_type: 'application/pdf', sha256: 'sha_doc', filename: 'invoice.pdf', caption: 'Invoice' } },
    { from: '919306425708', id: 'wamid.stk_1', timestamp: '1700000006', type: 'sticker', sticker: { id: 'media_stk_1', mime_type: 'image/webp', sha256: 'sha_stk', animated: true } },
    { from: '919306425708', id: 'wamid.loc_1', timestamp: '1700000007', type: 'location', location: { latitude: 28.6139, longitude: 77.209, name: 'New Delhi', address: 'India' } },
    { from: '919306425708', id: 'wamid.cnt_1', timestamp: '1700000008', type: 'contacts', contacts: [{ name: { formatted_name: 'Aman Verma' }, phones: [{ phone: '+919876543210' }] }] },
    { from: '919306425708', id: 'wamid.ibtn_1', timestamp: '1700000009', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'btn_yes', title: 'Yes, proceed' } } },
    { from: '919306425708', id: 'wamid.ilst_1', timestamp: '1700000010', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'plan_pro', title: 'Pro Plan' } } },
    { from: '919306425708', id: 'wamid.infm_1', timestamp: '1700000011', type: 'interactive', interactive: { type: 'nfm_reply', nfm_reply: { name: 'flow', body: 'Form submitted', response_json: '{}' } } },
    { from: '919306425708', id: 'wamid.tbtn_1', timestamp: '1700000012', type: 'button', button: { text: 'Confirm Booking', payload: 'CONFIRM_1' } },
    { from: '919306425708', id: 'wamid.rct_1', timestamp: '1700000013', type: 'reaction', reaction: { message_id: 'wamid.text_1', emoji: '👍' } },
    { from: '919306425708', id: 'wamid.unsup_1', timestamp: '1700000014', type: 'unsupported', errors: [{ code: 131051, title: 'Message type is currently not supported', error_data: { details: 'Poll message' } }] },
    { from: '919306425708', id: 'wamid.future_1', timestamp: '1700000015', type: 'future_meta_type_xyz' },
  ];

  // Test 1: Parser normalizes all message types and preserves media IDs + sha256 + errors
  const parsed = WhatsAppService.parseWebhookEvents(makeMetaEnvelope(sampleMessages));
  assert.strictEqual(parsed.length, sampleMessages.length);
  const byId = Object.fromEntries(parsed.map((e) => [e.messageId, e]));
  assert.strictEqual(byId['wamid.img_1'].mediaSha256, 'sha_img');
  assert.strictEqual(byId['wamid.img_1'].imageId, 'media_img_1');
  assert.strictEqual(byId['wamid.aud_1'].isVoice, true);
  assert.strictEqual(byId['wamid.doc_1'].filename, 'invoice.pdf');
  assert.strictEqual(byId['wamid.stk_1'].isAnimated, true);
  assert.strictEqual(byId['wamid.loc_1'].normalized.text, '[Location: New Delhi]');
  assert.strictEqual(byId['wamid.cnt_1'].normalized.text, '[Contact: Aman Verma]');
  assert.strictEqual(byId['wamid.ibtn_1'].normalized.text, 'Yes, proceed');
  assert.strictEqual(byId['wamid.ilst_1'].normalized.text, 'Pro Plan');
  assert.strictEqual(byId['wamid.infm_1'].normalized.text, 'Form submitted');
  assert.strictEqual(byId['wamid.tbtn_1'].type, 'button');
  assert.strictEqual(byId['wamid.tbtn_1'].normalized.text, 'Confirm Booking');
  assert.strictEqual(byId['wamid.rct_1'].normalized.text, 'Reacted 👍');
  assert.strictEqual(byId['wamid.unsup_1'].type, 'unsupported');
  assert.strictEqual(byId['wamid.unsup_1'].unsupportedErrors[0].code, 131051);
  assert.strictEqual(byId['wamid.unsup_1'].isSupported, false);
  assert.strictEqual(byId['wamid.future_1'].type, 'unknown');
  assert.strictEqual(byId['wamid.future_1'].originalType, 'future_meta_type_xyz');
  assert.strictEqual(byId['wamid.future_1'].isSupported, false);

  // Test 2: Processing persists ALL types (including unsupported & unknown) to Inbox,
  // invokes AI for supported types, and skips AI for unsupported/unknown types.
  const aiBefore = aiCalls;
  for (const m of sampleMessages) {
    await webhookController.processWebhookPayload(makeMetaEnvelope([m]));
  }
  for (const m of sampleMessages) {
    const saved = savedMessages.find((s) => s.waMessageId === m.id);
    assert.ok(saved, `Expected ${m.id} (${m.type}) to be persisted in Message collection`);
  }
  const unsupSaved = savedMessages.find((s) => s.waMessageId === 'wamid.unsup_1');
  assert.strictEqual(unsupSaved.processingStatus, 'skipped');
  assert.strictEqual(unsupSaved.type, 'unsupported');
  const futureSaved = savedMessages.find((s) => s.waMessageId === 'wamid.future_1');
  assert.strictEqual(futureSaved.processingStatus, 'skipped');
  assert.strictEqual(futureSaved.type, 'unknown');
  assert.strictEqual(futureSaved.media.originalType, 'future_meta_type_xyz');
  assert.ok(aiCalls > aiBefore, 'Expected supported messages to reach AI orchestration');

  // Ensure sensitive message text & token never leaked into logs
  const serializedLogs = JSON.stringify(logs);
  assert.ok(!serializedLogs.includes('SENSITIVE_USER_TEXT_123'), 'Raw user message text must never appear in logs');
  assert.ok(!serializedLogs.includes('EAAG_TEST_TOKEN_SECRET'), 'Access token must never appear in logs');

  // Test 3: Duplicate webhook delivery does not duplicate messages
  const countBeforeDup = savedMessages.length;
  await webhookController.processWebhookPayload(makeMetaEnvelope([sampleMessages[0]]));
  assert.strictEqual(savedMessages.length, countBeforeDup, 'Duplicate message must not create a second DB record');

  // Test 4: Recovery skips terminal logs, deduplicates duplicate wamids across logs,
  // and moves exhausted unrecoverable logs to DEAD_LETTER without infinite looping.
  mockWebhookLogs = [
    {
      _id: 'log_terminal_processed',
      platform: 'whatsapp',
      status: 'PROCESSED',
      payload: makeMetaEnvelope([{ from: '919306425708', id: 'wamid.never_replay', timestamp: '1700000020', type: 'text', text: { body: 'Old' } }]),
    },
    {
      _id: 'log_terminal_skipped',
      platform: 'whatsapp',
      status: 'SKIPPED',
      payload: makeMetaEnvelope([{ from: '919306425708', id: 'wamid.never_replay_2', timestamp: '1700000021', type: 'unsupported' }]),
    },
    {
      _id: 'log_dup_a',
      platform: 'whatsapp',
      status: 'FAILED',
      recoveryAttempts: 0,
      payload: makeMetaEnvelope([{ from: '919306425708', id: 'wamid.dup_recover_1', timestamp: '1700000022', type: 'text', text: { body: 'Recover me once' } }]),
    },
    {
      _id: 'log_dup_b',
      platform: 'whatsapp',
      status: 'FAILED',
      recoveryAttempts: 0,
      payload: makeMetaEnvelope([{ from: '919306425708', id: 'wamid.dup_recover_1', timestamp: '1700000022', type: 'text', text: { body: 'Recover me once' } }]),
    },
    {
      _id: 'log_exhausted',
      platform: 'whatsapp',
      status: 'FAILED',
      recoveryAttempts: MAX_RECOVERY_ATTEMPTS,
      payload: makeMetaEnvelope([{ from: '919306425708', id: 'wamid.dead_letter_1', timestamp: '1700000023', type: 'text', text: { body: 'Too many retries' } }]),
    },
  ];

  const recRes = await recoverMissingMessages();
  assert.strictEqual(recRes.recovered, 1, 'Duplicate wamid across log_dup_a & log_dup_b should recover exactly once');
  assert.strictEqual(recRes.deadLettered, 1, 'Exhausted log should move to DEAD_LETTER');
  assert.strictEqual(mockWebhookLogs.find((l) => l._id === 'log_dup_a').status, 'PROCESSED');
  assert.strictEqual(mockWebhookLogs.find((l) => l._id === 'log_dup_b').status, 'PROCESSED');
  assert.strictEqual(mockWebhookLogs.find((l) => l._id === 'log_exhausted').status, 'DEAD_LETTER');

  // Running recovery a second time MUST do zero work (no infinite loops!)
  const recRes2 = await recoverMissingMessages();
  assert.strictEqual(recRes2.recovered, 0);
  assert.strictEqual(recRes2.deadLettered, 0);
  assert.strictEqual(recRes2.permanentlySkipped, 0);

  console.log('ALL WHATSAPP WEBHOOK, NORMALIZATION, RECOVERY & SECURITY ASSERTIONS PASSED');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
