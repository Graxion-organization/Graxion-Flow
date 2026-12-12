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
    enum: ['success', 'failed', 'not_started'],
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
