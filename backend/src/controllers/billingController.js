const Razorpay = require('razorpay');
const { Cashfree, CFEnvironment } = require('cashfree-pg');
const crypto = require('crypto');
const User = require('../models/User');
const Payment = require('../models/Payment');
const Plan = require('../models/Plan');
const CreditTransaction = require('../models/CreditTransaction');
const AppError = require('../utils/AppError');
const { sendEmail, emailTemplates } = require('../services/emailService');
const logger = require('../utils/logger');
const creditHelper = require('../utils/creditHelper');
const { calculateTax } = require('../services/taxService');
const { generateInvoicePDF } = require('../services/invoiceService');

const getRazorpayInstance = () => {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret || keyId === 'dummy') {
    return null;
  }
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
};

const DEFAULT_PLAN_SPECS = {
  starter: { name: 'Starter', code: 'starter', price: 599, messageLimit: 1000, agentLimit: 3, credits: 500 },
  pro: { name: 'Pro', code: 'pro', price: 799, messageLimit: 5000, agentLimit: 10, credits: 2000 },
  enterprise: { name: 'Enterprise', code: 'enterprise', price: 999, messageLimit: 50000, agentLimit: 50, credits: 10000 },
};

const safeCompareStrings = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const normalizeCustomerPhone = (raw) => {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  // Reject repeated dummy numbers like 9999999999 or 0000000000
  if (/^(\d)\1+$/.test(digits)) return '';
  if (/^[6-9]\d{9}$/.test(digits)) return digits;
  if (/^\d{10,15}$/.test(digits)) return digits;
  return '';
};

const resolvePlanSpec = async (planCode) => {
  const dbPlan = await Plan.findOne({ code: planCode, isActive: true });
  if (dbPlan) return dbPlan;
  return DEFAULT_PLAN_SPECS[planCode] || null;
};

const activateSubscriptionFromPayment = async ({ paymentDoc, planInfo, now, periodEnd }) => {
  const user = await User.findById(paymentDoc.user);
  if (!user) return null;

  const { inferPurchasedOrgs } = require('../utils/orgLimit');
  const numberOfOrgs = await inferPurchasedOrgs(paymentDoc);

  user.subscription.plan = paymentDoc.plan;
  user.subscription.status = 'active';
  user.subscription.lastPlan = null;
  user.subscription.currentPeriodStart = now;
  user.subscription.currentPeriodEnd = periodEnd;
  user.subscription.messageLimit = planInfo?.messageLimit || 1000;
  user.subscription.agentLimit = planInfo?.agentLimit || 3;
  if (typeof planInfo?.tokenLimit === 'number') {
    user.subscription.tokenLimit = planInfo.tokenLimit;
  }
  // Never lower an already-purchased org allowance on renewal; honor higher plan orgLimit too.
  user.subscription.orgLimit = Math.max(user.subscription.orgLimit || 1, planInfo?.orgLimit || 1, numberOfOrgs);
  const grantedCredits = planInfo?.credits || 0;
  user.subscription.credits = (user.subscription.credits || 0) + grantedCredits;
  user.subscription.totalCredits = (user.subscription.totalCredits || 0) + grantedCredits;
  await user.save();

  const Organization = require('../models/Organization');
  await Organization.updateMany({ owner: user._id }, { isActive: true });

  if (user.referredByPartner) {
    const paymentInRupees = (paymentDoc.amount || 0) / 100;
    await processPartnerCommission(user, paymentInRupees, paymentDoc.plan, paymentDoc._id);
  }

  return user;
};

const processPartnerCommission = async (user, paymentAmountInRupees, planCode, paymentId = null) => {
  if (!user || !user.referredByPartner || paymentAmountInRupees <= 0) return;
  try {
    const SystemSettings = require('../models/SystemSettings');
    const PartnerCommission = require('../models/PartnerCommission');

    const partner = await User.findById(user.referredByPartner);
    if (!partner) return;

    // Check if commission for this specific payment was already recorded
    const query = {
      partner: partner._id,
      referredUser: user._id,
    };
    if (paymentId) {
      query.payment = paymentId;
    } else {
      query.paymentAmount = paymentAmountInRupees;
      query.notes = { $regex: planCode };
    }

    const existingComm = await PartnerCommission.findOne(query);
    if (existingComm) return;

    const settings = await SystemSettings.findOne({ key: 'global_settings' });
    const rate = partner.partnerCommissionRate || settings?.defaultPartnerCommissionRate || 20;

    const commissionAmount = Math.round((paymentAmountInRupees * rate) / 100);

    if (commissionAmount > 0) {
      await PartnerCommission.create({
        partner: partner._id,
        referredUser: user._id,
        payment: paymentId || null,
        paymentAmount: paymentAmountInRupees,
        commissionAmount: commissionAmount,
        commissionRate: rate,
        status: 'APPROVED',
        notes: `Subscription payment for plan: ${planCode}`
      });
      logger.info(`Recorded Partner Commission of ₹${commissionAmount} for Partner ${partner.email}`);
    }
  } catch (err) {
    logger.error('Failed to process partner commission:', err);
  }
};

