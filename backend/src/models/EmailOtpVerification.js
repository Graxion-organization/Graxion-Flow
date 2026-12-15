const mongoose = require('mongoose');

const emailOtpVerificationSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    purpose: {
      type: String,
      enum: ['register'],
      default: 'register',
    },
    otpHash: {
      type: String,
      required: true,
    },
    otpExpiresAt: {
      type: Date,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    lastSentAt: {
      type: Date,
      default: Date.now,
    },
    verified: {
      type: Boolean,
      default: false,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verificationTokenHash: {
      type: String,
      default: null,
    },
    verificationTokenExpiresAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// Auto-delete expired verification records in MongoDB
emailOtpVerificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
emailOtpVerificationSchema.index({ verificationTokenHash: 1 }, { sparse: true });

module.exports = mongoose.model('EmailOtpVerification', emailOtpVerificationSchema);
