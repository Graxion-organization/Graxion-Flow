const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect } = require('../middleware/auth');
const socialHubController = require('../controllers/socialHubController');

const router = express.Router();

// Image generation is expensive: cap how often a single account can call it.
const imageGenLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: parseInt(process.env.AI_IMAGE_MAX_PER_MINUTE, 10) || 5,
  keyGenerator: (req) => (req.user?._id ? `user:${req.user._id}` : `ip:${req.ip}`),
  message: {
    status: 'error',
    message: 'Image generation limit reached. Please wait a minute before trying again.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(protect);
router.post('/generate-image', imageGenLimiter, socialHubController.generateImage);

module.exports = router;
