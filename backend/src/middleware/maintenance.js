const mongoose = require('mongoose');
const SystemSetting = require('../models/SystemSetting');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');
const requestCache = require('../utils/requestCache');

const MAINTENANCE_CACHE_PREFIX = 'sys_setting:';
const MAINTENANCE_CACHE_TTL_MS = 20000;

const getSettingValue = async (key) =>
  requestCache.getOrLoad(
    `${MAINTENANCE_CACHE_PREFIX}${key}`,
    MAINTENANCE_CACHE_TTL_MS,
    async () => {
      const doc = await SystemSetting.findOne({ key }).select('value').lean();
      return doc ? doc.value : null;
    },
    () => true
  );

const invalidateMaintenanceCache = (key) => {
  if (key) {
    requestCache.del(`${MAINTENANCE_CACHE_PREFIX}${key}`);
  } else {
    requestCache.deletePrefix(MAINTENANCE_CACHE_PREFIX);
  }
};

/**
 * Middleware to check if system or specific service is in maintenance mode
 */
const checkMaintenance = async (req, res, next) => {
  try {
    // Skip maintenance check for admin routes, auth routes, developer health, or when DB is disconnected in tests
    const isAdminRoute = req.originalUrl.includes('/admin');
    const isAuthRoute = req.originalUrl.includes('/auth');
    const isHealthRoute = req.originalUrl.endsWith('/health');
    const isAdminUser = req.user && req.user.role === 'admin';
    // Vendor webhooks must always be accepted & persisted. Blocking them during
    // maintenance makes Meta/Telegram retry and silently loses customer messages.
    const isWebhookRoute = req.originalUrl.includes('/webhook') || req.originalUrl.includes('/data-deletion');

    if (isAdminRoute || isAuthRoute || isHealthRoute || isWebhookRoute || isAdminUser || mongoose.connection.readyState !== 1) {
      return next();
    }

    // 1. Check Global Maintenance Mode (cached)
    const maintenanceValue = await getSettingValue('maintenance_mode');
    if (maintenanceValue === true) {
      return next(new AppError('System is under maintenance. Please try again later.', 503));
    }

    // 2. Check Service-Specific Maintenance (cached)
    const path = req.originalUrl;
    let serviceKey = null;

    if (path.includes('/api/whatsapp')) serviceKey = 'whatsapp_enabled';
    else if (path.includes('/api/telegram')) serviceKey = 'telegram_enabled';
    else if (path.includes('/api/instagram')) serviceKey = 'instagram_enabled';
    else if (path.includes('/api/billing')) serviceKey = 'billing_enabled';
    else if (path.includes('/api/agents')) serviceKey = 'ai_enabled';

    if (serviceKey) {
      const serviceValue = await getSettingValue(serviceKey);
      if (serviceValue === false) {
        return next(new AppError(`${serviceKey.replace('_enabled', '').toUpperCase()} service is temporarily disabled.`, 503));
      }
    }

    next();
  } catch (err) {
    logger.error('Maintenance check error:', err);
    next();
  }
};

module.exports = { checkMaintenance, invalidateMaintenanceCache };
