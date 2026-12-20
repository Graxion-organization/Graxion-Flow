const mongoose = require('mongoose');

const webhookLogSchema = new mongoose.Schema({
  platform: { type: String, required: true, enum: ['whatsapp', 'instagram', 'facebook', 'telegram'] },
  eventType: { type: String, required: true },
  webhookId: { type: String, index: true },
  messageIds: { type: [String], default: [], index: true },
  payload: { type: mongoose.Schema.Types.Mixed },
  status: {
    type: String,
    enum: ['PENDING', 'PROCESSED', 'FAILED', 'SKIPPED', 'DEAD_LETTER'],
    default: 'PENDING',
  },
  processedAt: Date,
  error: String,
  rejectionReason: String,
  recoveryAttempts: { type: Number, default: 0 },
  lastRecoveryAt: Date,
}, { timestamps: true });

webhookLogSchema.index({ status: 1, processedAt: -1 });
webhookLogSchema.index({ platform: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('WebhookLog', webhookLogSchema);