const mongoose = require('mongoose');
const { SUBMISSION_STATUSES } = require('../utils/formBotConstants');

const submissionAnswerSchema = new mongoose.Schema(
  {
    fieldId: { type: String, required: true },
    key: { type: String, required: true },
    label: { type: String, required: true },
    type: { type: String, required: true },
    value: { type: mongoose.Schema.Types.Mixed, default: '' },
    displayValue: { type: String, default: '' },
  },
  { _id: false }
);

const formBotSubmissionSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    formId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FormBotForm',
      required: true,
      index: true,
    },
    formTitle: {
      type: String,
      required: true,
    },
    telegramAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TelegramAccount',
      required: true,
      index: true,
    },
    chatId: {
      type: String,
      required: true,
    },
    telegramUserId: {
      type: String,
      required: true,
      index: true,
    },
    telegramUsername: {
      type: String,
      default: '',
    },
    telegramFirstName: {
      type: String,
      default: '',
    },
    answers: {
      type: [submissionAnswerSchema],
      default: [],
    },
    answersMap: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    status: {
      type: String,
      enum: SUBMISSION_STATUSES,
      default: 'new',
      index: true,
    },
    notes: {
      type: String,
      default: '',
      maxlength: 1000,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: true }
);

formBotSubmissionSchema.index({ organization: 1, formId: 1, submittedAt: -1 });
formBotSubmissionSchema.index({ organization: 1, telegramUserId: 1, formId: 1 });

module.exports =
  mongoose.models.FormBotSubmission ||
  mongoose.model('FormBotSubmission', formBotSubmissionSchema);
