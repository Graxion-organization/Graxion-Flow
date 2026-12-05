const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  razorpayOrderId: String,
  razorpayPaymentId: String,
  razorpaySignature: String,
  razorpaySubscriptionId: String,

  cashfreeOrderId: String,
  cashfreePaymentId: String,

  paymentGateway: {
    type: String,
    enum: ['razorpay', 'cashfree'],
    default: 'razorpay'
  },

  plan: {
    type: String,
    enum: ['starter', 'pro', 'enterprise'],
    required: true,
  },
  amount: {
    type: Number,
    required: true, // in paise
  },
  currency: { type: String, default: 'INR' },
  status: {
    type: String,
    enum: ['created', 'authorized', 'captured', 'failed', 'refunded'],
    default: 'created',
  },
  type: {
    type: String,
    enum: ['subscription', 'one_time'],
    default: 'subscription',
  },
  billingPeriod: {
    start: Date,
    end: Date,
  },
  invoiceUrl: String,
  notes: String,
  numberOfOrgs: { type: Number, default: 1 },
  taxDetails: mongoose.Schema.Types.Mixed,
  metadata: mongoose.Schema.Types.Mixed,
}, {
  timestamps: true,
});

paymentSchema.index({ user: 1, status: 1 });
paymentSchema.index({ razorpayOrderId: 1 });
paymentSchema.index({ cashfreeOrderId: 1 });

module.exports = mongoose.model('Payment', paymentSchema);
