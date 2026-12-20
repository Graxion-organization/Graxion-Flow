const mongoose = require('mongoose');

const commentDmLogSchema = new mongoose.Schema({
  organization: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organization',
    required: true,
    index: true,
  },
  platform: {
    type: String,
    enum: ['instagram', 'facebook'],
    default: 'instagram',
  },
  accountId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InstagramAccount',
    required: true,
    index: true,
  },
  automationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PostAutomation',
    default: null,
    index: true,
  },
  mediaId: {
    type: String,
    required: true,
    index: true,
  },
  mediaCaption: {
    type: String,
    default: '',
  },
  mediaThumbnail: {
    type: String,
    default: '',
  },
  commentId: {
    type: String,
    required: true,
    index: true,
  },
  commenterId: {
    type: String,
    default: '',
  },
  commenterUsername: {
    type: String,
    default: '',
  },
  commentText: {
    type: String,
    default: '',
  },
  dmStatus: {
    type: String,
    enum: ['success', 'failed', 'not_started', 'processing'],
    default: 'not_started',
    index: true,
  },
  commentReplyStatus: {
    type: String,
    enum: ['success', 'failed', 'not_started'],
    default: 'not_started',
  },
  reason: {
    type: String,
    default: '',
  },
  dmMessageSent: {
    type: String,
    default: '',
  },
  metaMessageId: {
    type: String,
    default: '',
    index: true,
  },
  deliveryFormat: {
    type: String,
    default: '',
  },
  buttonsSentCount: {
    type: Number,
    default: 0,
  },
  buttonClicks: {
    type: [{
      buttonId: { type: String, default: '' },
      buttonTitle: { type: String, default: '' },
      actionType: { type: String, default: '' },
      eventId: { type: String, default: '' },
      clickedAt: { type: Date, default: Date.now },
      responseStatus: { type: String, default: 'sent' },
      metaMessageId: { type: String, default: '' },
    }],
    default: [],
  },
  processingLockAt: {
    type: Date,
    default: null,
  },
  attempts: {
    type: Number,
    default: 0,
  },
  lastAttemptAt: {
    type: Date,
    default: null,
  },
}, { timestamps: true });

commentDmLogSchema.index({ organization: 1, commentId: 1 }, { unique: true });
commentDmLogSchema.index({ organization: 1, accountId: 1, createdAt: -1 });

module.exports = mongoose.model('CommentDmLog', commentDmLogSchema);
