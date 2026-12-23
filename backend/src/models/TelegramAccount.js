const mongoose = require('mongoose');
const { encryptIfNeeded } = require('../utils/encryption');

const telegramAccountSchema = new mongoose.Schema({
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
  // Telegram Bot Token (stored AES-256-GCM encrypted)
  botToken: {
    type: String,
    required: true,
    select: false,
  },
  botUsername: {
    type: String,
    required: true,
  },
  botName: {
    type: String,
  },
  botPhotoUrl: {
    type: String,
  },
  defaultChatId: {
    type: String,
    default: '',
  },
  // Connection status
  status: {
    type: String,
    enum: ['connected', 'disconnected', 'error'],
    default: 'connected',
  },
  errorMessage: String,

  isActive: { type: Boolean, default: true },
}, {
  timestamps: true,
});

telegramAccountSchema.index({ user: 1 });
telegramAccountSchema.index({ organization: 1 });
telegramAccountSchema.index({ botUsername: 1 }, { unique: true });

telegramAccountSchema.pre('save', function (next) {
  if (this.isModified('botToken') && this.botToken) {
    this.botToken = encryptIfNeeded(this.botToken);
  }
  next();
});

telegramAccountSchema.pre('findOneAndUpdate', function (next) {
  const update = this.getUpdate();
  if (update) {
    if (update.botToken) update.botToken = encryptIfNeeded(update.botToken);
    if (update.$set?.botToken) update.$set.botToken = encryptIfNeeded(update.$set.botToken);
  }
  next();
});

module.exports = mongoose.model('TelegramAccount', telegramAccountSchema);
