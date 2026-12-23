const mongoose = require('mongoose');

const dmButtonSchema = new mongoose.Schema({
  buttonId: { type: String, required: true, trim: true, maxlength: 64 },
  title: { type: String, required: true, trim: true, maxlength: 40 },
  actionType: {
    type: String,
    enum: ['send_message', 'open_url', 'open_telegram', 'open_custom_link'],
    default: 'send_message',
  },
  responseMessage: { type: String, default: '', maxlength: 1000 },
  url: { type: String, default: '', maxlength: 2048 },
  urlButtonTitle: { type: String, default: '', maxlength: 40 },
  order: { type: Number, default: 0 },
  clickCount: { type: Number, default: 0 },
}, { _id: false });

const FUTURE_REELS_MEDIA_ID = '__future_reels__';

const postAutomationSchema = new mongoose.Schema({
  organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  platform: { type: String, enum: ['instagram', 'facebook'], default: 'instagram' },
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  mediaId: { type: String, required: true, index: true },
  ruleName: { type: String, default: '', trim: true, maxlength: 120 },
  scope: { type: String, enum: ['post', 'future_reels'], default: 'post', index: true },
  applyToMediaTypes: { type: String, enum: ['REELS_ONLY', 'ALL'], default: 'REELS_ONLY' },
  activatedAt: { type: Date, default: null },
  sourceTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'PostAutomation', default: null, index: true },
  isCustomized: { type: Boolean, default: false },
  mediaCaption: { type: String, default: '' },
  mediaThumbnail: { type: String, default: '' },
  mediaType: { type: String, default: '' },
  triggerType: { type: String, enum: ['ALL_COMMENTS', 'KEYWORD'], default: 'ALL_COMMENTS' },
  keywords: { type: [String], default: [] },
  dmMessage: { type: String, required: true },
  commentReply: { type: String, required: true },
  isActive: { type: Boolean, default: true },
  templateType: {
    type: String,
    enum: ['auto', 'button_template', 'quick_reply'],
    default: 'auto',
  },
  buttons: { type: [dmButtonSchema], default: [] },
  testRecipientId: { type: String, default: '' },
  // Legacy single-button fields preserved for backward compatibility
  hasButton: { type: Boolean, default: false },
  buttonText: { type: String },
  buttonNextMessage: { type: String },
  buttonNextLink: { type: String }
}, { timestamps: true });

postAutomationSchema.index({ organization: 1, platform: 1, accountId: 1, mediaId: 1 }, { unique: true });
postAutomationSchema.index({ organization: 1, platform: 1, accountId: 1, scope: 1, isActive: 1 });

const PostAutomation = mongoose.model('PostAutomation', postAutomationSchema);
PostAutomation.FUTURE_REELS_MEDIA_ID = FUTURE_REELS_MEDIA_ID;

module.exports = PostAutomation;
