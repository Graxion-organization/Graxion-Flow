const express = require('express');
const webhookController = require('../controllers/telegramWebhookController');

const router = express.Router();

router.get('/', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'telegram-webhook' });
});

router.post('/', webhookController.receiveMessage);
router.post('/:botUsername', webhookController.receiveMessage);

module.exports = router;
