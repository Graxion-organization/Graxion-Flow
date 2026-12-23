const FormBotConfiguration = require('../models/FormBotConfiguration');
const FormBotForm = require('../models/FormBotForm');
const FormBotSession = require('../models/FormBotSession');
const FormBotSubmission = require('../models/FormBotSubmission');
const FormBotTelegramClient = require('../services/formBotTelegramClient');
const { logFormBotActivity } = require('../services/formBotActivityService');
const { validateFieldResponse, normalizeCommand } = require('../validators/formBotValidators');
const { CALLBACK_PREFIX, LIMITS } = require('../utils/formBotConstants');

const truncBtn = (text, max = LIMITS.MAX_BUTTON_TEXT_LEN) => {
  const s = String(text ?? '').trim();
  if (!s) return 'Option';
  if (s.length <= max) return s;
  let cut = max - 1;
  const code = s.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return `${s.slice(0, cut)}…`;
};

const getOrderedFields = (form) =>
  [...(form?.fields || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

const buildExpiryDate = (config) => {
  const minutes = Math.min(1440, Math.max(5, Number(config?.sessionTimeoutMinutes) || LIMITS.DEFAULT_SESSION_TIMEOUT_MINUTES));
  return new Date(Date.now() + minutes * 60 * 1000);
};

const isBotEligible = (config, tgAccount) => {
  if (!config || !config.enabled) return false;
  if (!tgAccount) return false;
  if (config.telegramAccount && String(config.telegramAccount) !== String(tgAccount._id)) {
    return false;
  }
  return true;
};

const buildFormPickerKeyboard = (forms) => ({
  inline_keyboard: forms.map((form) => [
    {
      text: truncBtn(form.title),
      callback_data: `${CALLBACK_PREFIX}s:${String(form._id)}`,
    },
  ]),
});

const formatFieldPrompt = (form, field, stepIndex, totalSteps, errorText = '') => {
  const lines = [];
  if (errorText) {
    lines.push(`⚠️ ${errorText}`, '');
  }
  lines.push(`📝 ${form.title} (${stepIndex + 1}/${totalSteps})`);
  lines.push('');
  lines.push(`${field.label}${field.required ? ' *' : ' (Optional)'}`);
  if (field.description) {
    lines.push(field.description);
  }
  if (field.placeholder) {
    lines.push(`Example: ${field.placeholder}`);
  }

  const hints = {
    email: 'Type a valid email address.',
    phone: 'Type your phone number (with country code if applicable).',
    number: 'Type a numeric value.',
    date: 'Format: YYYY-MM-DD or DD/MM/YYYY.',
    url: 'Include domain, e.g. https://example.com.',
    telegram_username: 'Send your @username or tap the quick-fill button below.',
    account_id: 'Type your Account ID or tap the button below to use your Telegram ID.',
    multiple_choice: 'Tap options to select/unselect, then press Done.',
  };
  if (hints[field.type]) {
    lines.push(hints[field.type]);
  }
  return lines.join('\n');
};

const buildFieldKeyboard = (form, field, stepIndex, session, tgUser = {}) => {
  const formIdStr = String(form._id);
  const rows = [];

  if (field.type === 'dropdown' || field.type === 'single_choice') {
    (field.options || []).forEach((opt, idx) => {
      rows.push([
        {
          text: truncBtn(opt.label),
          callback_data: `${CALLBACK_PREFIX}o:${formIdStr}:${stepIndex}:${idx}`,
        },
      ]);
    });
  } else if (field.type === 'multiple_choice') {
    const selected = new Set(Array.isArray(session?.multiSelectDraft) ? session.multiSelectDraft : []);
    (field.options || []).forEach((opt, idx) => {
      const checked = selected.has(opt.value);
      rows.push([
        {
          text: truncBtn(`${checked ? '☑' : '☐'} ${opt.label}`),
          callback_data: `${CALLBACK_PREFIX}m:${formIdStr}:${stepIndex}:${idx}`,
        },
      ]);
    });
    rows.push([
      {
        text: `Done (${selected.size} selected)`,
        callback_data: `${CALLBACK_PREFIX}d:${formIdStr}:${stepIndex}`,
      },
    ]);
  } else if (field.type === 'yes_no') {
    rows.push([
      { text: 'Yes', callback_data: `${CALLBACK_PREFIX}y:${formIdStr}:${stepIndex}:1` },
      { text: 'No', callback_data: `${CALLBACK_PREFIX}y:${formIdStr}:${stepIndex}:0` },
    ]);
  } else if (field.type === 'telegram_username' && tgUser.username) {
    rows.push([
      {
        text: truncBtn(`Use @${tgUser.username}`),
        callback_data: `${CALLBACK_PREFIX}u:${formIdStr}:${stepIndex}`,
      },
    ]);
  } else if (field.type === 'account_id' && tgUser.id) {
    rows.push([
      {
        text: truncBtn(`Use ID: ${tgUser.id}`),
        callback_data: `${CALLBACK_PREFIX}a:${formIdStr}:${stepIndex}`,
      },
    ]);
  }

  const navRow = [];
  if (stepIndex > 0) {
    navRow.push({ text: '⬅ Back', callback_data: `${CALLBACK_PREFIX}b:${formIdStr}:${stepIndex}` });
  }
  if (!field.required && field.type !== 'multiple_choice') {
    navRow.push({ text: 'Skip', callback_data: `${CALLBACK_PREFIX}k:${formIdStr}:${stepIndex}` });
  }
  if (navRow.length > 0) rows.push(navRow);

  rows.push([
    { text: '↻ Restart', callback_data: `${CALLBACK_PREFIX}r:${formIdStr}` },
    { text: '✕ Cancel', callback_data: `${CALLBACK_PREFIX}c:${formIdStr}` },
  ]);

  return { inline_keyboard: rows };
};

const formatSummaryMessage = (form, answersObj = {}) => {
  const fields = getOrderedFields(form);
  const lines = [
    `📋 Review Your Submission — ${form.title}`,
    '',
  ];
  fields.forEach((field, idx) => {
    const entry = answersObj?.[field.id];
    const display = entry ? (entry.displayValue || entry.value || '—') : '—';
    lines.push(`${idx + 1}. ${field.label}: ${Array.isArray(display) ? display.join(', ') : display}`);
  });
  lines.push('', 'Please confirm to submit your response.');
  return lines.join('\n');
};

const buildSummaryKeyboard = (form) => {
  const formIdStr = String(form._id);
  const fields = getOrderedFields(form);
  const lastStep = Math.max(0, fields.length - 1);
  return {
    inline_keyboard: [
      [{ text: '✓ Confirm & Submit', callback_data: `${CALLBACK_PREFIX}x:${formIdStr}` }],
      [
        { text: '⬅ Back', callback_data: `${CALLBACK_PREFIX}b:${formIdStr}:${lastStep + 1}` },
        { text: '↻ Restart', callback_data: `${CALLBACK_PREFIX}r:${formIdStr}` },
        { text: '✕ Cancel', callback_data: `${CALLBACK_PREFIX}c:${formIdStr}` },
      ],
    ],
  };
};

async function findPublishedFormsForBot(orgId, tgAccountId) {
  return FormBotForm.find({
    organization: orgId,
    status: 'published',
    $or: [{ telegramAccount: null }, { telegramAccount: tgAccountId }],
  }).sort({ updatedAt: -1 });
}

async function mirrorFormBotDmToInbox({
  tgAccount,
  chatId,
  tgUser = {},
  content,
  sentMsg = null,
  formId = null,
  role = 'assistant',
  messageId = null,
}) {
  if (!tgAccount?.organization || !tgAccount?.user || !chatId || !content) return;
  try {
    const Conversation = require('../../../models/Conversation');
    const { emitToUser } = require('../../../utils/socket');

    const cleanChatId = String(chatId);
    const displayName = [tgUser?.firstName, tgUser?.username ? `(@${tgUser.username})` : ''].filter(Boolean).join(' ').trim();

    let conversation = await Conversation.findOne({
      organization: tgAccount.organization,
      platform: 'telegram',
      customerTgId: cleanChatId,
    }).sort({ createdAt: -1 });

    if (!conversation) {
      // Do NOT attach an agent reference so Form Bot stays isolated from AI Bot Management
      conversation = await Conversation.create({
        user: tgAccount.user,
        organization: tgAccount.organization,
        telegramAccount: tgAccount._id,
        platform: 'telegram',
        customerTgId: cleanChatId,
        customerName: displayName || cleanChatId,
        customerUsername: tgUser?.username || '',
        status: 'active',
        lastMessageAt: new Date(),
      });
    }

    const rawMsgId = messageId ?? sentMsg?.result?.message_id ?? null;
    const msgId = rawMsgId !== null && rawMsgId !== undefined
      ? `tg:${tgAccount._id}:${cleanChatId}:${rawMsgId}`
      : undefined;

    await conversation.addMessage({
      role: role === 'user' ? 'user' : 'assistant',
      content: String(content),
      waMessageId: msgId,
      type: 'text',
      status: role === 'user' ? 'delivered' : 'sent',
      media: {
        source: 'telegram_form_bot',
        formId: formId ? String(formId) : undefined,
      },
      tokens: 0,
      timestamp: new Date(),
    });

    const recentMessages = await conversation.getRecentMessages();
    emitToUser(
      tgAccount.user.toString(),
      'conversation_updated',
      {
        conversationId: conversation._id,
        messages: recentMessages,
        platform: 'telegram',
        status: conversation.status,
        lastMessageAt: conversation.lastMessageAt,
        customerTgId: cleanChatId,
        customerName: conversation.customerName,
      },
      tgAccount.organization?.toString()
    );
  } catch (err) {
    // Non-blocking: Form Bot flow must succeed even if Inbox mirror fails
  }
}

async function sendPrompt({ client, chatId, form, session, tgUser, tgAccount = null, errorText = '', editMessageId = null }) {
  const fields = getOrderedFields(form);
  if (fields.length === 0) {
    await client.sendMessage(chatId, 'This form does not have any questions configured yet.');
    return null;
  }

  const stepIndex = Math.min(Math.max(0, session.currentStepIndex || 0), fields.length - 1);
  const field = fields[stepIndex];
  const text = formatFieldPrompt(form, field, stepIndex, fields.length, errorText);
  const replyMarkup = buildFieldKeyboard(form, field, stepIndex, session, tgUser);

  if (editMessageId) {
    const edited = await client.editMessageText(chatId, editMessageId, text, { reply_markup: replyMarkup });
    if (edited) return edited;
  }

  const sent = await client.sendMessage(chatId, text, { reply_markup: replyMarkup });
  const msgId = sent?.result?.message_id || null;
  if (msgId && session) {
    session.lastMessageId = msgId;
  }
  await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: text, sentMsg: sent, formId: form._id });
  return sent;
}

