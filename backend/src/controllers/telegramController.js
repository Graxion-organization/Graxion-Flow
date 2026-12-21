const TelegramAccount = require('../models/TelegramAccount');
const AppError = require('../utils/AppError');
const TelegramService = require('../services/telegramService');
const logger = require('../utils/logger');

function resolveWebhookBaseUrl(req) {
  const candidates = [
    process.env.BACKEND_URL,
    process.env.BASE_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.API_URL,
  ];
  for (const raw of candidates) {
    const cleaned = String(raw || '').trim().replace(/\/+$/, '');
    if (cleaned && /^https?:\/\//i.test(cleaned)) {
      return cleaned;
    }
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto || req.protocol || 'https';
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = forwardedHost || req.get('host');
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function buildWebhookUrl(req, botUsername) {
  const baseUrl = resolveWebhookBaseUrl(req);
  return `${baseUrl}/api/telegram/webhook/${encodeURIComponent(botUsername)}`;
}

exports.connectAccount = async (req, res, next) => {
  try {
    const { botToken, defaultChatId } = req.body;
    if (!botToken) return next(new AppError('Bot Token is required', 400));

    // Verify token with Telegram API
    const tgService = new TelegramService(botToken);
    const botInfo = await tgService.getMe();
    
    if (!botInfo.ok) {
      return next(new AppError('Invalid Bot Token', 400));
    }

    const { username, first_name, id } = botInfo.result;

    let botPhotoUrl = '';
    try {
      const photos = await tgService.getUserProfilePhotos(id);
      if (photos.ok && photos.result.total_count > 0) {
        const fileId = photos.result.photos[0][0].file_id;
        const fileRes = await tgService.getFile(fileId);
        if (fileRes.ok) {
          botPhotoUrl = `https://api.telegram.org/file/bot${botToken}/${fileRes.result.file_path}`;
        }
      }
    } catch (err) {
      logger.error('Could not fetch bot photo', err.message);
    }

    // Set Webhook with normalized backend URL and callback_query updates enabled
    const webhookUrl = buildWebhookUrl(req, username);
    logger.info('[TELEGRAM_SET_WEBHOOK] Registering Telegram webhook', {
      botUsername: username,
      webhookUrl,
    });
    await tgService.setWebhook(webhookUrl);

    let account = await TelegramAccount.findOne({ botUsername: username });
    if (account) {
      if (account.organization.toString() !== req.organization._id.toString()) {
        return next(new AppError('This bot is already registered to another organization', 403));
      }
      account.botToken = botToken;
      account.botName = first_name;
      if (botPhotoUrl) account.botPhotoUrl = botPhotoUrl;
      account.defaultChatId = defaultChatId || account.defaultChatId || '';
      account.status = 'connected';
      account.isActive = true;
      account.errorMessage = '';
      await account.save();
    } else {
      account = await TelegramAccount.create({
        user: req.user._id,
        organization: req.organization._id,
        botToken,
        botUsername: username,
        botName: first_name,
        botPhotoUrl,
        defaultChatId: defaultChatId || '',
        status: 'connected',
        isActive: true,
      });
    }

    const safeAccount = account.toObject();
    delete safeAccount.botToken;

    res.status(200).json({
      status: 'success',
      data: { account: safeAccount, webhookUrl },
    });
  } catch (err) {
    next(err);
  }
};

exports.getAccounts = async (req, res, next) => {
  try {
    const accounts = await TelegramAccount.find({ organization: req.organization._id });
    res.status(200).json({ status: 'success', data: { accounts } });
  } catch (err) {
    next(err);
  }
};

exports.getWebhookStatus = async (req, res, next) => {
  try {
    const account = await TelegramAccount.findOne({
      _id: req.params.id,
      organization: req.organization._id,
    }).select('+botToken');
    if (!account) return next(new AppError('Account not found', 404));

    const tgService = new TelegramService(account.botToken);
    const infoRes = await tgService.getWebhookInfo();
    const info = infoRes?.result || {};
    const expectedUrl = buildWebhookUrl(req, account.botUsername);
    const registeredUrl = info.url || '';
    const allowedUpdates = Array.isArray(info.allowed_updates) ? info.allowed_updates : [];
    const hasRequiredUpdates =
      allowedUpdates.length === 0 ||
      (allowedUpdates.includes('message') && allowedUpdates.includes('callback_query'));

    res.status(200).json({
      status: 'success',
      data: {
        botUsername: account.botUsername,
        registeredUrl,
        expectedUrl,
        matches: registeredUrl.toLowerCase() === expectedUrl.toLowerCase(),
        pendingUpdateCount: Number(info.pending_update_count || 0),
        lastErrorDate: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
        lastErrorMessage: info.last_error_message || null,
        allowedUpdates,
        hasRequiredUpdates,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.syncWebhook = async (req, res, next) => {
  try {
    const account = await TelegramAccount.findOne({
      _id: req.params.id,
      organization: req.organization._id,
    }).select('+botToken');
    if (!account) return next(new AppError('Account not found', 404));

    const tgService = new TelegramService(account.botToken);
    const expectedUrl = buildWebhookUrl(req, account.botUsername);
    await tgService.setWebhook(expectedUrl, {
      allowed_updates: ['message', 'edited_message', 'callback_query'],
      drop_pending_updates: false,
    });

    account.status = 'connected';
    account.isActive = true;
    account.errorMessage = '';
    await account.save();

    const infoRes = await tgService.getWebhookInfo();
    const info = infoRes?.result || {};

    logger.info('[TELEGRAM_WEBHOOK_SYNCED] Re-registered Telegram webhook', {
      botUsername: account.botUsername,
      expectedUrl,
      pendingUpdateCount: Number(info.pending_update_count || 0),
    });

    res.status(200).json({
      status: 'success',
      message: 'Webhook synced successfully',
      data: {
        botUsername: account.botUsername,
        registeredUrl: info.url || expectedUrl,
        expectedUrl,
        matches: (info.url || '').toLowerCase() === expectedUrl.toLowerCase(),
        pendingUpdateCount: Number(info.pending_update_count || 0),
        lastErrorDate: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
        lastErrorMessage: info.last_error_message || null,
        allowedUpdates: Array.isArray(info.allowed_updates) ? info.allowed_updates : [],
        hasRequiredUpdates: true,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.disconnectAccount = async (req, res, next) => {
  try {
    const account = await TelegramAccount.findOne({ _id: req.params.id, organization: req.organization._id }).select('+botToken');
    if (!account) return next(new AppError('Account not found', 404));

    // Remove webhook
    try {
      const tgService = new TelegramService(account.botToken);
      await tgService.setWebhook('');
    } catch (e) {
      // Ignore if it fails
    }

    await TelegramAccount.findByIdAndDelete(req.params.id);
    res.status(200).json({ status: 'success', message: 'Account disconnected' });
  } catch (err) {
    next(err);
  }
};
