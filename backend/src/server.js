require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const hpp = require('hpp');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const { validateCsrf } = require('./middleware/csrf');

const connectDB = require('./config/database');
const errorHandler = require('./middleware/errorHandler');
const logger = require('./utils/logger');
const AppError = require('./utils/AppError');
const { DEFAULT_GEMINI_MODEL } = require('./utils/aiModels');
const { getMetaApiVersion } = require('./utils/metaApi');

// Routes
const authRoutes = require('./routes/auth');
const whatsappRoutes = require('./routes/whatsapp');
const agentRoutes = require('./routes/agents');
const conversationRoutes = require('./routes/conversations');
const billingRoutes = require('./routes/billing');
const telegramRoutes = require('./routes/telegramRoutes');
const telegramWebhookRoutes = require('./routes/telegramWebhookRoutes');
const telegramFormBotRoutes = require('./telegram/form-bot/routes/formBotRoutes');
const instagramRoutes = require('./routes/instagramRoutes');
const instagramWebhookRoutes = require('./routes/instagramWebhookRoutes');
const facebookRoutes = require('./routes/facebookRoutes');
const facebookWebhookRoutes = require('./routes/facebookWebhookRoutes');
const linkedinWebhookRoutes = require('./routes/linkedinWebhookRoutes');
const socialHubRoutes = require('./routes/socialHub');
const aiRoutes = require('./routes/ai');
const notificationRoutes = require('./routes/notifications');
const adminRoutes = require('./routes/admin');
const fraudAdminRoutes = require('./routes/fraudAdmin');
const featureFlagsRoutes = require('./routes/featureFlags');
const organizationRoutes = require('./routes/organizationRoutes');
const ecommerceRoutes = require('./routes/ecommerceRoutes');

const contactRoutes = require('./routes/contacts');
const contactGroupRoutes = require('./routes/contactGroups');
const optOutRoutes = require('./routes/optOuts');
const templateRoutes = require('./routes/templates');
const broadcastRoutes = require('./routes/broadcasts');
const campaignRoutes = require('./routes/campaigns');
const keywordRoutes = require('./routes/keywords');
const flowRoutes = require('./routes/flows');
const analyticsRoutes = require('./routes/analytics');
const integrationsRoutes = require('./routes/integrations');
const publicRoutes = require('./routes/public');

const meetingRoutes = require('./routes/meetings');
const sessionRoutes = require('./routes/sessions');
const materialRoutes = require('./routes/materials');
const courseRoutes = require('./routes/courses');
const batchRoutes = require('./routes/batches');
const dealsRoutes = require('./routes/deals');

const { checkMaintenance } = require('./middleware/maintenance');
const { healthMonitor } = require('./middleware/healthMonitor');

const app = express();

// ─── Connect DB ───────────────────────────────────────────
connectDB();

// ─── Initialize Crons ─────────────────────────────────────
require('./cron');

app.set('trust proxy', 1);
// ─── Security & Optimization Middleware ───────────────────
app.use(compression());
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// CORS Configuration
const allowedOrigins = [
  'https://apiflow.graxion.in',
  'https://flow.graxion.in',
  'https://graxion.in',
  'https://api.graxion.in',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
  process.env.FRONTEND_URL,
  process.env.APP_URL
].filter(Boolean);

const globalCors = cors({
  origin: function (origin, callback) {
    // allow requests with no origin (like mobile apps, curl requests)
    if (!origin) return callback(null, true);
    
    // Never permit wildcard origins when credentials (cookies/auth headers) are enabled
    if (origin === '*') {
      return callback(new Error('Wildcard CORS origin is not permitted'), false);
    }
    
    // Strictly parse origin to prevent substring bypasses like evil-localhost.com
    try {
      const parsedOrigin = new URL(origin);
      const isGraxionDomain =
        parsedOrigin.protocol === 'https:' &&
        (parsedOrigin.hostname === 'graxion.in' || parsedOrigin.hostname.endsWith('.graxion.in'));
      const isLocalhost =
        (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') &&
        (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1');

      if (isGraxionDomain || isLocalhost) {
        return callback(null, true);
      }
    } catch {
      // Malformed Origin header — reject below
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    
    console.error(`[CORS REJECTED] Blocked Origin: ${origin}`);
    const msg = `The CORS policy for this site does not allow access from the specified Origin: ${origin}`;
    return callback(new Error(msg), false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Organization-Id',
    'X-CSRF-Token',
    'Accept',
    'Range',
    'x-graxion-proxy-secret',
    'X-Developer-Client-Id',
    'X-Developer-Client-Secret',
    'Idempotency-Key',
    'X-Request-Id'
  ],
  exposedHeaders: ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges'],
});

// Public Web Bot widget routes enforce their own per-widget allowedDomains CORS policy
app.use((req, res, next) => {
  if (req.path.startsWith('/api/widget/')) {
    return next();
  }
  return globalCors(req, res, next);
});

// Rate limiting - global
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 200,
  message: { status: 'error', message: 'Too many requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) =>
    req.originalUrl &&
    (req.originalUrl.includes('/webhook') ||
      req.originalUrl.startsWith('/api/widget/') ||
      req.originalUrl.startsWith('/api/developer/v1') ||
      /^\/api\/conversations\/[a-f0-9]{24}\/media\//i.test(req.originalUrl)),
});

// Stricter limiter for auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { status: 'error', message: 'Too many auth attempts. Please try after 15 minutes.' },
});

// Limiter for admin routes
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { status: 'error', message: 'Too many admin requests. Please try again later.' },
});
 