async function sendSummary({ client, chatId, form, session, tgAccount = null, tgUser = {}, editMessageId = null }) {
  const text = formatSummaryMessage(form, session.answers || {});
  const replyMarkup = buildSummaryKeyboard(form);

  if (editMessageId) {
    const edited = await client.editMessageText(chatId, editMessageId, text, { reply_markup: replyMarkup });
    if (edited) return edited;
  }
  const sent = await client.sendMessage(chatId, text, { reply_markup: replyMarkup });
  if (sent?.result?.message_id && session) {
    session.lastMessageId = sent.result.message_id;
  }
  await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: text, sentMsg: sent, formId: form._id });
  return sent;
}

async function finalizeSubmission({ client, config, form, session, tgAccount, chatId, tgUser }) {
  const fields = getOrderedFields(form);
  const answersList = fields.map((field) => {
    const saved = session.answers?.[field.id];
    const value = saved ? saved.value : field.type === 'multiple_choice' ? [] : '';
    const displayValue = saved ? saved.displayValue : '—';
    return {
      fieldId: field.id,
      key: field.key,
      label: field.label,
      type: field.type,
      value,
      displayValue,
    };
  });

  const answersMap = {};
  for (const ans of answersList) {
    answersMap[ans.key] = ans.displayValue;
  }

  const submission = await FormBotSubmission.create({
    organization: tgAccount.organization,
    formId: form._id,
    formTitle: form.title,
    telegramAccount: tgAccount._id,
    chatId: String(chatId),
    telegramUserId: String(tgUser.id),
    telegramUsername: String(tgUser.username || ''),
    telegramFirstName: String(tgUser.firstName || ''),
    answers: answersList,
    answersMap,
    status: 'new',
    submittedAt: new Date(),
  });

  await FormBotForm.updateOne({ _id: form._id }, { $inc: { submissionCount: 1 } });

  session.status = 'completed';
  session.completedAt = new Date();
  session.multiSelectDraft = [];
  session.expiresAt = new Date(Date.now() + 5 * 60 * 1000);
  await session.save();

  await logFormBotActivity({
    organization: tgAccount.organization,
    telegramAccount: tgAccount._id,
    formId: form._id,
    submissionId: submission._id,
    telegramUserId: tgUser.id,
    telegramUsername: tgUser.username,
    action: 'submission_created',
    message: `New submission received for "${form.title}"`,
    metadata: { fieldCount: answersList.length },
  });

  const confirmText =
    String(form.confirmationMessage ?? '').trim() || 'Thank you! Your submission has been received.';
  const sentConfirm = await client.sendMessage(chatId, confirmText, {
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: 'Submit another response',
            callback_data: `${CALLBACK_PREFIX}s:${String(form._id)}`,
          },
        ],
      ],
    },
  });
  await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: confirmText, sentMsg: sentConfirm, formId: form._id });

  // Optional admin notification chat (warn only on failure so user submission flow stays clean)
  if (config?.notifyChatId && String(config.notifyChatId) !== String(chatId)) {
    const summaryLines = [
      `📥 New Form Submission: ${form.title}`,
      `From: ${tgUser.firstName || ''}${tgUser.username ? ` (@${tgUser.username})` : ''} [${tgUser.id}]`,
      '',
      ...answersList.map((a) => `• ${a.label}: ${a.displayValue}`),
    ];
    await client.sendMessage(config.notifyChatId, summaryLines.join('\n'), { __optional: true }).catch(() => {});
  }

  return submission;
}

