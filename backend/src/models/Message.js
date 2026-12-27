const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  conversationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Conversation',
    required: true,
    index: true,
  },
  role: {
    type: String,
    enum: ['user', 'assistant', 'system'],
    required: true,
  },
  content: {
    type: String,
    required: true,
    maxlength: 10000,
  },
  waMessageId: {
    type: String,
    index: true,
  }, // Meta's message ID
  replyToMessageId: {
    type: String, // To track quoted replies
  },
  type: {
    type: String,
    enum: ['text', 'image', 'audio', 'document', 'location', 'interactive', 'button', 'list', 'template', 'video', 'sticker', 'reaction', 'contacts', 'unsupported', 'unknown', 'system', 'order'],
    default: 'text',
  },
  status: {
    type: String,
    enum: ['sent', 'delivered', 'read', 'failed'],
    default: 'sent',
  },
  processingStatus: {
    type: String,
    enum: ['received', 'saved', 'processing', 'completed', 'failed', 'skipped'],
    default: 'saved',
    index: true,
  },
  aiReplyMessageId: {
    type: String,
  },
  processingError: {
    type: String,
  },
  processingAttempts: {
    type: Number,
    default: 0,
  },
  media: {
    type: mongoose.Schema.Types.Mixed, // flexible for storing { url, id, mimeType, location_data, etc }
  },
  tokens: Number,
  responseTime: Number, // ms
  timestamp: { 
    type: Date, 
    default: Date.now,
    index: true,
  },
}, {
  timestamps: true,
});

// Compound index for fast paginated queries per conversation
messageSchema.index({ conversationId: 1, timestamp: -1 });
messageSchema.index({ conversationId: 1, responseTime: 1 });

module.exports = mongoose.model('Message', messageSchema);
