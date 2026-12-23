const mongoose = require('mongoose');
const { encryptIfNeeded } = require('../utils/encryption');

const instagramAccountSchema = new mongoose.Schema({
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
  authMethod: {
    type: String,
    enum: ['facebook_page', 'instagram_login'],
    default: 'facebook_page',
  },
  igAccountId: {
    type: String,
    required: true,
  },
  instagramUserId: {
    type: String,
  },
  instagramAppScopedId: {
    type: String,
  },
  accountType: {
    type: String,
  },
  igUsername: {
    type: String,
  },
  igName: {
    type: String,
  },
  profilePictureUrl: {
    type: String,
  },
  pageId: {
    type: String,
    required: function () {
      return this.authMethod !== 'instagram_login';
    },
    default: null,
  },
  pageName: {
    type: String,
  },
  fbPagePictureUrl: {
    type: String,
  },
  pageAccessToken: {
    type: String,
    required: function () {
      return this.authMethod !== 'instagram_login';
    },
    select: false,
  },
  instagramAccessToken: {
    type: String,
    select: false,
  },
  grantedScopes: {
    type: [String],
    default: [],
  },
  status: {
    type: String,
    enum: ['connected', 'disconnected', 'error'],
    default: 'connected',
  },
  errorMessage: String,
  tokenExpiry: Date,
  tokenRefreshedAt: Date,
  lastValidatedAt: Date,
  isActive: { type: Boolean, default: true },
  commentBotEnabled: { type: Boolean, default: false },
  commentBotPrompt: { 
    type: String, 
    default: "You are a helpful assistant. Reply to this Instagram comment in a friendly way. Keep it short." 
  },
  messengerBotEnabled: { type: Boolean, default: false },
  messengerBotPrompt: { 
    type: String, 
    default: "You are a helpful assistant. Reply to this Instagram message in a friendly way. Keep it short." 
  },
}, { timestamps: true });

instagramAccountSchema.index({ user: 1 });
instagramAccountSchema.index({ organization: 1 });
instagramAccountSchema.index({ igAccountId: 1 }, { unique: true });
instagramAccountSchema.index({ instagramAppScopedId: 1 }, { sparse: true });
instagramAccountSchema.index({ instagramUserId: 1 }, { sparse: true });

instagramAccountSchema.pre('save', function (next) {
  if (this.isModified('pageAccessToken') && this.pageAccessToken) {
    this.pageAccessToken = encryptIfNeeded(this.pageAccessToken);
  }
  if (this.isModified('instagramAccessToken') && this.instagramAccessToken) {
    this.instagramAccessToken = encryptIfNeeded(this.instagramAccessToken);
  }
  next();
});

instagramAccountSchema.pre('findOneAndUpdate', function (next) {
  const update = this.getUpdate();
  if (update) {
    if (update.pageAccessToken) update.pageAccessToken = encryptIfNeeded(update.pageAccessToken);
    if (update.instagramAccessToken) {
      update.instagramAccessToken = encryptIfNeeded(update.instagramAccessToken);
    }
    if (update.$set?.pageAccessToken) {
      update.$set.pageAccessToken = encryptIfNeeded(update.$set.pageAccessToken);
    }
    if (update.$set?.instagramAccessToken) {
      update.$set.instagramAccessToken = encryptIfNeeded(update.$set.instagramAccessToken);
    }
  }
  next();
});

module.exports = mongoose.model('InstagramAccount', instagramAccountSchema);
