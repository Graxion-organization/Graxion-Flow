const express = require('express');
const { protect } = require('../../../middleware/auth');
const { injectOrganization, requireOrganization } = require('../../../middleware/organizationMiddleware');
const controller = require('../controllers/formBotController');

const router = express.Router();

router.use(protect);
router.use(injectOrganization);
router.use(requireOrganization);

// Metadata & read-only reuse of connected Telegram bots
router.get('/meta', controller.getMeta);
router.get('/bots', controller.listConnectedBots);
router.get('/overview', controller.getOverview);

// Independent Form Bot configuration
router.get('/config', controller.getConfig);
router.put('/config', controller.updateConfig);

// Forms CRUD & lifecycle
router.get('/forms', controller.listForms);
router.post('/forms', controller.createForm);
router.get('/forms/:id', controller.getForm);
router.put('/forms/:id', controller.updateForm);
router.patch('/forms/:id/publish', controller.togglePublish);
router.post('/forms/:id/duplicate', controller.duplicateForm);
router.delete('/forms/:id', controller.deleteForm);

// Submissions & CSV Export
router.get('/submissions/export', controller.exportSubmissionsCsv);
router.get('/submissions', controller.listSubmissions);
router.patch('/submissions/:id', controller.updateSubmissionStatus);
router.delete('/submissions/:id', controller.deleteSubmission);

// Activity logs
router.get('/logs', controller.listActivityLogs);

module.exports = router;
