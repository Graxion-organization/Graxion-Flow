const express = require('express');
const billingController = require('../controllers/billingController');
const { protect, restrictTo } = require('../middleware/auth');
const { webhookIpLimiter } = require('../middleware/webhookRateLimit');

const router = express.Router();

// Webhook must be raw body if we use body-parser, but we already handle it in server.js middleware if needed
router.post('/webhook', webhookIpLimiter, billingController.razorpayWebhook);
router.get('/cashfree-webhook', (req, res) => res.status(200).json({ status: 'ok', webhook: 'cashfree' }));
router.head('/cashfree-webhook', (req, res) => res.status(200).end());
router.post('/cashfree-webhook', webhookIpLimiter, billingController.cashfreeWebhook);

router.use(protect);

router.get('/plans', billingController.getPlans);

router.post('/create-order', billingController.createSubscription);
router.post('/create-subscription', billingController.createSubscription);
router.post('/verify-payment', billingController.verifyPayment);
router.post('/verify', billingController.verifyPayment);
router.get('/history', billingController.getBillingHistory);
router.get('/credits/history', billingController.getCreditsHistory);
router.post('/upgrade', restrictTo('admin', 'superadmin'), billingController.upgradePlan);
router.post('/refund', restrictTo('admin', 'superadmin'), billingController.refundPayment);
router.delete('/cancel', billingController.cancelSubscription);

module.exports = router;