async function advanceAfterValidAnswer({ client, config, form, session, tgAccount, chatId, tgUser, field, result, editMessageId = null }) {
  const answers = { ...(session.answers || {}) };
  answers[field.id] = {
    key: field.key,
    label: field.label,
    type: field.type,
    value: result.value,
    displayValue: result.displayValue,
  };
  session.answers = answers;
  session.markModified('answers');
  session.multiSelectDraft = [];
  session.expiresAt = buildExpiryDate(config);

  const fields = getOrderedFields(form);
  const nextIndex = (session.currentStepIndex || 0) + 1;

  if (nextIndex < fields.length) {
    session.currentStepIndex = nextIndex;
    session.status = 'collecting';
    await session.save();
    await sendPrompt({ client, chatId, form, session, tgUser, tgAccount, editMessageId });
    return;
  }

  if (form.showSummaryBeforeSubmit !== false) {
    session.currentStepIndex = fields.length;
    session.status = 'confirming';
    await session.save();
    await sendSummary({ client, chatId, form, session, tgAccount, tgUser, editMessageId });
    return;
  }

  await finalizeSubmission({ client, config, form, session, tgAccount, chatId, tgUser });
}

async function startFormSession({ client, config, form, tgAccount, chatId, tgUser, isRestart = false }) {
  if (!form || form.status !== 'published') {
    await client.sendMessage(chatId, 'This form is currently unavailable.');
    return;
  }

  const allowMultiple = form.allowMultipleSubmissions !== false && config?.allowMultipleSubmissions !== false;
  if (!allowMultiple && !isRestart) {
    const existingSub = await FormBotSubmission.exists({
      organization: tgAccount.organization,
      formId: form._id,
      telegramUserId: String(tgUser.id),
    });
    if (existingSub) {
      await client.sendMessage(chatId, `You have already submitted "${form.title}". Multiple submissions are disabled for this form.`);
      return;
    }
  }

  const fields = getOrderedFields(form);
  if (fields.length === 0) {
    await client.sendMessage(chatId, `"${form.title}" does not have any questions yet.`);
    return;
  }

  const session = await FormBotSession.findOneAndUpdate(
    {
      organization: tgAccount.organization,
      telegramAccount: tgAccount._id,
      telegramUserId: String(tgUser.id),
      formId: form._id,
    },
    {
      $set: {
        chatId: String(chatId),
        telegramUsername: String(tgUser.username || ''),
        telegramFirstName: String(tgUser.firstName || ''),
        currentStepIndex: 0,
        status: 'collecting',
        answers: {},
        multiSelectDraft: [],
        startedAt: new Date(),
        completedAt: null,
        expiresAt: buildExpiryDate(config),
      },
    },
    { upsert: true, new: true }
  );

  await logFormBotActivity({
    organization: tgAccount.organization,
    telegramAccount: tgAccount._id,
    formId: form._id,
    telegramUserId: tgUser.id,
    telegramUsername: tgUser.username,
    action: isRestart ? 'session_restarted' : 'session_started',
    message: isRestart
      ? `User restarted form "${form.title}"`
      : `User started form "${form.title}"`,
  });

  const intro = isRestart
    ? (String(config?.restartMessage ?? '').trim() || 'Restarting the form from the first question.')
    : (
        String(form.welcomeMessage ?? '').trim() ||
        String(config?.welcomeMessage ?? '').trim() ||
        'Welcome! Please answer the questions below.'
      );
  const sentIntro = await client.sendMessage(chatId, intro);
  await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: intro, sentMsg: sentIntro, formId: form._id });
  await sendPrompt({ client, chatId, form, session, tgUser, tgAccount });
}

