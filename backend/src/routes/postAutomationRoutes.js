const express = require('express');
const postAutomationController = require('../controllers/postAutomationController');
const { protect } = require('../middleware/auth');
const { injectOrganization, requireOrganization } = require('../middleware/organizationMiddleware');

const router = express.Router();

router.use(protect);
router.use(injectOrganization);
router.use(requireOrganization);

router.get('/', postAutomationController.listAutomations);
router.post('/', postAutomationController.saveAutomation);
router.post('/test', postAutomationController.testAutomation);
router.post('/start-all', postAutomationController.startAllAndSync);
router.get('/logs', postAutomationController.listLogs);
router.post('/logs/:logId/retry', postAutomationController.retryLog);
router.patch('/:id/toggle', postAutomationController.toggleAutomation);
router.post('/:id/apply-to-media', postAutomationController.applyAutomationToMedia);
router.delete('/:id', postAutomationController.deleteAutomation);
router.get('/:platform/:accountId/:mediaId', postAutomationController.getAutomation);

module.exports = router;
