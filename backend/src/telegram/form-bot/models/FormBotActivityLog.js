const mongoose = require('mongoose');

const formBotActivityLogSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    telegramAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TelegramAccount',
      default: null,
    },
    formId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FormBotForm',
      default: null,
    },
    submissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FormBotSubmission',
      default: null,
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    telegramUserId: {
      type: String,
      default: '',
    },
    telegramUsername: {
      type: String,
      default: '',
    },
    action: {
      type: String,
      required: true,
      index: true,
    },
    message: {
      type: String,
      required: true,
      maxlength: 500,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
  },
  { timestamps: true }
);

formBotActivityLogSchema.index({ organization: 1, createdAt: -1 });

module.exports =
  mongoose.models.FormBotActivityLog ||
  mongoose.model('FormBotActivityLog', formBotActivityLogSchema);