exports.getPlans = async (req, res, next) => {
  try {
    // Seed default plans ONLY when missing so admin edits are never overwritten
    const defaultPlans = [
      { name: 'Starter', code: 'starter', price: 599, credits: 500, messageLimit: 1000, agentLimit: 3 },
      { name: 'Pro', code: 'pro', price: 799, credits: 2000, messageLimit: 5000, agentLimit: 10 },
      { name: 'Enterprise', code: 'enterprise', price: 999, credits: 10000, messageLimit: 50000, agentLimit: 50 }
    ];

    for (const dp of defaultPlans) {
      await Plan.findOneAndUpdate(
        { code: dp.code },
        { $setOnInsert: dp },
        { upsert: true, setDefaultsOnInsert: true }
      );
    }

    const plans = await Plan.find({ isActive: true }).sort({ price: 1 });
    res.status(200).json({
      status: 'success',
      data: {
        plans: plans.map((p) => ({
          id: p.code,
          _id: p._id,
          label: p.name,
          amount: p.price * 100, // Razorpay amount in paisa
          amountInRupees: p.price,
          messages: p.messageLimit,
          agents: p.agentLimit,
          orgLimit: p.orgLimit || 1,
          tokenLimit: p.tokenLimit || 0,
          credits: p.credits,
          postCreditCost: p.postCreditCost,
          agentMsgCreditCost: p.agentMsgCreditCost,
          description: p.description,
        })),
        currentPlan: req.user.subscription?.plan,
      },
    });
  } catch (err) {
    next(err);
  }
};

