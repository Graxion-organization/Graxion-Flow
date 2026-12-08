// routes/agents.js
const express = require('express');
const agentRouter = express.Router();
const agentController = require('../controllers/agentController');
const { protect } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validation');
const { injectOrganization, requireOrganization } = require('../middleware/organizationMiddleware');
const rateLimit = require('express-rate-limit');

// Sandbox test chat is a paid, rate-limited tool — not an unlimited ChatGPT.
// Without this a single account can loop messages and burn provider tokens.
const aiTestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: parseInt(process.env.AI_TEST_MAX_PER_MINUTE, 10) || 15,
  keyGenerator: (req) => (req.user?._id ? `user:${req.user._id}` : `ip:${req.ip}`),
  message: {
    status: 'error',
    message: 'Agent test chat limit reached. Please wait a minute before sending more messages.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const multer = require('multer');
const fs = require('fs');

if (!fs.existsSync('uploads')) {
  fs.mkdirSync('uploads');
}
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });

agentRouter.use(protect);
agentRouter.use(injectOrganization);
agentRouter.use(requireOrganization);
agentRouter.get('/models', agentController.getAvailableModels);
agentRouter.route('/')
  .get(agentController.getAgents)
  .post(validate(schemas.createAgent), agentController.createAgent);
agentRouter.route('/:id')
  .get(agentController.getAgent)
  .patch(agentController.updateAgent)
  .delete(agentController.deleteAgent);
agentRouter.post('/:id/toggle', agentController.toggleAgent);
agentRouter.post('/:id/test', aiTestLimiter, agentController.testAgent);
agentRouter.post('/:id/knowledge-base', upload.single('file'), agentController.uploadKnowledgeBase);
agentRouter.delete('/:id/knowledge-base/:entryIndex', agentController.deleteKnowledgeBaseEntry);

module.exports = agentRouter;
