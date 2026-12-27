const express = require('express');
const webWidgetController = require('../controllers/webWidgetController');
const { protect } = require('../middleware/auth');
const { injectOrganization, requireOrganization } = require('../middleware/organizationMiddleware');

const router = express.Router();

router.use(protect);
router.use(injectOrganization);
router.use(requireOrganization);

router.get('/', webWidgetController.listWidgets);
router.post('/', webWidgetController.createWidget);
router.patch('/:id', webWidgetController.updateWidget);
router.post('/:id/rotate-key', webWidgetController.rotateWidgetKey);
router.post('/:id/upload-icon', webWidgetController.uploadWidgetIcon);
router.delete('/:id', webWidgetController.deleteWidget);

module.exports = router;
