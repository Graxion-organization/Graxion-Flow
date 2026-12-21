const TelegramAccount = require('../models/TelegramAccount');
const AppError = require('../utils/AppError');
const TelegramService = require('../services/telegramService');
const logger = require('../utils/logger');

const WebhookLog = require('../models/WebhookLog');

function getHostname(urlStr) {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isFrontendOrLocalHost(host) {
  const clean = String(host || '').toLowerCase().split(':')[0].trim();
  if (!clean) return true;
  if (clean === 'localhost' || clean === '127.0.0.1' || clean === '0.0.0.0') return true;
  if (clean.endsWith('.vercel.app')) return true;
  const frontendHost = getHostname(process.env.FRONTEND_URL);
  if (frontendHost && clean === frontendHost) return true;
  if (clean === 'flow.graxion.in' || clean === 'www.flow.graxion.in') return true;
  return false;
}

function resolveWebhookBaseUrl(req) {
  const candidates = [
    process.env.BACKEND_URL,
    process.env.BASE_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.API_URL,
  ];
  for (const raw of candidates) {
    const cleaned = String(raw || '').trim().replace(/\/+$/, '');
    if (cleaned && /^https?:\/\//i.test(cleaned) && !isFrontendOrLocalHost(getHostname(cleaned))) {
      return cleaned;
    }
  }
  const directHost = String(req?.get?.('host') || '').trim();
  const forwardedHost = String(req?.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
  const chosenHost =
    directHost && !isFrontendOrLocalHost(directHost)
      ? directHost
      : forwardedHost && !isFrontendOrLocalHost(forwardedHost)
        ? forwardedHost
        : directHost || forwardedHost;

  const isLocal = isFrontendOrLocalHost(chosenHost) && /localhost|127\.0\.0\.1/i.test(chosenHost);
  const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = isLocal ? 'http' : (forwardedProto === 'https' || !forwardedProto ? 'https' : req?.protocol || 'https');
  return `${proto}://${chosenHost}`.replace(/\/+$/, '');
}

function resolveEnvWebhookBaseUrl() {
  const candidates = [
    process.env.BACKEND_URL,
    process.env.BASE_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.API_URL,
  ];
  for (const raw of candidates) {
    const cleaned = String(raw || '').trim().replace(/\/+$/, '');
    if (cleaned && /^https?:\/\//i.test(cleaned) && !isFrontendOrLocalHost(getHostname(cleaned))) {
      return cleaned;
    }
  }
  return '';
}

function buildWebhookUrl(req, botUsername) {
  const cleanUser = String(botUsername || '').trim().replace(/^@+/, '');
  const baseUrl = resolveWebhookBaseUrl(req);
  return `${baseUrl}/api/telegram/webhook/${encodeURIComponent(cleanUser)}`;
}

async function getRecentWebhookDiagnostics(botUsername) {
  try {
    const botKey = String(botUsername || '').trim().replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    const filter = { platform: 'telegram' };
    if (botKey) {
      filter.webhookId = new RegExp(`^telegram-${botKey}-`, 'i');
    }
    const [totalRecent, lastLog, lastError] = await Promise.all([
      WebhookLog.countDocuments({
        ...filter,
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      }),
      WebhookLog.findOne(filter).sort({ createdAt: -1 }).select('status eventType createdAt processedAt error rejectionReason').lean(),
      WebhookLog.findOne({ ...filter, status: { $in: ['FAILED', 'DEAD_LETTER'] } })
        .sort({ createdAt: -1 })
        .select('error rejectionReason createdAt')
        .lean(),
    ]);
    return {
      receivedLast24h: totalRecent,
      lastReceivedAt: lastLog?.createdAt || null,
      lastEventType: lastLog?.eventType || null,
      lastStatus: lastLog?.status || null,
      lastProcessingError: lastError?.error || lastError?.rejectionReason || null,
    };
  } catch {
    return null;
  }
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

    const diagnostics = await getRecentWebhookDiagnostics(account.botUsername);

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
        diagnostics,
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

    const diagnostics = await getRecentWebhookDiagnostics(account.botUsername);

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
        diagnostics,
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

exports.syncConnectedTelegramWebhooksOnStartup = async () => {
  const baseUrl = resolveEnvWebhookBaseUrl();
  if (!baseUrl) {
    logger.warn('[TELEGRAM_STARTUP_SYNC] Skipped auto-sync because BACKEND_URL/RENDER_EXTERNAL_URL/API_URL is not configured.');
    return;
  }
  try {
    const accounts = await TelegramAccount.find({ status: 'connected', isActive: true }).select('+botToken');
    for (const acc of accounts) {
      if (!acc?.botToken || !acc?.botUsername) continue;
      const cleanUser = String(acc.botUsername).trim().replace(/^@+/, '');
      const expectedUrl = `${baseUrl}/api/telegram/webhook/${encodeURIComponent(cleanUser)}`;
      try {
        const tgService = new TelegramService(acc.botToken);
        const infoRes = await tgService.getWebhookInfo();
        const info = infoRes?.result || {};
        const allowed = Array.isArray(info.allowed_updates) ? info.allowed_updates : [];
        const hasRequired =
          allowed.length === 0 || (allowed.includes('message') && allowed.includes('callback_query'));
        const matches = String(info.url || '').toLowerCase() === expectedUrl.toLowerCase();
        if (!matches || !hasRequired) {
          await tgService.setWebhook(expectedUrl, {
            allowed_updates: ['message', 'edited_message', 'callback_query'],
            drop_pending_updates: false,
          });
          logger.info('[TELEGRAM_STARTUP_SYNC] Repaired Telegram webhook', {
            botUsername: acc.botUsername,
            previousUrl: info.url || '',
            expectedUrl,
          });
        }
      } catch (botErr) {
        logger.warn(`[TELEGRAM_STARTUP_SYNC] Could not verify webhook for @${acc.botUsername}: ${botErr.message}`);
      }
    }
  } catch (err) {
    logger.warn(`[TELEGRAM_STARTUP_SYNC] Startup webhook verification failed: ${err.message}`);
  }
};