app.use('/api', globalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/admin', adminLimiter);

const fileUpload = require('express-fileupload');
const os = require('os');

// Body parsers
app.use(express.json({
  limit: '1mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// File upload middleware
app.use(fileUpload({
  useTempFiles: true,
  tempFileDir: os.tmpdir(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
}));

const path = require('path');
// Serve embeddable Web Bot widget script with safe cross-origin policy
app.get('/widget.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.sendFile(path.join(__dirname, '../public/widget.js'));
});
app.get('/graxion-logo.png', (req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.join(__dirname, '../public/graxion-logo.png'));
});
// Serve static files for things like bot-sdk.html
app.use(express.static(path.join(__dirname, '../public')));

app.use(cookieParser()); // Required for reading jwt and csrf cookies
app.use(validateCsrf); // Apply CSRF validation globally

app.use(mongoSanitize()); // NoSQL injection
app.use(require('./middleware/xss')()); // XSS protection
app.use(hpp()); // HTTP Parameter Pollution

// Logging
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Custom request logger for system logs (captures IP and User ID)
app.use((req, res, next) => {
  const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress;
  res.on('finish', () => {
    // Skip noisy logs like health checks
    if (req.originalUrl === '/health') return;
    
    logger.info(`${req.method} ${req.originalUrl} ${res.statusCode}`, {
      ip,
      userId: req.user ? req.user._id.toString() : 'unauthenticated',
      userAgent: req.get('user-agent')
    });
  });
  next();
});

// ─── Root Route ───────────────────────────────────────────
app.get('/', (req, res) => {
  res.status(200).json({
    status: 'ok',
    message: 'Welcome to the WhatsApp AI Agent SaaS API',
    timestamp: new Date().toISOString(),
  });
});

// ─── Health Check ─────────────────────────────────────────
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    environment: process.env.NODE_ENV,
    commit: process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || process.env.COMMIT_SHA || null,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// ─── API Routes ───────────────────────────────────────────
app.use(healthMonitor);
app.use(checkMaintenance);

// URL Rewrite Middleware for Proxy Resilience
// If the proxy or frontend accidentally strips the /api prefix, add it back.
app.use((req, res, next) => {
  const isExcluded =
    req.url === '/' ||
    req.url === '/health' ||
    req.url.startsWith('/widget.js') ||
    req.url.startsWith('/graxion-logo.png') ||
    req.url.startsWith('/youtube-callback') ||
    req.url.startsWith('/socket.io');
  if (!req.url.startsWith('/api') && !isExcluded) {
    req.url = '/api' + req.url;
  }
  next();
});

// Redirect YouTube OAuth callback to frontend (allowlist OAuth params only)
app.get('/youtube-callback', (req, res) => {
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const safeParams = new URLSearchParams();
  for (const key of ['code', 'state', 'error', 'error_description', 'scope']) {
    const val = req.query?.[key];
    if (typeof val === 'string' && val.length <= 2048) {
      safeParams.set(key, val);
    }
  }
  const query = safeParams.toString();
  res.redirect(query ? `${frontendUrl}/youtube-callback?${query}` : `${frontendUrl}/youtube-callback`);
});

const { webhookIpLimiter } = require('./middleware/webhookRateLimit');

app.use('/api/auth', authRoutes);
app.use('/api/whatsapp', webhookIpLimiter, whatsappRoutes); // Includes webhook endpoints
app.use('/api/webhook', webhookIpLimiter, whatsappRoutes); // Universal alias for /api/webhook
app.use('/api/webhooks/whatsapp', webhookIpLimiter, whatsappRoutes); // Alias for common Meta callback typo
app.use('/webhook', webhookIpLimiter, whatsappRoutes); // Universal alias for /webhook
app.use('/api/telegram/webhook', webhookIpLimiter, telegramWebhookRoutes);
app.use('/api/telegram/form-bot', telegramFormBotRoutes);
app.use('/api/telegram', telegramRoutes);
app.use('/api/instagram/webhook', webhookIpLimiter, instagramWebhookRoutes);
app.use('/api/instagram', instagramRoutes);
app.use('/api/facebook/webhook', webhookIpLimiter, facebookWebhookRoutes);
app.use('/api/facebook', facebookRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/billing', billingRoutes);

const superAdminRoutes = require('./routes/superAdminRoutes');
app.use('/api/superadmin', superAdminRoutes);
app.use('/api/youtube', require('./routes/youtubeRoutes'));
app.use('/api/social-hub', socialHubRoutes);
app.use('/api/post-automations', require('./routes/postAutomationRoutes'));
app.use('/api/marketing-copilot', require('./routes/marketingCopilot'));
app.use('/api/ai', aiRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/admin', adminRoutes); // Fallback if proxy/client strips or misses /api
app.use('/api/fraud-admin', fraudAdminRoutes);
app.use('/api/organizations', organizationRoutes);

app.use('/api/contacts', contactRoutes);
app.use('/api/contact-groups', contactGroupRoutes);
app.use('/api/opt-outs', optOutRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/broadcasts', broadcastRoutes);
app.use('/api/campaigns', campaignRoutes);
app.use('/api/keywords', keywordRoutes);
app.use('/api/flows', flowRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/integrations', integrationsRoutes);
app.use('/api/partner', require('./routes/partnerRoutes'));
app.use('/api/public', publicRoutes);
// app.use('/api/prompts', require('./routes/prompts')); // TODO: Route file does not exist yet

app.use('/api/feature-flags', featureFlagsRoutes);

app.use('/api/meetings', meetingRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/batches', batchRoutes);
app.use('/api/deals', dealsRoutes);
app.use('/api/integrations', require('./routes/integrations'));

app.use('/api/webhooks/telegram', webhookIpLimiter, telegramWebhookRoutes);

// Ecommerce Webhooks (public for external services)
app.use('/api/webhooks/ecommerce', webhookIpLimiter, ecommerceRoutes);

app.use('/api/webhooks/linkedin', webhookIpLimiter, linkedinWebhookRoutes);

// Web / E-Commerce Chat Bot Widget (authenticated management + domain-locked public chat)
app.use('/api/widgets', require('./routes/webWidgetRoutes'));
app.use('/api/widget', require('./routes/widgetPublicRoutes'));

// ─── Dedicated Developer Management API (S2S v1) ──────────
const developerV1Routes = require('./developer/routes/v1');
app.use('/api/developer/v1', developerV1Routes);

// ─── 404 Handler ─────────────────────────────────────────
app.all('*', (req, res, next) => {
  next(new AppError(`Route ${req.originalUrl} not found.`, 404));
});

// ─── Global Error Handler ─────────────────────────────────
app.use(errorHandler);

const { initSocket, closeSocket } = require('./utils/socket');
const { startSocialPostScheduler } = require('./services/socialPostScheduler');
const { startDeletionScheduler } = require('./services/dataDeletionService');
const { startInstagramWorker } = require('./jobs/instagramWorker');
const { startCommentDmLiveEngine } = require('./services/commentDmEngine');
const { instagramWebhookWorker, stopInstagramSweeper } = require('./workers/instagramWebhookWorker');
const { instagramWebhookQueue } = require('./queues/instagramQueue');
const { closeWebhookQueue } = require('./queues/webhookQueue');
const mongoose = require('mongoose');
const { redis, isRedisStub } = require('./config/redis');
// ─── Start Server ─────────────────────────────────────────
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  logger.info(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
  logger.info(
    `[CONFIG] AI primary: DeepSeek (${process.env.DEEPSEEK_MODEL || 'deepseek-flash'}) ` +
    `${process.env.DEEPSEEK_API_KEY ? 'configured' : 'MISSING DEEPSEEK_API_KEY'} | ` +
    `Gemini fallback: ${DEFAULT_GEMINI_MODEL} | Meta Graph API: ${getMetaApiVersion()}`
  );
});

// Initialize Socket.io
initSocket(server);
const { getIO } = require('./utils/socket');
const { initializeClassNamespace } = require('./sockets/classNamespace');
const ioInstance = getIO();
if (ioInstance && typeof ioInstance.of === 'function') {
  initializeClassNamespace(ioInstance);
}

startSocialPostScheduler();
startDeletionScheduler();
startInstagramWorker();
startCommentDmLiveEngine();

// Verify and repair Telegram webhooks on startup when public backend URL env var is configured
try {
  const { syncConnectedTelegramWebhooksOnStartup } = require('./controllers/telegramController');
  const tgSyncTimer = setTimeout(() => {
    syncConnectedTelegramWebhooksOnStartup().catch(() => {});
  }, 5000);
  if (typeof tgSyncTimer.unref === 'function') tgSyncTimer.unref();
} catch (err) {
  logger.warn('Telegram startup webhook sync skipped:', err.message);
}

// Initialize BullMQ broadcast worker in inline mode (for single-process hosts like Render)
let inlineBroadcastModule = null;
if (process.env.DISABLE_INLINE_WORKERS !== 'true') {
  try {
    inlineBroadcastModule = require('./workers/broadcastWorker');
    logger.info('BullMQ broadcast worker initialized in inline mode');
  } catch (err) {
    logger.error('Failed to initialize inline broadcast worker:', err.message);
  }
}

// Start Meeting auto-scheduler
const { startAutoScheduler } = require('./services/schedulerService');
startAutoScheduler();

// Zoom Headless Bot Worker removed during Phase 13 cleanup
// require('../workers/zoom-bot/index.js');

const getMemorySnapshot = () => {
  const mem = process.memoryUsage();
  return {
    rssMB: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
    heapUsedMB: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
    heapTotalMB: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
    uptimeSeconds: Math.round(process.uptime()),
  };
};

let isShuttingDown = false;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 15000;

async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info(`[SHUTDOWN] ${signal} received. Starting graceful shutdown...`, {
    service: 'server',
    stage: 'graceful_shutdown_start',
    signal,
    ...getMemorySnapshot(),
  });

  const forceExitTimer = setTimeout(() => {
    logger.warn(`[SHUTDOWN] Forced exit after ${SHUTDOWN_TIMEOUT_MS}ms timeout.`, {
      service: 'server',
      stage: 'graceful_shutdown_timeout',
      signal,
    });
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  if (typeof forceExitTimer.unref === 'function') forceExitTimer.unref();

  try {
    // 1. Stop accepting new HTTP connections
    await new Promise((resolve) => {
      server.close(() => {
        logger.info('[SHUTDOWN] HTTP server closed.');
        resolve();
      });
    });

    // 2. Stop background sweeper timers
    if (typeof stopInstagramSweeper === 'function') {
      stopInstagramSweeper();
    }

    // 3. Close BullMQ workers so active jobs finish cleanly before closing DB/Redis
    await Promise.allSettled([
      typeof closeWebhookQueue === 'function' ? closeWebhookQueue() : Promise.resolve(),
      instagramWebhookWorker?.close?.(),
      instagramWebhookQueue?.close?.(),
      inlineBroadcastModule?.broadcastWorker?.close?.(),
      inlineBroadcastModule?.broadcastQueue?.close?.(),
    ]);
    logger.info('[SHUTDOWN] BullMQ workers and queues closed.');

    // 4. Close Socket.IO server
    await closeSocket();
    logger.info('[SHUTDOWN] Socket.IO server closed.');

    // 5. Close Redis connection
    if (!isRedisStub && redis && typeof redis.quit === 'function') {
      await Promise.race([
        redis.quit().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      logger.info('[SHUTDOWN] Redis connection closed.');
    }

    // 6. Close MongoDB connection
    if (mongoose.connection && mongoose.connection.readyState !== 0) {
      await mongoose.connection.close(false);
      logger.info('[SHUTDOWN] MongoDB connection closed.');
    }

    clearTimeout(forceExitTimer);
    logger.info('[SHUTDOWN] Graceful shutdown completed cleanly.', {
      service: 'server',
      stage: 'graceful_shutdown_complete',
      signal,
    });
    process.exit(0);
  } catch (err) {
    clearTimeout(forceExitTimer);
    logger.error(`[SHUTDOWN] Error during graceful shutdown: ${err.message}`, {
      service: 'server',
      stage: 'graceful_shutdown_error',
      signal,
    });
    process.exit(1);
  }
}

process.on('unhandledRejection', (err) => {
  logger.error('UNHANDLED REJECTION! 💥', err);
  // Do NOT exit the process for a single unhandled promise. A crash here would
  // drop in-flight webhook jobs (Meta already got a 200) and the message would
  // never appear in the inbox. Log it loudly and keep serving.
});

process.on('uncaughtException', (err) => {
  logger.error('UNCAUGHT EXCEPTION! 💥 Shutting down...', err);
  gracefulShutdown('uncaughtException');
});

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = app;
