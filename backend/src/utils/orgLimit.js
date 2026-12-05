const Plan = require('../models/Plan');
const Payment = require('../models/Payment');
const logger = require('./logger');

const DEFAULT_PRICES = {
  free: 0,
  starter: 599,
  pro: 799,
  enterprise: 999,
};

const GST_MULTIPLIER = 1.18; // 18% GST (CGST+SGST or IGST)

/**
 * Apply the same volume discount used when the order was created.
 */
function pricePerOrg(planPrice, numberOfOrgs) {
  if (numberOfOrgs >= 5) return Math.round(planPrice * 0.7);
  if (numberOfOrgs >= 2) return Math.round(planPrice * 0.85);
  return planPrice;
}

async function getPlanPrice(planCode) {
  try {
    const plan = await Plan.findOne({ code: planCode }).select('price').lean();
    if (plan?.price) return plan.price;
  } catch (_) {
    // Fall through to defaults.
  }
  return DEFAULT_PRICES[planCode] || 0;
}

function orgsFromNotes(notes) {
  if (!notes) return null;
  const match = String(notes).match(/Bought (\d+) organizations/);
  return match?.[1] ? parseInt(match[1], 10) : null;
}

/**
 * Work out how many organizations a payment purchased.
 *
 * Older Cashfree payments did not persist numberOfOrgs, so we fall back to the
 * amount paid. The amount is base + 18% GST, and the base is
 * pricePerOrg(n) * n, which is strictly increasing with n, so an exact-ish
 * match identifies the purchased count.
 */
async function inferPurchasedOrgs(payment) {
  if (!payment) return 1;

  const explicit = Number(payment.numberOfOrgs || 0);
  if (explicit > 1) return explicit;

  const fromNotes = orgsFromNotes(payment.notes);
  if (fromNotes && fromNotes > 1) return fromNotes;

  const planPrice = await getPlanPrice(payment.plan);
  const totalRupees = (payment.amount || 0) / 100;
  if (!planPrice || !totalRupees) return explicit || 1;

  const baseAmount = totalRupees / GST_MULTIPLIER;

  for (let n = 1; n <= 20; n++) {
    const expected = pricePerOrg(planPrice, n) * n;
    if (Math.abs(expected - baseAmount) <= 2) {
      return n;
    }
  }

  return explicit || 1;
}

async function resolveMaxPurchasedOrgs(userId) {
  if (!userId) return 1;

  let maxOrgs = 1;
  try {
    const payments = await Payment.find({
      user: userId,
      status: 'captured',
    })
      .sort({ createdAt: -1 })
      .lean();

    for (const payment of payments) {
      const purchased = await inferPurchasedOrgs(payment);
      if (purchased > maxOrgs) maxOrgs = purchased;
    }
  } catch (err) {
    logger.warn(`[ORG_LIMIT] Could not resolve purchased organizations: ${err.message}`);
  }

  return maxOrgs;
}

module.exports = { inferPurchasedOrgs, resolveMaxPurchasedOrgs, pricePerOrg };