// WA-004: Create Order / Subscription (Production Razorpay Order Creation)
exports.createSubscription = async (req, res, next) => {
  try {
    const planId = String(req.body.planId || req.body.plan || '').trim().toLowerCase();
    const numberOfOrgs = Math.max(1, parseInt(req.body.numberOfOrgs, 10) || 1);
    const { customerStateCode } = req.body;

    // Check if Cashfree is selected
    const gateway = req.body.gateway || 'razorpay';

    if (!planId) {
      return next(new AppError('Please select a valid plan.', 400));
    }

    // Fetch live plan from DB; never silently fall back for unknown or deactivated plans
    let planInfo = await Plan.findOne({ code: planId });
    if (planInfo) {
      if (!planInfo.isActive) {
        return next(new AppError('Selected plan is currently inactive.', 400));
      }
    } else {
      planInfo = DEFAULT_PLAN_SPECS[planId] || null;
    }
    if (!planInfo) return next(new AppError('Invalid plan selected.', 400));
    
    let pricePerOrg = planInfo.price;
    // Volume Discount Logic
    if (numberOfOrgs >= 5) {
      pricePerOrg = Math.round(pricePerOrg * 0.7); // 30% discount
    } else if (numberOfOrgs >= 2) {
      pricePerOrg = Math.round(pricePerOrg * 0.85); // 15% discount
    }
    
    const amountInRupees = pricePerOrg * numberOfOrgs;
    
    // Calculate tax
    const taxInfo = calculateTax(amountInRupees, customerStateCode);
    const amountInPaisa = Math.round(taxInfo.totalAmount * 100);

    if (gateway === 'cashfree') {
      if (!process.env.CASHFREE_APP_ID || !process.env.CASHFREE_SECRET_KEY) {
        return next(new AppError('Cashfree payment gateway is not configured.', 500));
      }

      const rawInputPhone = req.body.customerPhone || req.body.phone || '';
      const validPhone = normalizeCustomerPhone(rawInputPhone) || normalizeCustomerPhone(req.user?.phone);
      if (!validPhone) {
        return next(new AppError('Please enter a valid 10-digit mobile number to continue with Cashfree payment.', 400));
      }

      if (validPhone !== normalizeCustomerPhone(req.user?.phone)) {
        await User.findByIdAndUpdate(req.user._id, { $set: { phone: validPhone } }).catch(() => {});
      }

      const env = process.env.CASHFREE_ENV === 'PRODUCTION'
        ? CFEnvironment.PRODUCTION
        : CFEnvironment.SANDBOX;

      const cashfree = new Cashfree(env, process.env.CASHFREE_APP_ID, process.env.CASHFREE_SECRET_KEY);

      const cashfreeOrderId = `cf_${req.user._id.toString().slice(-8)}_${Date.now()}`;
      const request = {
        order_id: cashfreeOrderId,
        order_amount: taxInfo.totalAmount,
        order_currency: "INR",
        customer_details: {
          customer_id: req.user._id.toString(),
          customer_email: req.user.email,
          customer_phone: validPhone,
          customer_name: req.user.name || "Customer"
        },
        order_meta: {
          return_url: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/app/billing?order_id={order_id}`
        }
      };

      try {
        const response = await cashfree.PGCreateOrder(request);
        logger.info('Cashfree raw response data: ' + JSON.stringify(response.data));
        
        await Payment.create({
          user: req.user._id,
          cashfreeOrderId: response.data.order_id || response.data.cf_order_id,
          plan: planId,
          amount: amountInPaisa,
          paymentGateway: 'cashfree',
          status: 'created',
          taxDetails: taxInfo,
          // Must be persisted or verifyPayment can never raise orgLimit for
          // Cashfree purchases (it defaults to 1).
          numberOfOrgs: numberOfOrgs,
          notes: `Bought ${numberOfOrgs} organizations`
        });

        return res.status(201).json({
          status: 'success',
          data: {
            orderId: response.data.order_id || response.data.cf_order_id,
            paymentSessionId: response.data.payment_session_id,
            amount: taxInfo.totalAmount,
            currency: 'INR',
            gateway: 'cashfree',
            environment: process.env.CASHFREE_ENV === 'PRODUCTION' ? 'production' : 'sandbox',
            plan: planId,
            planLabel: planInfo.name
          }
        });
      } catch (err) {
        logger.error('Cashfree order creation error:', err.response?.data || err.message);
        return next(new AppError('Cashfree payment order creation failed.', 500));
      }
    }

    const rzp = getRazorpayInstance();
    if (!rzp) {
      return next(new AppError('Razorpay payment gateway is not configured. Please set valid RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend .env file.', 500));
    }

    const order = await rzp.orders.create({
      amount: amountInPaisa,
      currency: 'INR',
      receipt: `rcpt_${req.user._id.toString().slice(-8)}_${Date.now()}`,
      notes: { userId: req.user._id.toString(), plan: planId, isSubscription: "true", numberOfOrgs: numberOfOrgs.toString() },
    });

    await Payment.create({
      user: req.user._id,
      razorpayOrderId: order.id,
      plan: planId,
      amount: amountInPaisa,
      paymentGateway: 'razorpay',
      status: 'created',
      taxDetails: taxInfo,
      numberOfOrgs: numberOfOrgs,
      notes: `Bought ${numberOfOrgs} organizations`
    });

    res.status(201).json({
      status: 'success',
      data: {
        orderId: order.id,
        amount: amountInPaisa,
        currency: 'INR',
        gateway: 'razorpay',
        keyId: process.env.RAZORPAY_KEY_ID?.trim(),
        plan: planId,
        planLabel: planInfo.name,
        prefill: { name: req.user.name, email: req.user.email },
        rbiComplianceNote: amountInPaisa >= 1500000 ? 'As per RBI guidelines, recurring e-mandates above ₹15,000 will require AFA (Additional Factor of Authentication).' : undefined
      },
    });
  } catch (err) {
    const errorDetail = err.error?.description || err.description || err.message || 'Unknown Razorpay Error';
    logger.error('Create Razorpay subscription order error:', err);
    if (err.statusCode === 401 || errorDetail.toLowerCase().includes('authentication failed')) {
      return next(new AppError('Razorpay Authentication Failed: Invalid RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET in backend .env file. Please verify your Razorpay API key credentials.', 401));
    }
    next(new AppError(`Razorpay payment order creation failed: ${errorDetail}`, 500));
  }
};

// Verify Payment Signature & Activate Subscription
exports.verifyPayment = async (req, res, next) => {
  try {
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature, cashfreeOrderId } = req.body;
    const isCashfree = req.body.gateway === 'cashfree';

    if (isCashfree) {
      if (!cashfreeOrderId || typeof cashfreeOrderId !== 'string') {
        return next(new AppError('Missing required Cashfree order ID.', 400));
      }
    } else if (
      !razorpayOrderId || typeof razorpayOrderId !== 'string' ||
      !razorpayPaymentId || typeof razorpayPaymentId !== 'string' ||
      !razorpaySignature || typeof razorpaySignature !== 'string'
    ) {
      return next(new AppError('Missing required payment verification credentials.', 400));
    }

    // Fetch authoritative server-side order record (never trust client-supplied plan/amount)
    const paymentQuery = isCashfree ? { cashfreeOrderId } : { razorpayOrderId };
    const paymentRecord = await Payment.findOne(paymentQuery);
    if (!paymentRecord) {
      return next(new AppError('Payment order not found.', 404));
    }

    if (!paymentRecord.user || paymentRecord.user.toString() !== req.user._id.toString()) {
      return next(new AppError('You are not authorized to verify this payment order.', 403));
    }

    if (isCashfree && paymentRecord.paymentGateway === 'razorpay') {
      return next(new AppError('Payment gateway mismatch for this order.', 400));
    }
    if (!isCashfree && paymentRecord.paymentGateway === 'cashfree') {
      return next(new AppError('Payment gateway mismatch for this order.', 400));
    }

    let verifiedCashfreePaymentId = null;

    if (isCashfree) {
      if (!process.env.CASHFREE_APP_ID || !process.env.CASHFREE_SECRET_KEY) {
        return next(new AppError('Cashfree payment gateway is not configured.', 500));
      }

      const env = process.env.CASHFREE_ENV === 'PRODUCTION'
        ? CFEnvironment.PRODUCTION
        : CFEnvironment.SANDBOX;

      const cashfree = new Cashfree(env, process.env.CASHFREE_APP_ID, process.env.CASHFREE_SECRET_KEY);

      try {
        const response = await cashfree.PGOrderFetchPayments(cashfreeOrderId);
        const payments = Array.isArray(response.data) ? response.data : [];
        const successfulPayment = payments.find((p) => p.payment_status === 'SUCCESS');

        if (!successfulPayment) {
          logger.error(`Cashfree payment verification failed for order ${cashfreeOrderId}`);
          return next(new AppError('Payment verification failed. No successful payment found for this order.', 400));
        }

        const expectedRupees = (paymentRecord.amount || 0) / 100;
        const paidRupees = Number(successfulPayment.payment_amount);
        const expectedCurrency = String(paymentRecord.currency || 'INR').toUpperCase();
        const paidCurrency = String(successfulPayment.payment_currency || expectedCurrency).toUpperCase();

        if (!Number.isFinite(paidRupees) || paidRupees <= 0) {
          logger.error(`Cashfree invalid payment amount for order ${cashfreeOrderId}: ${successfulPayment.payment_amount}`);
          return next(new AppError('Payment verification failed. Invalid payment amount.', 400));
        }
        if (paidCurrency !== expectedCurrency) {
          logger.error(`Cashfree currency mismatch for order ${cashfreeOrderId}: paid ${paidCurrency}, expected ${expectedCurrency}`);
          return next(new AppError('Payment verification failed. Currency mismatch.', 400));
        }
        if (expectedRupees > 0 && paidRupees + 1 < expectedRupees) {
          logger.error(`Cashfree amount mismatch for order ${cashfreeOrderId}: paid ${paidRupees}, expected ${expectedRupees}`);
          return next(new AppError('Payment verification failed. Amount mismatch.', 400));
        }

        verifiedCashfreePaymentId = successfulPayment.cf_payment_id?.toString() || null;
      } catch (err) {
        logger.error('Cashfree payment verification error:', err.message);
        return next(new AppError('Cashfree payment verification failed.', 500));
      }
    } else {
      if (!process.env.RAZORPAY_KEY_SECRET) {
        return next(new AppError('Razorpay secret key not configured on server.', 500));
      }

      // Strict HMAC-SHA256 Cryptographic Signature Verification (timing-safe)
      const body = razorpayOrderId + '|' + razorpayPaymentId;
      const expectedSignature = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(body)
        .digest('hex');

      if (!safeCompareStrings(expectedSignature, razorpaySignature)) {
        logger.error(`Signature verification failed for order ${razorpayOrderId}`);
        return next(new AppError('Payment verification failed. Invalid Razorpay signature.', 400));
      }
    }

    const planCode = paymentRecord.plan;
    const planInfo = await resolvePlanSpec(planCode);
    if (!planInfo) {
      return next(new AppError('Associated subscription plan is no longer available.', 400));
    }

    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    const paymentUpdate = {
      status: 'captured',
      billingPeriod: { start: now, end: periodEnd }
    };
    if (isCashfree) {
      if (verifiedCashfreePaymentId) paymentUpdate.cashfreePaymentId = verifiedCashfreePaymentId;
    } else {
      paymentUpdate.razorpayPaymentId = razorpayPaymentId;
      paymentUpdate.razorpaySignature = razorpaySignature;
    }

    // Atomic transition prevents replay / webhook-race double-crediting
    const paymentDoc = await Payment.findOneAndUpdate(
      { _id: paymentRecord._id, status: { $ne: 'captured' } },
      { $set: paymentUpdate },
      { new: true }
    );

    if (!paymentDoc) {
      const existingUser = await User.findById(req.user._id);
      return res.status(200).json({
        status: 'success',
        message: 'Payment already verified and plan is active.',
        data: { user: existingUser }
      });
    }

    const user = await activateSubscriptionFromPayment({ paymentDoc, planInfo, now, periodEnd });

    // Invoice Generation and Email
    if (user) {
      const invoiceData = {
        invoiceNumber: paymentDoc.razorpayPaymentId || paymentDoc.cashfreePaymentId || paymentDoc._id.toString(),
        customerName: user.name,
        customerEmail: user.email,
        planName: planInfo.name || planCode,
        baseAmount: paymentDoc.taxDetails?.totalAmount
          ? (paymentDoc.taxDetails.totalAmount - paymentDoc.taxDetails.totalTax)
          : ((paymentDoc.amount || 0) / 100),
        tax: paymentDoc.taxDetails || { igst: 0, cgst: 0, sgst: 0, totalAmount: (paymentDoc.amount || 0) / 100, totalTax: 0 }
      };

      try {
        const invoicePath = await generateInvoicePDF(invoiceData);
        logger.info(`Invoice generated at ${invoicePath}`);
      } catch (invoiceErr) {
        logger.error('Failed to generate invoice:', invoiceErr.message);
      }

      try {
        await sendEmail({
          to: user.email,
          subject: 'Your Premium Subscription is Activated!',
          html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
              <h2 style="color: #FF6A00;">Welcome to Premium!</h2>
              <p>Hi ${user.name},</p>
              <p>Thank you for your purchase. Your <strong>${planInfo.name || planCode}</strong> plan has been successfully activated.</p>
              <p>You can view your invoice and payment history in your dashboard's Billing section.</p>
              <p>Enjoy your premium features!</p>
            </div>
          `
        });
      } catch (emailErr) {
        logger.warn(`Failed to send activation email: ${emailErr.message}`);
      }
    }

    res.status(200).json({ status: 'success', message: 'Payment verified and plan activated successfully!', data: { user } });
  } catch (err) {
    logger.error('Verify payment error:', err);
    next(err);
  }
};

