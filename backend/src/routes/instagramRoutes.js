const express = require('express');
const instagramController = require('../controllers/instagramController');
const instagramLoginController = require('../controllers/instagramLoginController');
const { protect } = require('../middleware/auth');
const { injectOrganization, requireOrganization } = require('../middleware/organizationMiddleware');

const router = express.Router();

// Public OAuth callback for Meta Instagram API with Instagram Login (handles with & without trailing slash)
router.get(['/oauth/callback', '/oauth/callback/'], instagramLoginController.handleCallback);

router.use(protect);
router.use(injectOrganization);
router.use(requireOrganization);

// Instagram API with Instagram Login (direct Business/Creator OAuth, no Facebook Page required)
router.get('/oauth/config', instagramLoginController.getOAuthConfig);
router.get('/oauth/authorize-url', instagramLoginController.getAuthorizeUrl);
router.post('/oauth/:id/refresh', instagramLoginController.refreshToken);

// Existing Facebook Pages-based Instagram endpoints (unchanged)
router.post('/connect', instagramController.connectAccount);
router.post('/auto-connect', instagramController.autoConnect);
router.get('/', instagramController.getAllAccounts);
router.get('/diagnostics', instagramController.getDiagnostics);
router.delete('/:id', instagramController.disconnectAccount);
router.patch('/:id/bot', instagramController.updateBotSettings);

// --- Manual Tools ---
router.get('/manual/accounts', instagramController.getUserInstagramAccounts);
router.get('/manual/:accountId/media', instagramController.getUserInstagramMedia);
router.get('/manual/:accountId/stats', instagramController.getUserInstagramStats);
router.get('/manual/:accountId/media/:mediaId/comments', instagramController.getUserInstagramComments);
router.post('/manual/comment', instagramController.sendUserInstagramComment);
router.post('/manual/trigger-worker', instagramController.triggerUserInstagramWorker);
router.post('/manual/auto-reply-post', instagramController.aiUserAutoReplyPost);

module.exports = router;