async function handleCallbackQuery({ payload, tgAccount, config }) {
  const cq = payload.callback_query;
  const data = String(cq?.data || '');
  if (!data.startsWith(CALLBACK_PREFIX)) {
    return { handled: false };
  }

  const client = new FormBotTelegramClient(tgAccount.botToken);
  const chatId = cq?.message?.chat?.id;
  const msgId = cq?.message?.message_id;
  const tgUser = {
    id: String(cq?.from?.id || ''),
    username: cq?.from?.username || '',
    firstName: [cq?.from?.first_name, cq?.from?.last_name].filter(Boolean).join(' '),
  };

  await client.answerCallbackQuery(cq.id);

  if (!chatId || !tgUser.id) return { handled: true };

  const parts = data.slice(CALLBACK_PREFIX.length).split(':');
  const action = parts[0];
  const formId = parts[1];

  const form = await FormBotForm.findOne({
    _id: formId,
    organization: tgAccount.organization,
  }).catch(() => null);

  if (!form) {
    await client.sendMessage(chatId, 'This form could not be found or is no longer active.');
    return { handled: true };
  }

  if (action === 's') {
    await startFormSession({ client, config, form, tgAccount, chatId, tgUser, isRestart: false });
    return { handled: true };
  }

  if (action === 'r') {
    await startFormSession({ client, config, form, tgAccount, chatId, tgUser, isRestart: true });
    return { handled: true };
  }

  const session = await FormBotSession.findOne({
    organization: tgAccount.organization,
    telegramAccount: tgAccount._id,
    telegramUserId: tgUser.id,
    formId: form._id,
  });

  if (action === 'c') {
    if (session && session.status !== 'completed') {
      session.status = 'cancelled';
      session.multiSelectDraft = [];
      session.expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      await session.save();
      await logFormBotActivity({
        organization: tgAccount.organization,
        telegramAccount: tgAccount._id,
        formId: form._id,
        telegramUserId: tgUser.id,
        telegramUsername: tgUser.username,
        action: 'session_cancelled',
        message: `User cancelled form "${form.title}"`,
      });
    }
    const cancelCbText =
      String(config?.cancelMessage ?? '').trim() || 'Form cancelled. Send your form command anytime to start again.';
    const sentCbCancel = await client.sendMessage(chatId, cancelCbText);
    await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: cancelCbText, sentMsg: sentCbCancel, formId: form._id });
    return { handled: true };
  }

  if (!session || (session.status !== 'collecting' && session.status !== 'confirming')) {
    await client.sendMessage(chatId, 'This form session has expired. Tap below to start again.', {
      reply_markup: buildFormPickerKeyboard([form]),
    });
    return { handled: true };
  }

  // Deduplicate exact update_id on session
  const updateId = payload.update_id ? String(payload.update_id) : '';
  if (updateId && session.lastUpdateId === updateId) {
    return { handled: true, duplicate: true };
  }
  if (updateId) session.lastUpdateId = updateId;

  const fields = getOrderedFields(form);

  if (action === 'x') {
    await finalizeSubmission({ client, config, form, session, tgAccount, chatId, tgUser });
    return { handled: true };
  }

  if (action === 'b') {
    const requestedStep = Number(parts[2]);
    const target = Number.isFinite(requestedStep)
      ? Math.max(0, Math.min(fields.length - 1, requestedStep - 1))
      : Math.max(0, (session.currentStepIndex || 0) - 1);
    session.currentStepIndex = target;
    session.status = 'collecting';
    session.multiSelectDraft = Array.isArray(session.answers?.[fields[target]?.id]?.value)
      ? [...session.answers[fields[target].id].value]
      : [];
    session.expiresAt = buildExpiryDate(config);
    await session.save();
    await sendPrompt({ client, chatId, form, session, tgUser, editMessageId: msgId });
    return { handled: true };
  }

  const stepIndex = Number(parts[2]);
  if (!Number.isFinite(stepIndex) || stepIndex !== session.currentStepIndex || session.status !== 'collecting') {
    await sendPrompt({ client, chatId, form, session, tgUser, tgAccount });
    return { handled: true };
  }

  const field = fields[stepIndex];
  if (!field) return { handled: true };

  if (action === 'k' && !field.required) {
    await advanceAfterValidAnswer({
      client, config, form, session, tgAccount, chatId, tgUser, field,
      result: { value: '', displayValue: '—' },
      editMessageId: msgId,
    });
    return { handled: true };
  }

  if (action === 'o') {
    const optIdx = Number(parts[3]);
    const option = (field.options || [])[optIdx];
    if (!option) return { handled: true };
    const result = validateFieldResponse(field, option.value);
    if (!result.valid) {
      await sendPrompt({ client, chatId, form, session, tgUser, errorText: result.error, editMessageId: msgId });
      return { handled: true };
    }
    await advanceAfterValidAnswer({ client, config, form, session, tgAccount, chatId, tgUser, field, result, editMessageId: msgId });
    return { handled: true };
  }

  if (action === 'y') {
    const val = parts[3] === '1' ? 'Yes' : 'No';
    const result = validateFieldResponse(field, val);
    await advanceAfterValidAnswer({ client, config, form, session, tgAccount, chatId, tgUser, field, result, editMessageId: msgId });
    return { handled: true };
  }

  if (action === 'm') {
    const optIdx = Number(parts[3]);
    const option = (field.options || [])[optIdx];
    if (!option) return { handled: true };
    const draft = new Set(Array.isArray(session.multiSelectDraft) ? session.multiSelectDraft : []);
    if (draft.has(option.value)) draft.delete(option.value);
    else draft.add(option.value);
    session.multiSelectDraft = Array.from(draft);
    session.expiresAt = buildExpiryDate(config);
    await session.save();
    await sendPrompt({ client, chatId, form, session, tgUser, editMessageId: msgId });
    return { handled: true };
  }

  if (action === 'd') {
    const result = validateFieldResponse(field, session.multiSelectDraft || []);
    if (!result.valid) {
      await sendPrompt({ client, chatId, form, session, tgUser, errorText: result.error, editMessageId: msgId });
      return { handled: true };
    }
    await advanceAfterValidAnswer({ client, config, form, session, tgAccount, chatId, tgUser, field, result, editMessageId: msgId });
    return { handled: true };
  }

  if (action === 'u' && tgUser.username) {
    const result = validateFieldResponse(field, `@${tgUser.username}`);
    if (result.valid) {
      await advanceAfterValidAnswer({ client, config, form, session, tgAccount, chatId, tgUser, field, result, editMessageId: msgId });
    } else {
      await sendPrompt({ client, chatId, form, session, tgUser, errorText: result.error, editMessageId: msgId });
    }
    return { handled: true };
  }

  if (action === 'a' && tgUser.id) {
    const result = validateFieldResponse(field, tgUser.id);
    if (result.valid) {
      await advanceAfterValidAnswer({ client, config, form, session, tgAccount, chatId, tgUser, field, result, editMessageId: msgId });
    } else {
      await sendPrompt({ client, chatId, form, session, tgUser, errorText: result.error, editMessageId: msgId });
    }
    return { handled: true };
  }

  return { handled: true };
}