// WA-001, WA-002: Razorpay Webhook
exports.razorpayWebhook = async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();

    if (!webhookSecret) {
      logger.error('[RAZORPAY WEBHOOK] RAZORPAY_WEBHOOK_SECRET is not configured');
      return res.status(500).send('Webhook secret not configured');
    }

    if (!signature || typeof signature !== 'string') {
      return res.status(400).send('Missing signature');
    }

    const rawBody = req.rawBody ? req.rawBody : Buffer.from(JSON.stringify(req.body || {}));
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    if (!safeCompareStrings(expectedSignature, signature)) {
      logger.error('Webhook signature mismatch');
      return res.status(400).send('Invalid signature');
    }

    const { event, payload } = req.body || {};
    logger.info(`[RAZORPAY WEBHOOK] Received event ${event}`);

    if (event === 'payment.captured' || event === 'subscription.charged') {
      const paymentEntity = payload?.payment?.entity;
      if (!paymentEntity?.order_id) {
        return res.status(200).send('Missing order reference, ignored.');
      }
      const orderId = paymentEntity.order_id;
      const paymentId = paymentEntity.id;

      // Reject ancient replayed webhook events (>24h old) while still allowing legitimate retries
      const createdAtSec = Number(req.body?.created_at || paymentEntity.created_at);
      if (Number.isFinite(createdAtSec) && createdAtSec > 0) {
        const eventAgeMs = Math.abs(Date.now() - createdAtSec * 1000);
        if (eventAgeMs > 24 * 60 * 60 * 1000) {
          logger.warn(`[RAZORPAY WEBHOOK] Stale webhook rejected (age=${Math.round(eventAgeMs / 3600000)}h)`);
          return res.status(400).send('Stale webhook timestamp');
        }
      }

      const existingPayment = await Payment.findOne({ razorpayOrderId: orderId });
      if (!existingPayment) {
        return res.status(200).send('Order not found, ignored');
      }
      if (existingPayment.status === 'captured') {
        return res.status(200).send('Already processed');
      }

      const expectedCurrency = String(existingPayment.currency || 'INR').toUpperCase();
      const paidCurrency = String(paymentEntity.currency || expectedCurrency).toUpperCase();
      if (paidCurrency !== expectedCurrency) {
        logger.error(`[RAZORPAY WEBHOOK] Currency mismatch for order ${orderId}: paid ${paidCurrency}, expected ${expectedCurrency}`);
        return res.status(400).send('Currency mismatch');
      }

      const paidPaise = Number(paymentEntity.amount);
      if (!Number.isFinite(paidPaise) || (existingPayment.amount > 0 && paidPaise + 100 < existingPayment.amount)) {
        logger.error(`[RAZORPAY WEBHOOK] Amount mismatch for order ${orderId}: paid ${paidPaise}, expected ${existingPayment.amount}`);
        return res.status(400).send('Amount mismatch');
      }

      const now = new Date();
      const periodEnd = new Date(now);
      periodEnd.setMonth(periodEnd.getMonth() + 1);

      const paymentDoc = await Payment.findOneAndUpdate(
        { _id: existingPayment._id, status: { $ne: 'captured' } },
        {
          $set: {
            status: 'captured',
            razorpayPaymentId: paymentId,
            billingPeriod: { start: now, end: periodEnd }
          }
        },
        { new: true }
      );

      if (!paymentDoc) return res.status(200).send('Already processed');

      const planInfo = await resolvePlanSpec(paymentDoc.plan);
      const user = await activateSubscriptionFromPayment({ paymentDoc, planInfo, now, periodEnd });

      if (user) {
        try {
          const invoiceData = {
            invoiceNumber: paymentId,
            customerName: user.name,
            customerEmail: user.email,
            planName: planInfo?.name || paymentDoc.plan,
            baseAmount: paymentDoc.taxDetails?.totalAmount
              ? (paymentDoc.taxDetails.totalAmount - paymentDoc.taxDetails.totalTax)
              : (paymentDoc.amount / 100),
            tax: paymentDoc.taxDetails || { igst: 0, cgst: 0, sgst: 0, totalAmount: paymentDoc.amount / 100, totalTax: 0 }
          };
          const invoicePath = await generateInvoicePDF(invoiceData);
          logger.info(`Invoice generated at ${invoicePath}`);
        } catch (invoiceErr) {
          logger.error('Failed to generate webhook invoice:', invoiceErr.message);
        }
      }
    } else if (event === 'payment.failed' || event === 'subscription.halted') {
      const paymentEntity = payload?.payment?.entity;
      const orderId = paymentEntity?.order_id;
      const paymentRecord = orderId ? await Payment.findOne({ razorpayOrderId: orderId }) : null;
      const targetUserId = paymentRecord?.user;

      if (targetUserId) {
        const user = await User.findById(targetUserId);
        if (user) {
          user.subscription.status = 'past_due';
          await user.save();
          logger.warn(`User ${targetUserId} subscription marked past_due due to payment failure.`);
        }
      }
    }

    res.status(200).send('OK');
  } catch (err) {
    logger.error('Webhook processing error:', err);
    res.status(500).send('Internal Server Error');
  }
};

