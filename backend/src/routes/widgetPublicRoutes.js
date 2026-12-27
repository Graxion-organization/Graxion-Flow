const express = require('express');
const rateLimit = require('express-rate-limit');
const webWidgetController = require('../controllers/webWidgetController');

const router = express.Router();

const widgetConfigLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many widget config requests. Please slow down.' },
});

const widgetMessageLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.visitorId || req.query?.visitorId || 'anon').slice(0, 40)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'You are sending messages too quickly. Please wait a minute.' },
});

router.options('/config/:publicKey', webWidgetController.handlePublicOptions);
router.options('/history/:publicKey', webWidgetController.handlePublicOptions);
router.options('/message/:publicKey', webWidgetController.handlePublicOptions);

router.get('/config/:publicKey', widgetConfigLimiter, webWidgetController.getPublicConfig);
router.get('/history/:publicKey', widgetConfigLimiter, webWidgetController.getPublicHistory);
router.post('/message/:publicKey', widgetMessageLimiter, webWidgetController.postPublicMessage);

module.exports = router;