async function handleTextMessage({ payload, tgAccount, config }) {
  const msg = payload.message;
  if (!msg || !msg.chat?.id || !(msg.from?.id || msg.chat?.id)) return { handled: false };

  const chatId = msg.chat.id;
  const from = msg.from || msg.chat;
  const tgUser = {
    id: String(from.id),
    username: from.username || '',
    firstName: [from.first_name, from.last_name].filter(Boolean).join(' '),
  };
  const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
  const contactPhone = msg.contact?.phone_number ? String(msg.contact.phone_number) : '';
  const effectiveInput = rawText || contactPhone;
  const formOnlyActive = Boolean(config?.formOnlyMode) && isBotEligible(config, tgAccount);

  if (!effectiveInput) {
    if (formOnlyActive) {
      return { handled: true, suppressedByFormOnly: true };
    }
    return { handled: false };
  }

  const client = new FormBotTelegramClient(tgAccount.botToken);
  const parts = rawText.split(/\s+/);
  // Strip optional @BotUsername suffix (e.g. /forms@MyBot -> /forms)
  const rawCmdPart = rawText.startsWith('/') ? parts[0].split('@')[0] : '';
  const cmdToken = rawCmdPart ? normalizeCommand(rawCmdPart) : '';
  const cmdArg = parts.length > 1 ? parts.slice(1).join(' ').trim() : '';
  const configuredEntry = normalizeCommand(config?.entryCommand || '/forms');

  // Support unambiguous Telegram deep-links: https://t.me/<bot>?start=form_<slug>
  if (cmdToken === '/start' && /^form_[a-z0-9-]+$/i.test(cmdArg)) {
    const slug = cmdArg.slice(5).toLowerCase();
    const deepLinkForm = await FormBotForm.findOne({
      organization: tgAccount.organization,
      status: 'published',
      slug,
      $or: [{ telegramAccount: null }, { telegramAccount: tgAccount._id }],
    });
    if (deepLinkForm) {
      await mirrorFormBotDmToInbox({
        tgAccount, chatId, tgUser, content: effectiveInput, role: 'user', messageId: msg.message_id, formId: deepLinkForm._id,
      });
      await startFormSession({ client, config, form: deepLinkForm, tgAccount, chatId, tgUser });
      return { handled: true };
    }
  }

  // Check if message matches Form Bot entry command, /start (in Form-Only Mode), or a published form's trigger command
  if (cmdToken) {
    const isStartCmd = cmdToken === '/start';
    const isEntryCmd =
      cmdToken === configuredEntry ||
      cmdToken === '/form' ||
      cmdToken === '/forms' ||
      (formOnlyActive && isStartCmd);

    if (!isBotEligible(config, tgAccount)) {
      if (isEntryCmd) {
        await logFormBotActivity({
          organization: tgAccount.organization,
          telegramAccount: tgAccount._id,
          telegramUserId: tgUser.id,
          telegramUsername: tgUser.username,
          action: 'form_bot_disabled_ignored',
          message: `Ignored "${cmdToken}" because Form Bot is disabled or linked to another bot`,
        });
      }
    } else {
      if (isEntryCmd) {
        await mirrorFormBotDmToInbox({
          tgAccount, chatId, tgUser, content: effectiveInput, role: 'user', messageId: msg.message_id,
        });

        // In Form-Only Mode on /start, prefer defaultFormId if configured & published
        if (formOnlyActive && isStartCmd && config?.defaultFormId) {
          const defaultForm = await FormBotForm.findOne({
            _id: config.defaultFormId,
            organization: tgAccount.organization,
            status: 'published',
            $or: [{ telegramAccount: null }, { telegramAccount: tgAccount._id }],
          });
          if (defaultForm) {
            await startFormSession({ client, config, form: defaultForm, tgAccount, chatId, tgUser });
            return { handled: true };
          }
        }

        const forms = await findPublishedFormsForBot(tgAccount.organization, tgAccount._id);
        if (forms.length === 0) {
          const emptyText = 'No forms are published yet. Please check back later.';
          const sentEmpty = await client.sendMessage(chatId, emptyText);
          await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: emptyText, sentMsg: sentEmpty });
          return { handled: true };
        }
        if (forms.length === 1) {
          await startFormSession({ client, config, form: forms[0], tgAccount, chatId, tgUser });
          return { handled: true };
        }
        const pickerText =
          String(config?.welcomeMessage ?? '').trim() || 'Welcome! Please choose a form below to get started.';
        const sentPicker = await client.sendMessage(
          chatId,
          pickerText,
          { reply_markup: buildFormPickerKeyboard(forms) }
        );
        await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: pickerText, sentMsg: sentPicker });
        return { handled: true };
      }

      const matchingForm = await FormBotForm.findOne({
        organization: tgAccount.organization,
        status: 'published',
        triggerCommand: cmdToken,
        $or: [{ telegramAccount: null }, { telegramAccount: tgAccount._id }],
      });
      if (matchingForm) {
        await mirrorFormBotDmToInbox({
          tgAccount, chatId, tgUser, content: effectiveInput, role: 'user', messageId: msg.message_id, formId: matchingForm._id,
        });
        await startFormSession({ client, config, form: matchingForm, tgAccount, chatId, tgUser });
        return { handled: true };
      }
    }
  }

  // Otherwise check if this user has an active collecting/confirming Form Bot session
  const activeSession = await FormBotSession.findOne({
    organization: tgAccount.organization,
    telegramAccount: tgAccount._id,
    telegramUserId: tgUser.id,
    status: { $in: ['collecting', 'confirming'] },
    expiresAt: { $gt: new Date() },
  }).sort({ updatedAt: -1 });

  if (!activeSession) {
    if (formOnlyActive) {
      // Form-Only Mode: mirror the user's message to Inbox without triggering AI / auto-replies
      await mirrorFormBotDmToInbox({
        tgAccount, chatId, tgUser, content: effectiveInput, role: 'user', messageId: msg.message_id,
      });
      return { handled: true, suppressedByFormOnly: true };
    }
    // NOT a Form Bot message — hand back to existing Bot Management untouched!
    return { handled: false };
  }

  // Mirror inbound user response into Inbox for active Form Bot session
  await mirrorFormBotDmToInbox({
    tgAccount, chatId, tgUser, content: effectiveInput, role: 'user', messageId: msg.message_id, formId: activeSession.formId,
  });

  // Prevent duplicate webhook processing
  const updateId = payload.update_id ? String(payload.update_id) : '';
  if (updateId && activeSession.lastUpdateId === updateId) {
    return { handled: true, duplicate: true };
  }
  if (updateId) activeSession.lastUpdateId = updateId;

  const form = await FormBotForm.findOne({
    _id: activeSession.formId,
    organization: tgAccount.organization,
  });

  if (!form || form.status !== 'published') {
    activeSession.status = 'cancelled';
    await activeSession.save();
    return { handled: false };
  }

  const lower = rawText.toLowerCase();
  if (lower === '/cancel' || lower === 'cancel') {
    activeSession.status = 'cancelled';
    activeSession.multiSelectDraft = [];
    await activeSession.save();
    const cancelText = String(config?.cancelMessage ?? '').trim() || 'Form cancelled.';
    const sentCancel = await client.sendMessage(chatId, cancelText);
    await mirrorFormBotDmToInbox({ tgAccount, chatId, tgUser, content: cancelText, sentMsg: sentCancel, formId: form._id });
    return { handled: true };
  }
  if (lower === '/restart' || lower === 'restart') {
    await startFormSession({ client, config, form, tgAccount, chatId, tgUser, isRestart: true });
    return { handled: true };
  }
  if (lower === '/back' || lower === 'back') {
    const fields = getOrderedFields(form);
    const target = Math.max(0, Math.min(fields.length - 1, (activeSession.currentStepIndex || 0) - 1));
    activeSession.currentStepIndex = target;
    activeSession.status = 'collecting';
    activeSession.expiresAt = buildExpiryDate(config);
    await activeSession.save();
    await sendPrompt({ client, chatId, form, session: activeSession, tgUser, tgAccount });
    return { handled: true };
  }

  if (activeSession.status === 'confirming') {
    if (['confirm', 'yes', 'submit'].includes(lower)) {
      await finalizeSubmission({ client, config, form, session: activeSession, tgAccount, chatId, tgUser });
      return { handled: true };
    }
    await sendSummary({ client, chatId, form, session: activeSession, tgAccount, tgUser });
    return { handled: true };
  }

  const fields = getOrderedFields(form);
  const field = fields[activeSession.currentStepIndex || 0];
  if (!field) {
    return { handled: false };
  }

  const result = validateFieldResponse(field, effectiveInput);
  if (!result.valid) {
    await logFormBotActivity({
      organization: tgAccount.organization,
      telegramAccount: tgAccount._id,
      formId: form._id,
      telegramUserId: tgUser.id,
      telegramUsername: tgUser.username,
      action: 'validation_failed',
      message: `Validation failed on "${field.label}" in "${form.title}"`,
    });
    await sendPrompt({
      client,
      chatId,
      form,
      session: activeSession,
      tgUser,
      tgAccount,
      errorText: result.error || config?.fallbackInvalidMessage || 'Invalid response.',
    });
    await activeSession.save();
    return { handled: true };
  }

  await advanceAfterValidAnswer({
    client,
    config,
    form,
    session: activeSession,
    tgAccount,
    chatId,
    tgUser,
    field,
    result,
  });
  return { handled: true };
}

module.exports = {
  handleCallbackQuery,
  handleTextMessage,
  startFormSession,
  findPublishedFormsForBot,
  formatFieldPrompt,
  formatSummaryMessage,
};