// WA-006: Admin-Only Direct Upgrade/Proration
exports.upgradePlan = async (req, res, next) => {
  try {
    if (!['admin', 'superadmin'].includes(req.user?.role)) {
      return next(new AppError('Forbidden: only administrators can perform direct plan upgrades.', 403));
    }

    const planCode = req.body.plan || req.body.planId;
    if (!planCode || typeof planCode !== 'string') {
      return next(new AppError('Plan is required', 400));
    }

    const planInfo = await resolvePlanSpec(planCode);
    if (!planInfo) {
      return next(new AppError(`Invalid or inactive plan: ${planCode}`, 400));
    }

    const targetUserId = req.body.userId || req.user._id;
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    const user = await User.findById(targetUserId);
    if (!user) return next(new AppError('User not found', 404));

    user.subscription.plan = planCode;
    user.subscription.status = 'active';
    user.subscription.lastPlan = null;
    user.subscription.currentPeriodStart = now;
    user.subscription.currentPeriodEnd = periodEnd;
    user.subscription.messageLimit = planInfo.messageLimit || 1000;
    user.subscription.agentLimit = planInfo.agentLimit || 3;
    if (planInfo.orgLimit) user.subscription.orgLimit = planInfo.orgLimit;
    if (typeof planInfo.tokenLimit === 'number') user.subscription.tokenLimit = planInfo.tokenLimit;
    user.subscription.credits = (user.subscription.credits || 0) + (planInfo.credits || 500);
    user.subscription.totalCredits = (user.subscription.totalCredits || 0) + (planInfo.credits || 500);
    await user.save();

    const Organization = require('../models/Organization');
    await Organization.updateMany({ owner: user._id }, { isActive: true });

    await Payment.create({
      user: user._id,
      razorpayOrderId: `ADMIN_UPGRADE_${Date.now()}`,
      razorpayPaymentId: `ADMIN_PAY_${Date.now()}`,
      plan: planCode,
      amount: (planInfo.price || 0) * 100,
      status: 'captured',
      billingPeriod: { start: now, end: periodEnd },
      notes: `Direct admin upgrade by ${req.user.email || req.user._id}`,
    });

    res.status(200).json({
      status: 'success',
      message: `Plan upgraded to ${planInfo.name || planCode} successfully!`,
      data: { user }
    });
  } catch (err) {
    logger.error('Upgrade plan error:', err);
    next(err);
  }
};

