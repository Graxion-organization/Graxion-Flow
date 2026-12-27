const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  organization: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organization',
    required: true,
  },
  agent: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Agent',
    required: false,
  },
  whatsappAccount: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WhatsappAccount',
  },
  telegramAccount: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TelegramAccount',
  },
  instagramAccount: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InstagramAccount',
  },
  facebookAccount: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FacebookAccount',
  },
  webWidget: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WebWidget',
  },
  platform: {
    type: String,
    enum: ['whatsapp', 'telegram', 'instagram', 'facebook', 'web'],
    default: 'whatsapp',
  },

  // Customer info
  customerPhone: {
    type: String,
  },
  customerUsername: String,
  customerName: String,
  customerWaId: String,
  customerTgId: String,
  customerIgId: String,
  customerFbId: String,
  customerVisitorId: String,

  // Status
  status: {
    type: String,
    enum: ['active', 'closed', 'human_handoff', 'waiting'],
    default: 'active',
  },
  messageCount: {
    type: Number,
    default: 0,
  },

  // Metadata
  totalMessages: { type: Number, default: 0 },
  totalTokensUsed: { type: Number, default: 0 },
  lastMessageAt: Date,
  resolvedAt: Date,

  // Tags for filtering
  tags: [String],
  
  // CRM Features
  leadScore: { type: Number, default: 0 },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  notes: String,

  isRead: { type: Boolean, default: false },
}, {
  timestamps: true,
});

conversationSchema.index({ user: 1, status: 1 });
conversationSchema.index({ organization: 1, status: 1 });
conversationSchema.index({ organization: 1, lastMessageAt: -1 });
conversationSchema.index({ organization: 1, createdAt: -1 });
conversationSchema.index({ user: 1, customerPhone: 1 });
conversationSchema.index({ agent: 1 });
conversationSchema.index({ lastMessageAt: -1 });

// Methods for Message handling
conversationSchema.methods.addMessage = async function(data) {
  const Message = require('./Message');
  const logger = require('../utils/logger');

  // Idempotency guard: never insert a duplicate message when Meta replays the same message/event ID
  if (data && data.waMessageId && typeof data.waMessageId === 'string' && data.waMessageId.trim()) {
    try {
      const existingMsg = await Message.findOne({
        conversationId: this._id,
        waMessageId: data.waMessageId.trim(),
        role: data.role,
      });
      if (existingMsg) {
        return existingMsg;
      }
    } catch (dedupErr) {
      logger.warn(`[CONVERSATION_DEDUP_CHECK_FAILED] ${dedupErr.message}`);
    }
  }

  // Persist the message first: it must never be lost because conversation
  // counters/validation failed.
  const msg = await Message.create({ conversationId: this._id, ...data });

  const messageTimestamp = msg.timestamp || new Date();
  // Legacy conversations created before messageCount existed have it as
  // undefined; `undefined += 1` used to become NaN and made save() throw a
  // CastError, silently breaking the inbox pipeline.
  const currentCount = Number(this.messageCount);
  this.messageCount = (Number.isFinite(currentCount) ? currentCount : 0) + 1;
  this.lastMessageAt = messageTimestamp;

  try {
    await this.save();
  } catch (saveErr) {
    logger.warn(`[CONVERSATION_SAVE_FAILED] Message ${msg._id} saved but conversation ${this._id} counters could not be updated: ${saveErr.message}`);
    // Best-effort counter update without full-document validation.
    try {
      await this.constructor.updateOne(
        { _id: this._id },
        {
          $inc: { messageCount: 1 },
          $set: { lastMessageAt: messageTimestamp, isRead: false },
        }
      );
    } catch (counterErr) {
      logger.warn(`[CONVERSATION_COUNTER_FAILED] ${counterErr.message}`);
    }
  }

  return msg;
};

conversationSchema.methods.getRecentMessages = async function(limit = 50) {
  const Message = require('./Message');
  const msgs = await Message.find({ conversationId: this._id }).sort({ timestamp: -1 }).limit(limit);
  return msgs.reverse();
};

module.exports = mongoose.model('Conversation', conversationSchema);
