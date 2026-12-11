// routes/conversations.js
const express = require('express');
const multer = require('multer');
const convRouter = express.Router();
const convController = require('../controllers/conversationController');
const { protect } = require('../middleware/auth');
const { injectOrganization, requireOrganization } = require('../middleware/organizationMiddleware');

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 16 * 1024 * 1024 }, // 16 MB max (WhatsApp standard media limit)
});

convRouter.use(protect);
convRouter.use(injectOrganization);
convRouter.use(requireOrganization);
convRouter.get('/stats', convController.getDashboardStats);
convRouter.get('/leads', convController.getLeadsDashboard);   // ← Lead Intelligence
convRouter.get('/', convController.getConversations);
convRouter.get('/:id', convController.getConversation);
convRouter.get('/:id/messages', convController.getMessages);
convRouter.get('/:id/media/:mediaId', convController.getConversationMedia);
convRouter.post('/:id/reply', convController.replyToConversation);
convRouter.post('/:id/reply-media', mediaUpload.single('file'), convController.replyWithMedia);
convRouter.get('/:id/templates', convController.getConversationTemplates);
convRouter.post('/:id/templates', convController.createConversationTemplate);
convRouter.post('/:id/send-template', convController.sendTemplateReply);
convRouter.patch('/:id/close', convController.closeConversation);
convRouter.patch('/:id/toggle-status', convController.toggleStatus);
convRouter.post('/:id/tags', convController.addTag);
convRouter.delete('/:id/tags/:tag', convController.removeTag);

module.exports = convRouter;