// WA-007: Admin-Only Refund Payment
exports.refundPayment = async (req, res, next) => {
  try {
    if (!['admin', 'superadmin'].includes(req.user?.role)) {
      return next(new AppError('Forbidden: only administrators can issue refunds.', 403));
    }

    const { paymentId, amount } = req.body; // amount in INR (optional partial refund)
    if (!paymentId || typeof paymentId !== 'string') {
      return next(new AppError('paymentId is required.', 400));
    }

    const paymentRecord = await Payment.findOne({ razorpayPaymentId: paymentId });
    if (!paymentRecord) {
      return next(new AppError('Payment record not found.', 404));
    }
    if (paymentRecord.status !== 'captured') {
      return next(new AppError(`Payment with status "${paymentRecord.status}" cannot be refunded.`, 400));
    }

    const maxRupees = (paymentRecord.amount || 0) / 100;
    let refundPayload = {};
    if (amount !== undefined && amount !== null && amount !== '') {
      const numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > maxRupees) {
        return next(new AppError(`Refund amount must be between ₹1 and ₹${maxRupees}.`, 400));
      }
      refundPayload = { amount: Math.round(numericAmount * 100) };
    }

    const rzp = getRazorpayInstance();
    if (!rzp) {
      return next(new AppError('Razorpay payment gateway is not configured.', 500));
    }

    const refund = await rzp.payments.refund(paymentId, refundPayload);
    paymentRecord.status = 'refunded';
    await paymentRecord.save();

    res.status(200).json({ status: 'success', data: { refund } });
  } catch (err) {
    next(new AppError('Refund failed: ' + err.message, 500));
  }
};

exports.getBillingHistory = async (req, res, next) => {
  try {
    const payments = await Payment.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
    res.status(200).json({ status: 'success', data: { payments } });
  } catch (err) {
    next(err);
  }
};

exports.getCreditsHistory = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const total = await CreditTransaction.countDocuments({ user: req.user._id });
    const transactions = await CreditTransaction.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
      
    res.status(200).json({ status: 'success', data: { transactions, total, page, limit } });
  } catch (err) {
    next(err);
  }
};

