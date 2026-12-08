const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect } = require('../middleware/auth');
const { injectOrganization, requireOrganization } = require('../middleware/organizationMiddleware');
const marketingCopilotController = require('../controllers/marketingCopilotController');

const router = express.Router();

// Heavy AI endpoints (strategy/calendar/assets) are also credit-charged; this
// limiter stops rapid-fire loops that would hit provider rate limits.
const aiGenerationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: parseInt(process.env.COPILOT_AI_MAX_PER_MINUTE, 10) || 5,
  keyGenerator: (req) => (req.user?._id ? `user:${req.user._id}` : `ip:${req.ip}`),
  message: {
    status: 'error',
    message: 'AI generation limit reached. Please wait a minute before trying again.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// All routes require authentication and organization inject/check
router.use(protect);
router.use(injectOrganization);
router.use(requireOrganization);

// Campaign details
router.get('/campaign', marketingCopilotController.getCampaign);
router.post('/details', marketingCopilotController.saveDetails);

// Strategy & Content Generation
router.post('/strategy', aiGenerationLimiter, marketingCopilotController.generateStrategy);
router.post('/calendar', aiGenerationLimiter, marketingCopilotController.generateCalendar);

// Assets and Scheduling
router.post('/generate-assets', aiGenerationLimiter, marketingCopilotController.generatePostAssets);
router.post('/approve-manual', marketingCopilotController.approveManualPost);
router.post('/schedule', marketingCopilotController.schedulePost);
router.post('/schedule-all', marketingCopilotController.scheduleAll);

// Reset Campaign
router.delete('/campaign', marketingCopilotController.deleteCampaign);

module.exports = router;
