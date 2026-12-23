const mongoose = require('mongoose');
const { encryptIfNeeded } = require('../utils/encryption');

const facebookAccountSchema = new mongoose.Schema({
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
  pageId: {
    type: String,
    required: true,
  },
  pageName: {
    type: String,
    required: true,
  },
  profilePictureUrl: {
    type: String,
  },
  pageAccessToken: {
    type: String,
    required: true,
    select: false, 
  },
  status: {
    type: String,
    enum: ['connected', 'disconnected', 'error'],
    default: 'connected',
  },
  errorMessage: String,
  tokenExpiry: Date,
  lastValidatedAt: Date,
  isActive: { type: Boolean, default: true },
  messengerBotEnabled: { type: Boolean, default: false },
  messengerBotPrompt: { 
    type: String, 
    default: "You are a helpful assistant. Reply to this Facebook message in a friendly way. Keep it short." 
  },
  commentBotEnabled: { type: Boolean, default: false },
  commentBotPrompt: { 
    type: String, 
    default: "You are a helpful assistant. Reply to this Facebook comment in a friendly, professional way. Keep it short and under 2 sentences." 
  },
}, { timestamps: true });

facebookAccountSchema.index({ user: 1 });
facebookAccountSchema.index({ organization: 1 });
facebookAccountSchema.index({ pageId: 1 }, { unique: true });

facebookAccountSchema.pre('save', function (next) {
  if (this.isModified('pageAccessToken') && this.pageAccessToken) {
    this.pageAccessToken = encryptIfNeeded(this.pageAccessToken);
  }
  next();
});

facebookAccountSchema.pre('findOneAndUpdate', function (next) {
  const update = this.getUpdate();
  if (update) {
    if (update.pageAccessToken) update.pageAccessToken = encryptIfNeeded(update.pageAccessToken);
    if (update.$set?.pageAccessToken) {
      update.$set.pageAccessToken = encryptIfNeeded(update.$set.pageAccessToken);
    }
  }
  next();
});

module.exports = mongoose.model('FacebookAccount', facebookAccountSchema);