// Cancel Subscription
exports.cancelSubscription = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return next(new AppError('User not found', 404));

    if (!user.subscription || user.subscription.plan === 'free') {
      return next(new AppError('You do not have an active premium subscription to cancel.', 400));
    }

    user.subscription.status = 'cancelled';
    await user.save();

    // Send email confirmation
    try {
      const expiryDate = user.subscription.currentPeriodEnd 
        ? new Date(user.subscription.currentPeriodEnd).toLocaleDateString()
        : 'the end of your billing cycle';

      await sendEmail({
        to: user.email,
        subject: 'Subscription Cancellation Confirmed',
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
            <h2 style="color: #FF6A00;">Subscription Cancellation Confirmed</h2>
            <p>Hi ${user.name},</p>
            <p>We've received your request to cancel your subscription. Your plan will remain active with full access to all paid features until <strong>${expiryDate}</strong>.</p>
            <p>At the end of your billing period, your account will be downgraded to the <strong>Free Plan</strong>. Your workspaces will remain active under the Free Plan limits.</p>
            <p>If this was a mistake, you can always renew or upgrade your plan directly from settings.</p>
            <p style="color: #666; font-size: 12px;">Thanks,<br/>The Team</p>
          </div>
        `
      });
    } catch (emailErr) {
      logger.warn(`Failed to send cancellation confirmation email: ${emailErr.message}`);
    }

    res.status(200).json({
      status: 'success',
      message: 'Subscription cancelled successfully. You will be moved to the free plan at the end of your billing period.',
      data: { user }
    });
  } catch (err) {
    logger.error('Cancel subscription error:', err);
    next(err);
  }
};

exports.cashfreeWebhook = async (req, res, next) => {
  try {
    const bodyObj = req.body && typeof req.body === 'object' ? req.body : {};
    const eventType = String(bodyObj.type || '').toUpperCase();
    const orderId = bodyObj.data?.order?.order_id;
    const paymentData = bodyObj.data?.payment || {};
    const hasPaymentData = Boolean(orderId || (paymentData && Object.keys(paymentData).length > 0));

    // Safely acknowledge Cashfree Dashboard "Test" probes that carry no order/payment payload.
    // Zero DB writes and zero subscription mutations ever occur here.
    const isDashboardTestProbe =
      !hasPaymentData &&
      (eventType === 'WEBHOOK' ||
        eventType === 'TEST' ||
        Boolean(bodyObj.test_object) ||
        Object.keys(bodyObj).length === 0);

    if (isDashboardTestProbe) {
      logger.info(`[CASHFREE WEBHOOK] Dashboard test probe acknowledged (version=${req.headers['x-webhook-version'] || 'unknown'})`);
      return res.status(200).json({ status: 'ok', message: 'Cashfree webhook endpoint active' });
    }

    // Cashfree PG signs webhooks using Client Secret (CASHFREE_SECRET_KEY).
    // If CASHFREE_WEBHOOK_SECRET is also configured separately, accept either valid secret.
    const candidateSecrets = Array.from(
      new Set(
        [
          (process.env.CASHFREE_SECRET_KEY || '').trim(),
          (process.env.CASHFREE_WEBHOOK_SECRET || '').trim(),
        ].filter(Boolean)
      )
    );
    if (candidateSecrets.length === 0) {
      logger.error('[CASHFREE WEBHOOK] CASHFREE_SECRET_KEY / CASHFREE_WEBHOOK_SECRET is not configured');
      return res.status(500).send('Webhook secret not configured');
    }

    const signature = req.headers['x-webhook-signature'];
    const timestamp = req.headers['x-webhook-timestamp'];
    if (!signature || !timestamp || typeof signature !== 'string' || typeof timestamp !== 'string') {
      return res.status(400).send('Missing webhook signature headers');
    }

    // Support both epoch ms/sec numbers and ISO-8601 strings; reject invalid/stale (>10 min) timestamps
    const trimmedTs = timestamp.trim();
    const numericTs = Number(trimmedTs);
    const tsMs =
      Number.isFinite(numericTs) && numericTs > 0
        ? (numericTs < 1e12 ? numericTs * 1000 : numericTs)
        : Date.parse(trimmedTs);

    if (!Number.isFinite(tsMs) || tsMs <= 0) {
      logger.warn('[CASHFREE WEBHOOK] Invalid webhook timestamp rejected');
      return res.status(400).send('Invalid webhook timestamp');
    }
    const skewMs = Math.abs(Date.now() - tsMs);
    if (skewMs > 10 * 60 * 1000) {
      logger.warn(`[CASHFREE WEBHOOK] Stale webhook timestamp rejected (skew=${Math.round(skewMs / 1000)}s)`);
      return res.status(400).send('Stale webhook timestamp');
    }

    // Cashfree PG v2/v3 (incl. 2026-01-01) signature: base64(HMAC-SHA256(timestamp + rawBody, secret))
    if (!req.rawBody && process.env.NODE_ENV === 'production') {
      logger.error('[CASHFREE WEBHOOK] Raw body buffer missing; cannot verify signature safely');
      return res.status(400).send('Raw body required for signature verification');
    }
    const rawBodyBuf = req.rawBody ? Buffer.from(req.rawBody) : Buffer.from(JSON.stringify(bodyObj), 'utf8');
    const signedPayload = Buffer.concat([Buffer.from(timestamp, 'utf8'), rawBodyBuf]);
    const cleanIncomingSig = signature.trim();
    const signatureValid = candidateSecrets.some((secret) => {
      const expectedSignature = crypto.createHmac('sha256', secret).update(signedPayload).digest('base64');
      return safeCompareStrings(expectedSignature, cleanIncomingSig);
    });

    if (!signatureValid) {
      logger.error('[CASHFREE WEBHOOK] Signature mismatch');
      return res.status(400).send('Invalid signature');
    }

    const idempotencyKey = req.headers['x-idempotency-key'] || null;
    logger.info(
      `[CASHFREE WEBHOOK] Verified event ${eventType || 'UNKNOWN'} for order ${orderId || 'N/A'}` +
      `${idempotencyKey ? ` (idempotency=${String(idempotencyKey).slice(0, 16)})` : ''}`
    );

    if (!orderId || typeof orderId !== 'string') {
      return res.status(200).send('Missing order_id, ignored');
    }

    const event = bodyObj;

    if (eventType === 'PAYMENT_SUCCESS_WEBHOOK') {
      const paymentStatus = String(paymentData.payment_status || '').toUpperCase();
      if (paymentStatus && paymentStatus !== 'SUCCESS') {
        logger.warn(`[CASHFREE WEBHOOK] Non-SUCCESS payment_status (${paymentStatus}) on success event for ${orderId}`);
        return res.status(200).send('Ignored non-success status');
      }

      const existingPayment = await Payment.findOne({ cashfreeOrderId: orderId });
      if (!existingPayment) {
        // Returning 200 prevents infinite retries for Cashfree dashboard test pings
        logger.info(`[CASHFREE WEBHOOK] Order ${orderId} not found locally, ignoring.`);
        return res.status(200).send('Order not found, ignored');
      }
      if (existingPayment.status === 'captured') {
        return res.status(200).send('Already processed');
      }

      const expectedRupees = (existingPayment.amount || 0) / 100;
      const expectedCurrency = String(existingPayment.currency || 'INR').toUpperCase();

      // 1. Validate webhook payload currency & amount
      const webhookCurrency = String(paymentData.payment_currency || event.data?.order?.order_currency || expectedCurrency).toUpperCase();
      if (webhookCurrency !== expectedCurrency) {
        logger.error(`[CASHFREE WEBHOOK] Currency mismatch for ${orderId}: got ${webhookCurrency}, expected ${expectedCurrency}`);
        return res.status(400).send('Currency mismatch');
      }

      const webhookAmount = Number(paymentData.payment_amount ?? event.data?.order?.order_amount);
      if (!Number.isFinite(webhookAmount) || webhookAmount <= 0 || (expectedRupees > 0 && webhookAmount + 1 < expectedRupees)) {
        logger.error(`[CASHFREE WEBHOOK] Amount mismatch for ${orderId}: got ${webhookAmount}, expected ${expectedRupees}`);
        return res.status(400).send('Amount mismatch');
      }

      // 2. Server-to-server Cashfree API cross-verification (defends against compromised webhook payloads)
      let verifiedPaymentId = paymentData.cf_payment_id ? paymentData.cf_payment_id.toString() : null;
      if (process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY) {
        const env = process.env.CASHFREE_ENV === 'PRODUCTION'
          ? CFEnvironment.PRODUCTION
          : CFEnvironment.SANDBOX;
        const cashfree = new Cashfree(env, process.env.CASHFREE_APP_ID, process.env.CASHFREE_SECRET_KEY);

        const apiRes = await cashfree.PGOrderFetchPayments(orderId);
        const payments = Array.isArray(apiRes?.data) ? apiRes.data : [];
        const confirmed = payments.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS');

        if (!confirmed) {
          logger.error(`[CASHFREE WEBHOOK] API verification found no SUCCESS payment for order ${orderId}`);
          return res.status(400).send('Payment not confirmed by Cashfree API');
        }

        const apiCurrency = String(confirmed.payment_currency || expectedCurrency).toUpperCase();
        const apiAmount = Number(confirmed.payment_amount);
        if (apiCurrency !== expectedCurrency || !Number.isFinite(apiAmount) || (expectedRupees > 0 && apiAmount + 1 < expectedRupees)) {
          logger.error(`[CASHFREE WEBHOOK] API amount/currency mismatch for ${orderId}: ${apiAmount} ${apiCurrency} vs ${expectedRupees} ${expectedCurrency}`);
          return res.status(400).send('Payment details mismatch');
        }

        verifiedPaymentId = confirmed.cf_payment_id ? confirmed.cf_payment_id.toString() : verifiedPaymentId;
      }

      const now = new Date();
      const periodEnd = new Date(now);
      periodEnd.setMonth(periodEnd.getMonth() + 1);

      const paymentDoc = await Payment.findOneAndUpdate(
        { _id: existingPayment._id, status: { $ne: 'captured' } },
        {
          $set: {
            status: 'captured',
            ...(verifiedPaymentId ? { cashfreePaymentId: verifiedPaymentId } : {}),
            billingPeriod: { start: now, end: periodEnd }
          }
        },
        { new: true }
      );

      if (!paymentDoc) {
        return res.status(200).send('Already processed');
      }

      const planInfo = await resolvePlanSpec(paymentDoc.plan);
      const user = await activateSubscriptionFromPayment({ paymentDoc, planInfo, now, periodEnd });

      if (user) {
        try {
          const invoiceData = {
            invoiceNumber: paymentDoc.cashfreePaymentId || paymentDoc._id.toString(),
            customerName: user.name,
            customerEmail: user.email,
            planName: planInfo?.name || paymentDoc.plan,
            baseAmount: paymentDoc.taxDetails?.totalAmount
              ? (paymentDoc.taxDetails.totalAmount - paymentDoc.taxDetails.totalTax)
              : (paymentDoc.amount / 100),
            tax: paymentDoc.taxDetails || { igst: 0, cgst: 0, sgst: 0, totalAmount: paymentDoc.amount / 100, totalTax: 0 }
          };
          const invoicePath = await generateInvoicePDF(invoiceData);
          logger.info(`Cashfree webhook invoice generated at ${invoicePath}`);
        } catch (invoiceErr) {
          logger.error('Failed to generate Cashfree webhook invoice:', invoiceErr.message);
        }

        try {
          await sendEmail({
            to: user.email,
            subject: 'Your Premium Subscription is Activated!',
            html: `
              <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <h2 style="color: #FF6A00;">Welcome to Premium!</h2>
                <p>Hi ${user.name},</p>
                <p>Thank you for your purchase. Your <strong>${planInfo?.name || paymentDoc.plan}</strong> plan has been successfully activated.</p>
                <p>You can view your invoice and payment history in your dashboard's Billing section.</p>
                <p>Enjoy your premium features!</p>
              </div>
            `
          });
        } catch (emailErr) {
          logger.warn(`Failed to send Cashfree activation email: ${emailErr.message}`);
        }
      }
    } else if (eventType === 'PAYMENT_FAILED_WEBHOOK' || eventType === 'PAYMENT_USER_DROPPED_WEBHOOK') {
      await Payment.findOneAndUpdate(
        { cashfreeOrderId: orderId, status: { $ne: 'captured' } },
        {
          $set: {
            status: 'failed',
            ...(paymentData.cf_payment_id ? { cashfreePaymentId: paymentData.cf_payment_id.toString() } : {}),
            metadata: {
              webhookEvent: eventType,
              failureReason: paymentData.payment_message || paymentData.error_details?.error_description || eventType,
              updatedAt: new Date(),
            }
          }
        }
      );
      logger.warn(`[CASHFREE WEBHOOK] Marked order ${orderId} as failed (${eventType})`);
    }

    res.status(200).send('OK');
  } catch (err) {
    logger.error('Cashfree webhook error:', err);
    res.status(500).send('Webhook Error');
  }
};
